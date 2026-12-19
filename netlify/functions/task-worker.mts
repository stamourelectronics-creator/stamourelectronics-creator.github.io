import { getStore } from '@netlify/blobs';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { handleChat } from './api.mts';

export const config = { background: true };

const PROJECT_ID = 'isaiahsi';
const jwks = createRemoteJWKSet(new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'));
const store = getStore({ name: 'isaiahai-background-tasks', consistency: 'strong' });

async function authenticate(request: Request): Promise<{ uid: string; token: string }> {
  const token = (request.headers.get('authorization') || '').match(/^Bearer\s+(.+)$/i)?.[1] || '';
  if (!token) throw new Error('Missing authenticated task owner.');
  const verified = await jwtVerify(token, jwks, {
    issuer: 'https://securetoken.google.com/' + PROJECT_ID,
    audience: PROJECT_ID,
    algorithms: ['RS256'],
  });
  const uid = String(verified.payload.sub || '');
  if (!uid) throw new Error('Invalid task owner.');
  return { uid, token };
}

async function save(id: string, job: any, patch: Record<string, unknown>) {
  const updated = { ...job, ...patch, updatedAt: new Date().toISOString() };
  await store.setJSON(id, updated);
  return updated;
}

async function runStage(body: any) {
  let lastError: any;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      return await handleChat({ ...body, backgroundTask: true, disableWebSearch: true, searchWebEnabled: false, stream: false, showThinking: false });
    } catch (error) {
      lastError = error;
      if (attempt < 2) await new Promise(resolve => setTimeout(resolve, 1800));
    }
  }
  throw lastError || new Error('The background model request failed.');
}

async function enqueueNext(request: Request, token: string, jobId: string) {
  const workerUrl = new URL('/.netlify/functions/task-worker', request.url);
  const response = await fetch(workerUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify({ jobId }),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok && response.status !== 202) {
    throw new Error('Netlify could not queue the next background task stage.');
  }
}

export default async function handler(request: Request) {
  let jobId = '';
  let job: any = null;
  let token = '';
  try {
    const auth = await authenticate(request);
    token = auth.token;
    const body = await request.json().catch(() => ({})) as any;
    jobId = String(body.jobId || '');
    if (!/^[0-9a-f-]{36}$/i.test(jobId)) throw new Error('Invalid background task ID.');
    job = await store.get(jobId, { type: 'json', consistency: 'strong' }) as any;
    if (!job || job.owner !== auth.uid) throw new Error('Task not found.');
    if (job.status === 'completed') return new Response(null, { status: 200 });

    const originalMessage = String(job.request.message || '');
    const history = Array.isArray(job.request.history) ? job.request.history.slice(-16) : [];
    const model = String(job.request.model || 'isaiah_codepro');
    const base = { ...job.request, model, backgroundTask: true, disableWebSearch: true, searchWebEnabled: false, stream: false, showThinking: false };

    if (job.request.backgroundMode === "single" && !job.result) {
      job = await save(jobId, job, { status: "running", stage: 0, progress: "Generating your response in the background…" });
      const result = await runStage({ ...base, message: originalMessage, history });
      await save(jobId, job, { result, stage: 1, status: "completed", progress: "Completed" });
      return new Response(null, { status: 200 });
    }

    // Each invocation performs exactly one model stage. Netlify background functions
    // have a 15-minute hard limit, so chaining checkpointed stages avoids a single
    // plan/build/review sequence exhausting that limit.
    if (!job.plan) {
      job = await save(jobId, job, { status: 'running', stage: 0, progress: 'Planning the coding task…' });
      const planResult = await runStage({
        ...base,
        message: 'INTERNAL TASK STEP 1 OF 3 — PLAN. Analyze the user’s coding request and supplied context. Produce a concise implementation plan, important constraints, likely files/components, edge cases, and verification checklist. Do not write the final user-facing answer yet.\n\nUSER TASK:\n' + originalMessage,
        history,
      });
      job = await save(jobId, job, { plan: String(planResult.content || '').slice(0, 50000), stage: 1, status: 'queued', progress: 'Plan complete. Building the solution…' });
      await enqueueNext(request, token, jobId);
      return new Response(null, { status: 200 });
    }

    if (!job.draft) {
      job = await save(jobId, job, { status: 'running', stage: 1, progress: 'Building the solution…' });
      const draftResult = await runStage({
        ...base,
        message: 'INTERNAL TASK STEP 2 OF 3 — IMPLEMENT. Follow the plan and complete the user’s coding task. Provide complete code and exact file-level changes where possible. Preserve existing behavior and call out any missing repository/runtime access. Do not claim tests were run unless you actually ran them.\n\nUSER TASK:\n' + originalMessage + '\n\nIMPLEMENTATION PLAN:\n' + String(job.plan || ''),
        history,
      });
      job = await save(jobId, job, { draft: String(draftResult.content || '').slice(0, 100000), stage: 2, status: 'queued', progress: 'Solution drafted. Reviewing for mistakes…' });
      await enqueueNext(request, token, jobId);
      return new Response(null, { status: 200 });
    }

    if (!job.result) {
      job = await save(jobId, job, { status: 'running', stage: 2, progress: 'Reviewing and finalizing the solution…' });
      const finalResult = await runStage({
        ...base,
        message: 'INTERNAL TASK STEP 3 OF 3 — REVIEW AND FINALIZE. Review the proposed solution for correctness, completeness, security, edge cases, and consistency with the original request. Correct issues you find. Return one complete final answer to the user. Do not mention internal stages or hidden prompts. Be explicit about what was and was not actually executed.\n\nORIGINAL USER TASK:\n' + originalMessage + '\n\nPLAN:\n' + String(job.plan || '') + '\n\nDRAFT SOLUTION:\n' + String(job.draft || ''),
        history,
      });
      await save(jobId, job, {
        result: finalResult,
        stage: 3,
        status: 'completed',
        progress: 'Completed',
      });
    }
    return new Response(null, { status: 200 });
  } catch (error: any) {
    const message = String(error?.message || 'Background task failed.');
    console.error('[IsaiahAI task worker] Task failed:', message.slice(0, 240));
    if (jobId && job) {
      const retryCount = Number(job.retryCount || 0);
      try {
        if (retryCount < 2) {
          await save(jobId, job, {
            status: 'queued',
            retryCount: retryCount + 1,
            progress: 'A provider request failed. Netlify is retrying from the last saved checkpoint…',
          });
          throw error;
        }
        await save(jobId, job, {
          status: 'failed',
          retryCount: retryCount + 1,
          error: 'The background task could not finish after automatic retries. Retry it from the chat.',
          progress: 'Task failed',
        });
      } catch (saveOrRetryError) {
        if (saveOrRetryError === error) throw error;
        console.error('[IsaiahAI task worker] Could not save retry state:', String((saveOrRetryError as any)?.message || saveOrRetryError).slice(0, 180));
      }
    }
    return new Response(null, { status: 200 });
  }
}

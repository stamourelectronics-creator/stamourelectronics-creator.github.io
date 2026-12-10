import { getStore } from '@netlify/blobs';
import { createRemoteJWKSet, jwtVerify } from 'jose';

export const config = { path: '/api/tasks' };

const PROJECT_ID = 'isaiahsi';
const jwks = createRemoteJWKSet(new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'));
const store = getStore({ name: 'isaiahai-background-tasks', consistency: 'strong' });
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Cache-Control': 'no-store',
};

const json = (value: unknown, status = 200) => Response.json(value, { status, headers: corsHeaders });

async function authenticate(request: Request): Promise<{ uid: string; token: string }> {
  const authorization = request.headers.get('authorization') || '';
  const token = authorization.match(/^Bearer\s+(.+)$/i)?.[1] || '';
  if (!token) throw new Error('Sign in to use background coding tasks.');
  const verified = await jwtVerify(token, jwks, {
    issuer: 'https://securetoken.google.com/' + PROJECT_ID,
    audience: PROJECT_ID,
    algorithms: ['RS256'],
  });
  const uid = String(verified.payload.sub || '');
  if (!uid) throw new Error('Your sign-in session could not be verified.');
  return { uid, token };
}

function compactHistory(value: unknown): Array<{ role: string; content: string }> {
  if (!Array.isArray(value)) return [];
  return value.slice(-16).flatMap((item: any) => {
    if (!item || typeof item.content !== 'string' || !item.content.trim()) return [];
    return [{ role: item.role === 'assistant' || item.role === 'model' ? 'assistant' : 'user', content: item.content.slice(-18000) }];
  });
}

export default async function handler(request: Request) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders });
  if (!['GET', 'POST'].includes(request.method)) return json({ error: 'Use GET to check a task or POST to start one.' }, 405);

  try {
    const { uid, token } = await authenticate(request);
    if (request.method === 'GET') {
      const id = new URL(request.url).searchParams.get('id') || '';
      if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: 'A valid task ID is required.' }, 400);
      const job = await store.get(id, { type: 'json', consistency: 'strong' }) as any;
      if (!job || job.owner !== uid) return json({ error: 'Task not found.' }, 404);
      if (Number(job.expiresAt || 0) && Date.now() > Number(job.expiresAt)) {
        await store.delete(id);
        return json({ error: 'This background task has expired. Start it again from the conversation.' }, 404);
      }
      return json({
        jobId: id,
        status: job.status,
        stage: job.stage || 0,
        progress: job.progress || '',
        result: job.status === 'completed' ? job.result : null,
        error: job.status === 'failed' ? job.error : null,
        updatedAt: job.updatedAt,
      });
    }

    const body = await request.json().catch(() => null) as any;
    if (!body || typeof body !== 'object') return json({ error: 'A task request is required.' }, 400);
    const message = String(body.message || '').trim();
    const model = String(body.model || body.selectedModel || 'isaiah_codepro');
    if (!message) return json({ error: 'Enter a coding task first.' }, 400);
    if (message.length > 14000) return json({ error: 'This task is too large. Shorten the request and try again.' }, 413);
    if (!['isaiah_codepro', 'isaiahai_7_super', 'isaiahai_7_5_sparkle', 'isaiah_max_6_0', 'maw_ai_2_0', 'open_isaiah'].includes(model)) {
      return json({ error: 'This model is not enabled for background tasks.' }, 400);
    }
    if (Array.isArray(body.images) && body.images.length) return json({ error: 'Background coding tasks currently support text and code files, not image attachments.' }, 400);
    const files = Array.isArray(body.files) ? body.files.slice(0, 6) : [];
    const fileBytes = files.reduce((sum: number, file: any) => sum + (typeof file?.text === 'string' ? file.text.length : 0), 0);
    if (fileBytes > 140000 || files.some((file: any) => typeof file?.data === 'string' && file.data.length > 1000)) {
      return json({ error: 'Background tasks accept up to 140 KB of text/code attachments. Remove binary or oversized files.' }, 413);
    }

    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    const job = {
      owner: uid,
      status: 'queued',
      stage: 0,
      progress: 'Queued for background processing…',
      request: {
        ...body,
        model,
        message,
        history: compactHistory(body.history),
        images: [],
        files,
        backgroundTask: true,
        disableWebSearch: true,
        searchWebEnabled: false,
        stream: false,
        showThinking: false,
      },
      createdAt,
      updatedAt: createdAt,
      expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000,
    };
    await store.setJSON(id, job, { onlyIfNew: true });

    const workerUrl = new URL('/.netlify/functions/task-worker', request.url);
    const invocation = await fetch(workerUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ jobId: id }),
      signal: AbortSignal.timeout(10000),
    });
    if (!invocation.ok && invocation.status !== 202) {
      await store.setJSON(id, { ...job, status: 'failed', error: 'Netlify could not start the background worker.', updatedAt: new Date().toISOString() });
      return json({ error: 'Netlify could not start the background worker.' }, 503);
    }
    return json({ jobId: id, status: 'queued', progress: job.progress }, 202);
  } catch (error: any) {
    const message = String(error?.message || 'Task request failed.');
    const status = /sign in|session could not be verified|token|jwt/i.test(message) ? 401 : 500;
    console.error('[IsaiahAI tasks] Request rejected:', message.slice(0, 180));
    return json({ error: status === 401 ? 'Your sign-in session expired. Sign in again and retry.' : 'The background task could not be started.' }, status);
  }
}

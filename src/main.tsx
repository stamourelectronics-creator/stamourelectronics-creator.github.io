import React, { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

class IsaiahAppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[IsaiahAI] application render error:', error, info);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="min-h-screen bg-zinc-950 text-zinc-100 flex items-center justify-center p-6">
          <div className="w-full max-w-lg rounded-2xl border border-red-900/60 bg-zinc-900 p-6 shadow-2xl">
            <h1 className="text-lg font-bold text-white">IsaiahAI could not finish loading</h1>
            <p className="mt-2 text-sm text-zinc-400">
              The application started, but a component failed during startup. Your data has not been deleted.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 rounded-xl bg-amber-500 px-4 py-2 text-sm font-bold text-zinc-950"
            >
              Reload IsaiahAI
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

// One Netlify API serves the website, mobile app, and desktop web client.
// Sparkle and all legacy model requests now use the same server-side provider configuration.
if (typeof window !== 'undefined') {
  const configuredBase = String(
    (window as any).ISAIAH_API_BASE_URL ||
    import.meta.env.VITE_API_BASE_URL ||
    ''
  ).trim().replace(/\/+$/, '');
  const legacyApiBase = configuredBase;
  const gatewayApiBase = String(legacyApiBase || import.meta.env.VITE_GATEWAY_API_BASE_URL || '').trim().replace(/\/+$/, '');
  const cloudApiBase = String(
    (window as any).ISAIAHCLOUD_API_BASE_URL || legacyApiBase || import.meta.env.VITE_ISAIAHCLOUD_API_BASE_URL || ''
  ).trim().replace(/\/+$/, '');
  const gatewayPaths = /^\/api\/(?:chat|breakaway|quick-search-links|more-search-links|search-summary-brief|search-summary|search-summary-more|search-summary-more-stream|health)$/;
  const nativeFetch = window.fetch.bind(window);
  const wait = (ms: number) => new Promise(resolve => window.setTimeout(resolve, ms));

  window.fetch = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    let target: RequestInfo | URL = input;
    try {
      const raw = input instanceof Request ? input.url : String(input);
      const url = new URL(raw, window.location.href);
      if (url.origin === window.location.origin && /^\/api(?:\/|$)/.test(url.pathname)) {
        const requestMethod = (init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
        let payload: any = null;
        if (requestMethod === 'POST' && ['/api/chat', '/api/generate-image'].includes(url.pathname)) {
          try {
            const rawBody = typeof init?.body === 'string'
              ? init.body
              : input instanceof Request
                ? await input.clone().text()
                : '';
            payload = rawBody ? JSON.parse(rawBody) : {};
          } catch {
            payload = null;
          }
        }

        const isSparkleRequest = payload?.model === 'isaiahai_7_5_sparkle' ||
          payload?.selectedModel === 'isaiahai_7_5_sparkle';
        const apiBase = gatewayPaths.test(url.pathname) ? gatewayApiBase : legacyApiBase;

        // Large code requests become one queued job with three internal continuation turns.
        // The user keeps one chat message; intermediate prompts and checkpoints stay server-side.
        const taskText = String(payload?.message || '');
        const codeMode = payload?.chatMode === 'code' || payload?.chatMode === 'code_extended' ||
          payload?.model === 'isaiah_codepro' || payload?.selectedModel === 'isaiah_codepro';
        const action = /\b(build|create|implement|refactor|rewrite|migrate|upgrade|debug|troubleshoot|repair|fix|audit|deploy|integrate|scaffold|optimize|develop)\b/i.test(taskText);
        const scope = /\b(project|repo(?:sitory)?|codebase|application|desktop app|windows app|website|backend|frontend|full[- ]stack|multi[- ]file|multiple files|from scratch|end[- ]to[- ]end|entire|whole|large|complex|multi[- ]step)\b/i.test(taskText);
        const hasImages = Array.isArray(payload?.images) && payload.images.length > 0;
        const useBackgroundTask = url.pathname === '/api/chat' && requestMethod === 'POST' &&
          codeMode && !hasImages && (taskText.length >= 1400 || (action && scope) ||
            (Array.isArray(payload?.files) && payload.files.length > 1));

        if (useBackgroundTask && apiBase) {
          const requestHeaders = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined));
          const authorization = requestHeaders.get('Authorization');
          if (authorization) {
            const taskStart = await nativeFetch(apiBase + '/.netlify/functions/tasks', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Authorization: authorization },
              body: JSON.stringify({ ...payload, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Toronto' }),
              cache: 'no-store',
            });
            if (taskStart.status === 202) {
              const queued = await taskStart.json().catch(() => ({}));
              const jobId = String(queued.jobId || '');
              if (!jobId) return new Response(JSON.stringify({ error: 'The background task did not return a task ID.' }), {
                status: 502, headers: { 'Content-Type': 'application/json' }
              });
              const deadline = Date.now() + 18 * 60 * 1000;
              while (Date.now() < deadline) {
                await wait(1600);
                const statusResponse = await nativeFetch(apiBase + '/.netlify/functions/tasks?id=' + encodeURIComponent(jobId), {
                  headers: { Authorization: authorization }, cache: 'no-store',
                });
                const status = await statusResponse.json().catch(() => ({}));
                if (!statusResponse.ok) return new Response(JSON.stringify({ error: status.error || 'Could not check background task progress.' }), {
                  status: statusResponse.status, headers: { 'Content-Type': 'application/json' }
                });
                window.dispatchEvent(new CustomEvent('isaiah-background-task-progress', { detail: status }));
                if (status.status === 'completed' && status.result) {
                  return new Response(JSON.stringify(status.result), {
                    status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
                  });
                }
                if (status.status === 'failed') return new Response(JSON.stringify({ error: status.error || 'The background coding task failed.' }), {
                  status: 502, headers: { 'Content-Type': 'application/json' }
                });
              }
              return new Response(JSON.stringify({ error: 'This task is still running in the background. Please check the conversation again shortly.' }), {
                status: 504, headers: { 'Content-Type': 'application/json' }
              });
            }
            // If the task endpoint rejects an attachment shape, let the regular route handle it.
            if (![400, 413].includes(taskStart.status)) return taskStart;
          }
        }

        if (isSparkleRequest) {
          if (!cloudApiBase) {
            return new Response(JSON.stringify({
              error: 'The shared IsaiahAI Netlify API is not configured. Please try again later.'
            }), {
              status: 503,
              headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
            });
          }
          const remoteUrl = cloudApiBase + url.pathname + url.search + url.hash;
          target = input instanceof Request ? new Request(remoteUrl, input) : remoteUrl;
        } else if (apiBase) {
          const remoteUrl = apiBase + url.pathname + url.search + url.hash;
          target = input instanceof Request ? new Request(remoteUrl, input) : remoteUrl;
        }
      }
    } catch (error) {
      console.warn('[IsaiahAI] API gateway routing fallback:', error);
    }
    return nativeFetch(target, init);
  }) as typeof window.fetch;
}

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('IsaiahAI root element is missing.');

createRoot(rootElement).render(
  <StrictMode>
    <IsaiahAppErrorBoundary>
      <App />
    </IsaiahAppErrorBoundary>
  </StrictMode>,
);

// Remove the static boot screen once React has mounted.
requestAnimationFrame(() => {
  document.getElementById('boot-screen')?.remove();
});

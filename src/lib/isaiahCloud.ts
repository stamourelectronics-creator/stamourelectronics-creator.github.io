import { auth } from '../firebase';
import type { ChatSession } from '../types';

const BASE_URL = String((import.meta as any).env?.VITE_ISAIAHCLOUD_API_BASE_URL || '').replace(/\/+$/, '');

export function isIsaiahCloudConfigured(): boolean {
  return Boolean(BASE_URL);
}

async function request(path: string, init: RequestInit = {}): Promise<any> {
  if (!BASE_URL) throw new Error('IsaiahCloud is not configured for this build yet.');
  const user = auth?.currentUser;
  if (!user || user.isAnonymous) throw new Error('Sign in to your IsaiahAI account before syncing conversations.');
  const idToken = await user.getIdToken();
  const response = await fetch(BASE_URL + path, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + idToken,
      ...(init.headers || {}),
    },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data?.error?.message || 'IsaiahCloud request failed (' + response.status + ').');
  return data;
}

export async function loadIsaiahCloudConversations(): Promise<ChatSession[]> {
  const data = await request('/v1/conversations');
  return Array.isArray(data.conversations) ? data.conversations : [];
}

export async function saveIsaiahCloudConversation(session: ChatSession): Promise<void> {
  await request('/v1/conversations/' + encodeURIComponent(session.id), {
    method: 'PUT',
    body: JSON.stringify({
      title: session.title || 'New chat',
      model: (session as any).model || null,
      messages: (session.messages || []).map((message: any) => {
        const safe = { ...message };
        if (Array.isArray(safe.attachments)) {
          safe.attachments = safe.attachments.map((file: any) => ({
            name: String(file?.name || 'Attachment'),
            mimeType: String(file?.mimeType || 'application/octet-stream'),
          }));
        }
        if (Array.isArray(safe.images)) {
          safe.images = safe.images.filter((image: any) =>
            typeof image === 'string' && /^https?:\/\//i.test(image)
          );
          if (!safe.images.length) delete safe.images;
        }
        return safe;
      }),
    }),
  });
}

export async function deleteIsaiahCloudConversation(id: string): Promise<void> {
  await request('/v1/conversations/' + encodeURIComponent(id), { method: 'DELETE' });
}

export async function startIsaiahCloudGoogleConnect(): Promise<void> {
  const data = await request('/v1/connectors/google/start', { method: 'POST', body: '{}' });
  if (!data?.authorizationUrl) throw new Error('IsaiahCloud did not return a Google authorization URL.');
  window.location.assign(data.authorizationUrl);
}
export async function getIsaiahCloudGoogleStatus(): Promise<{ connected: boolean; email?: string | null; scopes?: string }> {
  return request('/v1/connectors/google/status', { method: 'GET' });
}
export async function runIsaiahCloudGoogleAction(action: string, args: any = {}): Promise<any> {
  const data = await request('/v1/connectors/google/action', { method: 'POST', body: JSON.stringify({ action, args }) });
  return data.result;
}
export async function disconnectIsaiahCloudGoogle(): Promise<void> {
  await request('/v1/connectors/google/disconnect', { method: 'POST', body: '{}' });
}

export async function fetchIsaiahCloudChat(_legacyPath: string, init: RequestInit): Promise<Response> {
  if (!BASE_URL) throw new Error('IsaiahCloud is not configured for this build. Chat generation is intentionally disabled until the cloud backend is connected.');
  const user = auth?.currentUser;
  if (!user || user.isAnonymous) throw new Error('Sign in with your Google account before using IsaiahCloud chat.');
  const idToken = await user.getIdToken();
  return fetch(BASE_URL + '/v1/chat/completions', {
    ...init,
    headers: { ...(init.headers || {}), Authorization: 'Bearer ' + idToken },
  });
}

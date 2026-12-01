const apiBase = (import.meta.env.VITE_API_BASE || '').replace(/\/$/, '');

export async function request(path, { method = 'GET', body, signal, headers } = {}) {
  const external = path.startsWith('https://');
  const requestHeaders = new Headers(headers);
  if (!external && !['GET', 'HEAD'].includes(method)) requestHeaders.set('X-CSRF-Protection', '1');
  const json = body !== undefined && typeof body !== 'string';
  if (json) requestHeaders.set('Content-Type', 'application/json');
  const response = await fetch(external ? path : apiBase + path, {
    method,
    headers: requestHeaders,
    body: json ? JSON.stringify(body) : body,
    credentials: external ? 'omit' : 'include',
    signal: signal || AbortSignal.timeout(10000),
  });
  if (!response.ok) {
    const error = new Error('Request failed');
    error.status = response.status;
    throw error;
  }
  return response.status === 204 ? null : response.json();
}

export function serializeSessionChange(action) {
  return navigator.locks ? navigator.locks.request('protectherzone-session', action) : action();
}

let sessionCheck;
export function getSession() {
  if (!sessionCheck) {
    sessionCheck = serializeSessionChange(async () => {
      try {
        return await request('/api/v1/u/session');
      } catch (error) {
        if (error.status !== 401) throw error;
      }
      try {
        await request('/api/v1/u/refresh-token', { method: 'POST' });
        return await request('/api/v1/u/session');
      } catch (error) {
        if (error.status === 401) return null;
        throw error;
      }
    }).finally(() => { sessionCheck = undefined; });
  }
  return sessionCheck;
}

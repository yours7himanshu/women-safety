const apiBase = (import.meta.env.VITE_API_BASE || '').replace(/\/$/, '');

export async function request(path, { method = 'GET', body, signal, headers } = {}) {
  const external = path.startsWith('https://');
  if (!external && !['GET', 'HEAD'].includes(method) && globalThis.navigator?.onLine === false) {
    const offlineError = new Error('You appear to be offline. Alerts are not queued offline — call 112 directly.');
    offlineError.status = 0;
    offlineError.serverMessage = offlineError.message;
    throw offlineError;
  }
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
    let serverMessage = '';
    try {
      const data = await response.json();
      serverMessage = data?.error?.message || data?.message || '';
    } catch {
      // Response may not be JSON.
    }
    const error = new Error(serverMessage || 'Request failed');
    error.status = response.status;
    error.serverMessage = serverMessage;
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

export function generateIdempotencyKey() {
  if (globalThis.crypto?.randomUUID) {
    return globalThis.crypto.randomUUID();
  }
  return `key-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

export function listContacts(signal) {
  return request('/api/v1/contacts', { signal });
}

export function createContact({ label, channel, address }) {
  return request('/api/v1/contacts', {
    method: 'POST',
    body: { label, channel, address },
  });
}

export function revokeContact(id) {
  return request(`/api/v1/contacts/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function blockContact(id) {
  return request(`/api/v1/contacts/${encodeURIComponent(id)}/block`, { method: 'POST' });
}

export function inspectInvitation(token, signal) {
  return request(`/api/v1/contact-invitations/${encodeURIComponent(token)}`, { signal });
}

export function acceptInvitation(token) {
  return request('/api/v1/contact-invitations/accept', { method: 'POST', body: { token } });
}

export function blockInvitation(token) {
  return request('/api/v1/contact-invitations/block', { method: 'POST', body: { token } });
}

export function optOutByToken(token) {
  return request('/api/v1/contacts/opt-out', { method: 'POST', body: { token } });
}

export function listIncidents(signal) {
  return request('/api/v1/incidents', { signal });
}

export function createIncident({ contactIds, note, idempotencyKey }) {
  return request('/api/v1/incidents', {
    method: 'POST',
    headers: { 'Idempotency-Key': idempotencyKey },
    body: { ...(contactIds ? { contactIds } : {}), ...(note ? { note } : {}) },
  });
}

export function getIncident(id, signal) {
  return request(`/api/v1/incidents/${encodeURIComponent(id)}`, { signal });
}

export function cancelIncident(id) {
  return request(`/api/v1/incidents/${encodeURIComponent(id)}/cancel`, { method: 'POST' });
}

export function inspectRecipientAck(token, signal) {
  return request(`/api/v1/recipient/ack/${encodeURIComponent(token)}`, { signal });
}

export function confirmRecipientAck(token) {
  return request('/api/v1/recipient/ack', { method: 'POST', body: { token } });
}

export function createShareGrant(incidentId, { contactId, ttlMinutes = 15, precision = 'exact', position }) {
  return request(`/api/v1/incidents/${encodeURIComponent(incidentId)}/share`, {
    method: 'POST',
    body: {
      contactId,
      ttlMinutes,
      precision,
      ...(position ? { position } : {}),
    },
  });
}

export function listIncidentShares(incidentId, signal) {
  return request(`/api/v1/incidents/${encodeURIComponent(incidentId)}/shares`, { signal });
}

export function updateSharePosition(shareId, position) {
  return request(`/api/v1/shares/${encodeURIComponent(shareId)}/position`, {
    method: 'PUT',
    body: position,
  });
}

export function readShare(shareId, recipientToken, signal) {
  return request(`/api/v1/shares/${encodeURIComponent(shareId)}`, {
    signal,
    headers: recipientToken ? { 'X-Recipient-Token': recipientToken } : undefined,
  });
}

export function revokeShare(shareId) {
  return request(`/api/v1/shares/${encodeURIComponent(shareId)}`, { method: 'DELETE' });
}

export function listJourneys(signal) {
  return request('/api/v1/journeys', { signal });
}

export function createJourney({ label, contactIds, durationMinutes, gracePeriodSeconds }) {
  return request('/api/v1/journeys', {
    method: 'POST',
    body: { label, contactIds, durationMinutes, gracePeriodSeconds },
  });
}

export function checkInJourney(journeyId) {
  return request(`/api/v1/journeys/${encodeURIComponent(journeyId)}/check-in`, { method: 'POST' });
}

export function extendJourney(journeyId, extraMinutes = 15) {
  return request(`/api/v1/journeys/${encodeURIComponent(journeyId)}/extend`, {
    method: 'POST',
    body: { extraMinutes },
  });
}

export function cancelJourney(journeyId) {
  return request(`/api/v1/journeys/${encodeURIComponent(journeyId)}/cancel`, { method: 'POST' });
}

export function querySafetyGuide(message, signal) {
  return request('/api/v1/assistant/query', { method: 'POST', body: { message }, signal });
}

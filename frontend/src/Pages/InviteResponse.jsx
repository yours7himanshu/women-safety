import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { acceptInvitation, blockInvitation, inspectInvitation } from '../api';

export default function InviteResponse() {
  const { token: paramToken } = useParams();
  const [token, setToken] = useState(paramToken || '');
  const [details, setDetails] = useState(null);
  const [loading, setLoading] = useState(Boolean(paramToken));
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!paramToken) return;
    setToken(paramToken);
    const controller = new AbortController();
    setLoading(true);
    setError('');
    inspectInvitation(paramToken, controller.signal)
      .then((data) => setDetails(data))
      .catch(() => setError('Could not check invitation status.'))
      .finally(() => setLoading(false));
    return () => controller.abort();
  }, [paramToken]);

  async function handleAccept() {
    setSubmitting(true);
    setError('');
    setResult('');
    try {
      const res = await acceptInvitation(token.trim());
      setResult(`Verified as trusted contact (${res.contactLabel}). You can now receive check-in requests.`);
    } catch (err) {
      setError(err.serverMessage || 'Invitation could not be accepted.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleBlock() {
    setSubmitting(true);
    setError('');
    setResult('');
    try {
      const res = await blockInvitation(token.trim());
      setResult(`Invitation declined and future invitations blocked for ${res.contactLabel}.`);
    } catch (err) {
      setError(err.serverMessage || 'Could not block invitation.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="mx-auto max-w-xl space-y-5 px-5 pb-12 pt-24">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3">
        <p className="text-sm font-semibold text-amber-950">Rehearsal / Demo Mode</p>
        <a className="inline-flex min-h-11 items-center rounded-lg bg-red-700 px-5 font-bold text-white" href="tel:112">
          Call 112
        </a>
      </div>

      <h1 className="text-3xl font-bold text-gray-900">Trusted contact invitation</h1>
      <p className="text-gray-700">
        Nothing is confirmed automatically when opening this link. Choose explicitly whether to verify or block future invitations.
      </p>

      {loading && <p role="status">Checking invitation…</p>}

      {!paramToken && (
        <div>
          <label htmlFor="invite-token" className="mb-1 block text-sm font-medium text-gray-800">
            Invitation token
          </label>
          <input
            id="invite-token"
            type="text"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="Paste invitation token"
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-gray-900"
          />
        </div>
      )}

      {details && !details.valid && (
        <div role="status" className="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900">
          {details.expired
            ? 'This invitation has expired (24-hour limit).'
            : details.used
              ? 'This single-use invitation has already been used or revoked.'
              : 'This invitation link is invalid.'}
        </div>
      )}

      {details?.valid && (
        <div className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
          <p className="font-medium text-gray-900">Contact label: {details.contactLabel}</p>
          <p className="text-sm text-gray-600">
            Channel: {details.channel?.toUpperCase()} · Expires at {new Date(details.expiresAt).toLocaleString()}
          </p>
        </div>
      )}

      {(!details || details.valid) && !result && (
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            disabled={submitting || !token.trim()}
            onClick={handleAccept}
            className="min-h-11 rounded-lg bg-green-700 px-5 font-semibold text-white hover:bg-green-800 disabled:opacity-50"
          >
            Accept and verify contact
          </button>
          <button
            type="button"
            disabled={submitting || !token.trim()}
            onClick={handleBlock}
            className="min-h-11 rounded-lg border border-red-700 px-5 font-semibold text-red-800 hover:bg-red-50 disabled:opacity-50"
          >
            Decline and block future invitations
          </button>
        </div>
      )}

      {(result || error) && (
        <div
          role="status"
          aria-live="polite"
          className={`rounded-lg border px-4 py-3 text-sm ${
            error ? 'border-red-300 bg-red-50 text-red-900' : 'border-green-300 bg-green-50 text-green-900'
          }`}
        >
          {error || result}
        </div>
      )}
    </main>
  );
}

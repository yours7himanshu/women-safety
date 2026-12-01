import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { confirmRecipientAck, inspectRecipientAck, optOutByToken, readShare } from '../api';

export default function RecipientAck() {
  const { token } = useParams();
  const [view, setView] = useState(null);
  const [share, setShare] = useState(null);
  const [shareStatus, setShareStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    if (!token) {
      setLoading(false);
      setErrorMessage('Invalid check-in link.');
      return undefined;
    }
    const controller = new AbortController();
    let mounted = true;
    setLoading(true);
    inspectRecipientAck(token, controller.signal)
      .then(async (data) => {
        if (!mounted) return;
        setView(data);
        if (data?.activeShareId) {
          try {
            const shareData = await readShare(data.activeShareId, token, controller.signal);
            if (mounted) setShare(shareData);
          } catch (err) {
            if (mounted && err.status === 410) {
              setShareStatus('Location sharing has ended or expired.');
            }
          }
        }
      })
      .catch((err) => {
        if (mounted) setErrorMessage(err.serverMessage || 'Check-in link unavailable.');
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    return () => {
      mounted = false;
      controller.abort();
    };
  }, [token]);

  async function handleAcknowledge() {
    setSubmitting(true);
    setErrorMessage('');
    setStatusMessage('');
    try {
      const res = await confirmRecipientAck(token);
      setView((prev) => (prev ? { ...prev, alreadyAcknowledged: true, state: res.state, acknowledgedAt: res.acknowledgedAt } : prev));
      setStatusMessage('Thank you. Your acknowledgement has been sent.');
    } catch (err) {
      setErrorMessage(err.serverMessage || 'Could not record acknowledgement.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleOptOut() {
    setSubmitting(true);
    setErrorMessage('');
    setStatusMessage('');
    try {
      await optOutByToken(token);
      setView((prev) => (prev ? { ...prev, contactRevoked: true } : prev));
      setShare(null);
      setStatusMessage('You have opted out. Future alerts and invitations from this sender are blocked.');
    } catch (err) {
      setErrorMessage(err.serverMessage || 'Could not complete opt-out.');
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

      <h1 className="text-3xl font-bold text-gray-900">Safety check-in response</h1>

      {loading && <p role="status">Loading check-in details…</p>}

      {view && (
        <section className="space-y-4 rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
          {view.contactRevoked ? (
            <p className="text-gray-800">Access for {view.contactLabel} has been revoked or blocked.</p>
          ) : view.cancelled ? (
            <p className="font-medium text-amber-900">
              {view.senderName} cancelled this check-in request. No response is needed.
            </p>
          ) : (
            <>
              <p className="text-gray-800">
                <strong>{view.senderName}</strong> sent a safety check-in request to you ({view.contactLabel}).
              </p>
              {view.alreadyAcknowledged ? (
                <p className="font-medium text-green-800">
                  Acknowledged at {new Date(view.acknowledgedAt).toLocaleString()}.
                </p>
              ) : (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleAcknowledge}
                  className="min-h-12 rounded-lg bg-green-700 px-6 font-bold text-white hover:bg-green-800 disabled:opacity-50"
                >
                  {submitting ? 'Confirming…' : 'Confirm I saw this check-in'}
                </button>
              )}
            </>
          )}

          {share && (
            <div className="space-y-2 rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm">
              <h2 className="font-semibold text-blue-950">Expiring location share</h2>
              <p className="text-xs text-blue-900">
                Expires at {new Date(share.expiresAt).toLocaleTimeString()}
              </p>
              {share.position ? (
                <dl className="space-y-1">
                  <div>
                    <dt className="text-xs text-blue-800">Coordinates</dt>
                    <dd className="font-mono text-sm text-blue-950">
                      {share.position.lat.toFixed(5)}, {share.position.lon.toFixed(5)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-blue-800">Accuracy</dt>
                    <dd className="text-sm text-blue-950">About {Math.round(share.position.accuracy)} m</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-blue-800">Captured at</dt>
                    <dd className="text-sm text-blue-950">{new Date(share.position.capturedAt).toLocaleTimeString()}</dd>
                  </div>
                </dl>
              ) : (
                <p className="text-xs text-blue-900">No location fix has been uploaded yet.</p>
              )}
            </div>
          )}

          {shareStatus && <p className="text-sm text-gray-700">{shareStatus}</p>}

          {!view.contactRevoked && (
            <div className="border-t border-gray-200 pt-3">
              <button
                type="button"
                disabled={submitting}
                onClick={handleOptOut}
                className="min-h-10 rounded border border-red-700 px-4 text-sm font-medium text-red-800 hover:bg-red-50 disabled:opacity-50"
              >
                Opt out and block future alerts
              </button>
            </div>
          )}
        </section>
      )}

      {(statusMessage || errorMessage) && (
        <div
          role="status"
          aria-live="polite"
          className={`rounded-lg border px-4 py-3 text-sm ${
            errorMessage ? 'border-red-300 bg-red-50 text-red-900' : 'border-green-300 bg-green-50 text-green-900'
          }`}
        >
          {errorMessage || statusMessage}
        </div>
      )}
    </main>
  );
}

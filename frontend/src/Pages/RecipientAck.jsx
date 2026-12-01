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
    <div className="page page-stack page-narrow">

      <h1 className="text-3xl font-bold text-ink">Safety check-in response</h1>

      {loading && <p className="loading-state" role="status">Loading check-in details…</p>}

      {view && (
        <section className="space-y-4 panel">
          {view.contactRevoked ? (
            <p className="text-ink">Access for {view.contactLabel} has been revoked or blocked.</p>
          ) : view.cancelled ? (
            <p className="font-medium text-warm-ink">
              {view.senderName} cancelled this check-in request. No response is needed.
            </p>
          ) : (
            <>
              <p className="text-ink">
                <strong>{view.senderName}</strong> sent a safety check-in request to you ({view.contactLabel}).
              </p>
              {view.alreadyAcknowledged ? (
                <p className="status-badge" data-state="Acknowledged">
                  Acknowledged at {new Date(view.acknowledgedAt).toLocaleString()}.
                </p>
              ) : (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleAcknowledge}
                  className="action action-primary"
                >
                  {submitting ? 'Confirming…' : 'Confirm I saw this check-in'}
                </button>
              )}
            </>
          )}

          {share && (
            <div className="space-y-2 rounded-lg border border-line bg-info p-4 text-sm">
              <h2 className="font-semibold text-info-ink">Expiring location share</h2>
              <p className="text-xs text-info-ink">
                Expires at {new Date(share.expiresAt).toLocaleTimeString()}
              </p>
              {share.position ? (
                <dl className="space-y-1">
                  <div>
                    <dt className="text-xs text-info-ink">Coordinates</dt>
                    <dd className="font-mono text-sm text-info-ink">
                      {share.position.lat.toFixed(5)}, {share.position.lon.toFixed(5)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-info-ink">Accuracy</dt>
                    <dd className="text-sm text-info-ink">About {Math.round(share.position.accuracy)} m</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-info-ink">Captured at</dt>
                    <dd className="text-sm text-info-ink">{new Date(share.position.capturedAt).toLocaleTimeString()}</dd>
                  </div>
                </dl>
              ) : (
                <p className="text-xs text-info-ink">No location fix has been uploaded yet.</p>
              )}
            </div>
          )}

          {shareStatus && <p className="text-sm text-muted">{shareStatus}</p>}

          {!view.contactRevoked && (
            <div className="border-t border-line pt-3">
              <button
                type="button"
                disabled={submitting}
                onClick={handleOptOut}
                className="action action-secondary"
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
            errorMessage ? 'border-line bg-alert-surface text-alert-ink' : 'border-line bg-positive text-positive-ink'
          }`}
        >
          {errorMessage || statusMessage}
        </div>
      )}
    </div>
  );
}

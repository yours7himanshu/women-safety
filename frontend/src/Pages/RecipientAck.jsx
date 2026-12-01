import { useEffect, useState } from 'react';
import { FiPhone, FiShield } from 'react-icons/fi';
import { useParams } from 'react-router-dom';
import { confirmRecipientAck, inspectRecipientAck, optOutByToken, readShare } from '../api';
import PositionMap from '../Components/PositionMap';
import { useAdaptiveUi } from '../context/useAdaptiveUi';

export default function RecipientAck() {
  const { token } = useParams();
  return <RecipientView key={token} />;
}

function RecipientView() {
  const { offline } = useAdaptiveUi();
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
      .then((data) => { if (mounted) setView(data); })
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

  const activeShare = view?.contactRevoked || view?.cancelled ? null : view?.activeShareId;
  useEffect(() => {
    setShare(null);
    setShareStatus('');
    if (!activeShare || offline) return undefined;
    const controller = new AbortController();
    let timer;
    let expiry;
    async function refresh() {
      try {
        const data = await readShare(activeShare, token, controller.signal);
        if (controller.signal.aborted) return;
        clearTimeout(expiry);
        const remaining = Date.parse(data.expiresAt) - Date.now();
        if (!(remaining > 0)) { setShare(null); setShareStatus('Location sharing has ended.'); return; }
        setShare(data);
        setShareStatus('');
        expiry = setTimeout(() => { setShare(null); setShareStatus('Location sharing has ended.'); }, remaining);
      } catch (err) {
        if (controller.signal.aborted) return;
        setShare(null);
        if ([401, 403, 404, 410].includes(err.status)) { setShareStatus('Location sharing has ended.'); return; }
        setShareStatus('Could not refresh the location. Retrying…');
      }
      timer = setTimeout(refresh, 5000);
    }
    refresh();
    return () => { controller.abort(); clearTimeout(timer); clearTimeout(expiry); };
  }, [activeShare, token, offline]);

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

  const hasMapReading = Boolean(activeShare && share?.position);

  return (
    <div className={`page page-stack${hasMapReading ? '' : ' page-narrow'}`}>
      <div className="page-intro">
        <span className="section-label"><FiShield aria-hidden="true" /> Check-in response</span>
        <h1>Safety check-in response</h1>
        <p>Confirm when you have seen this check-in. Previewing the link alone does not record an acknowledgement.</p>
      </div>

      {offline && <p className="inline-note" role="status">You’re offline. Connect to confirm this check-in or view live updates.</p>}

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
                  disabled={offline || submitting}
                  onClick={handleAcknowledge}
                  className="action action-primary"
                >
                  {submitting ? 'Confirming…' : 'Confirm I saw this check-in'}
                </button>
              )}
            </>
          )}

          {activeShare && share && (
            <div className="recipient-preview space-y-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-lg font-semibold text-ink">Expiring location share</h2>
                <p className="text-xs font-medium text-muted">
                  Expires at {new Date(share.expiresAt).toLocaleTimeString()}
                </p>
              </div>
              {share.position ? (
                <div className="location-results">
                  <PositionMap lat={share.position.lat} lng={share.position.lon} accuracy={share.position.accuracy} label="Shared location" />
                  <section className="panel">
                    <h3 className="font-semibold text-ink">Latest reading</h3>
                    <dl className="reading-list">
                      <div>
                        <dt>Coordinates</dt>
                        <dd>{share.position.lat.toFixed(5)}, {share.position.lon.toFixed(5)}</dd>
                      </div>
                      <div>
                        <dt>Accuracy</dt>
                        <dd>About {Math.round(share.position.accuracy)} m</dd>
                      </div>
                      <div>
                        <dt>Captured at</dt>
                        <dd>{new Date(share.position.capturedAt).toLocaleTimeString()}</dd>
                      </div>
                    </dl>
                  </section>
                </div>
              ) : (
                <p className="text-sm text-muted">No location fix has been uploaded yet.</p>
              )}
            </div>
          )}

          {shareStatus && <p className="text-sm text-muted" role="status">{shareStatus}</p>}

          {!view.contactRevoked && (
            <div className="border-t border-line pt-3 hero-actions">
              <button
                type="button"
                disabled={offline || submitting}
                onClick={handleOptOut}
                className="action action-secondary"
              >
                Opt out and block future alerts
              </button>
              <a className="action call-action" href="tel:112"><FiPhone aria-hidden="true" /> Call 112</a>
            </div>
          )}
        </section>
      )}

      {(statusMessage || errorMessage) && (
        <p role="status" aria-live="polite" className={errorMessage ? 'inline-error' : 'inline-note'}>
          {errorMessage || statusMessage}
        </p>
      )}
    </div>
  );
}

import { useEffect, useState } from 'react';
import { FiPhone, FiUserCheck } from 'react-icons/fi';
import { Link, useParams } from 'react-router-dom';
import { acceptInvitation, blockInvitation, inspectInvitation } from '../api';
import { useAdaptiveUi } from '../context/useAdaptiveUi';

export default function InviteResponse() {
  const { offline } = useAdaptiveUi();
  const { token: paramToken } = useParams();
  const [token, setToken] = useState(paramToken || '');
  const [details, setDetails] = useState(null);
  const [loading, setLoading] = useState(Boolean(paramToken));
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!paramToken) return undefined;
    setToken(paramToken);
    const controller = new AbortController();
    setLoading(true);
    setError('');
    inspectInvitation(paramToken, controller.signal)
      .then((data) => { if (!controller.signal.aborted) setDetails(data); })
      .catch(() => { if (!controller.signal.aborted) setError('Could not check invitation status.'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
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
    <div className="page page-stack page-narrow">
      <div className="page-intro">
        <span className="section-label"><FiUserCheck aria-hidden="true" /> Trusted circle</span>
        <h1>Trusted contact invitation</h1>
        <p>
          Nothing is confirmed automatically when opening this link. Choose explicitly whether to verify or block future invitations.
        </p>
      </div>

      {offline && <p className="inline-note" role="status">You’re offline. Accepting or blocking an invitation requires an internet connection.</p>}

      {loading && <p className="loading-state" role="status">Checking invitation…</p>}

      <section className="panel space-y-4" aria-label="Invitation confirmation">
        {!paramToken && (
          <div className="field">
            <label htmlFor="invite-token">Invitation token</label>
            <input
              id="invite-token"
              aria-describedby="invite-token-help invite-feedback"
              type="text"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="Paste invitation token"
            />
            <p id="invite-token-help" className="field-help">Use the single-use token from your invitation.</p>
          </div>
        )}

        {details && !details.valid && (
          <div role="status" className="inline-error">
            {details.expired
              ? 'This invitation has expired (24-hour limit).'
              : details.used
                ? 'This single-use invitation has already been used or revoked.'
                : 'This invitation link is invalid.'}
          </div>
        )}

        {details?.valid && (
          <div className="recipient-preview space-y-1">
            <p className="font-semibold text-ink">Contact label: {details.contactLabel}</p>
            <p className="text-sm text-muted">
              Channel: {details.channel?.toUpperCase()} · Expires at {new Date(details.expiresAt).toLocaleString()}
            </p>
          </div>
        )}

        {(!details || details.valid) && !result && (
          <div className="hero-actions">
            <button
              type="button"
              disabled={offline || loading || submitting || !token.trim()}
              onClick={handleAccept}
              className="action action-primary"
            >
              Accept and verify contact
            </button>
            <button
              type="button"
              disabled={offline || loading || submitting || !token.trim()}
              onClick={handleBlock}
              className="action action-secondary"
            >
              Decline and block future invitations
            </button>
          </div>
        )}

        <p id="invite-feedback" role="status" className={error ? 'inline-error' : result ? 'inline-note' : 'sr-only'}>
          {error || result}
        </p>
      </section>

      <div className="hero-actions">
        <Link className="action action-secondary" to="/familyDetails">Manage trusted contacts</Link>
        <a className="action call-action" href="tel:112"><FiPhone aria-hidden="true" /> Call 112</a>
      </div>
    </div>
  );
}

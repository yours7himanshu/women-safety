import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  blockContact,
  createContact,
  getSession,
  listContacts,
  revokeContact,
} from '../api';

const STATUS_BADGES = {
  verified: { text: 'Verified — eligible for alerts', classes: 'bg-positive text-positive-ink border-line' },
  pending: { text: 'Pending — awaiting 24h invitation acceptance', classes: 'bg-warm text-warm-ink border-line' },
  blocked: { text: 'Blocked — opted out; future alerts & invites blocked', classes: 'bg-alert-surface text-alert-ink border-line' },
};

export default function FamilyContactForm() {
  const [sessionState, setSessionState] = useState('loading');
  const [contacts, setContacts] = useState([]);
  const [label, setLabel] = useState('');
  const [channel, setChannel] = useState('sms');
  const [address, setAddress] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  const refreshContacts = useCallback(async (signal) => {
    const data = await listContacts(signal);
    setContacts(data?.contacts || []);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let mounted = true;

    getSession()
      .then(async (user) => {
        if (!mounted) return;
        if (!user) {
          setSessionState('signed_out');
          return;
        }
        setSessionState('signed_in');
        await refreshContacts(controller.signal);
      })
      .catch(() => {
        if (mounted) {
          setSessionState((current) => current === 'loading' ? 'unavailable' : current);
          setErrorMessage('Could not load trusted contacts. Reload to try again.');
        }
      });

    return () => {
      mounted = false;
      controller.abort();
    };
  }, [refreshContacts]);

  async function handleSubmit(event) {
    event.preventDefault();
    setSubmitting(true);
    setStatusMessage('');
    setErrorMessage('');
    try {
      const created = await createContact({ label, channel, address });
      setLabel('');
      setAddress('');
      await refreshContacts();
      setStatusMessage(
        `Invitation sent to ${created.contact.label} (${created.contact.maskedAddress}). They must accept within 24 hours before alerts can reach them.`,
      );
    } catch (error) {
      setErrorMessage(error.serverMessage || 'Could not save contact invitation.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRevoke(contact) {
    setBusyId(contact.id);
    setStatusMessage('');
    setErrorMessage('');
    try {
      await revokeContact(contact.id);
      await refreshContacts();
      setStatusMessage(`${contact.label} was revoked and removed from eligible alert recipients.`);
    } catch (error) {
      setErrorMessage(error.serverMessage || 'Could not revoke contact.');
    } finally {
      setBusyId('');
    }
  }

  async function handleBlock(contact) {
    setBusyId(contact.id);
    setStatusMessage('');
    setErrorMessage('');
    try {
      await blockContact(contact.id);
      await refreshContacts();
      setStatusMessage(`${contact.label} is blocked from receiving alerts or new invitations.`);
    } catch (error) {
      setErrorMessage(error.serverMessage || 'Could not block contact.');
    } finally {
      setBusyId('');
    }
  }

  const verifiedContacts = contacts.filter((c) => c.status === 'verified');

  return (
    <div className="page page-stack">

      <div className="page-intro">
        <h1 className="text-3xl font-bold text-ink">Trusted contacts</h1>
        <p className="text-muted">
          Add trusted people with neutral labels. Single-use invitations expire after 24 hours, and only verified contacts can receive check-in alerts.
        </p>
      </div>

      {sessionState === 'loading' && <p className="loading-state" role="status">Checking account session…</p>}

      {sessionState === 'signed_out' && (
        <section className="space-y-3 panel">
          <p className="text-ink">Sign in to invite, verify, block, or revoke your trusted contacts.</p>
          <div className="flex flex-wrap gap-3">
            <Link className="action action-primary" to="/login">
              Sign in
            </Link>
            <a className="action action-secondary" href="tel:112">
              Call 112 in an emergency
            </a>
          </div>
        </section>
      )}

      <p id="contacts-status" role="status" className={errorMessage ? "inline-error" : statusMessage ? "inline-note" : "sr-only"}>{errorMessage || statusMessage}</p>

      {sessionState === 'signed_in' && (
        <div className="split-layout">
          <form method="post" onSubmit={handleSubmit} className="space-y-4 panel">
            <h2 className="text-xl font-semibold text-ink">Invite a trusted contact</h2>

            <div>
              <label htmlFor="contact-label" className="mb-1 block text-sm font-medium text-ink">
                Neutral label
              </label>
              <input
                id="contact-label"
                aria-describedby="contact-label-help contacts-status"
                type="text"
                required
                maxLength={80}
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="e.g. Roommate, Sister, Family contact"
                className="w-full rounded-lg border border-line px-3 py-2 text-ink"
              />
              <p id="contact-label-help" className="field-help">Use a label that is meaningful to you without including private details.</p>
            </div>

            <div>
              <label htmlFor="contact-channel" className="mb-1 block text-sm font-medium text-ink">
                Channel
              </label>
              <select
                id="contact-channel"
                aria-describedby="contact-channel-help contacts-status"
                value={channel}
                onChange={(e) => setChannel(e.target.value)}
                className="w-full rounded-lg border border-line px-3 py-2 text-ink"
              >
                <option value="sms">Simulated India SMS</option>
                <option value="email">Email (Sandbox SMTP)</option>
              </select>
              <p id="contact-channel-help" className="field-help">Choose simulated SMS or sandbox email.</p>
            </div>

            <div>
              <label htmlFor="contact-address" className="mb-1 block text-sm font-medium text-ink">
                {channel === 'sms' ? 'Mobile number' : 'Email address'}
              </label>
              <input
                id="contact-address"
                aria-describedby="contact-address-help contacts-status"
                type={channel === 'sms' ? 'tel' : 'email'}
                required
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder={channel === 'sms' ? '+919876543210' : 'Enter contact email address'}
                className="w-full rounded-lg border border-line px-3 py-2 text-ink"
              />
              <p id="contact-address-help" className="field-help">Enter the recipient’s number or email for the selected channel.</p>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="action action-primary"
            >
              {submitting ? 'Sending invitation…' : 'Send 24h invitation'}
            </button>
          </form>


          <section className="space-y-3 panel">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xl font-semibold text-ink">Your contacts</h2>
              <Link className="text-sm font-medium text-brand underline" to="/invite">
                Have an invite token? Respond here
              </Link>
            </div>

            {contacts.length === 0 ? (
              <p className="empty-state">No trusted contacts added yet.</p>
            ) : (
              <ul className="space-y-3">
                {contacts.map((contact) => {
                  const badge = STATUS_BADGES[contact.status] || STATUS_BADGES.pending;
                  const isBusy = busyId === contact.id;
                  return (
                    <li key={contact.id} className="rounded-lg border border-line p-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1">
                          <p className="font-semibold text-ink">{contact.label}</p>
                          <p className="text-sm text-muted">
                            {contact.channel.toUpperCase()} · {contact.maskedAddress}
                          </p>
                          <span className={`inline-block rounded border px-2 py-0.5 text-xs font-medium ${badge.classes}`}>
                            {badge.text}
                          </span>
                        </div>

                        <div className="flex flex-wrap gap-2">
                          {contact.status !== 'blocked' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleBlock(contact)}
                              className="min-h-11 rounded border border-amber-700 px-3 text-sm font-medium text-warm-ink hover:bg-warm disabled:opacity-50"
                            >
                              Block
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleRevoke(contact)}
                            className="action action-secondary"
                          >
                            Revoke
                          </button>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className="space-y-3 rounded-xl border border-line bg-info p-6">
            <h2 className="text-lg font-semibold text-info-ink">Exact recipients for your next alert</h2>
            {verifiedContacts.length === 0 ? (
              <p className="text-sm text-info-ink">
                No verified contacts yet. Pending and blocked contacts are never included when sending an alert.
              </p>
            ) : (
              <>
                <p className="text-sm text-info-ink">
                  Only the verified contacts below can receive a check-in alert. Pending and blocked contacts are excluded automatically:
                </p>
                <ul className="list-disc space-y-1 pl-5 text-sm font-medium text-info-ink">
                  {verifiedContacts.map((c) => (
                    <li key={c.id}>
                      {c.label} ({c.channel.toUpperCase()} · {c.maskedAddress})
                    </li>
                  ))}
                </ul>
              </>
            )}
            <Link
              to="/emergency"
              className="action action-primary"
            >
              Open safety alert screen
            </Link>
          </section>
        </div>
      )}
    </div>
  );
}

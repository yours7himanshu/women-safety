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
  verified: { text: 'Verified — eligible for alerts', classes: 'bg-green-100 text-green-900 border-green-300' },
  pending: { text: 'Pending — awaiting 24h invitation acceptance', classes: 'bg-amber-100 text-amber-900 border-amber-300' },
  blocked: { text: 'Blocked — opted out; future alerts & invites blocked', classes: 'bg-red-100 text-red-900 border-red-300' },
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
        if (mounted) setErrorMessage('Could not load trusted contacts. Reload to try again.');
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
    <main className="mx-auto max-w-2xl space-y-6 px-5 pb-12 pt-24">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3">
        <p className="text-sm font-semibold text-amber-950">Rehearsal / Demo Mode</p>
        <a
          className="inline-flex min-h-11 items-center rounded-lg bg-red-700 px-5 font-bold text-white"
          href="tel:112"
        >
          Call 112
        </a>
      </div>

      <header className="space-y-2">
        <h1 className="text-3xl font-bold text-gray-900">Trusted contacts</h1>
        <p className="text-gray-700">
          Add trusted people with neutral labels. Single-use invitations expire after 24 hours, and only verified contacts can receive check-in alerts.
        </p>
      </header>

      {sessionState === 'loading' && <p role="status">Checking account session…</p>}

      {sessionState === 'signed_out' && (
        <section className="space-y-3 rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
          <p className="text-gray-800">Sign in to invite, verify, block, or revoke your trusted contacts.</p>
          <div className="flex flex-wrap gap-3">
            <Link className="inline-flex min-h-11 items-center rounded-lg bg-pink-600 px-5 font-semibold text-white" to="/login">
              Sign in
            </Link>
            <a className="inline-flex min-h-11 items-center rounded-lg border border-red-700 px-5 font-semibold text-red-800" href="tel:112">
              Call 112 in an emergency
            </a>
          </div>
        </section>
      )}

      {sessionState === 'signed_in' && (
        <>
          <form onSubmit={handleSubmit} className="space-y-4 rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
            <h2 className="text-xl font-semibold text-gray-900">Invite a trusted contact</h2>

            <div>
              <label htmlFor="contact-label" className="mb-1 block text-sm font-medium text-gray-800">
                Neutral label
              </label>
              <input
                id="contact-label"
                type="text"
                required
                maxLength={80}
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="e.g. Roommate, Sister, Family contact"
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-gray-900"
              />
            </div>

            <div>
              <label htmlFor="contact-channel" className="mb-1 block text-sm font-medium text-gray-800">
                Channel
              </label>
              <select
                id="contact-channel"
                value={channel}
                onChange={(e) => setChannel(e.target.value)}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-gray-900"
              >
                <option value="sms">Simulated India SMS</option>
                <option value="email">Email (Sandbox SMTP)</option>
              </select>
            </div>

            <div>
              <label htmlFor="contact-address" className="mb-1 block text-sm font-medium text-gray-800">
                {channel === 'sms' ? 'Mobile number' : 'Email address'}
              </label>
              <input
                id="contact-address"
                type={channel === 'sms' ? 'tel' : 'email'}
                required
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder={channel === 'sms' ? '+919876543210' : 'Enter contact email address'}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-gray-900"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="min-h-11 rounded-lg bg-pink-600 px-5 py-2 font-semibold text-white hover:bg-pink-700 disabled:opacity-60"
            >
              {submitting ? 'Sending invitation…' : 'Send 24h invitation'}
            </button>
          </form>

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

          <section className="space-y-3 rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xl font-semibold text-gray-900">Your contacts</h2>
              <Link className="text-sm font-medium text-pink-700 underline" to="/invite">
                Have an invite token? Respond here
              </Link>
            </div>

            {contacts.length === 0 ? (
              <p className="text-sm text-gray-600">No trusted contacts added yet.</p>
            ) : (
              <ul className="space-y-3">
                {contacts.map((contact) => {
                  const badge = STATUS_BADGES[contact.status] || STATUS_BADGES.pending;
                  const isBusy = busyId === contact.id;
                  return (
                    <li key={contact.id} className="rounded-lg border border-gray-200 p-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1">
                          <p className="font-semibold text-gray-900">{contact.label}</p>
                          <p className="text-sm text-gray-600">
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
                              className="min-h-10 rounded border border-amber-700 px-3 text-sm font-medium text-amber-900 hover:bg-amber-50 disabled:opacity-50"
                            >
                              Block
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleRevoke(contact)}
                            className="min-h-10 rounded border border-red-700 px-3 text-sm font-medium text-red-800 hover:bg-red-50 disabled:opacity-50"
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

          <section className="space-y-3 rounded-xl border border-blue-200 bg-blue-50 p-6">
            <h2 className="text-lg font-semibold text-blue-950">Exact recipients for your next alert</h2>
            {verifiedContacts.length === 0 ? (
              <p className="text-sm text-blue-900">
                No verified contacts yet. Pending and blocked contacts are never included when sending an alert.
              </p>
            ) : (
              <>
                <p className="text-sm text-blue-900">
                  Only the verified contacts below can receive a check-in alert. Pending and blocked contacts are excluded automatically:
                </p>
                <ul className="list-disc space-y-1 pl-5 text-sm font-medium text-blue-950">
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
              className="inline-flex min-h-11 items-center rounded-lg bg-pink-700 px-5 font-semibold text-white"
            >
              Open safety alert screen
            </Link>
          </section>
        </>
      )}
    </main>
  );
}

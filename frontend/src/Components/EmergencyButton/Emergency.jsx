import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  cancelIncident,
  createIncident,
  createShareGrant,
  generateIdempotencyKey,
  getIncident,
  getSession,
  listContacts,
  listIncidents,
  listIncidentShares,
  revokeShare,
  updateSharePosition,
} from '../../api';
import { toPositionPayload, useSafeGeolocation } from '../../utils/geolocation';

const MAX_POLL_CYCLES = 60;
const POLL_INTERVAL_MS = 3000;
const TERMINAL_STATES = new Set(['Acknowledged', 'Failed', 'Cancelled']);

const STATE_STYLES = {
  Queued: 'bg-gray-100 text-gray-800 border-gray-300',
  Sent: 'bg-blue-100 text-blue-900 border-blue-300',
  Delivered: 'bg-indigo-100 text-indigo-900 border-indigo-300',
  Acknowledged: 'bg-green-100 text-green-900 border-green-300',
  Failed: 'bg-red-100 text-red-900 border-red-300',
  Cancelled: 'bg-amber-100 text-amber-900 border-amber-300',
};

function isIncidentSettled(incident) {
  if (!incident?.recipients?.length) return false;
  return incident.recipients.every((r) => {
    const alertDone = TERMINAL_STATES.has(r.state);
    const correctionDone = !r.correctionState || ['Sent', 'Delivered', 'Failed', 'Cancelled'].includes(r.correctionState);
    return alertDone && correctionDone;
  });
}

export default function Emergency() {
  const [sessionState, setSessionState] = useState('loading');
  const [contacts, setContacts] = useState([]);
  const [selectedIds, setSelectedIds] = useState([]);
  const [shareLocation, setShareLocation] = useState(false);
  const [activeIncident, setActiveIncident] = useState(null);
  const [activeShares, setActiveShares] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [pollingStopped, setPollingStopped] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [statusNote, setStatusNote] = useState('');

  const idempotencyKeyRef = useRef(generateIdempotencyKey());
  const pollCountRef = useRef(0);
  const pollTimerRef = useRef(null);
  const activeSharesRef = useRef([]);
  activeSharesRef.current = activeShares;

  const pushPositionToShares = useCallback(async (nextFix) => {
    const payload = toPositionPayload(nextFix);
    if (!payload || activeSharesRef.current.length === 0) return;
    await Promise.allSettled(
      activeSharesRef.current.map((share) => updateSharePosition(share.shareId, payload)),
    );
  }, []);

  const geo = useSafeGeolocation(pushPositionToShares);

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
        const [contactRes, incidentRes] = await Promise.all([
          listContacts(controller.signal),
          listIncidents(controller.signal),
        ]);
        if (!mounted) return;
        const loadedContacts = contactRes?.contacts || [];
        setContacts(loadedContacts);
        setSelectedIds(loadedContacts.filter((c) => c.status === 'verified').map((c) => c.id));
        const latestActive = (incidentRes?.incidents || []).find((item) => item.status === 'active');
        if (latestActive) {
          setActiveIncident(latestActive);
          const sharesRes = await listIncidentShares(latestActive.incidentId, controller.signal);
          if (mounted) setActiveShares(sharesRes?.shares || []);
        }
      })
      .catch(() => {
        if (mounted) setErrorMessage('Could not load contacts or safety status.');
      });

    return () => {
      mounted = false;
      controller.abort();
    };
  }, []);

  useEffect(() => {
    if (pollTimerRef.current) {
      clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    if (!activeIncident?.incidentId || isIncidentSettled(activeIncident)) {
      return undefined;
    }
    if (pollCountRef.current >= MAX_POLL_CYCLES) {
      setPollingStopped(true);
      return undefined;
    }

    const controller = new AbortController();
    let cancelled = false;
    pollTimerRef.current = setTimeout(async () => {
      pollCountRef.current += 1;
      try {
        const updated = await getIncident(activeIncident.incidentId, controller.signal);
        if (!cancelled && updated) {
          setActiveIncident(updated);
        }
      } catch {
        // Keep current view; bounded polling stops at MAX_POLL_CYCLES.
      }
    }, POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      controller.abort();
      if (pollTimerRef.current) {
        clearTimeout(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };
  }, [activeIncident]);

  function toggleRecipient(contactId) {
    setSelectedIds((prev) =>
      prev.includes(contactId) ? prev.filter((id) => id !== contactId) : [...prev, contactId],
    );
  }

  function handleToggleLocationShare(checked) {
    setShareLocation(checked);
    if (checked) {
      geo.captureOnce();
    } else {
      geo.stopAll();
    }
  }

  async function handleSendAlert() {
    if (selectedIds.length === 0) {
      setErrorMessage('Select at least one verified contact before sending an alert.');
      return;
    }
    setSubmitting(true);
    setErrorMessage('');
    setStatusNote('');
    setPollingStopped(false);
    pollCountRef.current = 0;

    try {
      const incident = await createIncident({
        contactIds: selectedIds,
        idempotencyKey: idempotencyKeyRef.current,
      });
      setActiveIncident(incident);
      idempotencyKeyRef.current = generateIdempotencyKey();

      if (shareLocation) {
        const position = toPositionPayload(geo.fix);
        const createdShares = await Promise.all(
          selectedIds.map((contactId) =>
            createShareGrant(incident.incidentId, {
              contactId,
              ttlMinutes: 15,
              precision: 'exact',
              ...(position ? { position } : {}),
            }),
          ),
        );
        setActiveShares(createdShares);
        if (!geo.gpsDenied) {
          geo.startWatching();
        }
        setStatusNote(
          position
            ? 'Alert queued with an optional 15-minute expiring location share.'
            : 'Alert queued without a GPS fix. You can add a fix or stop sharing anytime.',
        );
      } else {
        setStatusNote('Alert queued for delivery to your selected verified contacts.');
      }
    } catch (error) {
      setErrorMessage(error.serverMessage || 'Could not queue the alert. Call 112 if this is an emergency.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCancelIncident() {
    if (!activeIncident?.incidentId) return;
    setCancelling(true);
    setErrorMessage('');
    try {
      geo.stopAll();
      const updated = await cancelIncident(activeIncident.incidentId);
      setActiveIncident(updated);
      setActiveShares([]);
      pollCountRef.current = 0;
      setPollingStopped(false);
      setStatusNote('Alert cancelled. Unsent messages were halted and corrections were queued for notified contacts.');
    } catch (error) {
      setErrorMessage(error.serverMessage || 'Could not cancel alert.');
    } finally {
      setCancelling(false);
    }
  }

  async function handleStopShares() {
    geo.stopAll();
    setShareLocation(false);
    const currentShares = [...activeShares];
    setActiveShares([]);
    await Promise.allSettled(currentShares.map((s) => revokeShare(s.shareId)));
    setStatusNote('Location sharing stopped immediately for all recipients.');
  }

  async function handleManualRefresh() {
    if (!activeIncident?.incidentId) return;
    setErrorMessage('');
    try {
      const updated = await getIncident(activeIncident.incidentId);
      setActiveIncident(updated);
    } catch {
      setErrorMessage('Could not refresh delivery status.');
    }
  }

  const verifiedContacts = contacts.filter((c) => c.status === 'verified');
  const excludedCount = contacts.length - verifiedContacts.length;

  return (
    <main className="mx-auto max-w-2xl space-y-6 px-5 pb-12 pt-24">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3">
        <div>
          <p className="text-sm font-bold text-amber-950">Rehearsal / Demo Mode</p>
          <p className="text-xs text-amber-900">
            Notifies only your verified contacts. Does not contact police or public emergency services.
          </p>
        </div>
        <a
          className="inline-flex min-h-12 items-center rounded-lg bg-red-700 px-6 font-bold text-white"
          href="tel:112"
        >
          Call 112
        </a>
      </div>

      <header className="space-y-2">
        <h1 className="text-3xl font-bold text-gray-900">Safety check-in alert</h1>
        <p className="text-gray-700">
          For immediate public emergency assistance in India, call <strong>112</strong> directly using your phone dialler above.
        </p>
      </header>

      {sessionState === 'loading' && <p role="status">Loading your session and contacts…</p>}

      {sessionState === 'signed_out' && (
        <section className="space-y-3 rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-semibold text-gray-900">Sign in to alert verified contacts</h2>
          <p className="text-sm text-gray-700">
            You can always dial 112 without signing in. Sign in to send and track personal check-in alerts with your verified contacts.
          </p>
          <Link
            className="inline-flex min-h-11 items-center rounded-lg bg-pink-600 px-5 font-semibold text-white"
            to="/login"
          >
            Sign in
          </Link>
        </section>
      )}

      {sessionState === 'signed_in' && (
        <>
          <section className="space-y-4 rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xl font-semibold text-gray-900">1. Verified recipients</h2>
              <div className="flex flex-wrap gap-3 text-sm font-medium">
                <Link className="text-pink-700 underline" to="/journeys">
                  Timed journey check-in
                </Link>
                <Link className="text-pink-700 underline" to="/familyDetails">
                  Manage trusted contacts
                </Link>
              </div>
            </div>

            {verifiedContacts.length === 0 ? (
              <p className="text-sm text-gray-700">
                You have no verified contacts yet. Add a trusted contact and have them accept their 24-hour invitation first.
              </p>
            ) : (
              <fieldset className="space-y-2">
                <legend className="text-sm text-gray-700">
                  Exact people who will be notified (pending and blocked contacts are excluded):
                </legend>
                {verifiedContacts.map((contact) => {
                  const checkboxId = `recipient-${contact.id}`;
                  return (
                    <label
                      key={contact.id}
                      htmlFor={checkboxId}
                      className="flex items-center gap-3 rounded-lg border border-gray-200 p-3 cursor-pointer"
                    >
                      <input
                        id={checkboxId}
                        type="checkbox"
                        checked={selectedIds.includes(contact.id)}
                        onChange={() => toggleRecipient(contact.id)}
                        className="h-4 w-4"
                      />
                      <span className="text-sm font-medium text-gray-900">
                        {contact.label} ({contact.channel.toUpperCase()} · {contact.maskedAddress})
                      </span>
                    </label>
                  );
                })}
              </fieldset>
            )}

            {excludedCount > 0 && (
              <p className="text-xs text-gray-600">
                {excludedCount} pending or blocked contact{excludedCount === 1 ? '' : 's'} excluded automatically.
              </p>
            )}

            <div className="space-y-3 border-t border-gray-200 pt-4">
              <h2 className="text-xl font-semibold text-gray-900">2. Optional 15-minute location share</h2>
              <label htmlFor="toggle-location-share" className="flex items-center gap-3 cursor-pointer">
                <input
                  id="toggle-location-share"
                  type="checkbox"
                  checked={shareLocation}
                  onChange={(e) => handleToggleLocationShare(e.target.checked)}
                  className="h-4 w-4"
                />
                <span className="text-sm font-medium text-gray-900">
                  Include optional latest-only location link (expires in 15 minutes; never included in notification previews)
                </span>
              </label>

              {shareLocation && (
                <div className="space-y-2 rounded-lg bg-gray-50 p-4 text-sm">
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={geo.captureOnce}
                      disabled={geo.pending}
                      className="min-h-10 rounded bg-blue-700 px-4 font-medium text-white disabled:opacity-50"
                    >
                      Refresh GPS fix
                    </button>
                    {geo.watching && (
                      <button
                        type="button"
                        onClick={geo.stopAll}
                        className="min-h-10 rounded border border-gray-400 px-4 font-medium text-gray-800"
                      >
                        Pause GPS watch
                      </button>
                    )}
                  </div>
                  {geo.status && <p role="status" className="text-gray-800">{geo.status}</p>}
                  {geo.summary && (
                    <dl className="grid grid-cols-1 gap-1 sm:grid-cols-3">
                      <div>
                        <dt className="text-xs text-gray-600">Coordinates</dt>
                        <dd className="font-mono text-xs text-gray-900">{geo.summary.coordsText}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-gray-600">Accuracy</dt>
                        <dd className="text-xs text-gray-900">{geo.summary.accuracyText}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-gray-600">Captured at</dt>
                        <dd className="text-xs text-gray-900">{geo.summary.capturedAtText}</dd>
                      </div>
                    </dl>
                  )}
                  {geo.gpsDenied && (
                    <p className="text-xs font-medium text-amber-900">
                      GPS permission is denied. You can still send your alert without location or call 112.
                    </p>
                  )}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                disabled={submitting || selectedIds.length === 0}
                onClick={handleSendAlert}
                className="min-h-12 rounded-lg bg-pink-700 px-6 font-bold text-white hover:bg-pink-800 disabled:opacity-50"
              >
                {submitting ? 'Queuing alert…' : 'Send check-in alert'}
              </button>
              <a
                href="tel:112"
                className="inline-flex min-h-12 items-center rounded-lg border-2 border-red-700 px-5 font-bold text-red-800"
              >
                Call 112 instead
              </a>
            </div>
          </section>

          {(statusNote || errorMessage) && (
            <div
              role="status"
              aria-live="polite"
              className={`rounded-lg border px-4 py-3 text-sm ${
                errorMessage ? 'border-red-300 bg-red-50 text-red-900' : 'border-blue-300 bg-blue-50 text-blue-950'
              }`}
            >
              {errorMessage || statusNote}
            </div>
          )}

          {activeIncident && (
            <section className="space-y-4 rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-xl font-semibold text-gray-900">Active check-in status</h2>
                  <p className="text-xs text-gray-600">
                    Incident ID: <span className="font-mono">{activeIncident.incidentId}</span> · Mode: Rehearsal
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleManualRefresh}
                    className="min-h-10 rounded border border-gray-300 px-3 text-sm font-medium text-gray-800"
                  >
                    Refresh status
                  </button>
                  {activeIncident.status === 'active' && (
                    <button
                      type="button"
                      disabled={cancelling}
                      onClick={handleCancelIncident}
                      className="min-h-10 rounded bg-amber-700 px-4 text-sm font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
                    >
                      {cancelling ? 'Cancelling…' : 'Cancel alert'}
                    </button>
                  )}
                </div>
              </div>

              {activeShares.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm">
                  <span>
                    Location share active (expires {new Date(activeShares[0].expiresAt).toLocaleTimeString()}).
                  </span>
                  <button
                    type="button"
                    onClick={handleStopShares}
                    className="min-h-9 rounded border border-red-700 bg-white px-3 text-xs font-semibold text-red-800"
                  >
                    Stop location sharing
                  </button>
                </div>
              )}

              {pollingStopped && (
                <p className="text-xs text-gray-600">
                  Automatic polling paused after reaching the safety limit. Use Refresh status for latest updates.
                </p>
              )}

              <ul aria-live="polite" aria-atomic="false" className="space-y-2">
                {activeIncident.recipients.map((recipient) => {
                  const badgeStyle = STATE_STYLES[recipient.state] || STATE_STYLES.Queued;
                  return (
                    <li key={recipient.deliveryId} className="rounded-lg border border-gray-200 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="font-medium text-gray-900">
                            {recipient.contactLabel} ({recipient.channel.toUpperCase()})
                          </p>
                          {recipient.reasonCode && (
                            <p className="text-xs text-gray-600">Code: {recipient.reasonCode}</p>
                          )}
                          {recipient.correctionState && (
                            <p className="text-xs text-amber-900">
                              Cancellation correction: {recipient.correctionState}
                            </p>
                          )}
                        </div>
                        <span className={`rounded border px-2.5 py-1 text-xs font-semibold ${badgeStyle}`}>
                          {recipient.state}
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </>
      )}
    </main>
  );
}

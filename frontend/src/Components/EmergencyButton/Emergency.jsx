import PositionMap from '../PositionMap';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FiShield } from 'react-icons/fi';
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
import { useAdaptiveUi } from '../../context/useAdaptiveUi';
import { toPositionPayload, useSafeGeolocation } from '../../utils/geolocation';

const MAX_POLL_CYCLES = 60;
const POLL_INTERVAL_MS = 3000;
const TERMINAL_STATES = new Set(['Acknowledged', 'Failed', 'Cancelled']);

function isIncidentSettled(incident) {
  if (!incident?.recipients?.length) return false;
  return incident.recipients.every((r) => {
    const alertDone = TERMINAL_STATES.has(r.state);
    const correctionDone = !r.correctionState || ['Sent', 'Delivered', 'Failed', 'Cancelled'].includes(r.correctionState);
    return alertDone && correctionDone;
  });
}

export default function Emergency() {
  const { offline, setIncidentFocus } = useAdaptiveUi();
  const [sessionState, setSessionState] = useState('loading');
  const [contacts, setContacts] = useState([]);
  const [selectedIds, setSelectedIds] = useState([]);
  const [shareLocation, setShareLocation] = useState(false);
  const [activeIncident, setActiveIncident] = useState(null);
  const [activeShares, setActiveShares] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [sharingBusy, setSharingBusy] = useState(false);
  const [sharesReady, setSharesReady] = useState(false);
  const [composeAnother, setComposeAnother] = useState(false);
  const [pollingStopped, setPollingStopped] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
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
  const focusMode = activeIncident?.status === 'active';
  const focusHeading = useRef(null);
  const composeHeading = useRef(null);

  useEffect(() => {
    setIncidentFocus(focusMode);
    if (focusMode) focusHeading.current?.focus();
    return () => setIncidentFocus(false);
  }, [focusMode, setIncidentFocus]);

  useEffect(() => {
    if (composeAnother) composeHeading.current?.focus();
  }, [composeAnother]);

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
          if (mounted) {
            setActiveShares(sharesRes?.shares || []);
            setSharesReady(true);
          }
        }
      })
      .catch(() => {
        if (mounted) {
          setSessionState((state) => state === 'loading' ? 'unavailable' : state);
          setErrorMessage('Could not load contacts or safety status.');
        }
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
    if (offline || !activeIncident?.incidentId || isIncidentSettled(activeIncident)) {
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
  }, [activeIncident, offline]);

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
      setComposeAnother(false);
      focusHeading.current?.focus();
      idempotencyKeyRef.current = generateIdempotencyKey();

      setSharesReady(true);
      setStatusNote('Alert queued for delivery to your selected verified contacts.');
      if (shareLocation) await startShares(incident, selectedIds);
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

  async function startShares(incident, contactIds) {
    setSharingBusy(true);
    try {
      const position = toPositionPayload(geo.fix);
      const results = await Promise.allSettled([...new Set(contactIds)].map((contactId) =>
        createShareGrant(incident.incidentId, { contactId, ttlMinutes: 15, precision: 'exact', ...(position ? { position } : {}) }),
      ));
      let shares = results.flatMap((result) => result.status === 'fulfilled' ? [result.value] : []);
      const needsReconciliation = shares.length < results.length;
      if (needsReconciliation) {
        try {
          const result = await listIncidentShares(incident.incidentId);
          shares = result.shares || [];
        } catch {
          setSharesReady(false);
        }
      }
      activeSharesRef.current = shares;
      setActiveShares(shares);
      if (shares.length && !geo.gpsDenied) geo.startWatching();
      if (needsReconciliation) {
        setErrorMessage('Some location requests were interrupted. Refresh status to verify which links are active.');
      } else {
        setStatusNote(position ? 'Location sharing enabled for these recipients.' :
          'Location sharing enabled. A location reading has not been uploaded yet.');
      }
    } finally {
      setSharingBusy(false);
    }
  }

  async function handleStopShares() {
    setSharingBusy(true);
    setErrorMessage('');
    setStatusNote('');
    geo.stopAll();
    try {
      const currentShares = activeSharesRef.current;
      const results = await Promise.allSettled(currentShares.map((share) => revokeShare(share.shareId)));
      const unconfirmed = currentShares.filter((_, index) => results[index].status === 'rejected');
      activeSharesRef.current = unconfirmed;
      setActiveShares(unconfirmed);
      if (unconfirmed.length) {
        setErrorMessage('Location updates paused on this device. Some link revocations could not be confirmed. Try again while online.');
      } else {
        setStatusNote('Location sharing stopped for all recipients.');
      }
    } finally {
      setSharingBusy(false);
    }
  }

  function changeActiveSharing(checked) {
    if (!checked) return handleStopShares();
    setErrorMessage('');
    setStatusNote('');
    return startShares(activeIncident, activeIncident.recipients.map((recipient) => recipient.contactId));
  }

  async function handleManualRefresh() {
    if (!activeIncident?.incidentId) return;
    setRefreshing(true);
    setErrorMessage('');
    try {
      const updated = await getIncident(activeIncident.incidentId);
      setActiveIncident(updated);
      if (updated.status === 'active') {
        const { shares } = await listIncidentShares(updated.incidentId);
        setActiveShares(shares || []);
        setSharesReady(true);
      }
    } catch {
      setErrorMessage('Could not refresh delivery status or location links.');
    } finally {
      setRefreshing(false);
    }
  }

  const verifiedContacts = contacts.filter((c) => c.status === 'verified');
  const excludedCount = contacts.length - verifiedContacts.length;

  return (
    <div className="page page-stack">
      <div className="page-intro sos-intro">
        <span className="section-label"><FiShield aria-hidden="true" /> {focusMode ? 'Active alert' : 'Rehearsal SOS'}</span>
        <h1 ref={focusHeading} tabIndex={-1}>{focusMode ? 'Active Check-In Focus' : 'SOS check-in'}</h1>
        <p>Rehearsal alerts go to verified contacts you choose. For immediate emergency help in India, dial 112.</p>
        <div className="flex flex-wrap gap-2">
          <a className="action action-urgent" href="tel:112">Call 112</a>
          {focusMode && <button type="button" className="action action-warn" aria-describedby="cancel-help"
            disabled={offline || cancelling || submitting || sharingBusy || refreshing} onClick={handleCancelIncident}>
            {cancelling ? 'Cancelling…' : 'Cancel alert'}
          </button>}
        </div>
        {focusMode && <p id="cancel-help" className="field-help">
          Cancelling stops unsent alerts and queues a correction for recipients already notified.
        </p>}
      </div>

      {offline && <p className="inline-note" role="status">You’re offline. Alerts are not queued offline — call 112 directly if you need immediate help.</p>}

      <p id="check-in-feedback" role="status" aria-live="polite"
        className={errorMessage ? 'inline-error' : statusNote ? 'inline-note' : 'sr-only'}>{errorMessage || statusNote}</p>
      {sessionState === 'loading' && <p className="loading-state" role="status">Loading your session and contacts…</p>}
      {sessionState === 'signed_out' && (
        <section className="panel space-y-3">
          <h2 className="text-xl">Sign in to alert verified contacts</h2>
          <Link className="action action-primary" to="/login">Sign in</Link>
        </section>
      )}

      {sessionState === 'signed_in' && (!focusMode || composeAnother) && (
        <div className="split-layout">
          <section className="panel space-y-4" aria-labelledby="recipients-heading">
            <h2 id="recipients-heading" ref={composeHeading} tabIndex={-1} className="text-xl">Verified recipients</h2>
            {verifiedContacts.length === 0 ? (
              <p className="empty-state">No verified contacts. Add a trusted person and have them accept the invitation first.</p>
            ) : (
              <fieldset className="space-y-2">
                <legend id="recipient-help" className="field-help mb-2">Only selected, verified contacts receive the rehearsal alert.</legend>
                {verifiedContacts.map((contact) => {
                  const checkboxId = 'recipient-' + contact.id;
                  return (
                    <label key={contact.id} htmlFor={checkboxId} className="check-option">
                      <input id={checkboxId} type="checkbox" checked={selectedIds.includes(contact.id)}
                        aria-describedby="recipient-help check-in-feedback" onChange={() => toggleRecipient(contact.id)} />
                      <span>{contact.label} ({contact.channel.toUpperCase()} · {contact.maskedAddress})</span>
                    </label>
                  );
                })}
              </fieldset>
            )}
            {excludedCount > 0 && <p className="field-help">{excludedCount} unverified or blocked contacts excluded.</p>}
            <Link className="text-link" to="/familyDetails">Manage trusted contacts</Link>
          </section>
          <section className="panel space-y-4" aria-labelledby="prepare-heading">
            <h2 id="prepare-heading" className="text-xl">Prepare your check-in</h2>
            <label htmlFor="toggle-location-share" className="check-option">
              <input id="toggle-location-share" type="checkbox" checked={shareLocation}
                aria-describedby="prepare-share-help check-in-feedback"
                onChange={(event) => handleToggleLocationShare(event.target.checked)} />
              <span>Include a location link</span>
            </label>
            <p id="prepare-share-help" className="field-help">A latest-only link expires in 15 minutes. Notification previews omit your coordinates.</p>
            {shareLocation && (
              <div className="space-y-3">
                <div className="inline-note space-y-2">
                  <button type="button" className="action action-secondary" onClick={geo.captureOnce} disabled={geo.pending}>Refresh GPS fix</button>
                  <p role="status">{geo.status || 'You can send the alert without a GPS fix.'}</p>
                  {geo.summary && <p>{geo.summary.coordsText} · {geo.summary.accuracyText} · {geo.summary.capturedAtText}</p>}
                </div>
                {geo.fix && <PositionMap lat={geo.fix.coords.latitude} lng={geo.fix.coords.longitude} accuracy={geo.fix.coords.accuracy} label="Location preview" />}
              </div>
            )}
            <p className="field-help">
              {selectedIds.length === 0
                ? 'Select at least one verified contact to queue a rehearsal alert.'
                : `Ready to notify ${selectedIds.length} verified ${selectedIds.length === 1 ? 'contact' : 'contacts'}.`}
            </p>
            <button type="button" className="action action-primary w-full sm:w-auto"
              disabled={offline || submitting || selectedIds.length === 0} onClick={handleSendAlert}>
              {submitting ? 'Queuing alert…' : 'Send check-in alert'}
            </button>
          </section>
        </div>
      )}

      {activeIncident && (
        <div className={'split-layout focus-layout' + (focusMode ? ' active-check-in' : '')}>
          <section className="panel space-y-4" aria-labelledby="check-in-status-heading">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="check-in-status-heading" className="text-xl">{focusMode ? 'Recipient status' : 'Previous check-in status'}</h2>
              <button type="button" className="action action-secondary" disabled={offline || refreshing || sharingBusy || cancelling}
                onClick={handleManualRefresh}>{refreshing ? "Refreshing…" : "Refresh status"}</button>
            </div>
            {pollingStopped && <p className="inline-note">Automatic updates have paused. Use Refresh status for the latest result.</p>}
            <ul aria-live="polite" aria-atomic="false" className="space-y-2">
              {activeIncident.recipients.map((recipient) => (
                <li key={recipient.deliveryId} className="rounded-lg border border-line p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <p className="font-semibold">{recipient.contactLabel} ({recipient.channel.toUpperCase()})</p>
                    <span className="status-badge" data-state={recipient.state}>{recipient.state}</span>
                  </div>
                  {recipient.reasonCode && <p className="field-help">Code: {recipient.reasonCode}</p>}
                  {recipient.correctionState && <p className="field-help">Cancellation correction: {recipient.correctionState}</p>}
                </li>
              ))}
            </ul>
          </section>
          {focusMode && (
            <section className="panel space-y-4" aria-labelledby="active-controls">
              <h2 id="active-controls" className="text-xl">Check-in controls</h2>
              <label htmlFor="active-location-share" className="check-option">
                <input id="active-location-share" type="checkbox" checked={activeShares.length > 0}
                  disabled={offline || submitting || sharingBusy || cancelling || refreshing || composeAnother || !sharesReady}
                  aria-describedby="active-share-help check-in-feedback"
                  onChange={(event) => changeActiveSharing(event.target.checked)} />
                <span>{sharingBusy ? 'Updating location sharing…' : 'Share location with recipients'}</span>
              </label>
              <p id="active-share-help" className="field-help">
                {sharesReady ? 'Each link expires after 15 minutes. Turning this off stops updates and requests revocation.' : 'Active location links could not yet be confirmed.'}
              </p>
              {activeShares.length > 0 && <ul className="text-sm space-y-1" aria-label="Active location links">
                {activeShares.map((share) => (
                  <li key={share.shareId}>{share.contactLabel} · Expires {new Date(share.expiresAt).toLocaleTimeString()}</li>
                ))}
              </ul>}
              {activeShares.length > 0 && !geo.watching && (
                <button type="button" className="action action-secondary" disabled={offline || sharingBusy}
                  onClick={geo.startWatching}>Resume location updates on this device</button>
              )}
              {activeShares.length > 0 && geo.fix && <PositionMap lat={geo.fix.coords.latitude} lng={geo.fix.coords.longitude} accuracy={geo.fix.coords.accuracy} label="Latest device reading" />}
              {geo.watching && (
                <button type="button" className="action action-secondary" onClick={geo.stopAll}>Pause GPS updates on this device</button>
              )}
              {geo.status && <p className="field-help" role="status">{geo.status}</p>}
              {sharesReady && activeShares.length === 0 && (
                <button type="button" className="action action-secondary" aria-expanded={composeAnother}
                  disabled={offline || submitting || sharingBusy || cancelling || refreshing}
                  onClick={() => {
                    setShareLocation(false);
                    setComposeAnother((shown) => !shown);
                    if (composeAnother) focusHeading.current?.focus();
                  }}>{composeAnother ? 'Close new check-in' : 'Prepare another check-in'}</button>
              )}

            </section>
          )}
        </div>
      )}
    </div>
  );
}

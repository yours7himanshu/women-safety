import { useCallback, useEffect, useState } from 'react';
import { FiClock, FiPhone } from 'react-icons/fi';
import { Link } from 'react-router-dom';
import SafetyMasthead from '../Components/SafetyMasthead';
import headerPhoto from '../Components/Assets/commuter-check-in.webp';
import { useAdaptiveUi } from '../context/useAdaptiveUi';
import {
  cancelJourney,
  checkInJourney,
  createJourney,
  extendJourney,
  getSession,
  listContacts,
  listJourneys,
} from '../api';

export default function JourneyCheckIn() {
  const { offline } = useAdaptiveUi();
  const [sessionState, setSessionState] = useState('loading');
  const [contacts, setContacts] = useState([]);
  const [selectedIds, setSelectedIds] = useState([]);
  const [journeys, setJourneys] = useState([]);
  const [label, setLabel] = useState('Commute check-in');
  const [durationMinutes, setDurationMinutes] = useState(30);
  const [gracePeriodSeconds, setGracePeriodSeconds] = useState(300);
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  const refreshJourneys = useCallback(async (signal) => {
    const res = await listJourneys(signal);
    setJourneys(res?.journeys || []);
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
        const [contactRes, journeyRes] = await Promise.all([
          listContacts(controller.signal),
          listJourneys(controller.signal),
        ]);
        if (!mounted) return;
        const verified = (contactRes?.contacts || []).filter((c) => c.status === 'verified');
        setContacts(verified);
        setSelectedIds(verified.map((c) => c.id));
        setJourneys(journeyRes?.journeys || []);
      })
      .catch(() => {
        if (mounted) {
          setSessionState((current) => current === 'loading' ? 'unavailable' : current);
          setErrorMessage('Could not load check-in journeys.');
        }
      });

    return () => {
      mounted = false;
      controller.abort();
    };
  }, []);

  function toggleRecipient(id) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  }

  async function handleStartJourney(event) {
    event.preventDefault();
    if (selectedIds.length === 0) {
      setErrorMessage('Select at least one verified contact first.');
      return;
    }
    setSubmitting(true);
    setErrorMessage('');
    setStatusMessage('');
    try {
      const created = await createJourney({
        label,
        contactIds: selectedIds,
        durationMinutes: Number(durationMinutes),
        gracePeriodSeconds: Number(gracePeriodSeconds),
      });
      await refreshJourneys();
      setStatusMessage(
        `Server timer set for ${new Date(created.dueAt).toLocaleTimeString()} (UTC: ${created.dueAt}). It escalates once after grace expiry even if this tab is closed.`,
      );
    } catch (err) {
      setErrorMessage(err.serverMessage || 'Could not start journey check-in.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAction(journeyId, fn, successText) {
    setBusyId(journeyId);
    setErrorMessage('');
    setStatusMessage('');
    try {
      await fn();
      await refreshJourneys();
      setStatusMessage(successText);
    } catch (err) {
      setErrorMessage(err.serverMessage || 'Could not update journey.');
    } finally {
      setBusyId('');
    }
  }

  return (
    <div className="page page-stack">
      <SafetyMasthead photo={headerPhoto} description="A commuter checking her phone on a station platform">
        <span className="section-label"><FiClock aria-hidden="true" /> Timed journeys</span>
        <h1>Timed Journey Check-in</h1>
        <p>
          Choose an arrival time and who should hear from you. If you miss your check-in and grace period, a rehearsal alert is queued for those contacts, even when this page is closed.
        </p>
      </SafetyMasthead>

      {offline && <p className="inline-note" role="status">You’re offline. Starting or updating a timer requires an internet connection.</p>}

      {sessionState === 'loading' && <p className="loading-state" role="status">Checking session…</p>}

      {sessionState === 'signed_out' && (
        <section className="space-y-3 panel">
          <p className="text-ink">Sign in to start or manage a timed journey check-in.</p>
          <div className="hero-actions">
            <Link className="action action-primary" to="/login">Sign in</Link>
            <a className="action call-action" href="tel:112"><FiPhone aria-hidden="true" /> Call 112</a>
          </div>
        </section>
      )}

      <p id="journey-status" role="status" className={errorMessage ? 'inline-error' : statusMessage ? 'inline-note' : 'sr-only'}>
        {errorMessage || statusMessage}
      </p>

      {sessionState === 'signed_in' && (
        <div className="split-layout">
          <form method="post" onSubmit={handleStartJourney} className="space-y-4 panel">
            <h2 className="text-xl font-semibold text-ink">Start a timed journey</h2>

            <div className="field">
              <label htmlFor="journey-label">Journey label</label>
              <input
                id="journey-label"
                aria-describedby="journey-label-help journey-status"
                type="text"
                required
                maxLength={100}
                value={label}
                onChange={(e) => setLabel(e.target.value)}
              />
              <p id="journey-label-help" className="field-help">Use a short label such as Evening commute.</p>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="field">
                <label htmlFor="journey-duration">Check-in due in (minutes)</label>
                <input
                  id="journey-duration"
                  aria-describedby="journey-duration-help journey-status"
                  type="number"
                  min={1}
                  max={720}
                  required
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(e.target.value)}
                />
                <p id="journey-duration-help" className="field-help">Choose between 1 and 720 minutes.</p>
              </div>

              <div className="field">
                <label htmlFor="journey-grace">Grace period (seconds)</label>
                <input
                  id="journey-grace"
                  aria-describedby="journey-grace-help journey-status"
                  type="number"
                  min={0}
                  max={3600}
                  required
                  value={gracePeriodSeconds}
                  onChange={(e) => setGracePeriodSeconds(e.target.value)}
                />
                <p id="journey-grace-help" className="field-help">Allow extra time after the deadline, between 0 and 3600 seconds.</p>
              </div>
            </div>

            {contacts.length === 0 ? (
              <p className="empty-state">
                No verified contacts available. <Link className="text-link" to="/familyDetails">Verify a trusted contact first</Link>.
              </p>
            ) : (
              <fieldset className="space-y-2">
                <legend id="journey-recipients-help" className="text-sm font-medium text-ink">Escalation recipients (verified contacts only)</legend>
                {contacts.map((c) => {
                  const id = `journey-contact-${c.id}`;
                  return (
                    <label key={c.id} htmlFor={id} className="check-option">
                      <input
                        id={id}
                        aria-describedby="journey-recipients-help journey-status"
                        type="checkbox"
                        checked={selectedIds.includes(c.id)}
                        onChange={() => toggleRecipient(c.id)}
                      />
                      <span className="text-sm text-ink">
                        {c.label} ({c.channel.toUpperCase()} · {c.maskedAddress})
                      </span>
                    </label>
                  );
                })}
              </fieldset>
            )}

            <button
              type="submit"
              disabled={offline || submitting || selectedIds.length === 0}
              className="action action-primary"
            >
              {submitting ? 'Starting timer…' : 'Start server check-in timer'}
            </button>
          </form>

          <section className="space-y-3 panel">
            <h2 className="text-xl font-semibold text-ink">Your journeys</h2>
            {journeys.length === 0 ? (
              <p className="empty-state">No check-in journeys started yet.</p>
            ) : (
              <ul aria-live="polite" className="space-y-3">
                {journeys.map((journey) => {
                  const isBusy = busyId === journey.journeyId;
                  return (
                    <li key={journey.journeyId} className="space-y-3 rounded-xl border border-line p-4">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="space-y-1 min-w-0">
                          <p className="font-semibold text-ink">{journey.label}</p>
                          <p className="text-xs text-muted">
                            Due {new Date(journey.dueAt).toLocaleString()} (UTC: {journey.dueAt})
                          </p>
                          <p className="text-xs text-muted">
                            Grace deadline (UTC): {journey.graceDeadlineAt}
                          </p>
                          {journey.linkedIncidentId && (
                            <p className="text-xs font-mono text-alert-ink">
                              Escalated Incident: {journey.linkedIncidentId}
                            </p>
                          )}
                        </div>
                        <span className="status-badge status-pill" data-tone={journey.status}>
                          {journey.status}
                        </span>
                      </div>

                      {journey.status === 'active' && (
                        <div className="flex flex-wrap gap-2 pt-1">
                          <button
                            type="button"
                            disabled={offline || isBusy}
                            onClick={() =>
                              handleAction(
                                journey.journeyId,
                                () => checkInJourney(journey.journeyId),
                                `Checked in safely for "${journey.label}".`,
                              )
                            }
                            className="action action-primary"
                          >
                            I&apos;m safe — Check in
                          </button>
                          <button
                            type="button"
                            disabled={offline || isBusy}
                            onClick={() =>
                              handleAction(
                                journey.journeyId,
                                () => extendJourney(journey.journeyId, 15),
                                `Extended "${journey.label}" by 15 minutes.`,
                              )
                            }
                            className="action action-secondary"
                          >
                            Extend +15 min
                          </button>
                          <button
                            type="button"
                            disabled={offline || isBusy}
                            onClick={() =>
                              handleAction(
                                journey.journeyId,
                                () => cancelJourney(journey.journeyId),
                                `Cancelled "${journey.label}".`,
                              )
                            }
                            className="action action-warn"
                          >
                            Cancel
                          </button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

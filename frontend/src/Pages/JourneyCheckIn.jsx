import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  cancelJourney,
  checkInJourney,
  createJourney,
  extendJourney,
  getSession,
  listContacts,
  listJourneys,
} from '../api';

const JOURNEY_BADGES = {
  active: 'bg-blue-100 text-blue-900 border-blue-300',
  checked_in: 'bg-green-100 text-green-900 border-green-300',
  cancelled: 'bg-gray-100 text-gray-800 border-gray-300',
  escalated: 'bg-red-100 text-red-900 border-red-300',
};

export default function JourneyCheckIn() {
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
        if (mounted) setErrorMessage('Could not load check-in journeys.');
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
    <main className="mx-auto max-w-2xl space-y-6 px-5 pb-12 pt-24">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3">
        <p className="text-sm font-semibold text-amber-950">Rehearsal / Demo Mode</p>
        <a className="inline-flex min-h-11 items-center rounded-lg bg-red-700 px-5 font-bold text-white" href="tel:112">
          Call 112
        </a>
      </div>

      <header className="space-y-2">
        <h1 className="text-3xl font-bold text-gray-900">Timed Journey Check-in</h1>
        <p className="text-gray-700">
          Set a server-enforced arrival deadline in UTC. If you do not check in before the grace deadline passes, the background worker escalates once to your selected verified contacts even if your browser tab is closed or offline.
        </p>
      </header>

      {sessionState === 'loading' && <p role="status">Checking session…</p>}

      {sessionState === 'signed_out' && (
        <section className="space-y-3 rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
          <p className="text-gray-800">Sign in to start or manage a timed journey check-in.</p>
          <Link className="inline-flex min-h-11 items-center rounded-lg bg-pink-600 px-5 font-semibold text-white" to="/login">
            Sign in
          </Link>
        </section>
      )}

      {sessionState === 'signed_in' && (
        <>
          <form onSubmit={handleStartJourney} className="space-y-4 rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
            <h2 className="text-xl font-semibold text-gray-900">Start a timed journey</h2>

            <div>
              <label htmlFor="journey-label" className="mb-1 block text-sm font-medium text-gray-800">
                Journey label
              </label>
              <input
                id="journey-label"
                type="text"
                required
                maxLength={100}
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-gray-900"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="journey-duration" className="mb-1 block text-sm font-medium text-gray-800">
                  Check-in due in (minutes)
                </label>
                <input
                  id="journey-duration"
                  type="number"
                  min={1}
                  max={720}
                  required
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-gray-900"
                />
              </div>

              <div>
                <label htmlFor="journey-grace" className="mb-1 block text-sm font-medium text-gray-800">
                  Grace period (seconds)
                </label>
                <input
                  id="journey-grace"
                  type="number"
                  min={0}
                  max={3600}
                  required
                  value={gracePeriodSeconds}
                  onChange={(e) => setGracePeriodSeconds(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-gray-900"
                />
              </div>
            </div>

            {contacts.length === 0 ? (
              <p className="text-sm text-gray-700">
                No verified contacts available. <Link className="underline text-pink-700" to="/familyDetails">Verify a trusted contact first</Link>.
              </p>
            ) : (
              <fieldset className="space-y-2">
                <legend className="text-sm font-medium text-gray-800">Escalation recipients (verified contacts only)</legend>
                {contacts.map((c) => {
                  const id = `journey-contact-${c.id}`;
                  return (
                    <label key={c.id} htmlFor={id} className="flex items-center gap-3 rounded-lg border border-gray-200 p-3 cursor-pointer">
                      <input
                        id={id}
                        type="checkbox"
                        checked={selectedIds.includes(c.id)}
                        onChange={() => toggleRecipient(c.id)}
                        className="h-4 w-4"
                      />
                      <span className="text-sm text-gray-900">
                        {c.label} ({c.channel.toUpperCase()} · {c.maskedAddress})
                      </span>
                    </label>
                  );
                })}
              </fieldset>
            )}

            <button
              type="submit"
              disabled={submitting || selectedIds.length === 0}
              className="min-h-11 rounded-lg bg-pink-700 px-6 font-semibold text-white hover:bg-pink-800 disabled:opacity-50"
            >
              {submitting ? 'Starting timer…' : 'Start server check-in timer'}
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
            <h2 className="text-xl font-semibold text-gray-900">Your journeys</h2>
            {journeys.length === 0 ? (
              <p className="text-sm text-gray-600">No check-in journeys started yet.</p>
            ) : (
              <ul aria-live="polite" className="space-y-3">
                {journeys.map((journey) => {
                  const isBusy = busyId === journey.journeyId;
                  const badge = JOURNEY_BADGES[journey.status] || JOURNEY_BADGES.active;
                  return (
                    <li key={journey.journeyId} className="space-y-2 rounded-lg border border-gray-200 p-4">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="font-semibold text-gray-900">{journey.label}</p>
                          <p className="text-xs text-gray-600">
                            Due (UTC): {journey.dueAt} · Grace deadline (UTC): {journey.graceDeadlineAt}
                          </p>
                          {journey.linkedIncidentId && (
                            <p className="text-xs font-mono text-red-800">
                              Escalated Incident: {journey.linkedIncidentId}
                            </p>
                          )}
                        </div>
                        <span className={`rounded border px-2.5 py-0.5 text-xs font-semibold ${badge}`}>
                          {journey.status}
                        </span>
                      </div>

                      {journey.status === 'active' && (
                        <div className="flex flex-wrap gap-2 pt-1">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              handleAction(
                                journey.journeyId,
                                () => checkInJourney(journey.journeyId),
                                `Checked in safely for "${journey.label}".`,
                              )
                            }
                            className="min-h-10 rounded bg-green-700 px-4 text-sm font-semibold text-white disabled:opacity-50"
                          >
                            I&apos;m safe — Check in
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              handleAction(
                                journey.journeyId,
                                () => extendJourney(journey.journeyId, 15),
                                `Extended "${journey.label}" by 15 minutes.`,
                              )
                            }
                            className="min-h-10 rounded border border-blue-700 px-3 text-sm font-medium text-blue-800 disabled:opacity-50"
                          >
                            Extend +15 min
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              handleAction(
                                journey.journeyId,
                                () => cancelJourney(journey.journeyId),
                                `Cancelled "${journey.label}".`,
                              )
                            }
                            className="min-h-10 rounded border border-gray-400 px-3 text-sm font-medium text-gray-800 disabled:opacity-50"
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
        </>
      )}
    </main>
  );
}

import { Link } from 'react-router-dom';

export default function Message() {
  return (
    <div className="page page-stack page-narrow">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-warm px-4 py-3">
        <p className="text-sm font-semibold text-warm-ink">Rehearsal / Demo Mode</p>
        <a className="action action-urgent" href="tel:112">
          Call 112
        </a>
      </div>
      <h1 className="text-2xl font-bold text-ink">Safety check-in status</h1>
      <p className="text-muted">
        Per-recipient alert delivery and cancellation controls live in the unified safety check-in screen.
      </p>
      <Link className="action action-primary" to="/emergency">
        Open safety check-in screen
      </Link>
    </div>
  );
}

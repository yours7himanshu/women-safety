import { Link } from 'react-router-dom';

export default function Message() {
  return (
    <main className="mx-auto max-w-xl space-y-4 px-5 pb-12 pt-24">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3">
        <p className="text-sm font-semibold text-amber-950">Rehearsal / Demo Mode</p>
        <a className="inline-flex min-h-11 items-center rounded-lg bg-red-700 px-5 font-bold text-white" href="tel:112">
          Call 112
        </a>
      </div>
      <h1 className="text-2xl font-bold text-gray-900">Safety check-in status</h1>
      <p className="text-gray-700">
        Per-recipient alert delivery and cancellation controls live in the unified safety check-in screen.
      </p>
      <Link className="inline-flex min-h-11 items-center rounded-lg bg-pink-700 px-5 font-semibold text-white" to="/emergency">
        Open safety check-in screen
      </Link>
    </main>
  );
}

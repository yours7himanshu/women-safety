import { Link } from 'react-router-dom';

export default function Message() {
  return (
    <main className="mx-auto max-w-xl px-5 pb-12 pt-24">
      <h1 className="mb-4 text-2xl font-bold">Emergency options</h1>
      <Link className="underline" to="/emergency">Open emergency help</Link>
    </main>
  );
}

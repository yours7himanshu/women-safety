import { Link } from 'react-router-dom';

export default function Community() {
  return (
    <div className="page page-narrow page-stack">
      <div className="page-intro"><h1>Community resources</h1>
        <p>Community posting is unavailable during rehearsal.</p>
      </div>
      <section className="panel space-y-3">
        <h2 className="text-xl">Find public support</h2>
        <p>Use the guide to find helplines and public information without sharing personal details.</p>
        <Link to="/safety-guide" className="action action-secondary">Open Safety &amp; Rights Guide</Link>
      </section>
    </div>
  );
}

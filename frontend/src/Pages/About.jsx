import { Link } from 'react-router-dom';

export default function About() {
  return (
    <div className="page page-narrow page-stack">
      <div className="page-intro"><h1>About ProtectHerZone</h1>
        <p>ProtectHerZone helps you rehearse checking in with someone you trust and find public safety resources in India.</p>
      </div>
      <section className="panel space-y-3">
        <h2 className="text-xl">How check-ins work</h2>
        <p>Rehearsal alerts go to the contacts you verify and select. A recipient’s acknowledgement confirms they saw the check-in.</p>
        <p>For immediate help, call 112 directly.</p>
        <Link to="/safety-guide" className="action action-secondary">Explore the Safety &amp; Rights Guide</Link>
      </section>
    </div>
  );
}

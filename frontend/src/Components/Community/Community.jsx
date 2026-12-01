import { FiUsers } from 'react-icons/fi';
import SafetyMasthead from '../SafetyMasthead';
import headerPhoto from '../Assets/phone-support.webp';
import { Link } from 'react-router-dom';

export default function Community() {
  return (
    <div className="page page-narrow page-stack">
      <SafetyMasthead photo={headerPhoto} description="Women sharing information on a phone">
        <span className="section-label"><FiUsers aria-hidden="true" /> Community</span>
        <h1>Community resources</h1>
        <p>Community posting is unavailable during rehearsal.</p>
      </SafetyMasthead>
      <section className="panel space-y-3">
        <h2 className="text-xl">Find public support</h2>
        <p>Use the guide to find helplines and public information without sharing personal details.</p>
        <Link to="/safety-guide" className="action action-secondary">Open Safety &amp; Rights Guide</Link>
      </section>
    </div>
  );
}

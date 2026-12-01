import { FiPhone } from 'react-icons/fi';
import SafetyMasthead from '../Components/SafetyMasthead';
import headerPhoto from '../Components/Assets/phone-support.webp';
import { Link } from 'react-router-dom';

export default function Contact() {
  return (
    <div className="page page-narrow page-stack">
      <SafetyMasthead photo={headerPhoto} description="Women sharing information on a phone">
        <span className="section-label"><FiPhone aria-hidden="true" /> Public support</span>
        <h1>Contact options</h1>
        <p>Online messages to ProtectHerZone are currently unavailable.</p>
      </SafetyMasthead>
      <section className="panel space-y-3" aria-labelledby="contact-help-heading">
        <h2 id="contact-help-heading" className="text-xl">Find public support</h2>
        <p className="text-muted">Use the guide for helplines and resources. For an emergency in India, call 112.</p>
        <div className="flex flex-wrap gap-3">
          <a className="action action-urgent" href="tel:112">Call 112</a>
          <Link className="action action-secondary" to="/safety-guide">Safety &amp; Rights Guide</Link>
        </div>
      </section>
    </div>
  );
}

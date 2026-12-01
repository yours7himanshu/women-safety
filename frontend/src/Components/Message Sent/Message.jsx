import { FiArrowUpRight, FiPhone, FiShield } from 'react-icons/fi';
import { Link } from 'react-router-dom';

export default function Message() {
  return (
    <div className="page page-stack page-narrow">
      <div className="page-intro sos-intro">
        <span className="section-label"><FiShield aria-hidden="true" /> Rehearsal / Demo Mode</span>
        <h1>Safety check-in status</h1>
        <p>
          Per-recipient alert delivery and cancellation controls live in the unified safety check-in screen.
        </p>
        <div className="hero-actions">
          <Link className="action action-primary" to="/emergency">
            Open safety check-in screen <FiArrowUpRight aria-hidden="true" />
          </Link>
          <a className="action action-urgent" href="tel:112">
            <FiPhone aria-hidden="true" /> Call 112
          </a>
        </div>
      </div>
    </div>
  );
}

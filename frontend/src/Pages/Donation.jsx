import { FiArrowUpRight, FiHeart, FiPhone } from 'react-icons/fi';
import { Link } from 'react-router-dom';
import AdaptiveMedia from '../Components/AdaptiveMedia';
import UPI from '../Components/Assets/UPI.jpg';

export default function Donation() {
  return (
    <div className="page page-narrow page-stack">
      <div className="page-intro">
        <span className="section-label"><FiHeart aria-hidden="true" /> Support the project</span>
        <h1>Support ProtectHerZone</h1>
        <p>Optional contributions help maintain public safety information and rehearsal infrastructure.</p>
      </div>
      <section className="panel space-y-4" aria-label="Donation QR code">
        <h2 className="text-xl font-semibold text-ink">Scan UPI QR code</h2>
        <p className="text-muted">View the UPI QR code if you choose to donate.</p>
        <AdaptiveMedia source={UPI} description="UPI donation QR code" className="media-frame qr-frame" />
        <div className="hero-actions">
          <Link className="action action-secondary" to="/about">About the project <FiArrowUpRight aria-hidden="true" /></Link>
          <a className="action call-action" href="tel:112"><FiPhone aria-hidden="true" /> Call 112</a>
        </div>
      </section>
    </div>
  );
}

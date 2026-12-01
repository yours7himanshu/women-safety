import { FiArrowUpRight, FiMapPin, FiPhone, FiShield } from 'react-icons/fi';
import { Link } from 'react-router-dom';
import AdaptiveMedia from '../AdaptiveMedia';
import checkInPhoto from '../Assets/circle-check-in.webp';

export default function Hero() {
  return (
    <section className="home-hero" aria-labelledby="home-heading">
      <div className="home-hero-copy">
        <span className="section-label"><FiShield aria-hidden="true" /> Women’s safety in India</span>
        <h1 id="home-heading">Your safety.<br /><em>Your circle.</em></h1>
        <p>Choose who to check in with, plan your journey home, and find women’s support services near you.</p>
        <div className="hero-actions">
          <Link className="action action-primary" to="/emergency">Open SOS check-in <FiArrowUpRight aria-hidden="true" /></Link>
          <a className="action call-action" href="tel:112"><FiPhone aria-hidden="true" /> Call 112</a>
        </div>
      </div>
      <div className="hero-scene">
        <AdaptiveMedia className="cover-photo" description="Women checking a phone together" source={checkInPhoto} />
        <Link className="scene-link" to="/policeStation"><FiMapPin aria-hidden="true" /> Find a police station <FiArrowUpRight aria-hidden="true" /></Link>
      </div>
    </section>
  );
}

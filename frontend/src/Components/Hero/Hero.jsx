import { FiArrowRight, FiPhone } from 'react-icons/fi';
import { Link } from 'react-router-dom';
import AdaptiveMedia from '../AdaptiveMedia';
import women from '../Assets/women.png';

export default function Hero() {
  return (
    <section className="hero" aria-labelledby="home-heading">
      <div className="hero-copy">
        <h1 id="home-heading">Safety tools for your everyday journeys</h1>
        <p>Set up a check-in with someone you trust, find public safety resources, or call 112 for emergency help in India.</p>
        <div className="flex flex-wrap gap-3">
          <a className="action action-urgent" href="tel:112"><FiPhone aria-hidden="true" /> Call 112</a>
          <Link className="action action-secondary" to="/emergency">Open SOS check-in <FiArrowRight aria-hidden="true" /></Link>
        </div>
      </div>
      <AdaptiveMedia className="hero-media" description="" source={women} />
    </section>
  );
}

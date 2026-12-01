import { Link } from 'react-router-dom';
import { useAdaptiveUi } from '../../context/useAdaptiveUi';

export default function Footer() {
  const { incidentFocus } = useAdaptiveUi();
  return (
    <footer className="site-footer">
      <div className="site-footer-inner">
        <p>ProtectHerZone</p>
        {!incidentFocus && <nav aria-label="Footer">
          <Link to="/services">Safety tools</Link>
          <Link to="/about">About</Link>
          <Link to="/contact">Contact</Link>
          <Link to="/safety-guide">Safety &amp; Rights Guide</Link>
        </nav>}
        <a className="action action-secondary" href="tel:112">Emergency 112</a>
      </div>
    </footer>
  );
}

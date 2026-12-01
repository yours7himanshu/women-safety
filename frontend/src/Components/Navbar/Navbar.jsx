import { useEffect, useRef, useState } from 'react';
import { FiBookOpen, FiCheckCircle, FiClock, FiPhone, FiSettings, FiShield, FiUsers } from 'react-icons/fi';
import { Link, NavLink } from 'react-router-dom';
import { getSession, request, serializeSessionChange } from '../../api';
import { useAdaptiveUi } from '../../context/useAdaptiveUi';

const destinations = [
  { path: '/emergency', name: 'SOS check-in', short: 'SOS', Icon: FiShield },
  { path: '/journeys', name: 'Journeys', short: 'Journeys', Icon: FiClock },
  { path: '/familyDetails', name: 'Contacts', short: 'Contacts', Icon: FiUsers },
  { path: '/safety-guide', name: 'Safety & Rights Guide', short: 'Guide', Icon: FiBookOpen },
];

export default function Navbar() {
  const { offline, lowData, lowDataRequested, networkConstrained,
    reducedMotion, moreContrast, changeLowData, incidentFocus } = useAdaptiveUi();
  const [isLogin, setIsLogin] = useState(false);
  const [sessionError, setSessionError] = useState('');
  const [signingOut, setSigningOut] = useState(false);
  const settings = useRef(null);
  const settingsButton = useRef(null);

  useEffect(() => {
    let mounted = true;
    try {
      for (const key of ['accessToken', 'isLogin', 'username', 'user']) localStorage.removeItem(key);
    } catch { /* Storage may be blocked. Cookie sessions still work. */ }
    getSession().then((user) => {
      if (mounted) setIsLogin(Boolean(user));
    }).catch(() => {
      if (mounted && navigator.onLine) setSessionError('Account status unavailable.');
    });
    return () => { mounted = false; };
  }, []);

  async function handleLogout() {
    setSigningOut(true);
    setSessionError('');
    try {
      await serializeSessionChange(() => request('/api/v1/u/logout', { method: 'DELETE' }));
      window.location.assign('/');
    } catch {
      setSessionError('Sign-out could not be confirmed. Try again.');
    } finally {
      setSigningOut(false);
    }
  }

  const visibleLinks = incidentFocus ? destinations.slice(0, 1) : destinations;

  return (
    <>
      <header className="site-header">
        <div className="site-bar">
          <Link to="/" className="wordmark" aria-label="ProtectHerZone home">
            <span className="wordmark-icon"><FiShield aria-hidden="true" /></span>
            <span>ProtectHerZone</span>
          </Link>
          <nav className="desktop-nav" aria-label="Primary">
            {visibleLinks.map(({ path, name, short }) => (
              <NavLink key={path} to={path} aria-label={name}>{short}</NavLink>
            ))}
            <a href="tel:112" className="action action-urgent"><FiPhone aria-hidden="true" /> Call 112</a>
          </nav>
          <div className="header-tools">
            {!incidentFocus && (isLogin ? (
              <button type="button" className="account-link" onClick={handleLogout} disabled={signingOut}>
                {signingOut ? 'Signing out…' : 'Sign out'}
              </button>
            ) : <Link className="account-link" to="/login">Sign in</Link>)}
            {!incidentFocus && <button type="button" ref={settingsButton} className="settings-button"
              aria-label="Display preferences" aria-haspopup="dialog" aria-controls="display-preferences"
              onClick={() => settings.current.showModal()}>
              <FiSettings aria-hidden="true" />
            </button>}
          </div>
        </div>
        <div className="site-status">
          <div className="site-status-inner">
            <span className="mode-label"><FiCheckCircle aria-hidden="true" /> Rehearsal / Demo Mode</span>
            {lowData && !offline && (
              <span className="low-data-label">
                {networkConstrained ? 'Low-data mode (constrained connection)' : 'Low-data mode'}
              </span>
            )}
            <span className="header-message" role="status">{sessionError}</span>
          </div>
        </div>
      </header>

      <div className={offline ? 'offline-strip' : 'sr-only'} aria-live="polite">
        {offline && <div className="site-status-inner">
          <span>You’re offline. Check-in changes need a connection.</span>
          <a href="tel:112" className="action action-urgent">Call 112</a>
        </div>}
      </div>

      <nav className="mobile-dock" aria-label="Quick actions">
        <a href="tel:112" className="dock-urgent" aria-label="Call 112"><FiPhone aria-hidden="true" />112</a>
        {visibleLinks.map(({ path, name, short, Icon }) => (
          <NavLink key={path} to={path} aria-label={name}><Icon aria-hidden="true" />{short}</NavLink>
        ))}
      </nav>

      <dialog ref={settings} id="display-preferences" className="preferences panel" aria-labelledby="preferences-title"
        onClose={() => settingsButton.current?.focus()}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="preferences-title">Display preferences</h2>
          <form method="dialog"><button className="action action-secondary">Close</button></form>
        </div>
        <label htmlFor="low-data-preference" className="check-option">
          <input id="low-data-preference" type="checkbox" checked={lowDataRequested}
            aria-describedby="low-data-help" onChange={(event) => changeLowData(event.target.checked)} />
          <span>Low-Data Mode</span>
        </label>
        <p id="low-data-help" className="field-help">
          {offline || networkConstrained ? 'Low-data mode is also active automatically on this connection.' :
            'Only load optional images, video and map tiles when you ask.'}
        </p>
        <dl className="reading-list text-sm" aria-label="Detected device preferences">
          <div><dt>Connection</dt><dd>{offline ? 'Offline' : networkConstrained ? 'Constrained (Save-Data / 2G)' : 'Standard'}</dd></div>
          <div><dt>Motion</dt><dd>{reducedMotion ? 'Reduced motion active' : 'Standard'}</dd></div>
          <div><dt>Contrast</dt><dd>{moreContrast ? 'High contrast active' : 'Standard'}</dd></div>
        </dl>
      </dialog>
    </>
  );
}

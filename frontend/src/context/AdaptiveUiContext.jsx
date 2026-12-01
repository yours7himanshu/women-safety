import { useEffect, useState } from 'react';
import PropTypes from 'prop-types';
import { AdaptiveUiContext } from './useAdaptiveUi';
import { LOW_DATA_KEY, resolveAdaptiveUi } from './adaptivePreferences';

const mediaQueries = {
  prefersReducedMotion: '(prefers-reduced-motion: reduce)',
  prefersContrast: '(prefers-contrast: more)',
};

function readPreference(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}

function savePreference(key, value) {
  try { localStorage.setItem(key, value); } catch { /* The in-memory preference still applies. */ }
}

function browserSignals() {
  return {
    online: navigator.onLine,
    // Read fresh scalars so browser change events never rely on a mutated object reference.
    connection: { saveData: navigator.connection?.saveData, effectiveType: navigator.connection?.effectiveType },
    ...Object.fromEntries(Object.entries(mediaQueries).map(([key, query]) => [key, window.matchMedia(query).matches])),
  };
}

export default function AdaptiveUiProvider({ children }) {
  const [signals, setSignals] = useState(browserSignals);
  const [lowDataRequested, setLowDataRequested] = useState(() => readPreference(LOW_DATA_KEY) === 'true');
  const [incidentFocus, setIncidentFocus] = useState(false);
  const settings = resolveAdaptiveUi({ ...signals, lowDataRequested });

  useEffect(() => {
    const update = () => setSignals(browserSignals());
    const targets = [navigator.connection, ...Object.values(mediaQueries).map((query) => window.matchMedia(query))];
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    targets.forEach((target) => target?.addEventListener?.('change', update));
    update();
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
      targets.forEach((target) => target?.removeEventListener?.('change', update));
    };
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = settings.theme;
    root.dataset.offline = String(settings.offline);
    root.dataset.lowData = String(settings.lowData);
    root.dataset.reducedMotion = String(settings.reducedMotion);
    root.dataset.contrast = settings.moreContrast ? 'more' : 'normal';
    root.dataset.incidentFocus = String(incidentFocus);
  }, [settings.theme, settings.offline, settings.lowData, settings.reducedMotion, settings.moreContrast, incidentFocus]);

  return (
    <AdaptiveUiContext.Provider value={{
      ...settings, lowDataRequested, incidentFocus, setIncidentFocus,
      changeLowData(value) { setLowDataRequested(value); savePreference(LOW_DATA_KEY, String(value)); },
    }}>
      {children}
    </AdaptiveUiContext.Provider>
  );
}

AdaptiveUiProvider.propTypes = { children: PropTypes.node.isRequired };

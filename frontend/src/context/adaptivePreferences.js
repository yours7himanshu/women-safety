export const THEME_KEY = 'protectherzone.ui.theme';
export const LOW_DATA_KEY = 'protectherzone.ui.lowData';

export function resolveAdaptiveUi({ online = true, connection, lowDataRequested = false,
  prefersDark = false, prefersReducedMotion = false, prefersContrast = false, theme } = {}) {
  const themePreference = ['light', 'dark', 'system'].includes(theme) ? theme : 'system';
  const offline = online === false;
  const networkConstrained = Boolean(connection?.saveData || ['2g', 'slow-2g'].includes(connection?.effectiveType));
  return {
    themePreference,
    theme: themePreference === 'system' ? (prefersDark ? 'dark' : 'light') : themePreference,
    offline,
    networkConstrained,
    lowData: offline || networkConstrained || lowDataRequested,
    reducedMotion: prefersReducedMotion,
    moreContrast: prefersContrast,
  };
}

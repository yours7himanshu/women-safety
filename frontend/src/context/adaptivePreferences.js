export const LOW_DATA_KEY = 'protectherzone.ui.lowData';

export function resolveAdaptiveUi({ online = true, connection, lowDataRequested = false,
  prefersReducedMotion = false, prefersContrast = false } = {}) {
  const offline = online === false;
  const networkConstrained = Boolean(connection?.saveData || ['2g', 'slow-2g'].includes(connection?.effectiveType));
  return {
    theme: 'light',
    offline,
    networkConstrained,
    lowData: offline || networkConstrained || lowDataRequested,
    reducedMotion: prefersReducedMotion,
    moreContrast: prefersContrast,
  };
}

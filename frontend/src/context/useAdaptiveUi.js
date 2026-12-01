import { createContext, useContext } from 'react';

export const AdaptiveUiContext = createContext(null);
export const useAdaptiveUi = () => useContext(AdaptiveUiContext);

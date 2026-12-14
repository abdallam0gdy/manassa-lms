import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';

type ColorMode = 'light' | 'dark';

interface ColorModeContextValue {
  mode: ColorMode;
  isDark: boolean;
  toggleMode: () => void;
  setMode: (mode: ColorMode) => void;
  applyDefaultModeIfUnset: (defaultMode: ColorMode) => void;
}

const STORAGE_KEY = 'manassa_color_mode';

const ColorModeContext = createContext<ColorModeContextValue | null>(null);

function getSavedColorMode(): ColorMode | null {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // Ignore storage access errors
  }
  return null;
}

export const ColorModeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [mode, setModeState] = useState<ColorMode>(() => {
    const saved = getSavedColorMode();
    if (saved) return saved;
    try {
      if (typeof document !== 'undefined' && document.documentElement.classList.contains('dark')) {
        return 'dark';
      }
      if (typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches) {
        return 'dark';
      }
    } catch {
      // Ignore matchMedia errors
    }
    return 'light';
  });

  useEffect(() => {
    const root = document.documentElement;
    if (mode === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [mode]);

  const persistPreference = useCallback((next: ColorMode) => {
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Ignore storage access errors
    }
  }, []);

  const setMode = useCallback(
    (next: ColorMode) => {
      persistPreference(next);
      setModeState(next);
    },
    [persistPreference]
  );

  const toggleMode = useCallback(() => {
    setModeState((prev) => {
      const next: ColorMode = prev === 'dark' ? 'light' : 'dark';
      persistPreference(next);
      return next;
    });
  }, [persistPreference]);

  const applyDefaultModeIfUnset = useCallback((defaultMode: ColorMode) => {
    if (getSavedColorMode() === null) {
      setModeState(defaultMode);
    }
  }, []);

  return (
    <ColorModeContext.Provider
      value={{ mode, isDark: mode === 'dark', toggleMode, setMode, applyDefaultModeIfUnset }}
    >
      {children}
    </ColorModeContext.Provider>
  );
};

export function useColorMode(): ColorModeContextValue {
  const ctx = useContext(ColorModeContext);
  if (!ctx) {
    throw new Error('useColorMode must be used inside ColorModeProvider');
  }
  return ctx;
}

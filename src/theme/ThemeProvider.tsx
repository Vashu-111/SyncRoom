import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  DEFAULT_APPEARANCE,
  isValidDesignLanguage,
  type AppearancePreferences,
  type ColorMode,
  type DesignLanguage,
  type ResolvedColorMode,
} from './designSystem.ts';

const APPEARANCE_STORAGE_KEY = 'syncroom_appearance_v1';

interface ThemeContextValue {
  designLanguage: DesignLanguage;
  colorMode: ColorMode;
  resolvedMode: ResolvedColorMode;
  reducedMotion: boolean;
  setDesignLanguage: (lang: DesignLanguage) => void;
  setColorMode: (mode: ColorMode) => void;
  setReducedMotion: (reduced: boolean) => void;
  applyAppearance: (next: AppearancePreferences) => void;
  toggleQuickMode: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function loadStoredAppearance(): AppearancePreferences {
  try {
    const raw = window.localStorage.getItem(APPEARANCE_STORAGE_KEY);
    if (!raw) return DEFAULT_APPEARANCE;
    const parsed = JSON.parse(raw) as Partial<AppearancePreferences>;
    return {
      designLanguage: isValidDesignLanguage(parsed.designLanguage)
        ? parsed.designLanguage
        : DEFAULT_APPEARANCE.designLanguage,
      colorMode:
        parsed.colorMode === 'light' || parsed.colorMode === 'dark' || parsed.colorMode === 'system'
          ? parsed.colorMode
          : DEFAULT_APPEARANCE.colorMode,
      reducedMotion: Boolean(parsed.reducedMotion),
    };
  } catch {
    return DEFAULT_APPEARANCE;
  }
}

function getSystemDark(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return true;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [appearance, setAppearance] = useState<AppearancePreferences>(loadStoredAppearance);
  const [systemDark, setSystemDark] = useState<boolean>(getSystemDark);

  useEffect(() => {
    if (!window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = (ev: MediaQueryListEvent) => setSystemDark(ev.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  const resolvedMode: ResolvedColorMode =
    appearance.colorMode === 'system'
      ? systemDark
        ? 'dark'
        : 'light'
      : appearance.colorMode;

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-design', appearance.designLanguage);
    root.setAttribute('data-mode', resolvedMode);
    if (resolvedMode === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    if (appearance.reducedMotion) {
      root.setAttribute('data-reduced-motion', 'true');
    } else {
      root.removeAttribute('data-reduced-motion');
    }

    // Keep mobile browser status bar / standalone PWA bar synced with active theme background
    window.requestAnimationFrame(() => {
      const bg = window.getComputedStyle(root).getPropertyValue('--sr-bg').trim();
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta && bg) {
        meta.setAttribute('content', bg);
      }
    });

    try {
      window.localStorage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify(appearance));
    } catch {
      // Ignore storage quota errors
    }
  }, [appearance, resolvedMode]);

  const setDesignLanguage = useCallback((designLanguage: DesignLanguage) => {
    setAppearance((prev) => ({ ...prev, designLanguage }));
  }, []);

  const setColorMode = useCallback((colorMode: ColorMode) => {
    setAppearance((prev) => ({ ...prev, colorMode }));
  }, []);

  const setReducedMotion = useCallback((reducedMotion: boolean) => {
    setAppearance((prev) => ({ ...prev, reducedMotion }));
  }, []);

  const applyAppearance = useCallback((next: AppearancePreferences) => {
    setAppearance(next);
  }, []);

  const toggleQuickMode = useCallback(() => {
    setAppearance((prev) => {
      const currentlyDark = prev.colorMode === 'system' ? getSystemDark() : prev.colorMode === 'dark';
      return { ...prev, colorMode: currentlyDark ? 'light' : 'dark' };
    });
  }, []);

  const value = useMemo<ThemeContextValue>(
    () => ({
      designLanguage: appearance.designLanguage,
      colorMode: appearance.colorMode,
      resolvedMode,
      reducedMotion: appearance.reducedMotion,
      setDesignLanguage,
      setColorMode,
      setReducedMotion,
      applyAppearance,
      toggleQuickMode,
    }),
    [
      appearance.designLanguage,
      appearance.colorMode,
      appearance.reducedMotion,
      resolvedMode,
      setDesignLanguage,
      setColorMode,
      setReducedMotion,
      applyAppearance,
      toggleQuickMode,
    ],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used inside ThemeProvider.');
  }
  return ctx;
}

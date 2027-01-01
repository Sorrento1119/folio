import { useCallback, useEffect, useState } from 'react';

export type UiThemeMode = 'light' | 'dark';

const STORAGE_KEY = 'folio_ui_theme';

export function readStoredThemeMode(): UiThemeMode {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === 'dark' || raw === 'light') return raw;
  } catch {
    // ignore storage errors
  }
  return 'light';
}

export function applyThemeMode(mode: UiThemeMode): void {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute('data-theme', mode);
  document.documentElement.style.colorScheme = mode;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute('content', mode === 'dark' ? '#16181C' : '#FFFFFF');
  }
}

export function useThemeMode(): [UiThemeMode, () => void, (mode: UiThemeMode) => void] {
  const [theme, setThemeState] = useState<UiThemeMode>(() => readStoredThemeMode());

  useEffect(() => {
    applyThemeMode(theme);
    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  const setTheme = useCallback((mode: UiThemeMode) => {
    setThemeState(mode);
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  return [theme, toggleTheme, setTheme];
}

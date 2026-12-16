import { useEffect, useState } from 'react';
import type { ThemePreference } from '../storage/indexedDb';

export function applyThemeToDocument(theme: ThemePreference): void {
  const root = document.documentElement;
  const prefersDark =
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches;
  const isDark = theme === 'dark' || (theme === 'system' && prefersDark);
  root.classList.toggle('dark', isDark);
}

export function useTheme(
  initialTheme: ThemePreference,
  onPersistTheme: (theme: ThemePreference) => Promise<void>,
) {
  const [theme, setThemeState] = useState<ThemePreference>(initialTheme);

  useEffect(() => {
    setThemeState(initialTheme);
  }, [initialTheme]);

  useEffect(() => {
    applyThemeToDocument(theme);
    if (theme !== 'system' || typeof window === 'undefined') {
      return;
    }
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = () => applyThemeToDocument('system');
    media.addEventListener('change', handleChange);
    return () => media.removeEventListener('change', handleChange);
  }, [theme]);

  const setTheme = async (next: ThemePreference) => {
    setThemeState(next);
    applyThemeToDocument(next);
    await onPersistTheme(next);
  };

  return { theme, setTheme };
}

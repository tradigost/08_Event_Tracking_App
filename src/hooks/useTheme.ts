import { useEffect, useState } from 'react';

export type ThemeMode = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'kapiqr_theme_v1';

export function resolveInitialTheme(stored: string | null, prefersDark: boolean): ThemeMode {
  if (stored === 'dark') return 'dark';
  if (stored === 'light') return 'light';
  return prefersDark ? 'dark' : 'light';
}

export function getNextTheme(current: ThemeMode): ThemeMode {
  return current === 'dark' ? 'light' : 'dark';
}

export function applyThemeToDocument(theme: ThemeMode): void {
  if (typeof document === 'undefined') return;
  
  document.documentElement.classList.toggle('dark', theme === 'dark');
  document.documentElement.dataset.theme = theme;
  
  const metaThemeColor = document.querySelector('meta[name="theme-color"]') as HTMLMetaElement | null;
  if (metaThemeColor) {
    metaThemeColor.content = theme === 'dark' ? '#090E1A' : '#F8FAFC';
  }
}

export function useTheme() {
  const [theme, setTheme] = useState<ThemeMode>(() => {
    try {
      const stored = localStorage.getItem(THEME_STORAGE_KEY);
      const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
      return resolveInitialTheme(stored, prefersDark);
    } catch {
      const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
      return resolveInitialTheme(null, prefersDark);
    }
  });

  useEffect(() => {
    applyThemeToDocument(theme);
  }, [theme]);

  const setThemeHandler = (mode: ThemeMode) => {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, mode);
    } catch {
      // Ignore errors in localStorage
    }
    
    setTheme(mode);
    applyThemeToDocument(mode);
    
    // Dispatch custom event for synchronization
    window.dispatchEvent(new CustomEvent<ThemeMode>('kapiqr-theme-change', { detail: mode }));
  };

  const toggleTheme = () => {
    setThemeHandler(getNextTheme(theme));
  };

  useEffect(() => {
    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === THEME_STORAGE_KEY) {
        const newTheme = e.newValue as ThemeMode | null;
        if (newTheme === 'light' || newTheme === 'dark') {
          setTheme(newTheme);
          applyThemeToDocument(newTheme);
        }
      }
    };

    const handleThemeChange = (e: CustomEvent<ThemeMode>) => {
      setTheme(e.detail);
      applyThemeToDocument(e.detail);
    };

    window.addEventListener('storage', handleStorageChange);
    window.addEventListener('kapiqr-theme-change', handleThemeChange as EventListener);

    return () => {
      window.removeEventListener('storage', handleStorageChange);
      window.removeEventListener('kapiqr-theme-change', handleThemeChange as EventListener);
    };
  }, []);

  return {
    theme,
    isDark: theme === 'dark',
    setTheme: setThemeHandler,
    toggleTheme
  };
}

import { ColorSchemePreference } from '../types';

const STORAGE_KEY = 'color-scheme';

export function getStoredColorScheme(): ColorSchemePreference {
  try {
    const val = localStorage.getItem(STORAGE_KEY);
    if (val === 'light' || val === 'dark') return val;
  } catch {
    // Ignore storage access errors
  }
  return 'system';
}

export function getSystemColorScheme(): 'light' | 'dark' {
  if (typeof window === 'undefined' || !window.matchMedia) return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function applyColorScheme(pref: ColorSchemePreference): void {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  const metaContent = pref === 'system' ? 'light dark' : pref;
  if (meta) {
    meta.content = metaContent;
  }
  try {
    if (pref === 'system') {
      localStorage.removeItem(STORAGE_KEY);
    } else {
      localStorage.setItem(STORAGE_KEY, pref);
    }
  } catch {
    // Theme still applies to DOM even if storage is blocked
  }
}

export function subscribeColorSchemeStorage(
  onChange: (pref: ColorSchemePreference) => void
): () => void {
  const handler = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY) {
      const next = e.newValue === 'light' || e.newValue === 'dark' ? e.newValue : 'system';
      const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
      if (meta) {
        meta.content = next === 'system' ? 'light dark' : next;
      }
      onChange(next);
    }
  };
  window.addEventListener('storage', handler);
  return () => window.removeEventListener('storage', handler);
}

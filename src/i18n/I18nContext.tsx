import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { STORAGE_KEYS } from '../config/gameConfig.ts';
import { en } from './en.ts';
import { tr } from './tr.ts';
import type { Locale, TranslationDictionary } from './types.ts';

export const DEFAULT_LOCALE: Locale = 'tr';

const DICTIONARIES: Record<Locale, TranslationDictionary> = { tr, en };

export function getDictionary(locale: Locale): TranslationDictionary {
  return DICTIONARIES[locale] ?? DICTIONARIES[DEFAULT_LOCALE];
}

export function resolveInitialLocale(): Locale {
  if (typeof window === 'undefined') return DEFAULT_LOCALE;
  try {
    const stored = window.localStorage.getItem(STORAGE_KEYS.LOCALE);
    if (stored === 'tr' || stored === 'en') {
      return stored;
    }
  } catch {
    // Ignore storage access errors in privacy-restricted browsers
  }
  return DEFAULT_LOCALE;
}

interface I18nContextValue {
  locale: Locale;
  t: TranslationDictionary;
  setLocale: (nextLocale: Locale) => void;
}

const I18nContext = createContext<I18nContextValue>({
  locale: DEFAULT_LOCALE,
  t: tr,
  setLocale: () => {},
});

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(() => resolveInitialLocale());

  const setLocale = useCallback((nextLocale: Locale) => {
    setLocaleState(nextLocale);
    try {
      window.localStorage.setItem(STORAGE_KEYS.LOCALE, nextLocale);
    } catch {
      // Ignore storage access errors
    }
  }, []);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      t: getDictionary(locale),
      setLocale,
    }),
    [locale, setLocale]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}

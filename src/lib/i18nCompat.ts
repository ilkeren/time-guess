// Pure dictionary lookup without React imports so formatters.ts stays directly testable in Node.
import { en } from '../i18n/en.ts';
import { tr } from '../i18n/tr.ts';
import type { Locale, TranslationDictionary } from '../i18n/types.ts';

export type { Locale };

export function getDictionary(locale: Locale): TranslationDictionary {
  return locale === 'en' ? en : tr;
}

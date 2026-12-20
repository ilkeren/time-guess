import { useI18n } from '../../i18n/I18nContext.tsx';
import type { Locale } from '../../i18n/types.ts';

const OPTIONS: { value: Locale; shortLabel: string; ariaKey: 'tr' | 'en' }[] = [
  { value: 'tr', shortLabel: 'TR', ariaKey: 'tr' },
  { value: 'en', shortLabel: 'EN', ariaKey: 'en' },
];

export function LanguageSwitcher() {
  const { locale, setLocale, t } = useI18n();

  return (
    <div
      role="group"
      aria-label={t.language.label}
      className="inline-flex items-center rounded-[10px] border border-white/15 bg-white/[0.07] p-0.5 gap-0.5 shrink-0"
    >
      {OPTIONS.map((option) => {
        const active = locale === option.value;
        return (
          <button
            key={option.value}
            type="button"
            lang={option.value}
            aria-label={t.language[option.ariaKey]}
            aria-pressed={active}
            onClick={() => setLocale(option.value)}
            className={[
              'h-7 min-w-[34px] rounded-[8px] px-2 text-[11px] font-bold tracking-[0.06em] transition-[background-color,color] duration-150 select-none',
              active
                ? 'bg-[#0057FF] text-white'
                : 'bg-transparent text-[#C8D6F4] hover:text-white hover:bg-white/10',
            ].join(' ')}
          >
            {option.shortLabel}
          </button>
        );
      })}
    </div>
  );
}

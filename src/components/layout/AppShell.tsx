import type { ReactNode } from 'react';
import { LiquidBackdrop } from './LiquidBackdrop.tsx';
import { LanguageSwitcher } from '../ui/LanguageSwitcher.tsx';

interface AppShellProps {
  topRight?: ReactNode;
  banner?: ReactNode;
  maxWidthClass?: string;
  screenKey?: string;
  calmBackdrop?: boolean;
  children: ReactNode;
}

export function AppShell({
  topRight,
  banner,
  maxWidthClass = 'max-w-[1280px]',
  screenKey,
  calmBackdrop = false,
  children,
}: AppShellProps) {
  return (
    <div className="relative min-h-dvh flex flex-col bg-[#111B36] text-[#F5F7FC]">
      <LiquidBackdrop calm={calmBackdrop} />

      <div className="relative z-10 min-h-dvh flex flex-col">
        <header className="w-full lg-glass-header pt-safe px-safe">
          <div
            className={`mx-auto flex min-h-14 sm:min-h-16 items-center justify-between gap-3 ${maxWidthClass}`}
          >
            <div className="flex items-center gap-2.5 shrink-0">
              <span
                className="relative flex h-8 w-8 items-center justify-center rounded-[10px] bg-[#17284B] border border-white/20 shadow-[0_6px_14px_rgba(0,0,0,0.3)]"
                aria-hidden="true"
              >
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none">
                  <circle
                    cx="12"
                    cy="13"
                    r="7"
                    stroke="#E8EFFF"
                    strokeOpacity="0.32"
                    strokeWidth="2.2"
                  />
                  <path
                    d="M12 6a7 7 0 0 1 6.58 4.6"
                    stroke="#0057FF"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                  />
                  <line
                    x1="12"
                    y1="13"
                    x2="15"
                    y2="9"
                    stroke="#FF6B4A"
                    strokeWidth="2"
                    strokeLinecap="round"
                  />
                  <circle cx="12" cy="13" r="1.4" fill="#FF6B4A" />
                </svg>
              </span>
              <span className="font-display text-sm sm:text-[15px] font-extrabold tracking-[0.06em] uppercase whitespace-nowrap">
                <span className="text-white">Time </span>
                <span className="text-[#7FB0FF]">Guess</span>
              </span>
            </div>

            <div className="flex items-center gap-2 sm:gap-3 min-w-0 shrink-0">
              <LanguageSwitcher />
              {topRight}
            </div>
          </div>
        </header>

        {banner ? (
          <div className="w-full px-safe pt-3">
            <div className={`mx-auto ${maxWidthClass}`}>{banner}</div>
          </div>
        ) : null}

        <main className="flex-1 flex flex-col px-safe py-5 sm:py-8 lg:py-10 pb-safe">
          <div
            key={screenKey}
            className={`mx-auto w-full flex-1 flex flex-col anim-screen-enter ${maxWidthClass}`}
          >
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}

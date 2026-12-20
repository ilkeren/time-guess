import type { ReactNode } from 'react';

type BadgeTone =
  | 'neutral'
  | 'cobalt'
  | 'coral'
  | 'navy'
  | 'accent'
  | 'success'
  | 'warning'
  | 'danger';

interface BadgeProps {
  tone?: BadgeTone;
  children: ReactNode;
  className?: string;
}

const toneClasses: Record<BadgeTone, string> = {
  neutral: 'bg-white/10 text-[#C8D6F4] border border-white/15',
  cobalt: 'bg-[#0057FF] text-white',
  coral: 'bg-[#FF6B4A] text-[#111B36]',
  navy: 'bg-[#17284B] text-white border border-white/15',
  accent: 'bg-[#0057FF]/25 text-[#D8E7FF] border border-[#7FB0FF]/35',
  success: 'bg-[#127A4E]/30 text-[#6EE7B7] border border-[#6EE7B7]/30',
  warning: 'bg-[#9A5B06]/30 text-[#FCD34D] border border-[#FCD34D]/30',
  danger: 'bg-[#C62828]/30 text-[#FCA5A5] border border-[#FCA5A5]/30',
};

export function Badge({ tone = 'neutral', children, className = '' }: BadgeProps) {
  return (
    <span
      className={[
        'inline-flex items-center gap-1 rounded-[8px] px-2.5 py-1 text-[11px] font-bold tracking-[0.06em] uppercase whitespace-nowrap',
        toneClasses[tone],
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {children}
    </span>
  );
}

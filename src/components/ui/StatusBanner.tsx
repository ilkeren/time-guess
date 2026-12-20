import type { ReactNode } from 'react';
import { AlertCircle, CheckCircle2, Info, WifiOff } from 'lucide-react';

type BannerTone = 'error' | 'warning' | 'info' | 'success';

interface StatusBannerProps {
  tone: BannerTone;
  children: ReactNode;
  action?: ReactNode;
}

const styles: Record<BannerTone, { container: string; icon: typeof Info }> = {
  error: {
    container: 'bg-[#C62828]/22 text-[#FEE2E2] border-[#FCA5A5]/30 border-l-[#FCA5A5]',
    icon: AlertCircle,
  },
  warning: {
    container: 'bg-[#9A5B06]/24 text-[#FEF3C7] border-[#FCD34D]/30 border-l-[#FCD34D]',
    icon: WifiOff,
  },
  info: {
    container: 'bg-[#0057FF]/18 text-[#E8EFFF] border-[#7FB0FF]/30 border-l-[#7FB0FF]',
    icon: Info,
  },
  success: {
    container: 'bg-[#127A4E]/24 text-[#D1FAE5] border-[#6EE7B7]/30 border-l-[#6EE7B7]',
    icon: CheckCircle2,
  },
};

export function StatusBanner({ tone, children, action }: StatusBannerProps) {
  const { container, icon: Icon } = styles[tone];

  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={`flex items-start gap-2.5 rounded-[12px] border border-l-4 px-3.5 py-2.5 text-xs font-medium leading-relaxed ${container}`}
    >
      <Icon className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
      <div className="flex-1 min-w-0">{children}</div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

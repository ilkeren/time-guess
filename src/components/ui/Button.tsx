import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Loader2 } from 'lucide-react';

type ButtonVariant =
  | 'primary'
  | 'coral'
  | 'navy'
  | 'secondary'
  | 'inset'
  | 'ghost'
  | 'danger'
  | 'success';
type ButtonSize = 'sm' | 'md' | 'lg';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  fullWidth?: boolean;
  leftIcon?: ReactNode;
}

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    'bg-[#0057FF] text-white font-semibold shadow-[var(--shadow-cobalt)] hover:bg-[#1A6BFF] active:bg-[#0046D1] active:translate-y-[1px]',
  coral:
    'bg-[#FF6B4A] text-[#111B36] font-bold shadow-[var(--shadow-coral)] hover:bg-[#FF7D60] active:bg-[#E05334] active:translate-y-[1px]',
  navy:
    'bg-[#17284B]/90 text-white border border-white/20 font-semibold shadow-[var(--shadow-navy)] hover:bg-[#203563] active:translate-y-[1px]',
  secondary:
    'bg-white/10 text-white border border-white/20 font-semibold hover:bg-white/[0.16] hover:border-white/30 active:translate-y-[1px]',
  inset:
    'bg-[#0057FF]/25 text-white border-2 border-[#7FB0FF] font-semibold hover:bg-[#0057FF]/35 active:translate-y-[1px]',
  ghost:
    'bg-transparent text-[#C8D6F4] hover:text-white hover:bg-white/10 font-semibold',
  danger:
    'bg-[#C62828]/25 text-[#FCA5A5] border border-[#FCA5A5]/30 font-semibold hover:bg-[#C62828]/35 active:translate-y-[1px]',
  success:
    'bg-[#127A4E] text-white font-semibold shadow-[0_8px_20px_rgba(18,122,78,0.32)] hover:bg-[#158F5B] active:translate-y-[1px]',
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: 'min-h-9 px-3.5 py-1.5 text-[13px] rounded-[10px] gap-1.5',
  md: 'min-h-11 px-4 py-2 text-sm rounded-[12px] gap-2',
  lg: 'min-h-[52px] px-5 py-2.5 text-[15px] rounded-[14px] gap-2',
};

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  fullWidth = false,
  leftIcon,
  disabled,
  className = '',
  children,
  type = 'button',
  ...rest
}: ButtonProps) {
  const isDisabled = disabled || loading;

  return (
    <button
      type={type}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      className={[
        'inline-flex items-center justify-center text-center leading-tight select-none',
        'transition-[background-color,border-color,box-shadow,transform,opacity,color] duration-150 ease-[cubic-bezier(0.4,0,0.2,1)]',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7FB0FF]',
        'disabled:opacity-50 disabled:cursor-not-allowed disabled:transform-none disabled:shadow-none',
        variantClasses[variant],
        sizeClasses[size],
        fullWidth ? 'w-full' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...rest}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" /> : leftIcon}
      <span>{children}</span>
    </button>
  );
}

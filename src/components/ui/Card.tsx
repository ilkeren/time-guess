import type { HTMLAttributes, ReactNode } from 'react';

type CardVariant = 'raised' | 'dark' | 'blue' | 'coral' | 'inset' | 'flat';

interface CardProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
  padded?: boolean;
  variant?: CardVariant;
  interactive?: boolean;
}

const variantClasses: Record<CardVariant, string> = {
  raised: 'lg-glass',
  dark: 'lg-glass',
  blue: 'lg-glass-blue',
  coral: 'lg-glass-coral',
  inset: 'lg-glass-inset',
  flat: 'lg-glass-inset',
};

export function Card({
  children,
  padded = true,
  variant = 'raised',
  interactive = false,
  className = '',
  ...rest
}: CardProps) {
  return (
    <div
      className={[
        'rounded-[22px]',
        variantClasses[variant],
        interactive ? 'lg-glass-interactive' : '',
        padded ? 'p-5 sm:p-6' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...rest}
    >
      {children}
    </div>
  );
}

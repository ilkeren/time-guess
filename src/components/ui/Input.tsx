import { forwardRef, useId, type InputHTMLAttributes } from 'react';

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  hint?: string;
  error?: string | null;
  mono?: boolean;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { label, hint, error, mono = false, className = '', id, ...rest },
  ref
) {
  const generatedId = useId();
  const inputId = id ?? rest.name ?? generatedId;
  const errorId = `${inputId}-error`;
  const hintId = `${inputId}-hint`;

  return (
    <div className="w-full space-y-1.5">
      {label ? (
        <label
          htmlFor={inputId}
          className="block text-[11px] font-bold tracking-[0.12em] uppercase text-[#C8D6F4]"
        >
          {label}
        </label>
      ) : null}

      <input
        ref={ref}
        id={inputId}
        aria-invalid={Boolean(error) || undefined}
        aria-describedby={error ? errorId : hint ? hintId : undefined}
        className={[
          'lg-glass-inset w-full h-12 rounded-[12px] px-4 text-white placeholder:text-[#9EB4E0]/75',
          'transition-[border-color,box-shadow,background-color] duration-150 focus:outline-none',
          error
            ? 'border-2 border-[#FCA5A5] focus:ring-2 focus:ring-[#FCA5A5]/25'
            : mono
              ? 'border-2 border-white/25 focus:border-[#7FB0FF] focus:ring-2 focus:ring-[#0057FF]/30'
              : 'border border-white/18 focus:border-[#7FB0FF] focus:ring-2 focus:ring-[#0057FF]/30',
          mono
            ? 'tabular-nums-mono tracking-[0.26em] uppercase text-lg font-bold text-center'
            : 'text-[15px] font-medium',
          className,
        ]
          .filter(Boolean)
          .join(' ')}
        {...rest}
      />

      {error ? (
        <p id={errorId} className="text-xs font-semibold text-[#FCA5A5]" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p id={hintId} className="text-xs text-[#9EB4E0]">
          {hint}
        </p>
      ) : null}
    </div>
  );
});

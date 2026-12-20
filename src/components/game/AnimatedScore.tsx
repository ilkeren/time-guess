import { useEffect, useRef, useState } from 'react';

interface AnimatedScoreProps {
  value: number;
  durationMs?: number;
  className?: string;
}

export function AnimatedScore({
  value,
  durationMs = 460,
  className = '',
}: AnimatedScoreProps) {
  const [displayValue, setDisplayValue] = useState(0);
  const prevValueRef = useRef(0);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced || value === prevValueRef.current || durationMs <= 0) {
      prevValueRef.current = value;
      setDisplayValue(value);
      return;
    }

    const from = prevValueRef.current;
    const delta = value - from;
    const startTime = performance.now();
    let frameId = 0;

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      // Cubic ease-out for crisp numeric settle
      const eased = 1 - Math.pow(1 - progress, 3);
      const next = Math.round(from + delta * eased);
      setDisplayValue(next);

      if (progress < 1) {
        frameId = window.requestAnimationFrame(tick);
      } else {
        prevValueRef.current = value;
      }
    };

    frameId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(frameId);
      prevValueRef.current = value;
    };
  }, [value, durationMs]);

  return <span className={`tabular-nums-mono ${className}`}>{displayValue}</span>;
}

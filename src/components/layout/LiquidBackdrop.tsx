import { memo } from 'react';

interface LiquidBackdropProps {
  calm?: boolean;
}

export const LiquidBackdrop = memo(function LiquidBackdrop({
  calm = false,
}: LiquidBackdropProps) {
  const pausedClass = calm ? ' lg-orb-paused' : '';

  return (
    <div className="lg-orb-layer select-none" aria-hidden="true">
      <div className={`lg-orb lg-orb-cobalt${pausedClass}`} />
      <div className={`lg-orb lg-orb-coral${pausedClass}`} />
      <div className={`lg-orb lg-orb-accent hidden md:block${pausedClass}`} />
    </div>
  );
});

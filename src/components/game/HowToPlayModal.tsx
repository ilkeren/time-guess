import { Modal } from '../ui/Modal.tsx';
import { Button } from '../ui/Button.tsx';
import { useI18n } from '../../i18n/I18nContext.tsx';

interface HowToPlayModalProps {
  open: boolean;
  onClose: () => void;
}

export function HowToPlayModal({ open, onClose }: HowToPlayModalProps) {
  const { t } = useI18n();

  const steps = [
    {
      number: '01',
      title: t.howToPlay.step1Title,
      description: t.howToPlay.step1Body,
      badgeClass: 'bg-[#0057FF] text-white',
    },
    {
      number: '02',
      title: t.howToPlay.step2Title,
      description: t.howToPlay.step2Body,
      badgeClass: 'bg-white/15 text-white border border-white/20',
    },
    {
      number: '03',
      title: t.howToPlay.step3Title,
      description: t.howToPlay.step3Body,
      badgeClass: 'bg-[#FF6B4A] text-[#111B36]',
    },
  ];

  return (
    <Modal open={open} onClose={onClose} title={t.howToPlay.title}>
      <div className="space-y-5">
        <div className="space-y-3">
          {steps.map((step) => (
            <div
              key={step.number}
              className="lg-glass-inset flex items-start gap-3.5 rounded-[14px] p-3.5"
            >
              <span
                className={`tabular-nums-mono inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] text-xs font-bold ${step.badgeClass}`}
              >
                {step.number}
              </span>
              <div className="space-y-1">
                <p className="font-display text-sm font-extrabold text-white">
                  {step.title}
                </p>
                <p className="text-xs leading-relaxed text-[#C8D6F4]">
                  {step.description}
                </p>
              </div>
            </div>
          ))}
        </div>

        <div className="lg-glass-inset grid grid-cols-3 divide-x divide-white/12 rounded-[14px] py-3.5 text-center">
          <div>
            <div className="tabular-nums-mono text-base font-bold text-white">3</div>
            <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#9EB4E0]">
              {t.howToPlay.roundsLabel}
            </div>
          </div>
          <div>
            <div className="tabular-nums-mono text-base font-bold text-[#FF947A]">1–15s</div>
            <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#9EB4E0]">
              {t.howToPlay.rangeLabel}
            </div>
          </div>
          <div>
            <div className="tabular-nums-mono text-base font-bold text-white">2–8</div>
            <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#9EB4E0]">
              {t.howToPlay.playersLabel}
            </div>
          </div>
        </div>

        <Button fullWidth variant="primary" onClick={onClose}>
          {t.common.close}
        </Button>
      </div>
    </Modal>
  );
}

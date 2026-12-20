import { memo, type CSSProperties } from 'react';
import { Check, Clock, Crown } from 'lucide-react';
import { useI18n } from '../../i18n/I18nContext.tsx';
import type { RoomPlayer } from '../../types/database.ts';

interface PlayerRowProps {
  player: RoomPlayer;
  isHost: boolean;
  isSelf: boolean;
  isOnline: boolean;
  index?: number;
}

export const PlayerRow = memo(function PlayerRow({
  player,
  isHost,
  isSelf,
  isOnline,
  index = 0,
}: PlayerRowProps) {
  const { t } = useI18n();
  const effectiveReady = isHost || player.is_ready;
  const initials = player.nickname.slice(0, 2).toLocaleUpperCase('tr-TR');

  const avatarClass = isSelf
    ? 'bg-[#0057FF] text-white'
    : isHost
      ? 'bg-[#FF6B4A] text-[#111B36]'
      : 'bg-white/12 text-white border border-white/15';

  return (
    <div
      style={{ '--stagger': Math.min(index, 8) } as CSSProperties}
      className={[
        'anim-list-item flex items-center justify-between gap-3 rounded-[14px] border p-3.5 transition-[border-color,background-color] duration-200',
        effectiveReady
          ? 'bg-white/[0.08] border-white/18 hover:bg-white/[0.11] hover:border-white/26'
          : 'bg-white/[0.04] border-white/12 hover:bg-white/[0.07]',
        isSelf ? 'ring-1 ring-[#7FB0FF]/45' : '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <div className="flex items-center gap-3 min-w-0">
        <div
          className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] text-xs font-bold tabular-nums-mono ${avatarClass}`}
        >
          <span aria-hidden="true">{initials}</span>
          <span
            title={isOnline ? t.common.online : t.common.offline}
            aria-label={isOnline ? t.common.online : t.common.offline}
            className={[
              'absolute -right-0.5 -bottom-0.5 h-3 w-3 rounded-full border-2 border-[#17284B] transition-colors duration-200',
              isOnline ? 'bg-[#34D399]' : 'bg-[#64748B]',
            ].join(' ')}
          />
        </div>

        <div className="min-w-0 space-y-0.5">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="truncate text-sm font-bold text-white">
              {player.nickname}
            </span>
            {isSelf ? (
              <span className="rounded-[6px] bg-[#0057FF]/30 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.04em] text-[#D8E7FF] shrink-0">
                {t.common.you}
              </span>
            ) : null}
          </div>
          <div className="flex items-center gap-2 text-[11px] font-medium text-[#9EB4E0]">
            <span>{isOnline ? t.common.online : t.common.offline}</span>
            {isHost ? (
              <span className="inline-flex items-center gap-1 rounded-[6px] bg-[#FF6B4A] px-1.5 py-0.5 text-[10px] font-bold text-[#111B36] anim-phase-shift">
                <Crown className="h-3 w-3 shrink-0" aria-hidden="true" />
                {t.common.host}
              </span>
            ) : null}
          </div>
        </div>
      </div>

      <div className="shrink-0">
        {effectiveReady ? (
          <span
            key="ready"
            className="anim-submit-confirm inline-flex items-center gap-1 rounded-[8px] bg-[#127A4E]/35 border border-[#6EE7B7]/30 px-2.5 py-1 text-[11px] font-bold text-[#6EE7B7]"
          >
            <Check className="h-3.5 w-3.5" aria-hidden="true" />
            {t.common.ready}
          </span>
        ) : (
          <span
            key="waiting"
            className="inline-flex items-center gap-1 rounded-[8px] bg-white/10 border border-white/15 px-2.5 py-1 text-[11px] font-bold text-[#C8D6F4]"
          >
            <Clock className="h-3 w-3" aria-hidden="true" />
            {t.common.waiting}
          </span>
        )}
      </div>
    </div>
  );
});

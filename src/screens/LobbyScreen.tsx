import { useState, type CSSProperties } from 'react';
import {
  Check,
  Copy,
  Link2,
  LogOut,
  Play,
  RefreshCw,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { AppShell } from '../components/layout/AppShell.tsx';
import { Card } from '../components/ui/Card.tsx';
import { Button } from '../components/ui/Button.tsx';
import { StatusBanner } from '../components/ui/StatusBanner.tsx';
import { PlayerRow } from '../components/game/PlayerRow.tsx';
import { GAME_CONFIG } from '../config/gameConfig.ts';
import { useI18n } from '../i18n/I18nContext.tsx';
import { buildInviteUrl, getStartReadiness } from '../lib/formatters.ts';
import type { RoomStateSnapshot } from '../types/database.ts';
import type { ConnectionStatus } from '../types/game.ts';

interface LobbyScreenProps {
  roomState: RoomStateSnapshot;
  userId: string;
  onlineUserIds: Set<string>;
  hasPresenceSynced: boolean;
  connectionStatus: ConnectionStatus;
  canClaimHost: boolean;
  realtimeError: string | null;
  onToggleReady: (nextReady: boolean) => Promise<void>;
  onStartGame: () => Promise<void>;
  onLeaveRoom: () => Promise<void>;
  onClaimHost: () => Promise<void>;
  onResync: () => Promise<void>;
}

export function LobbyScreen({
  roomState,
  userId,
  onlineUserIds,
  hasPresenceSynced,
  connectionStatus,
  canClaimHost,
  realtimeError,
  onToggleReady,
  onStartGame,
  onLeaveRoom,
  onClaimHost,
  onResync,
}: LobbyScreenProps) {
  const { locale, t } = useI18n();
  const { room, players } = roomState;
  const isHost = room.host_user_id === userId;
  const currentPlayer = players.find((player) => player.user_id === userId);
  const readiness = getStartReadiness(players, room.host_user_id, locale);
  const readyCount = players.filter(
    (p) => p.status !== 'left' && (p.user_id === room.host_user_id || p.is_ready)
  ).length;
  const capacityRatio = Math.min(1, players.length / GAME_CONFIG.MAX_PLAYERS);

  const [copiedType, setCopiedType] = useState<'code' | 'link' | null>(null);
  const [busyAction, setBusyAction] = useState<'ready' | 'start' | 'leave' | 'claim' | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  async function copyText(value: string, type: 'code' | 'link') {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedType(type);
      window.setTimeout(() => {
        setCopiedType((current) => (current === type ? null : current));
      }, 1800);
    } catch {
      setActionError(t.lobby.clipboardDenied);
    }
  }

  async function handleToggleReady() {
    if (!currentPlayer || isHost) return;
    setActionError(null);
    setBusyAction('ready');
    try {
      await onToggleReady(!currentPlayer.is_ready);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleStartClick() {
    if (!isHost || !readiness.canStart) return;
    setActionError(null);
    setBusyAction('start');
    try {
      await onStartGame();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleLeave() {
    setActionError(null);
    setBusyAction('leave');
    try {
      await onLeaveRoom();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
      setBusyAction(null);
    }
  }

  async function handleClaimHost() {
    setActionError(null);
    setBusyAction('claim');
    try {
      await onClaimHost();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction(null);
    }
  }

  const connectionBanner =
    connectionStatus === 'offline' || connectionStatus === 'reconnecting' ? (
      <StatusBanner
        tone="warning"
        action={
          <button
            type="button"
            onClick={() => void onResync()}
            className="inline-flex items-center gap-1 rounded-[8px] px-2.5 py-1 text-[11px] font-bold bg-white/12 text-[#FEF3C7] hover:bg-white/20 transition-colors"
          >
            <RefreshCw className="h-3 w-3" aria-hidden="true" />
            {t.common.sync}
          </button>
        }
      >
        {connectionStatus === 'offline'
          ? t.lobby.offlineBanner
          : realtimeError || t.lobby.reconnectingBanner}
      </StatusBanner>
    ) : null;

  const matchSpecs = [
    { label: t.lobby.specRounds, value: `${GAME_CONFIG.TOTAL_ROUNDS}` },
    { label: t.lobby.specRange, value: '1.0–15.0s' },
    { label: t.lobby.specPrecision, value: '0.5s' },
    { label: t.lobby.specReveal, value: '3.0s' },
    { label: t.lobby.specPlayers, value: `${GAME_CONFIG.MIN_PLAYERS}–${GAME_CONFIG.MAX_PLAYERS}` },
  ];

  const quickRules = [
    { num: '01', title: t.howToPlay.step1Title, body: t.howToPlay.step1Body },
    { num: '02', title: t.howToPlay.step2Title, body: t.howToPlay.step2Body },
    { num: '03', title: t.howToPlay.step3Title, body: t.howToPlay.step3Body },
  ];

  return (
    <AppShell
      maxWidthClass="max-w-[1280px]"
      screenKey={`lobby-${room.id}`}
      banner={connectionBanner}
      topRight={
        <Button
          variant="ghost"
          size="sm"
          loading={busyAction === 'leave'}
          leftIcon={<LogOut className="h-4 w-4" aria-hidden="true" />}
          onClick={() => void handleLeave()}
        >
          {t.common.leave}
        </Button>
      }
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 xl:gap-8 items-start">
        {/* Main Column */}
        <div className="lg:col-span-8 space-y-6">
          {/* Focal Liquid Glass Room Code Plate */}
          <Card interactive className="rounded-[24px] p-5 sm:p-7 anim-surface-enter">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-white/14">
              <div className="space-y-0.5">
                <span className="font-display text-xs font-bold tracking-[0.16em] uppercase text-[#C8D6F4]">
                  {t.lobby.roomCodeLabel}
                </span>
                <p className="text-xs text-[#9EB4E0]">{t.lobby.shareHint}</p>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-[8px] bg-white/10 border border-white/15 px-2.5 py-1 text-[11px] font-bold text-[#E8EFFF]">
                <span
                  aria-hidden="true"
                  className={[
                    'h-2 w-2 rounded-full',
                    connectionStatus === 'connected' ? 'bg-[#34D399]' : 'bg-[#FF6B4A]',
                  ].join(' ')}
                />
                {connectionStatus === 'connected' ? t.common.connected : t.common.syncing}
              </span>
            </div>

            <div className="pt-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-5">
              <div>
                <div className="anim-room-code tabular-nums-mono text-[clamp(2.25rem,6vw,3.5rem)] font-bold leading-none tracking-[0.24em] text-white select-all">
                  {room.code}
                </div>
                <p className="mt-2 text-xs text-[#9EB4E0]">{t.lobby.codeHint}</p>
              </div>

              <div className="grid grid-cols-2 sm:flex sm:flex-col gap-2.5 sm:min-w-[180px]">
                <Button
                  variant="primary"
                  size="md"
                  leftIcon={
                    copiedType === 'code' ? (
                      <Check className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Copy className="h-4 w-4" aria-hidden="true" />
                    )
                  }
                  onClick={() => void copyText(room.code, 'code')}
                >
                  {copiedType === 'code' ? t.lobby.copied : t.lobby.copyCode}
                </Button>

                <Button
                  variant="coral"
                  size="md"
                  leftIcon={
                    copiedType === 'link' ? (
                      <Check className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Link2 className="h-4 w-4" aria-hidden="true" />
                    )
                  }
                  onClick={() => void copyText(buildInviteUrl(room.code), 'link')}
                >
                  {copiedType === 'link' ? t.lobby.linkCopied : t.lobby.inviteLink}
                </Button>
              </div>
            </div>
          </Card>

          {actionError ? <StatusBanner tone="error">{actionError}</StatusBanner> : null}

          {canClaimHost ? (
            <StatusBanner
              tone="warning"
              action={
                <Button
                  variant="secondary"
                  size="sm"
                  loading={busyAction === 'claim'}
                  leftIcon={<ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />}
                  onClick={() => void handleClaimHost()}
                >
                  {t.common.claimHost}
                </Button>
              }
            >
              {t.lobby.hostOfflineBanner}
            </StatusBanner>
          ) : null}

          {/* Players Roster Card */}
          <Card
            style={{ '--stagger': 1 } as CSSProperties}
            className="space-y-4 anim-surface-enter"
          >
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Users className="h-4 w-4 text-[#7FB0FF]" aria-hidden="true" />
                  <h2 className="font-display text-sm font-extrabold uppercase tracking-[0.08em] text-white">
                    {t.lobby.playersHeading}
                  </h2>
                </div>
                <span
                  key={players.length}
                  className="anim-count-pop tabular-nums-mono rounded-[8px] bg-[#0057FF]/25 border border-[#7FB0FF]/35 px-2.5 py-1 text-xs font-bold text-[#D8E7FF]"
                >
                  {players.length} / {GAME_CONFIG.MAX_PLAYERS}
                </span>
              </div>

              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/12" aria-hidden="true">
                <div
                  className="h-full w-full origin-left rounded-full bg-[#0057FF] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
                  style={{ transform: `scaleX(${capacityRatio})` }}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {players.map((player, index) => (
                <PlayerRow
                  key={player.id}
                  player={player}
                  index={index}
                  isHost={player.user_id === room.host_user_id}
                  isSelf={player.user_id === userId}
                  isOnline={
                    player.user_id === userId ||
                    (!hasPresenceSynced && connectionStatus !== 'offline') ||
                    onlineUserIds.has(player.user_id)
                  }
                />
              ))}
            </div>

            {players.length < GAME_CONFIG.MIN_PLAYERS ? (
              <p className="rounded-[12px] bg-[#FF6B4A]/14 border border-[#FF947A]/30 px-4 py-3 text-center text-xs font-semibold text-[#FFD5CA]">
                {t.lobby.invitePrompt}
              </p>
            ) : null}
          </Card>

          {/* Primary Match Action */}
          <Card
            style={{ '--stagger': 2 } as CSSProperties}
            className="space-y-3 anim-surface-enter"
          >
            {isHost ? (
              <>
                <Button
                  fullWidth
                  size="lg"
                  variant="primary"
                  loading={busyAction === 'start'}
                  disabled={!readiness.canStart || busyAction !== null}
                  leftIcon={<Play className="h-4 w-4" aria-hidden="true" />}
                  onClick={() => void handleStartClick()}
                >
                  {t.lobby.startGame}
                </Button>
                <p className="text-center text-xs font-medium text-[#C8D6F4]">
                  {readiness.canStart
                    ? t.lobby.allPlayersReady(readiness.activeCount)
                    : readiness.reason}
                </p>
              </>
            ) : (
              <>
                <Button
                  fullWidth
                  size="lg"
                  variant={currentPlayer?.is_ready ? 'inset' : 'primary'}
                  loading={busyAction === 'ready'}
                  leftIcon={<Check className="h-4 w-4" aria-hidden="true" />}
                  onClick={() => void handleToggleReady()}
                >
                  {currentPlayer?.is_ready ? t.lobby.readyCancel : t.lobby.readyUp}
                </Button>
                <p className="text-center text-xs font-medium text-[#C8D6F4]">
                  {currentPlayer?.is_ready
                    ? t.lobby.waitingForHostStart
                    : t.lobby.confirmReadyHint}
                </p>
              </>
            )}
          </Card>
        </div>

        {/* Secondary Sidebar */}
        <aside className="lg:col-span-4 space-y-5">
          {/* Readiness Status Highlight */}
          <Card
            variant={readiness.canStart ? 'blue' : 'coral'}
            interactive
            style={{ '--stagger': 1 } as CSSProperties}
            className="space-y-2.5 anim-surface-enter"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-sm font-extrabold text-white">
                {readiness.canStart ? t.lobby.statusReadyTitle : t.lobby.statusWaitingTitle}
              </h2>
              <span
                className={[
                  'tabular-nums-mono rounded-[8px] px-2.5 py-1 text-xs font-bold',
                  readiness.canStart
                    ? 'bg-[#0057FF] text-white'
                    : 'bg-[#FF6B4A] text-[#111B36]',
                ].join(' ')}
              >
                {readyCount}/{readiness.activeCount}
              </span>
            </div>
            <p className="text-xs leading-relaxed text-[#C8D6F4]">
              {readiness.canStart
                ? t.lobby.allPlayersReady(readiness.activeCount)
                : readiness.reason}
            </p>
          </Card>

          {/* Match Config Summary */}
          <Card
            style={{ '--stagger': 2 } as CSSProperties}
            className="space-y-3.5 anim-surface-enter"
          >
            <h2 className="font-display text-xs font-extrabold uppercase tracking-[0.14em] text-[#C8D6F4]">
              {t.lobby.matchConfigHeading}
            </h2>
            <div className="divide-y divide-white/12">
              {matchSpecs.map((spec) => (
                <div
                  key={spec.label}
                  className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0 text-sm"
                >
                  <span className="text-[#C8D6F4] font-medium">{spec.label}</span>
                  <span className="tabular-nums-mono font-bold text-white">
                    {spec.value}
                  </span>
                </div>
              ))}
            </div>
          </Card>

          {/* Quick Rules Reminder */}
          <Card
            style={{ '--stagger': 3 } as CSSProperties}
            className="space-y-3 anim-surface-enter"
          >
            <h2 className="font-display text-xs font-extrabold uppercase tracking-[0.14em] text-[#C8D6F4]">
              {t.lobby.rulesHeading}
            </h2>
            <div className="space-y-2.5">
              {quickRules.map((rule) => (
                <div key={rule.num} className="flex items-start gap-2.5">
                  <span className="tabular-nums-mono mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] bg-white/12 border border-white/15 text-[10px] font-bold text-white">
                    {rule.num}
                  </span>
                  <div className="space-y-0.5">
                    <p className="text-xs font-bold text-white">{rule.title}</p>
                    <p className="text-[11px] leading-relaxed text-[#C8D6F4]">{rule.body}</p>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </aside>
      </div>
    </AppShell>
  );
}

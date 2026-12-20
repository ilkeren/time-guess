import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Keyboard, Loader2, LogOut, RefreshCw, Users } from 'lucide-react';
import { AppShell } from '../components/layout/AppShell.tsx';
import { Button } from '../components/ui/Button.tsx';
import { Card } from '../components/ui/Card.tsx';
import { StatusBanner } from '../components/ui/StatusBanner.tsx';
import { useRoundPhase } from '../hooks/useRoundPhase.ts';
import { useI18n } from '../i18n/I18nContext.tsx';
import { formatTargetDisplayMs, mapSupabaseError } from '../lib/formatters.ts';
import { hasPlayerSubmittedRound } from '../lib/gameLogic.ts';
import { submitEstimate } from '../services/gameService.ts';
import type { RoomStateSnapshot } from '../types/database.ts';
import type { ClockSyncSnapshot, ConnectionStatus } from '../types/game.ts';

interface GameplayScreenProps {
  roomState: RoomStateSnapshot;
  userId: string;
  clockSync: ClockSyncSnapshot;
  connectionStatus: ConnectionStatus;
  realtimeError: string | null;
  onStateUpdate: (snapshot: RoomStateSnapshot) => void;
  onDeadlineRejected: (roundId: string) => void;
  onTimeoutDue: (roundId: string) => Promise<void>;
  onLeaveRoom: () => Promise<void>;
  onResync: () => Promise<void>;
}

export function GameplayScreen({
  roomState,
  userId,
  clockSync,
  connectionStatus,
  realtimeError,
  onStateUpdate,
  onDeadlineRejected,
  onTimeoutDue,
  onLeaveRoom,
  onResync,
}: GameplayScreenProps) {
  const { locale, t } = useI18n();
  const { room, players, current_round: round } = roomState;
  const activePlayers = players.filter((player) => player.status !== 'left');
  const currentPlayer = activePlayers.find((player) => player.user_id === userId);
  const serverMarkedSubmitted = Boolean(
    currentPlayer &&
      round &&
      hasPlayerSubmittedRound(currentPlayer, room.game_number, round.round_number)
  );

  const [localSubmitted, setLocalSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [rawSubmitError, setRawSubmitError] = useState<unknown>(null);
  const [deadlineRejected, setDeadlineRejected] = useState(false);
  const [leaving, setLeaving] = useState(false);

  // Ref locks prevent duplicate submission and drive the 3s progress bar with zero React re-renders
  const submitLockRef = useRef(false);
  const progressBarRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    submitLockRef.current = false;
    setLocalSubmitted(false);
    setSubmitting(false);
    setRawSubmitError(null);
    setDeadlineRejected(false);
  }, [round?.id]);

  const {
    phase,
    targetMs,
    targetLoading,
    targetError,
    timeoutError,
    timeoutRetrying,
    leadInSeconds,
    deadlineReached,
    captureElapsedMs,
  } = useRoundPhase({
    round,
    clockSync,
    progressBarRef,
    onTimeoutDue,
  });

  const hasSubmitted = localSubmitted || serverMarkedSubmitted;
  const isBlockedByDeadline = deadlineReached || deadlineRejected;

  const submittedCount = activePlayers.filter(
    (player) =>
      (round && hasPlayerSubmittedRound(player, room.game_number, round.round_number)) ||
      (player.user_id === userId && localSubmitted)
  ).length;

  const submissionRatio =
    activePlayers.length > 0 ? Math.min(1, submittedCount / activePlayers.length) : 0;

  const pendingNames = activePlayers
    .filter(
      (player) =>
        !(round && hasPlayerSubmittedRound(player, room.game_number, round.round_number)) &&
        !(player.user_id === userId && localSubmitted)
    )
    .map((player) => player.nickname);

  const handleSubmit = useCallback(async () => {
    if (
      !round ||
      phase !== 'estimating' ||
      hasSubmitted ||
      isBlockedByDeadline ||
      submitLockRef.current
    ) {
      return;
    }

    submitLockRef.current = true;
    const elapsedMs = captureElapsedMs();
    setSubmitting(true);
    setLocalSubmitted(true);
    setRawSubmitError(null);

    try {
      const result = await submitEstimate(round.id, elapsedMs);

      if (!result.accepted) {
        setLocalSubmitted(false);
        if (result.deadline_exceeded === true) {
          setDeadlineRejected(true);
          setRawSubmitError(result.error_code ?? 'ROUND_DEADLINE_EXCEEDED');
          onDeadlineRejected(round.id);
        }
        // Immediately transition without delay so results appear promptly
        onStateUpdate(result.state);
        return;
      }

      onStateUpdate(result.state);
    } catch (err) {
      const rawMsg =
        err instanceof Error ? err.message : typeof err === 'string' ? err : '';
      if (rawMsg.includes('ROUND_DEADLINE_EXCEEDED')) {
        setLocalSubmitted(false);
        setDeadlineRejected(true);
        onDeadlineRejected(round.id);
        void onResync();
        setRawSubmitError(err);
      } else if (rawMsg.includes('ROUND_ALREADY_FINISHED')) {
        setLocalSubmitted(false);
        void onResync();
      } else {
        submitLockRef.current = false;
        setLocalSubmitted(false);
        setRawSubmitError(err);
      }
    } finally {
      setSubmitting(false);
    }
  }, [
    round,
    phase,
    hasSubmitted,
    isBlockedByDeadline,
    captureElapsedMs,
    onDeadlineRejected,
    onStateUpdate,
    onResync,
  ]);

  // Desktop keyboard support: Space or Enter triggers estimate (no auto-repeat)
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.repeat) return;
      if (event.code !== 'Space' && event.code !== 'Enter') return;
      if (phase !== 'estimating' || hasSubmitted || isBlockedByDeadline) return;

      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        return;
      }

      event.preventDefault();
      void handleSubmit();
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [phase, hasSubmitted, isBlockedByDeadline, handleSubmit]);

  async function handleLeave() {
    setLeaving(true);
    try {
      await onLeaveRoom();
    } catch {
      setLeaving(false);
    }
  }

  const submitError = rawSubmitError ? mapSupabaseError(rawSubmitError, locale) : null;
  const formattedTimeoutError = timeoutError ? mapSupabaseError(timeoutError, locale) : null;

  const phaseLabel = hasSubmitted
    ? t.gameplay.phaseSubmitted
    : phase === 'lead_in'
      ? t.gameplay.phaseLeadIn
      : phase === 'displaying'
        ? t.gameplay.phaseReveal
        : t.gameplay.phaseEstimate;

  const phaseBadgeClass = hasSubmitted
    ? 'bg-[#127A4E] text-white'
    : phase === 'displaying' || phase === 'lead_in'
      ? 'bg-[#FF6B4A] text-[#111B36]'
      : 'bg-white/10 text-[#E8EFFF] border border-white/15';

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
          ? t.gameplay.offlineBanner
          : realtimeError || t.gameplay.reconnectingBanner}
      </StatusBanner>
    ) : null;

  return (
    <AppShell
      maxWidthClass="max-w-[1280px]"
      screenKey={`round-${round?.id ?? room.current_round}`}
      calmBackdrop={phase === 'estimating'}
      banner={connectionBanner}
      topRight={
        <div className="flex items-center gap-2">
          <span className="tabular-nums-mono rounded-[8px] bg-[#0057FF]/25 border border-[#7FB0FF]/35 px-2.5 py-1 text-xs font-bold text-[#D8E7FF] whitespace-nowrap">
            {t.common.roundCounter(room.current_round, room.total_rounds)}
          </span>
          <Button
            variant="ghost"
            size="sm"
            loading={leaving}
            leftIcon={<LogOut className="h-4 w-4" aria-hidden="true" />}
            onClick={() => void handleLeave()}
          >
            {t.common.leave}
          </Button>
        </div>
      }
    >
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-stretch landscape-compact-stage">
        {/* Main Liquid Glass Arena Stage */}
        <div className="lg:col-span-8 flex flex-col gap-4 sm:gap-5">
          <Card
            padded={false}
            className="flex-1 flex flex-col justify-between rounded-[24px] p-5 sm:p-8 lg:p-10 min-h-[300px] sm:min-h-[380px]"
          >
            {/* Arena Top Bar */}
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="tabular-nums-mono rounded-[8px] bg-[#0057FF] px-3 py-1 text-xs font-bold text-white">
                  {t.gameplay.roundProgressLabel} {room.current_round}/{room.total_rounds}
                </span>
              </div>
              <span
                key={phaseLabel}
                className={`anim-phase-shift rounded-[8px] px-3 py-1 text-xs font-bold uppercase tracking-[0.08em] ${phaseBadgeClass}`}
              >
                {phaseLabel}
              </span>
            </div>

            {/* Center Chronometer Stage */}
            <div className="flex-1 flex flex-col items-center justify-center text-center py-6 sm:py-8">
              {!round ? (
                <div className="space-y-3">
                  <Loader2 className="h-7 w-7 animate-spin text-[#7FB0FF] mx-auto" aria-hidden="true" />
                  <p className="text-sm text-[#C8D6F4]">{t.gameplay.syncingRound}</p>
                </div>
              ) : phase === 'lead_in' ? (
                <div className="space-y-5 anim-surface-enter">
                  <p className="font-display text-xs font-bold tracking-[0.18em] uppercase text-[#C8D6F4]">
                    {t.gameplay.roundGetReady(room.current_round)}
                  </p>
                  <div className="mx-auto flex h-32 w-32 sm:h-40 sm:w-40 items-center justify-center rounded-full border-4 border-[#0057FF]/55 bg-[#17284B]/70">
                    <div className="flex h-24 w-24 sm:h-30 sm:w-30 items-center justify-center rounded-full border-2 border-[#FF6B4A]/80 bg-[#111B36]/85">
                      <span
                        key={leadInSeconds}
                        className="anim-digit-tick tabular-nums-mono text-5xl sm:text-6xl font-bold tracking-[-0.04em] text-white"
                      >
                        {leadInSeconds}
                      </span>
                    </div>
                  </div>
                  <p className="text-sm text-[#C8D6F4]">{t.gameplay.targetAppearsHint}</p>
                </div>
              ) : phase === 'displaying' ? (
                <div className="w-full max-w-lg space-y-6 anim-phase-shift">
                  <p className="font-display text-xs font-bold tracking-[0.2em] uppercase text-[#FF947A]">
                    {t.gameplay.targetDurationLabel}
                  </p>

                  <div className="lg-glass-inset rounded-[24px] border-[#7FB0FF]/35 px-6 py-8 sm:py-12">
                    <div className="anim-target-reveal tabular-nums-mono text-[clamp(4.25rem,14vw,8rem)] font-bold leading-none tracking-[-0.04em] text-white select-none">
                      {targetMs !== null ? (
                        formatTargetDisplayMs(targetMs)
                      ) : targetLoading ? (
                        <span className="text-[#9EB4E0]/60">--.-s</span>
                      ) : (
                        <span className="text-[#9EB4E0]/60">--.-s</span>
                      )}
                    </div>

                    {/* 3-second reveal bar driven strictly via ref (GPU scaleX, never controls timing) */}
                    <div
                      className="mx-auto mt-7 h-2.5 w-64 max-w-full overflow-hidden rounded-full bg-white/12"
                      aria-hidden="true"
                    >
                      <div
                        ref={progressBarRef}
                        className="h-full w-full rounded-full bg-[#FF6B4A] origin-left will-change-transform"
                        style={{ transform: 'scaleX(1)' }}
                      />
                    </div>
                  </div>

                  <p className="text-sm text-[#C8D6F4]">
                    {targetError ? t.gameplay.targetFetchError : t.gameplay.memorizeHint}
                  </p>
                </div>
              ) : hasSubmitted ? (
                <div className="space-y-4 anim-submit-confirm">
                  <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-[18px] bg-[#127A4E] text-white shadow-[0_10px_24px_rgba(18,122,78,0.38)]">
                    <Check className="h-8 w-8" aria-hidden="true" />
                  </div>

                  <div className="space-y-2">
                    <h2 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
                      {t.gameplay.estimateRecorded}
                    </h2>
                    <p className="max-w-sm mx-auto text-sm leading-relaxed text-[#C8D6F4]">
                      {pendingNames.length > 0
                        ? t.gameplay.waitingForPlayers(pendingNames.join(', '))
                        : t.gameplay.revealingResults}
                    </p>
                  </div>

                  {deadlineReached ? (
                    <p className="text-xs font-bold text-[#FF947A]">
                      {t.gameplay.deadlineReachedFinalizing}
                    </p>
                  ) : null}
                </div>
              ) : (
                /* Intentionally calm & completely static — zero pulsing or rhythmic distraction */
                <div className="space-y-4">
                  <div className="lg-glass-inset mx-auto max-w-md rounded-[24px] px-8 py-12">
                    <p className="font-display text-xs font-bold tracking-[0.2em] uppercase text-[#9EB4E0] mb-2.5">
                      {t.gameplay.countingLabel}
                    </p>
                    <div className="font-display text-2xl sm:text-4xl font-extrabold tracking-tight text-white">
                      {t.gameplay.countInSilence}
                    </div>
                  </div>
                  <p className="text-sm text-[#C8D6F4]">
                    {isBlockedByDeadline
                      ? t.gameplay.deadlineReachedFinalizing
                      : t.gameplay.pressStopHint}
                  </p>
                </div>
              )}
            </div>

            {/* Subtle Round Step Dots */}
            <div className="flex items-center justify-center gap-2" aria-hidden="true">
              {Array.from({ length: room.total_rounds }, (_, idx) => {
                const roundNum = idx + 1;
                const isCurrent = roundNum === room.current_round;
                const isPast = roundNum < room.current_round;
                return (
                  <span
                    key={roundNum}
                    className={[
                      'h-1.5 rounded-full transition-[width,background-color] duration-200',
                      isCurrent
                        ? 'w-10 bg-[#FF6B4A]'
                        : isPast
                          ? 'w-5 bg-[#0057FF]'
                          : 'w-5 bg-white/20',
                    ].join(' ')}
                  />
                );
              })}
            </div>
          </Card>

          {/* Lower Ergonomic Thumb-Zone Stop Trigger */}
          <div className="space-y-3">
            {submitError ? <StatusBanner tone="error">{submitError}</StatusBanner> : null}
            {!submitError && formattedTimeoutError ? (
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
                {formattedTimeoutError}
              </StatusBanner>
            ) : !submitError && timeoutRetrying ? (
              <StatusBanner tone="info">{t.gameplay.timeoutRetryNotice}</StatusBanner>
            ) : null}

            <button
              type="button"
              disabled={
                phase !== 'estimating' || hasSubmitted || submitting || isBlockedByDeadline
              }
              aria-busy={submitting || undefined}
              onPointerDown={(event) => {
                if (event.button !== 0 && event.pointerType === 'mouse') return;
                event.preventDefault();
                void handleSubmit();
              }}
              onClick={(event) => {
                if (event.detail === 0) {
                  void handleSubmit();
                }
              }}
              className={[
                'landscape-compact-trigger w-full h-[88px] sm:h-24 rounded-[20px] text-base sm:text-lg font-bold tracking-wide',
                'flex flex-col items-center justify-center gap-1 select-none touch-manipulation',
                'transition-[background-color,box-shadow,transform,color,border-color] duration-150',
                'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7FB0FF]',
                hasSubmitted
                  ? 'bg-[#127A4E]/30 border-2 border-[#6EE7B7]/45 text-[#6EE7B7] cursor-default'
                  : phase === 'estimating' && !isBlockedByDeadline
                    ? 'bg-[#0057FF] text-white shadow-[var(--shadow-cobalt)] hover:bg-[#1A6BFF] active:bg-[#0046D1] active:translate-y-[1px]'
                    : 'bg-white/[0.08] border border-white/15 text-[#9EB4E0] cursor-not-allowed',
              ].join(' ')}
            >
              {submitting ? (
                <span className="inline-flex items-center gap-2">
                  <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                  {t.gameplay.recording}
                </span>
              ) : hasSubmitted ? (
                <span className="inline-flex items-center gap-2">
                  <Check className="h-5 w-5" aria-hidden="true" />
                  {t.gameplay.submitted}
                </span>
              ) : phase === 'estimating' && !isBlockedByDeadline ? (
                <>
                  <span className="font-display text-xl sm:text-2xl font-extrabold">
                    {t.gameplay.stopButton}
                  </span>
                  <span className="text-xs font-medium text-white/90">
                    {t.gameplay.stopHint}
                  </span>
                </>
              ) : isBlockedByDeadline ? (
                t.gameplay.deadlineReachedFinalizing
              ) : phase === 'displaying' ? (
                t.gameplay.watchTarget
              ) : (
                t.gameplay.getReadyButton
              )}
            </button>
          </div>
        </div>

        {/* Right Live Submission Status Rail */}
        <aside className="lg:col-span-4 flex flex-col gap-4">
          <Card className="flex-1 flex flex-col gap-4">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Users className="h-4 w-4 text-[#7FB0FF]" aria-hidden="true" />
                  <h2 className="font-display text-xs font-extrabold uppercase tracking-[0.14em] text-[#C8D6F4]">
                    {t.gameplay.playerStatusHeading}
                  </h2>
                </div>
                <span
                  key={submittedCount}
                  className="anim-count-pop tabular-nums-mono rounded-[8px] bg-[#0057FF]/25 border border-[#7FB0FF]/35 px-2.5 py-1 text-xs font-bold text-[#D8E7FF]"
                >
                  {submittedCount}/{activePlayers.length}
                </span>
              </div>

              <div className="h-2 w-full overflow-hidden rounded-full bg-white/12" aria-hidden="true">
                <div
                  className="h-full w-full origin-left rounded-full bg-[#0057FF] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
                  style={{ transform: `scaleX(${submissionRatio})` }}
                />
              </div>

              <p className="tabular-nums-mono text-xs font-semibold text-[#C8D6F4]">
                {t.gameplay.submittedCount(submittedCount, activePlayers.length)}
              </p>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-1 gap-2">
              {activePlayers.map((player) => {
                const submitted = Boolean(
                  (round &&
                    hasPlayerSubmittedRound(player, room.game_number, round.round_number)) ||
                    (player.user_id === userId && localSubmitted)
                );
                const isSelf = player.user_id === userId;

                return (
                  <div
                    key={player.id}
                    className={[
                      'flex items-center justify-between gap-2 rounded-[12px] border px-3 py-2.5 text-xs font-semibold transition-[background-color,border-color,color] duration-200',
                      submitted
                        ? 'bg-[#127A4E]/30 border-[#6EE7B7]/35 text-[#6EE7B7] anim-submit-confirm'
                        : 'bg-white/[0.06] border-white/12 text-[#C8D6F4]',
                    ].join(' ')}
                  >
                    <span className="truncate">
                      {player.nickname}
                      {isSelf ? ` (${t.common.you})` : ''}
                    </span>
                    {submitted ? (
                      <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    ) : (
                      <span
                        aria-hidden="true"
                        className="h-2 w-2 rounded-full bg-white/30 shrink-0"
                      />
                    )}
                  </div>
                );
              })}
            </div>
          </Card>

          <Card variant="blue" className="hidden lg:flex items-start gap-3">
            <Keyboard className="h-4 w-4 text-[#7FB0FF] shrink-0 mt-0.5" aria-hidden="true" />
            <p className="text-xs font-medium leading-relaxed text-[#E8EFFF]">
              {t.gameplay.keyboardHint}
            </p>
          </Card>
        </aside>
      </div>
    </AppShell>
  );
}

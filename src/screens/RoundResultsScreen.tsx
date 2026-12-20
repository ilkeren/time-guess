import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';
import {
  ArrowRight,
  Crown,
  Loader2,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Trophy,
} from 'lucide-react';
import { AppShell } from '../components/layout/AppShell.tsx';
import { AnimatedScore } from '../components/game/AnimatedScore.tsx';
import { Button } from '../components/ui/Button.tsx';
import { Card } from '../components/ui/Card.tsx';
import { StatusBanner } from '../components/ui/StatusBanner.tsx';
import { useI18n } from '../i18n/I18nContext.tsx';
import {
  formatEstimateMs,
  formatSignedDiffMs,
  formatTargetDisplayMs,
  mapSupabaseError,
} from '../lib/formatters.ts';
import { rankRoundSubmissions, wasRoundResolvedByDeadline } from '../lib/gameLogic.ts';
import { fetchRoundSubmissions } from '../services/gameService.ts';
import type { RoomStateSnapshot, RoundSubmission } from '../types/database.ts';
import type { ConnectionStatus } from '../types/game.ts';

interface RoundResultsScreenProps {
  roomState: RoomStateSnapshot;
  userId: string;
  connectionStatus: ConnectionStatus;
  canClaimHost: boolean;
  realtimeError: string | null;
  wasDeadlineRejected?: boolean;
  onAdvance: () => Promise<void>;
  onClaimHost: () => Promise<void>;
  onLeaveRoom: () => Promise<void>;
  onResync: () => Promise<void>;
}

export function RoundResultsScreen({
  roomState,
  userId,
  connectionStatus,
  canClaimHost,
  realtimeError,
  wasDeadlineRejected = false,
  onAdvance,
  onClaimHost,
  onLeaveRoom,
  onResync,
}: RoundResultsScreenProps) {
  const { locale, t } = useI18n();
  const { room, players, current_round: round } = roomState;
  const isHost = room.host_user_id === userId;
  const isFinalRound = room.current_round >= room.total_rounds;

  const [submissions, setSubmissions] = useState<RoundSubmission[]>([]);
  const [loading, setLoading] = useState(true);
  const [rawLoadError, setRawLoadError] = useState<unknown>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<'advance' | 'claim' | 'leave' | null>(null);

  const loadResults = useCallback(async () => {
    if (!round) return;
    setLoading(true);
    setRawLoadError(null);
    try {
      const rows = await fetchRoundSubmissions(round.id);
      setSubmissions(rows);
    } catch (err) {
      setRawLoadError(err);
    } finally {
      setLoading(false);
    }
  }, [round?.id]);

  useEffect(() => {
    void loadResults();
  }, [loadResults]);

  const ranked = useMemo(
    () => rankRoundSubmissions(submissions, players, round?.winner_user_ids ?? null),
    [submissions, players, round?.winner_user_ids]
  );

  const winners = useMemo(() => ranked.filter((entry) => entry.isWinner), [ranked]);

  const closestDiffMs = useMemo(() => {
    if (submissions.length === 0) return null;
    return submissions.reduce(
      (min, s) => Math.min(min, s.diff_ms),
      submissions[0].diff_ms
    );
  }, [submissions]);

  const loadError = rawLoadError ? mapSupabaseError(rawLoadError, locale) : null;

  const winnerLabel =
    winners.length === 0
      ? t.roundResults.noEstimates
      : winners.length === 1
        ? t.roundResults.singleWinner(winners[0].player.nickname)
        : t.roundResults.tieWinners(winners.map((w) => w.player.nickname).join(', '));

  const selfEntry = useMemo(
    () => ranked.find((entry) => entry.player.user_id === userId) ?? null,
    [ranked, userId]
  );

  const resolvedByDeadline = wasRoundResolvedByDeadline(round);
  const showDeadlineMissedBanner =
    !loading && !loadError && Boolean(selfEntry?.isDnf && (wasDeadlineRejected || resolvedByDeadline));

  async function handleAdvance() {
    setActionError(null);
    setBusyAction('advance');
    try {
      await onAdvance();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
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

  async function handleLeave() {
    setActionError(null);
    setBusyAction('leave');
    try {
      await onLeaveRoom();
    } catch {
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
          ? t.roundResults.offlineBanner
          : realtimeError || t.roundResults.reconnectingBanner}
      </StatusBanner>
    ) : null;

  return (
    <AppShell
      maxWidthClass="max-w-[1280px]"
      screenKey={`results-${round?.id ?? room.current_round}`}
      banner={connectionBanner}
      topRight={
        <div className="flex items-center gap-2">
          <span className="tabular-nums-mono rounded-[8px] bg-[#0057FF]/25 border border-[#7FB0FF]/35 px-2.5 py-1 text-xs font-bold text-[#D8E7FF] whitespace-nowrap">
            {t.common.roundCounter(room.current_round, room.total_rounds)}
          </span>
          <Button
            variant="ghost"
            size="sm"
            loading={busyAction === 'leave'}
            leftIcon={<LogOut className="h-4 w-4" aria-hidden="true" />}
            onClick={() => void handleLeave()}
          >
            {t.common.leave}
          </Button>
        </div>
      }
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 xl:gap-8 items-start">
        {/* Left Target Spotlight + Desktop Action */}
        <div className="lg:col-span-5 flex flex-col gap-5">
          <Card
            interactive
            className="rounded-[24px] p-6 sm:p-8 text-center space-y-5 anim-winner-reveal"
          >
            <div className="space-y-2.5">
              <p className="font-display text-xs font-bold tracking-[0.2em] uppercase text-[#C8D6F4]">
                {t.roundResults.actualTarget}
              </p>
              <div className="lg-glass-inset rounded-[20px] border-[#7FB0FF]/35 px-6 py-5 inline-block">
                <span className="tabular-nums-mono text-[clamp(3rem,8vw,4.5rem)] font-bold leading-none tracking-[-0.04em] text-white">
                  {round?.revealed_target_ms !== null && round?.revealed_target_ms !== undefined
                    ? formatTargetDisplayMs(round.revealed_target_ms)
                    : '--.-s'}
                </span>
              </div>
            </div>

            {!loading && !loadError ? (
              <div className="space-y-2">
                {winners.length > 0 ? (
                  <span className="inline-flex items-center gap-1.5 rounded-[8px] bg-[#FF6B4A] px-3 py-1 text-xs font-bold uppercase tracking-[0.08em] text-[#111B36]">
                    <Trophy className="h-3.5 w-3.5" aria-hidden="true" />
                    {t.roundResults.winnerBadge}
                  </span>
                ) : null}
                <p className="font-display text-xl sm:text-2xl font-extrabold tracking-tight text-white">
                  {winnerLabel}
                </p>
              </div>
            ) : null}

            {/* Round Summary Strip */}
            <div className="grid grid-cols-2 gap-3 pt-1">
              <div className="lg-glass-inset rounded-[14px] px-3.5 py-3 text-center">
                <div className="tabular-nums-mono text-lg font-bold text-[#FF947A]">
                  {closestDiffMs !== null ? `±${formatEstimateMs(closestDiffMs)}` : '—'}
                </div>
                <div className="text-[11px] font-semibold text-[#C8D6F4]">
                  {t.roundResults.closestErrorLabel}
                </div>
              </div>
              <div className="lg-glass-inset rounded-[14px] px-3.5 py-3 text-center">
                <div className="tabular-nums-mono text-lg font-bold text-white">
                  {submissions.length}/{ranked.length}
                </div>
                <div className="text-[11px] font-semibold text-[#C8D6F4]">
                  {t.roundResults.submittedRatioLabel}
                </div>
              </div>
            </div>
          </Card>

          {showDeadlineMissedBanner ? (
            <StatusBanner tone="warning">{t.roundResults.deadlineMissedNotice}</StatusBanner>
          ) : null}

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
              {t.roundResults.hostOfflineBanner}
            </StatusBanner>
          ) : null}

          {/* Host Progression Action (Desktop left rail) */}
          <div className="hidden lg:block">
            <Card className="space-y-2.5">
              {isHost ? (
                <Button
                  fullWidth
                  size="lg"
                  variant="primary"
                  loading={busyAction === 'advance'}
                  leftIcon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
                  onClick={() => void handleAdvance()}
                >
                  {isFinalRound
                    ? t.roundResults.viewFinalStandings
                    : t.roundResults.startNextRound(room.current_round + 1)}
                </Button>
              ) : (
                <div className="flex items-center justify-center gap-2 py-2.5 text-sm font-medium text-[#C8D6F4] text-center">
                  <Crown className="h-4 w-4 text-[#7FB0FF] shrink-0" aria-hidden="true" />
                  <span>
                    {isFinalRound
                      ? t.roundResults.waitingHostFinal
                      : t.roundResults.waitingHostNext(room.current_round + 1)}
                  </span>
                </div>
              )}
            </Card>
          </div>
        </div>

        {/* Right Ranked Estimates Card */}
        <div className="lg:col-span-7 space-y-5">
          <Card
            style={{ '--stagger': 1 } as CSSProperties}
            className="space-y-4 anim-surface-enter"
          >
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/14">
              <h2 className="font-display text-sm font-extrabold uppercase tracking-[0.08em] text-white">
                {t.roundResults.estimatesHeading}
              </h2>
              <span className="rounded-[8px] bg-[#0057FF]/25 border border-[#7FB0FF]/35 px-2.5 py-1 text-[11px] font-bold text-[#D8E7FF]">
                {t.roundResults.closestWinsHint}
              </span>
            </div>

            {loading ? (
              <div className="flex items-center justify-center gap-2 py-10 text-sm text-[#C8D6F4]">
                <Loader2 className="h-4 w-4 animate-spin text-[#7FB0FF]" aria-hidden="true" />
                {t.roundResults.loadingResults}
              </div>
            ) : loadError ? (
              <StatusBanner
                tone="error"
                action={
                  <Button variant="secondary" size="sm" onClick={() => void loadResults()}>
                    {t.common.retry}
                  </Button>
                }
              >
                {loadError}
              </StatusBanner>
            ) : (
              <div className="space-y-2.5">
                {/* Desktop Column Headers */}
                <div className="hidden sm:grid sm:grid-cols-12 gap-3 px-4 text-[11px] font-bold uppercase tracking-[0.1em] text-[#9EB4E0]">
                  <span className="col-span-1">{t.roundResults.colRank}</span>
                  <span className="col-span-5">{t.roundResults.colPlayer}</span>
                  <span className="col-span-2 text-right">{t.roundResults.colEstimate}</span>
                  <span className="col-span-2 text-right">{t.roundResults.colDiff}</span>
                  <span className="col-span-2 text-right">{t.roundResults.colScore}</span>
                </div>

                {ranked.map((entry, index) => {
                  const isSelf = entry.player.user_id === userId;

                  return (
                    <div
                      key={entry.player.user_id}
                      style={{ '--stagger': Math.min(index, 8) } as CSSProperties}
                      className={[
                        'anim-list-item flex sm:grid sm:grid-cols-12 items-center justify-between gap-3 rounded-[14px] border px-3.5 sm:px-4 py-3.5 transition-[background-color,border-color] duration-200',
                        entry.isWinner
                          ? 'bg-[#0057FF]/18 border-[#7FB0FF]/45 border-l-4 border-l-[#0057FF]'
                          : entry.isDnf
                            ? 'bg-[#C62828]/16 border-[#FCA5A5]/28'
                            : 'bg-white/[0.05] border-white/12',
                      ].join(' ')}
                    >
                      {/* Rank */}
                      <div className="sm:col-span-1 shrink-0">
                        <span
                          className={[
                            'tabular-nums-mono inline-flex h-7 w-7 items-center justify-center rounded-[8px] text-xs font-bold',
                            entry.isWinner
                              ? 'bg-[#FF6B4A] text-[#111B36]'
                              : entry.isDnf
                                ? 'bg-[#C62828]/30 text-[#FCA5A5]'
                                : 'bg-white/12 text-[#C8D6F4]',
                          ].join(' ')}
                        >
                          {entry.rank !== null ? `${entry.rank}` : '—'}
                        </span>
                      </div>

                      {/* Player */}
                      <div className="sm:col-span-5 flex-1 min-w-0">
                        <div className="flex items-center gap-2 min-w-0 flex-wrap">
                          <span className="truncate text-sm font-bold text-white">
                            {entry.player.nickname}
                          </span>
                          {isSelf ? (
                            <span className="rounded-[6px] bg-[#0057FF]/30 px-1.5 py-0.5 text-[10px] font-bold uppercase text-[#D8E7FF] shrink-0">
                              {t.common.you}
                            </span>
                          ) : null}
                          {entry.isWinner ? (
                            <span className="rounded-[6px] bg-[#FF6B4A] px-2 py-0.5 text-[10px] font-bold text-[#111B36] shrink-0">
                              +1
                            </span>
                          ) : entry.isDnf ? (
                            <span className="rounded-[6px] bg-[#C62828]/30 border border-[#FCA5A5]/30 px-2 py-0.5 text-[10px] font-bold text-[#FCA5A5] shrink-0">
                              {t.roundResults.dnf}
                            </span>
                          ) : null}
                        </div>
                        <div className="sm:hidden tabular-nums-mono text-[11px] font-medium text-[#9EB4E0] mt-0.5">
                          {t.roundResults.totalPoints(entry.player.score)}
                        </div>
                      </div>

                      {/* Estimate & Diff */}
                      {entry.submission ? (
                        <>
                          <div
                            style={{ '--stagger': Math.min(index, 8) } as CSSProperties}
                            className="anim-diff-enter sm:col-span-2 text-right tabular-nums-mono shrink-0"
                          >
                            <div className="text-sm font-bold text-white">
                              {formatEstimateMs(entry.submission.accepted_estimate_ms)}
                            </div>
                            <div
                              className={[
                                'sm:hidden text-[11px] font-semibold',
                                entry.isWinner ? 'text-[#FF947A]' : 'text-[#C8D6F4]',
                              ].join(' ')}
                            >
                              {formatSignedDiffMs(entry.submission.signed_diff_ms)}
                            </div>
                          </div>

                          <div
                            style={{ '--stagger': Math.min(index, 8) } as CSSProperties}
                            className={[
                              'hidden sm:block sm:col-span-2 anim-diff-enter text-right tabular-nums-mono text-xs font-bold',
                              entry.isWinner ? 'text-[#FF947A]' : 'text-[#C8D6F4]',
                            ].join(' ')}
                          >
                            {formatSignedDiffMs(entry.submission.signed_diff_ms)}
                          </div>
                        </>
                      ) : (
                        <div className="sm:col-span-4 text-right tabular-nums-mono text-xs font-semibold text-[#FCA5A5] shrink-0">
                          {t.roundResults.noTime}
                        </div>
                      )}

                      {/* Total Score (Desktop) */}
                      <div className="hidden sm:flex sm:col-span-2 items-center justify-end tabular-nums-mono">
                        <AnimatedScore
                          value={entry.player.score}
                          className={[
                            'text-base font-bold',
                            entry.isWinner ? 'text-[#7FB0FF] anim-score-pop' : 'text-white',
                          ].join(' ')}
                        />
                        <span className="text-xs font-medium text-[#9EB4E0] ml-1">
                          /{room.total_rounds}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          {/* Host Progression Action (Mobile/Tablet) */}
          <div className="lg:hidden">
            {isHost ? (
              <Button
                fullWidth
                size="lg"
                variant="primary"
                loading={busyAction === 'advance'}
                leftIcon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
                onClick={() => void handleAdvance()}
              >
                {isFinalRound
                  ? t.roundResults.viewFinalStandings
                  : t.roundResults.startNextRound(room.current_round + 1)}
              </Button>
            ) : (
              <div className="flex items-center justify-center gap-2 py-3 text-sm font-medium text-[#C8D6F4] text-center">
                <Crown className="h-4 w-4 text-[#7FB0FF] shrink-0" aria-hidden="true" />
                <span>
                  {isFinalRound
                    ? t.roundResults.waitingHostFinal
                    : t.roundResults.waitingHostNext(room.current_round + 1)}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}

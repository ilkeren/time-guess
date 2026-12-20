import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';
import {
  Crown,
  Loader2,
  LogOut,
  RefreshCw,
  RotateCcw,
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
  formatTargetDisplayMs,
  mapSupabaseError,
} from '../lib/formatters.ts';
import { rankFinalLeaderboard } from '../lib/gameLogic.ts';
import { fetchGameSummary, type GameSummaryData } from '../services/gameService.ts';
import type { RoomStateSnapshot } from '../types/database.ts';
import type { ConnectionStatus } from '../types/game.ts';

interface FinalResultsScreenProps {
  roomState: RoomStateSnapshot;
  userId: string;
  connectionStatus: ConnectionStatus;
  canClaimHost: boolean;
  realtimeError: string | null;
  onPlayAgain: () => Promise<void>;
  onClaimHost: () => Promise<void>;
  onLeaveRoom: () => Promise<void>;
  onResync: () => Promise<void>;
}

export function FinalResultsScreen({
  roomState,
  userId,
  connectionStatus,
  canClaimHost,
  realtimeError,
  onPlayAgain,
  onClaimHost,
  onLeaveRoom,
  onResync,
}: FinalResultsScreenProps) {
  const { locale, t } = useI18n();
  const { room, players } = roomState;
  const isHost = room.host_user_id === userId;

  const [summary, setSummary] = useState<GameSummaryData>({ rounds: [], submissions: [] });
  const [loading, setLoading] = useState(true);
  const [rawLoadError, setRawLoadError] = useState<unknown>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<'play_again' | 'claim' | 'leave' | null>(null);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    setRawLoadError(null);
    try {
      const data = await fetchGameSummary(room.id, room.game_number);
      setSummary(data);
    } catch (err) {
      setRawLoadError(err);
    } finally {
      setLoading(false);
    }
  }, [room.id, room.game_number]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  const leaderboard = useMemo(
    () => rankFinalLeaderboard(players, summary.submissions),
    [players, summary.submissions]
  );

  const champions = useMemo(
    () => leaderboard.filter((entry) => entry.isChampion),
    [leaderboard]
  );

  const playerNicknameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const player of players) {
      map.set(player.user_id, player.nickname);
    }
    return map;
  }, [players]);

  const matchStats = useMemo(() => {
    const avgValues = leaderboard
      .map((entry) => entry.averageDiffMs)
      .filter((v): v is number => v !== null);
    const bestAvgMs = avgValues.length > 0 ? Math.min(...avgValues) : null;
    const roomAvgMs =
      summary.submissions.length > 0
        ? Math.round(
            summary.submissions.reduce((acc, s) => acc + s.diff_ms, 0) /
              summary.submissions.length
          )
        : null;
    return {
      bestAvgMs,
      roomAvgMs,
      totalSubmissions: summary.submissions.length,
    };
  }, [leaderboard, summary.submissions]);

  const roundBreakdowns = useMemo(() => {
    return summary.rounds.map((r) => {
      const roundSubs = summary.submissions.filter((s) => s.round_id === r.id);
      const winnerIds = r.winner_user_ids ?? [];
      const winnerNames = winnerIds
        .map((id) => playerNicknameMap.get(id))
        .filter((name): name is string => Boolean(name));
      const closestMs =
        roundSubs.length > 0
          ? roundSubs.reduce((min, s) => Math.min(min, s.diff_ms), roundSubs[0].diff_ms)
          : null;
      return {
        round: r,
        winnerNames,
        closestMs,
      };
    });
  }, [summary.rounds, summary.submissions, playerNicknameMap]);

  const headline =
    champions.length === 0
      ? t.finalResults.matchComplete
      : champions.length === 1
        ? champions[0].player.nickname
        : champions.map((c) => c.player.nickname).join(' & ');

  const loadError = rawLoadError ? mapSupabaseError(rawLoadError, locale) : null;

  async function handlePlayAgain() {
    setActionError(null);
    setBusyAction('play_again');
    try {
      await onPlayAgain();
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
          ? t.finalResults.offlineBanner
          : realtimeError || t.finalResults.reconnectingBanner}
      </StatusBanner>
    ) : null;

  return (
    <AppShell
      maxWidthClass="max-w-[1280px]"
      screenKey={`final-${room.id}-${room.game_number}`}
      banner={connectionBanner}
      topRight={
        <span className="tabular-nums-mono rounded-[8px] bg-[#0057FF]/25 border border-[#7FB0FF]/35 px-2.5 py-1 text-xs font-bold text-[#D8E7FF] whitespace-nowrap">
          {t.common.gameNumber(room.game_number)}
        </span>
      }
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 xl:gap-8">
        {/* Top Liquid Glass Champion Hero Spotlight */}
        <section className="lg:col-span-12">
          <Card interactive className="rounded-[24px] p-6 sm:p-8 anim-winner-reveal">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
              <div className="lg:col-span-7 flex flex-col sm:flex-row items-center sm:items-start text-center sm:text-left gap-5">
                <div className="flex h-16 w-16 sm:h-20 sm:w-20 shrink-0 items-center justify-center rounded-[20px] bg-[#FF6B4A] text-[#111B36] shadow-[var(--shadow-coral)]">
                  <Trophy className="h-8 w-8 sm:h-10 sm:w-10" aria-hidden="true" />
                </div>
                <div className="space-y-1.5 min-w-0">
                  <span className="inline-flex items-center rounded-[8px] bg-[#0057FF] px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.14em] text-white">
                    {champions.length > 1
                      ? t.finalResults.coWinners
                      : champions.length === 1
                        ? t.finalResults.winner
                        : t.finalResults.finalStandings}
                  </span>
                  <h1 className="font-display text-[clamp(2rem,5vw,3.25rem)] font-extrabold leading-tight tracking-[-0.03em] text-white break-words">
                    {headline}
                  </h1>
                  {champions.length > 0 ? (
                    <p className="tabular-nums-mono text-sm font-semibold text-[#C8D6F4]">
                      {t.finalResults.roundsWonSummary(
                        champions[0].player.score,
                        room.total_rounds
                      )}
                    </p>
                  ) : null}
                </div>
              </div>

              {/* Match Statistics Tiles */}
              <div className="lg:col-span-5 grid grid-cols-3 gap-2.5 sm:gap-3">
                <div className="lg-glass-inset rounded-[14px] px-3 py-3.5 text-center">
                  <div className="tabular-nums-mono text-base sm:text-lg font-bold text-[#FF947A]">
                    {matchStats.bestAvgMs !== null
                      ? `±${formatEstimateMs(matchStats.bestAvgMs)}`
                      : '—'}
                  </div>
                  <div className="text-[10px] sm:text-[11px] font-semibold text-[#C8D6F4] mt-0.5 leading-snug">
                    {t.finalResults.bestAvgErrorLabel}
                  </div>
                </div>
                <div className="lg-glass-inset rounded-[14px] px-3 py-3.5 text-center">
                  <div className="tabular-nums-mono text-base sm:text-lg font-bold text-white">
                    {matchStats.roomAvgMs !== null
                      ? `±${formatEstimateMs(matchStats.roomAvgMs)}`
                      : '—'}
                  </div>
                  <div className="text-[10px] sm:text-[11px] font-semibold text-[#C8D6F4] mt-0.5 leading-snug">
                    {t.finalResults.roomAvgErrorLabel}
                  </div>
                </div>
                <div className="lg-glass-inset rounded-[14px] px-3 py-3.5 text-center">
                  <div className="tabular-nums-mono text-base sm:text-lg font-bold text-white">
                    <AnimatedScore value={matchStats.totalSubmissions} />
                  </div>
                  <div className="text-[10px] sm:text-[11px] font-semibold text-[#C8D6F4] mt-0.5 leading-snug">
                    {t.finalResults.totalSubmissionsLabel}
                  </div>
                </div>
              </div>
            </div>
          </Card>
        </section>

        {(actionError || canClaimHost) ? (
          <div className="lg:col-span-12 space-y-3">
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
                {t.finalResults.hostOfflineBanner}
              </StatusBanner>
            ) : null}
          </div>
        ) : null}

        {/* Final Leaderboard */}
        <Card
          style={{ '--stagger': 1 } as CSSProperties}
          className="lg:col-span-7 space-y-4 anim-surface-enter"
        >
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/14">
            <h2 className="font-display text-sm font-extrabold uppercase tracking-[0.08em] text-white">
              {t.finalResults.leaderboardHeading}
            </h2>
            <span className="tabular-nums-mono rounded-[8px] bg-[#0057FF]/25 border border-[#7FB0FF]/35 px-2.5 py-1 text-[11px] font-bold text-[#D8E7FF]">
              {t.finalResults.roundsCount(room.total_rounds)}
            </span>
          </div>

          {loading ? (
            <div className="flex items-center justify-center gap-2 py-8 text-sm text-[#C8D6F4]">
              <Loader2 className="h-4 w-4 animate-spin text-[#7FB0FF]" aria-hidden="true" />
              {t.finalResults.loadingSummary}
            </div>
          ) : loadError ? (
            <StatusBanner
              tone="error"
              action={
                <Button variant="secondary" size="sm" onClick={() => void loadSummary()}>
                  {t.common.retry}
                </Button>
              }
            >
              {loadError}
            </StatusBanner>
          ) : null}

          <div className="space-y-2.5">
            {leaderboard.map((entry, index) => {
              const isSelf = entry.player.user_id === userId;

              return (
                <div
                  key={entry.player.user_id}
                  style={{ '--stagger': Math.min(index, 8) } as CSSProperties}
                  className={[
                    'anim-list-item flex items-center justify-between gap-3 rounded-[14px] border px-4 py-3.5',
                    entry.isChampion
                      ? 'bg-[#0057FF]/18 border-[#7FB0FF]/45 border-l-4 border-l-[#0057FF]'
                      : 'bg-white/[0.05] border-white/12',
                  ].join(' ')}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className={[
                        'tabular-nums-mono inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] text-xs font-bold',
                        entry.isChampion
                          ? 'bg-[#FF6B4A] text-[#111B36]'
                          : 'bg-white/12 text-[#C8D6F4]',
                      ].join(' ')}
                    >
                      {entry.rank}
                    </span>

                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                        <span className="truncate text-sm font-bold text-white">
                          {entry.player.nickname}
                        </span>
                        {isSelf ? (
                          <span className="rounded-[6px] bg-[#0057FF]/30 px-1.5 py-0.5 text-[10px] font-bold uppercase text-[#D8E7FF] shrink-0">
                            {t.common.you}
                          </span>
                        ) : null}
                        {entry.isChampion ? (
                          <span className="inline-flex items-center gap-1 rounded-[6px] bg-[#FF6B4A] px-1.5 py-0.5 text-[10px] font-bold text-[#111B36] shrink-0">
                            <Crown className="h-3 w-3" aria-hidden="true" />
                            {t.finalResults.championBadge}
                          </span>
                        ) : null}
                      </div>
                      <div className="tabular-nums-mono text-xs font-medium text-[#C8D6F4]">
                        {entry.averageDiffMs !== null
                          ? t.finalResults.avgError(formatEstimateMs(entry.averageDiffMs))
                          : t.finalResults.noEstimates}
                      </div>
                    </div>
                  </div>

                  <div className="tabular-nums-mono text-right shrink-0 anim-score-pop">
                    <AnimatedScore
                      value={entry.player.score}
                      className={[
                        'text-xl font-bold',
                        entry.isChampion ? 'text-[#7FB0FF]' : 'text-white',
                      ].join(' ')}
                    />
                    <span className="text-xs font-semibold text-[#9EB4E0]">
                      {' '}
                      / {room.total_rounds}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>

        {/* Right Column: Round-by-Round Breakdown + Rematch Actions */}
        <div className="lg:col-span-5 space-y-5">
          {roundBreakdowns.length > 0 ? (
            <Card
              style={{ '--stagger': 2 } as CSSProperties}
              className="space-y-3.5 anim-surface-enter"
            >
              <h2 className="font-display text-sm font-extrabold uppercase tracking-[0.08em] text-white pb-2 border-b border-white/14">
                {t.finalResults.roundBreakdownHeading}
              </h2>

              <div className="space-y-2.5">
                {roundBreakdowns.map(({ round: r, winnerNames, closestMs }) => (
                  <div
                    key={r.id}
                    className="lg-glass-inset flex items-center justify-between gap-3 rounded-[14px] px-4 py-3"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-[11px] font-bold uppercase tracking-[0.1em] text-[#9EB4E0]">
                        {t.finalResults.roundLabel(r.round_number)}
                      </div>
                      <div className="text-xs font-bold text-white truncate">
                        {winnerNames.length > 0
                          ? `${t.finalResults.roundWinnerPrefix}: ${winnerNames.join(', ')}`
                          : t.finalResults.noRoundWinner}
                      </div>
                    </div>

                    <div className="tabular-nums-mono text-right shrink-0">
                      <div className="text-base font-bold text-white">
                        {r.revealed_target_ms !== null
                          ? formatTargetDisplayMs(r.revealed_target_ms)
                          : '—'}
                      </div>
                      {closestMs !== null ? (
                        <div className="text-[11px] font-bold text-[#FF947A]">
                          ±{formatEstimateMs(closestMs)}
                        </div>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          ) : null}

          <Card
            variant="blue"
            interactive
            style={{ '--stagger': 3 } as CSSProperties}
            className="space-y-4 anim-surface-enter"
          >
            <div className="space-y-1">
              <h2 className="font-display text-base font-extrabold text-white">
                {t.finalResults.rematchHeading}
              </h2>
              <p className="text-xs leading-relaxed text-[#C8D6F4]">
                {isHost
                  ? t.finalResults.rematchSubtitle
                  : t.finalResults.waitingHostRematch}
              </p>
            </div>

            {isHost ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Button
                  fullWidth
                  size="lg"
                  variant="primary"
                  loading={busyAction === 'play_again'}
                  leftIcon={<RotateCcw className="h-4 w-4" aria-hidden="true" />}
                  onClick={() => void handlePlayAgain()}
                >
                  {t.finalResults.playAgain}
                </Button>
                <Button
                  fullWidth
                  size="lg"
                  variant="secondary"
                  loading={busyAction === 'leave'}
                  leftIcon={<LogOut className="h-4 w-4" aria-hidden="true" />}
                  onClick={() => void handleLeave()}
                >
                  {t.common.leaveRoom}
                </Button>
              </div>
            ) : (
              <Button
                fullWidth
                size="lg"
                variant="secondary"
                loading={busyAction === 'leave'}
                leftIcon={<LogOut className="h-4 w-4" aria-hidden="true" />}
                onClick={() => void handleLeave()}
              >
                {t.common.leaveRoom}
              </Button>
            )}
          </Card>
        </div>
      </div>
    </AppShell>
  );
}

import { GAME_CONFIG } from '../config/gameConfig.ts';
import type { RoomPlayer, Round, RoundSubmission } from '../types/database.ts';
import type { LeaderboardEntry, RankedRoundEntry, RoundPhase } from '../types/game.ts';

export function isValidTargetMs(targetMs: number): boolean {
  return (
    Number.isInteger(targetMs) &&
    targetMs >= GAME_CONFIG.MIN_TARGET_MS &&
    targetMs <= GAME_CONFIG.MAX_TARGET_MS &&
    (targetMs - GAME_CONFIG.MIN_TARGET_MS) % GAME_CONFIG.TARGET_STEP_MS === 0
  );
}

export function deriveRoundPhase(round: Round, syncedNowMs: number): RoundPhase {
  if (round.status === 'results') {
    return 'results';
  }

  const displayStartsMs = Date.parse(round.display_starts_at);
  const displayEndsMs = Date.parse(round.display_ends_at);

  if (syncedNowMs < displayStartsMs) {
    return 'lead_in';
  }

  if (syncedNowMs < displayEndsMs) {
    return 'displaying';
  }

  return 'estimating';
}

export function computeLatencyCompensatedEstimate(
  serverElapsedMs: number,
  clientElapsedMs: number | null,
  maxCompensationMs: number = GAME_CONFIG.MAX_LATENCY_COMPENSATION_MS
): number {
  const safeServer = Math.max(0, Math.floor(serverElapsedMs));
  if (clientElapsedMs === null || !Number.isFinite(clientElapsedMs)) {
    return safeServer;
  }

  const safeClient = Math.floor(clientElapsedMs);
  const minAllowed = Math.max(0, safeServer - maxCompensationMs);
  return Math.max(minAllowed, Math.min(safeServer, safeClient));
}

export type DeadlineEvaluation = 'not_started' | 'accepted' | 'deadline_exceeded';

/**
 * Mirrors the exact server-side boundary enforced by migration 0004_fix_submission_deadline.sql:
 *   serverNow < estimationStarts  -> rejected (not_started)
 *   serverNow <= roundDeadline    -> accepted (inclusive of exact deadline)
 *   serverNow > roundDeadline     -> rejected + round finalized (deadline_exceeded)
 */
export function evaluateSubmissionDeadline(
  serverNowMs: number,
  estimationStartsMs: number,
  roundDeadlineMs: number
): DeadlineEvaluation {
  if (serverNowMs < estimationStartsMs) {
    return 'not_started';
  }
  if (serverNowMs > roundDeadlineMs) {
    return 'deadline_exceeded';
  }
  return 'accepted';
}

export function wasRoundResolvedByDeadline(
  round: Pick<Round, 'resolved_at' | 'round_deadline_at'> | null
): boolean {
  if (!round || !round.resolved_at || !round.round_deadline_at) {
    return false;
  }
  const resolvedMs = Date.parse(round.resolved_at);
  const deadlineMs = Date.parse(round.round_deadline_at);
  if (!Number.isFinite(resolvedMs) || !Number.isFinite(deadlineMs)) {
    return false;
  }
  return resolvedMs > deadlineMs;
}

export function isDeadlineNotReachedError(error: unknown): boolean {
  const message =
    typeof error === 'string'
      ? error
      : error instanceof Error
        ? error.message
        : typeof error === 'object' && error !== null && 'message' in error
          ? String((error as { message: unknown }).message)
          : '';
  return message.includes('ROUND_DEADLINE_NOT_REACHED');
}

export function getRoundKey(gameNumber: number, roundNumber: number): string {
  return `${gameNumber}:${roundNumber}`;
}

export function hasPlayerSubmittedRound(
  player: RoomPlayer,
  gameNumber: number,
  roundNumber: number
): boolean {
  return player.submitted_round_key === getRoundKey(gameNumber, roundNumber);
}

/**
 * Ranks round entries purely by absolute error (`diff_ms`) using standard
 * competition ranking (1, 1, 3 on ties). Arrival order is never used as a tiebreaker.
 */
export function rankRoundSubmissions(
  submissions: RoundSubmission[],
  players: RoomPlayer[],
  winnerUserIds: string[] | null
): RankedRoundEntry[] {
  const winnerSet = new Set(winnerUserIds ?? []);
  const playerMap = new Map<string, RoomPlayer>();
  for (const player of players) {
    playerMap.set(player.user_id, player);
  }

  const submittedUserIds = new Set(submissions.map((s) => s.user_id));

  const submittedEntries: RankedRoundEntry[] = [...submissions]
    .sort((a, b) => {
      if (a.diff_ms !== b.diff_ms) return a.diff_ms - b.diff_ms;
      const nameA = playerMap.get(a.user_id)?.nickname ?? '';
      const nameB = playerMap.get(b.user_id)?.nickname ?? '';
      const byName = nameA.localeCompare(nameB);
      return byName !== 0 ? byName : a.user_id.localeCompare(b.user_id);
    })
    .map((submission) => {
      const player: RoomPlayer = playerMap.get(submission.user_id) ?? {
        id: submission.user_id,
        room_id: submission.room_id,
        user_id: submission.user_id,
        nickname: 'Former Player',
        is_ready: false,
        score: 0,
        status: 'left',
        submitted_round_key: null,
        joined_at: submission.submitted_at,
        last_seen_at: submission.submitted_at,
      };
      return {
        player,
        submission,
        rank: null,
        isWinner: submission.is_winner || winnerSet.has(submission.user_id),
        isDnf: false,
      };
    });

  let previousDiff: number | null = null;
  let currentRank = 0;

  for (let i = 0; i < submittedEntries.length; i++) {
    const entry = submittedEntries[i];
    const diff = entry.submission!.diff_ms;
    if (previousDiff === null || diff !== previousDiff) {
      currentRank = i + 1;
      previousDiff = diff;
    }
    entry.rank = currentRank;
  }

  const dnfEntries: RankedRoundEntry[] = players
    .filter((player) => player.status !== 'left' && !submittedUserIds.has(player.user_id))
    .sort((a, b) => a.nickname.localeCompare(b.nickname))
    .map((player) => ({
      player,
      submission: null,
      rank: null,
      isWinner: false,
      isDnf: true,
    }));

  return [...submittedEntries, ...dnfEntries];
}

/**
 * Ranks final match standings by total points (`score DESC`) with competition ranking
 * (1, 1, 3 on tied scores). Average error is shown as a stat without breaking score ties.
 */
export function rankFinalLeaderboard(
  players: RoomPlayer[],
  allSubmissions: RoundSubmission[]
): LeaderboardEntry[] {
  const diffStats = new Map<string, { count: number; total: number }>();
  for (const sub of allSubmissions) {
    const prev = diffStats.get(sub.user_id) ?? { count: 0, total: 0 };
    diffStats.set(sub.user_id, {
      count: prev.count + 1,
      total: prev.total + sub.diff_ms,
    });
  }

  const activePlayers = players.filter((player) => player.status !== 'left');
  const maxScore = activePlayers.reduce((max, p) => Math.max(max, p.score), 0);

  const sorted = [...activePlayers].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const avgA = (() => {
      const s = diffStats.get(a.user_id);
      return s && s.count > 0 ? s.total / s.count : Number.POSITIVE_INFINITY;
    })();
    const avgB = (() => {
      const s = diffStats.get(b.user_id);
      return s && s.count > 0 ? s.total / s.count : Number.POSITIVE_INFINITY;
    })();
    if (avgA !== avgB) return avgA - avgB;
    return a.nickname.localeCompare(b.nickname);
  });

  let previousScore: number | null = null;
  let currentRank = 0;

  return sorted.map((player, index) => {
    if (previousScore === null || player.score !== previousScore) {
      currentRank = index + 1;
      previousScore = player.score;
    }

    const stat = diffStats.get(player.user_id);
    const hasStats = Boolean(stat && stat.count > 0);

    return {
      player,
      rank: currentRank,
      isChampion: maxScore > 0 && player.score === maxScore,
      submittedRounds: stat?.count ?? 0,
      averageDiffMs: hasStats ? Math.round(stat!.total / stat!.count) : null,
      totalDiffMs: hasStats ? stat!.total : null,
    };
  });
}

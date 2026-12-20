import type { RoomPlayer, RoundSubmission } from './database.ts';

export type AuthStatus = 'unconfigured' | 'loading' | 'ready' | 'error';

export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'offline';

export type RoundPhase = 'lead_in' | 'displaying' | 'estimating' | 'results';

export interface ClockSyncSnapshot {
  serverTimeAtAnchorMs: number;
  perfAnchorMs: number;
  rttMs: number;
  calibratedAtMs: number;
}

export interface RankedRoundEntry {
  player: RoomPlayer;
  submission: RoundSubmission | null;
  rank: number | null;
  isWinner: boolean;
  isDnf: boolean;
}

export interface LeaderboardEntry {
  player: RoomPlayer;
  rank: number;
  isChampion: boolean;
  submittedRounds: number;
  averageDiffMs: number | null;
  totalDiffMs: number | null;
}

export interface RoomStartReadiness {
  canStart: boolean;
  activeCount: number;
  readyCount: number;
  waitingNicknames: string[];
  reason: string | null;
}

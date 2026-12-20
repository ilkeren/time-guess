import { GAME_CONFIG } from '../config/gameConfig.ts';
import { getDictionary, type Locale } from './i18nCompat.ts';
import type { RoomPlayer } from '../types/database.ts';
import type { RoomStartReadiness } from '../types/game.ts';

const ROOM_CODE_REGEX = /^[A-HJ-NP-Z2-9]{6}$/;

export function normalizeNickname(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ');
}

export function validateNickname(raw: string, locale: Locale = 'tr'): string | null {
  const t = getDictionary(locale);
  const normalized = normalizeNickname(raw);
  if (normalized.length < GAME_CONFIG.NICKNAME_MIN_LENGTH) {
    return t.validation.nicknameMin(GAME_CONFIG.NICKNAME_MIN_LENGTH);
  }
  if (normalized.length > GAME_CONFIG.NICKNAME_MAX_LENGTH) {
    return t.validation.nicknameMax(GAME_CONFIG.NICKNAME_MAX_LENGTH);
  }
  return null;
}

export function normalizeRoomCode(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, GAME_CONFIG.ROOM_CODE_LENGTH);
}

export function validateRoomCode(raw: string, locale: Locale = 'tr'): string | null {
  const t = getDictionary(locale);
  const code = raw.trim().toUpperCase();
  if (code.length !== GAME_CONFIG.ROOM_CODE_LENGTH) {
    return t.validation.roomCodeLength(GAME_CONFIG.ROOM_CODE_LENGTH);
  }
  if (!ROOM_CODE_REGEX.test(code)) {
    return t.validation.roomCodeCharset;
  }
  return null;
}

export function formatDurationMs(ms: number): string {
  return `${(ms / 1000).toFixed(ms % 1000 === 0 ? 1 : 2)}s`;
}

export function formatTargetDisplayMs(ms: number): string {
  return `${(ms / 1000).toFixed(1)}s`;
}

export function formatEstimateMs(ms: number): string {
  return `${(ms / 1000).toFixed(2)}s`;
}

export function formatSignedDiffMs(ms: number): string {
  const rounded = Math.round(ms);
  if (rounded === 0) return '0.00s';
  const sign = rounded > 0 ? '+' : '-';
  return `${sign}${(Math.abs(rounded) / 1000).toFixed(2)}s`;
}

export function buildInviteUrl(code: string): string {
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('code', code.toUpperCase());
  return url.toString();
}

export function extractCodeFromUrl(): string {
  const params = new URLSearchParams(window.location.search);
  const code = params.get('code');
  return code ? normalizeRoomCode(code) : '';
}

export function clearCodeFromUrl(): void {
  const url = new URL(window.location.href);
  if (!url.searchParams.has('code')) return;
  url.searchParams.delete('code');
  window.history.replaceState({}, '', url.pathname + url.search + url.hash);
}

export function getStartReadiness(
  players: RoomPlayer[],
  hostUserId: string,
  locale: Locale = 'tr'
): RoomStartReadiness {
  const t = getDictionary(locale);
  const activePlayers = players.filter((player) => player.status !== 'left');
  const activeCount = activePlayers.length;

  const nonHostPlayers = activePlayers.filter((player) => player.user_id !== hostUserId);
  const unreadyNonHosts = nonHostPlayers.filter((player) => !player.is_ready);
  const readyCount = 1 + (nonHostPlayers.length - unreadyNonHosts.length);

  if (activeCount < GAME_CONFIG.MIN_PLAYERS) {
    return {
      canStart: false,
      activeCount,
      readyCount: Math.min(readyCount, activeCount),
      waitingNicknames: [],
      reason: t.lobby.needMinPlayers(GAME_CONFIG.MIN_PLAYERS),
    };
  }

  if (unreadyNonHosts.length > 0) {
    const names = unreadyNonHosts.map((player) => player.nickname);
    return {
      canStart: false,
      activeCount,
      readyCount,
      waitingNicknames: names,
      reason: t.lobby.waitingForReady(names.join(', ')),
    };
  }

  return {
    canStart: true,
    activeCount,
    readyCount: activeCount,
    waitingNicknames: [],
    reason: null,
  };
}

const KNOWN_ERROR_CODES = [
  'UNAUTHENTICATED',
  'INVALID_NICKNAME',
  'INVALID_ROOM_CODE',
  'ROOM_NOT_FOUND',
  'ROOM_FULL',
  'GAME_ALREADY_STARTED',
  'ROOM_NOT_IN_LOBBY',
  'NOT_A_MEMBER',
  'HOST_STILL_ACTIVE',
  'ROOM_CODE_GENERATION_FAILED',
  'NOT_HOST',
  'NOT_ENOUGH_PLAYERS',
  'PLAYERS_NOT_READY',
  'ROUND_NOT_FOUND',
  'ROUND_SECRET_MISSING',
  'ESTIMATION_NOT_STARTED',
  'ROUND_ALREADY_FINISHED',
  'ROUND_DEADLINE_EXCEEDED',
  'ROUND_NOT_FINISHED',
  'ROUND_DEADLINE_NOT_REACHED',
  'FINAL_ROUND_REACHED',
  'GAME_NOT_IN_PROGRESS',
  'GAME_NOT_COMPLETE',
  'GAME_NOT_FINISHED',
] as const;

export function mapSupabaseError(error: unknown, locale: Locale = 'tr'): string {
  const t = getDictionary(locale);
  const rawMessage =
    typeof error === 'string'
      ? error
      : error instanceof Error
        ? error.message
        : typeof error === 'object' && error !== null && 'message' in error
          ? String((error as { message: unknown }).message)
          : '';

  const trimmed = rawMessage.trim();

  for (const code of KNOWN_ERROR_CODES) {
    if (trimmed === code || trimmed.includes(code)) {
      return t.errors[code];
    }
  }

  if (/anonymous sign-ins are disabled/i.test(trimmed)) {
    return t.errors.anonymousDisabled;
  }

  if (/failed to fetch|networkerror|load failed/i.test(trimmed)) {
    return t.errors.networkError;
  }

  if (/schema cache|could not find the function/i.test(trimmed)) {
    return t.errors.missingRpcs;
  }

  return trimmed || t.errors.generic;
}

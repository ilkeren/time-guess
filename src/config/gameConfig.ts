/**
 * Confirmed TIME GUESS game rules and client constants.
 * These values mirror the database constraints in supabase/migrations/0001_schema_and_rls.sql.
 */
export const GAME_CONFIG = {
  MIN_TARGET_MS: 1000,
  MAX_TARGET_MS: 15000,
  TARGET_STEP_MS: 500,
  TARGET_DISPLAY_MS: 3000,
  TOTAL_ROUNDS: 3,
  MIN_PLAYERS: 2,
  MAX_PLAYERS: 8,
  NICKNAME_MIN_LENGTH: 2,
  NICKNAME_MAX_LENGTH: 16,
  ROOM_CODE_LENGTH: 6,
  ROOM_CODE_ALPHABET: 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789',
  HEARTBEAT_INTERVAL_MS: 15_000,
  STALE_HOST_MS: 25_000,
  SYNC_LEAD_IN_MS: 1500,
  MAX_LATENCY_COMPENSATION_MS: 500,
  CLOCK_SYNC_SAMPLES: 3,
  TARGET_PREFETCH_LEAD_MS: 250,
  TIMEOUT_TRIGGER_GRACE_MS: 1000,
  TIMEOUT_MAX_RETRIES: 3,
  TIMEOUT_RETRY_DELAY_MS: 1500,
} as const;

export const STORAGE_KEYS = {
  NICKNAME: 'timeguess:nickname',
  ACTIVE_ROOM_ID: 'timeguess:active_room_id',
  LOCALE: 'timeguess:locale',
} as const;

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { GAME_CONFIG } from '../config/gameConfig.ts';
import { getSyncedServerNowMs } from '../lib/clockSync.ts';
import { deriveRoundPhase, isDeadlineNotReachedError } from '../lib/gameLogic.ts';
import { getRoundTarget } from '../services/gameService.ts';
import type { Round } from '../types/database.ts';
import type { ClockSyncSnapshot, RoundPhase } from '../types/game.ts';

interface UseRoundPhaseOptions {
  round: Round | null;
  clockSync: ClockSyncSnapshot;
  progressBarRef?: RefObject<HTMLDivElement | null>;
  onTimeoutDue?: (roundId: string) => Promise<void>;
}

interface UseRoundPhaseResult {
  phase: RoundPhase;
  targetMs: number | null;
  targetLoading: boolean;
  targetError: string | null;
  timeoutError: unknown;
  timeoutRetrying: boolean;
  leadInSeconds: number;
  deadlineReached: boolean;
  captureElapsedMs: () => number;
}

/**
 * Synchronizes round phases purely from server-calibrated monotonic timestamps.
 * Visual animations and the ref-driven progress bar never control game timing.
 */
export function useRoundPhase({
  round,
  clockSync,
  progressBarRef,
  onTimeoutDue,
}: UseRoundPhaseOptions): UseRoundPhaseResult {
  const [phase, setPhase] = useState<RoundPhase>(() =>
    round ? deriveRoundPhase(round, getSyncedServerNowMs(clockSync)) : 'lead_in'
  );
  const [targetMs, setTargetMs] = useState<number | null>(null);
  const [targetLoading, setTargetLoading] = useState(false);
  const [targetError, setTargetError] = useState<string | null>(null);
  const [timeoutError, setTimeoutError] = useState<unknown>(null);
  const [timeoutRetrying, setTimeoutRetrying] = useState(false);
  const [leadInSeconds, setLeadInSeconds] = useState(1);
  const [deadlineReached, setDeadlineReached] = useState(false);

  const isMountedRef = useRef(true);
  const fetchedRoundIdRef = useRef<string | null>(null);
  const fetchingRef = useRef(false);
  const lastFetchAttemptMsRef = useRef(0);

  // Per-round timeout orchestration refs:
  // `inFlightTimeoutRoundIdRef` is cleared ONLY in the RPC's finally block so
  // clockSync recalibration or effect cleanups cannot launch parallel duplicate RPCs.
  const timeoutDoneForRoundRef = useRef<string | null>(null);
  const inFlightTimeoutRoundIdRef = useRef<string | null>(null);
  const timeoutRetryCountRef = useRef(0);
  const timeoutRetryTimerRef = useRef<number | null>(null);
  const activeRoundKeyRef = useRef<string | null>(null);

  const onTimeoutDueRef = useRef(onTimeoutDue);
  onTimeoutDueRef.current = onTimeoutDue;

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const clearTimeoutRetry = useCallback(() => {
    if (timeoutRetryTimerRef.current !== null) {
      window.clearTimeout(timeoutRetryTimerRef.current);
      timeoutRetryTimerRef.current = null;
    }
    timeoutRetryCountRef.current = 0;
    if (isMountedRef.current) {
      setTimeoutRetrying(false);
    }
  }, []);

  // Reset per-round state & cancel pending retries whenever room or round changes
  useEffect(() => {
    activeRoundKeyRef.current = round ? `${round.room_id}:${round.id}` : null;
    fetchedRoundIdRef.current = null;
    fetchingRef.current = false;
    lastFetchAttemptMsRef.current = 0;
    timeoutDoneForRoundRef.current = null;
    clearTimeoutRetry();

    setTargetMs(null);
    setTargetError(null);
    setTargetLoading(false);
    setTimeoutError(null);
    setDeadlineReached(false);
    setLeadInSeconds(1);

    if (progressBarRef?.current) {
      progressBarRef.current.style.transform = 'scaleX(1)';
    }

    if (round) {
      setPhase(deriveRoundPhase(round, getSyncedServerNowMs(clockSync)));
    }
  }, [round?.room_id, round?.id, clearTimeoutRetry]);

  // Monotonic timer loop driving lead_in -> displaying -> estimating -> deadline
  useEffect(() => {
    if (!round) return;

    const currentRoundId = round.id;
    const currentKey = `${round.room_id}:${currentRoundId}`;
    const displayStartsMs = Date.parse(round.display_starts_at);
    const displayEndsMs = Date.parse(round.display_ends_at);
    const deadlineMs = Date.parse(round.round_deadline_at);
    const displayDurationMs = Math.max(1, displayEndsMs - displayStartsMs);

    let rafId: number | null = null;
    let intervalId: number | null = null;
    let cancelled = false;

    const isStillCurrent = () =>
      isMountedRef.current && !cancelled && activeRoundKeyRef.current === currentKey;

    const runTimeoutAttempt = async () => {
      if (
        !isStillCurrent() ||
        round.status === 'results' ||
        timeoutDoneForRoundRef.current === currentRoundId ||
        inFlightTimeoutRoundIdRef.current === currentRoundId ||
        !onTimeoutDueRef.current
      ) {
        return;
      }

      if (timeoutRetryTimerRef.current !== null) {
        window.clearTimeout(timeoutRetryTimerRef.current);
        timeoutRetryTimerRef.current = null;
      }

      inFlightTimeoutRoundIdRef.current = currentRoundId;
      setTimeoutError(null);

      try {
        await onTimeoutDueRef.current(currentRoundId);
        if (!isStillCurrent()) return;
        timeoutDoneForRoundRef.current = currentRoundId;
        clearTimeoutRetry();
        setTimeoutError(null);
      } catch (err) {
        if (!isStillCurrent()) return;

        if (
          isDeadlineNotReachedError(err) &&
          timeoutRetryCountRef.current < GAME_CONFIG.TIMEOUT_MAX_RETRIES
        ) {
          timeoutRetryCountRef.current += 1;
          setTimeoutRetrying(true);
          timeoutRetryTimerRef.current = window.setTimeout(() => {
            timeoutRetryTimerRef.current = null;
            void runTimeoutAttempt();
          }, GAME_CONFIG.TIMEOUT_RETRY_DELAY_MS);
          return;
        }

        // Exhausted retries or non-retryable error: stop retrying and surface cleanly
        timeoutDoneForRoundRef.current = currentRoundId;
        setTimeoutRetrying(false);
        setTimeoutError(err);
      } finally {
        if (inFlightTimeoutRoundIdRef.current === currentRoundId) {
          inFlightTimeoutRoundIdRef.current = null;
        }
      }
    };

    const fetchTargetIfNeeded = async (nowMs: number) => {
      if (
        !isStillCurrent() ||
        round.status === 'results' ||
        fetchedRoundIdRef.current === currentRoundId ||
        fetchingRef.current
      ) {
        return;
      }

      if (
        nowMs < displayStartsMs - GAME_CONFIG.TARGET_PREFETCH_LEAD_MS ||
        nowMs > displayEndsMs
      ) {
        return;
      }

      if (performance.now() - lastFetchAttemptMsRef.current < 400) {
        return;
      }

      lastFetchAttemptMsRef.current = performance.now();
      fetchingRef.current = true;
      setTargetLoading(true);
      setTargetError(null);

      try {
        const res = await getRoundTarget(currentRoundId);
        if (!isStillCurrent()) return;
        if (res.target_ms !== null) {
          fetchedRoundIdRef.current = currentRoundId;
          // Only reveal if still inside the server-authorized display window
          const afterNow = getSyncedServerNowMs(clockSync);
          if (afterNow < displayEndsMs) {
            setTargetMs(res.target_ms);
          } else {
            setTargetMs(null);
          }
        }
      } catch (err) {
        if (isStillCurrent()) {
          setTargetError(
            err instanceof Error ? err.message : 'Could not fetch round target.'
          );
        }
      } finally {
        fetchingRef.current = false;
        if (isStillCurrent()) {
          setTargetLoading(false);
        }
      }
    };

    const tick = () => {
      if (!isStillCurrent()) return;

      const syncedNow = getSyncedServerNowMs(clockSync);
      const nextPhase = deriveRoundPhase(round, syncedNow);
      setPhase((prev) => (prev === nextPhase ? prev : nextPhase));

      if (nextPhase === 'lead_in') {
        const secs = Math.max(1, Math.ceil(Math.max(0, displayStartsMs - syncedNow) / 1000));
        setLeadInSeconds((prev) => (prev === secs ? prev : secs));
        if (progressBarRef?.current) {
          progressBarRef.current.style.transform = 'scaleX(1)';
        }
        void fetchTargetIfNeeded(syncedNow);
      } else if (nextPhase === 'displaying') {
        // Update progress bar directly on GPU compositor — zero React re-renders at 60fps
        const remaining = Math.max(0, displayEndsMs - syncedNow);
        const progress = Math.max(0, Math.min(1, remaining / displayDurationMs));
        if (progressBarRef?.current) {
          progressBarRef.current.style.transform = `scaleX(${progress})`;
        }
        void fetchTargetIfNeeded(syncedNow);
      } else if (nextPhase === 'estimating') {
        // Immediately wipe secret target from UI state once 3s reveal window ends
        setTargetMs((prev) => (prev !== null ? null : prev));
        if (progressBarRef?.current) {
          progressBarRef.current.style.transform = 'scaleX(0)';
        }

        if (syncedNow >= deadlineMs) {
          setDeadlineReached((prev) => (prev ? prev : true));
          if (
            syncedNow >= deadlineMs + GAME_CONFIG.TIMEOUT_TRIGGER_GRACE_MS &&
            timeoutDoneForRoundRef.current !== currentRoundId &&
            inFlightTimeoutRoundIdRef.current !== currentRoundId &&
            timeoutRetryTimerRef.current === null
          ) {
            void runTimeoutAttempt();
          }
        }
      } else {
        clearTimeoutRetry();
        setTimeoutError(null);
        setTargetMs((prev) =>
          prev === round.revealed_target_ms ? prev : round.revealed_target_ms
        );
        if (progressBarRef?.current) {
          progressBarRef.current.style.transform = 'scaleX(0)';
        }
      }
    };

    tick();

    const scheduleLoop = () => {
      if (!isStillCurrent() || round.status === 'results') return;
      const nowMs = getSyncedServerNowMs(clockSync);

      if (nowMs < displayEndsMs + 100) {
        rafId = window.requestAnimationFrame(() => {
          tick();
          scheduleLoop();
        });
      } else {
        intervalId = window.setInterval(tick, 250);
      }
    };

    scheduleLoop();

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        tick();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      cancelled = true;
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (intervalId !== null) window.clearInterval(intervalId);
      if (timeoutRetryTimerRef.current !== null) {
        window.clearTimeout(timeoutRetryTimerRef.current);
        timeoutRetryTimerRef.current = null;
      }
      // NOTE: Do NOT reset inFlightTimeoutRoundIdRef here so an in-flight RPC
      // stays guarded across clockSync recalibration or round ref updates.
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [round, clockSync, progressBarRef, clearTimeoutRetry]);

  const captureElapsedMs = useCallback((): number => {
    if (!round) return 0;
    const estimationStartsMs = Date.parse(round.estimation_starts_at);
    const syncedNow = getSyncedServerNowMs(clockSync);
    return Math.max(0, Math.round(syncedNow - estimationStartsMs));
  }, [round, clockSync]);

  return {
    phase,
    targetMs,
    targetLoading,
    targetError,
    timeoutError,
    timeoutRetrying,
    leadInSeconds,
    deadlineReached,
    captureElapsedMs,
  };
}

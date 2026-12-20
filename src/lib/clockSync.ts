import { GAME_CONFIG } from '../config/gameConfig.ts';
import type { ClockSyncSnapshot } from '../types/game.ts';

export interface ClockSample {
  serverTimeMs: number;
  startPerfMs: number;
  endPerfMs: number;
  rttMs: number;
}

/**
 * Selects the lowest-RTT sample (Cristian's algorithm) and anchors server time
 * to monotonic `performance.now()` so OS wall-clock jumps cannot skew round timing.
 */
export function selectBestClockSample(samples: ClockSample[]): ClockSyncSnapshot {
  if (samples.length === 0) {
    return createFallbackClockSync();
  }

  let best = samples[0];
  for (let i = 1; i < samples.length; i++) {
    if (samples[i].rttMs < best.rttMs) {
      best = samples[i];
    }
  }

  const midpointPerfMs = best.startPerfMs + best.rttMs / 2;
  return {
    serverTimeAtAnchorMs: best.serverTimeMs,
    perfAnchorMs: midpointPerfMs,
    rttMs: Math.round(best.rttMs),
    calibratedAtMs: Date.now(),
  };
}

export function createFallbackClockSync(): ClockSyncSnapshot {
  return {
    serverTimeAtAnchorMs: Date.now(),
    perfAnchorMs: performance.now(),
    rttMs: 0,
    calibratedAtMs: Date.now(),
  };
}

export function getSyncedServerNowMs(
  sync: ClockSyncSnapshot,
  perfNowMs: number = performance.now()
): number {
  return sync.serverTimeAtAnchorMs + (perfNowMs - sync.perfAnchorMs);
}

export async function calibrateClock(
  fetchServerTimeMs: () => Promise<number>,
  sampleCount: number = GAME_CONFIG.CLOCK_SYNC_SAMPLES
): Promise<ClockSyncSnapshot> {
  const samples: ClockSample[] = [];

  for (let i = 0; i < sampleCount; i++) {
    const startPerfMs = performance.now();
    try {
      const serverTimeMs = await fetchServerTimeMs();
      const endPerfMs = performance.now();
      samples.push({
        serverTimeMs,
        startPerfMs,
        endPerfMs,
        rttMs: Math.max(0, endPerfMs - startPerfMs),
      });
    } catch {
      // Ignore individual transient ping failure and use best remaining sample
    }
  }

  return selectBestClockSample(samples);
}

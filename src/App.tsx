import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useAuthSession } from './hooks/useAuthSession.ts';
import { useRoomRealtime } from './hooks/useRoomRealtime.ts';
import { useI18n } from './i18n/I18nContext.tsx';
import { calibrateClock, createFallbackClockSync } from './lib/clockSync.ts';
import {
  clearCodeFromUrl,
  extractCodeFromUrl,
  mapSupabaseError,
} from './lib/formatters.ts';
import { ensureAnonymousSession } from './services/authService.ts';
import {
  finalizeRoundTimeout,
  finishGame,
  getServerTime,
  playAgain,
  startGame,
  startNextRound,
} from './services/gameService.ts';
import {
  claimHost,
  clearActiveRoomId,
  createRoom,
  getRoomState,
  joinRoom,
  leaveRoom,
  loadActiveRoomId,
  loadSavedNickname,
  saveActiveRoomId,
  saveNickname,
  setReady,
} from './services/roomService.ts';
import { LandingScreen } from './screens/LandingScreen.tsx';
import { LobbyScreen } from './screens/LobbyScreen.tsx';
import type { RoomStateSnapshot } from './types/database.ts';
import type { ClockSyncSnapshot } from './types/game.ts';

// Code-split gameplay & results screens so Landing/Lobby load fast on mobile
const GameplayScreen = lazy(() =>
  import('./screens/GameplayScreen.tsx').then((m) => ({ default: m.GameplayScreen }))
);
const RoundResultsScreen = lazy(() =>
  import('./screens/RoundResultsScreen.tsx').then((m) => ({ default: m.RoundResultsScreen }))
);
const FinalResultsScreen = lazy(() =>
  import('./screens/FinalResultsScreen.tsx').then((m) => ({ default: m.FinalResultsScreen }))
);

function ScreenLoader({ label }: { label: string }) {
  return (
    <div className="min-h-dvh flex flex-col items-center justify-center gap-3.5 bg-[#111B36] text-[#C8D6F4]">
      <div className="lg-glass flex h-12 w-12 items-center justify-center rounded-[14px]">
        <Loader2 className="h-5 w-5 animate-spin text-[#7FB0FF]" aria-hidden="true" />
      </div>
      <p className="text-xs font-bold tracking-[0.14em] uppercase">{label}</p>
    </div>
  );
}

export default function App() {
  const { locale, t } = useI18n();
  const {
    session,
    userId,
    status: authStatus,
    error: authRawError,
    retry: retryAuth,
  } = useAuthSession();

  const [initialRoomCode] = useState(() => extractCodeFromUrl());
  const [savedNickname, setSavedNickname] = useState(() => loadSavedNickname());
  const [initialRoomState, setInitialRoomState] = useState<RoomStateSnapshot | null>(null);
  const [activeRoomId, setActiveRoomId] = useState<string | null>(null);
  const [restoringRoom, setRestoringRoom] = useState(false);
  const [globalNoticeKey, setGlobalNoticeKey] = useState<string | null>(null);
  const [deadlineNoticeRoundId, setDeadlineNoticeRoundId] = useState<string | null>(null);
  const [clockSync, setClockSync] = useState<ClockSyncSnapshot>(() =>
    createFallbackClockSync()
  );

  const handleRemovedFromRoom = useCallback((noticeKeyOrError: string) => {
    clearActiveRoomId();
    setActiveRoomId(null);
    setInitialRoomState(null);
    setDeadlineNoticeRoundId(null);
    setGlobalNoticeKey(noticeKeyOrError);
  }, []);

  const {
    roomState,
    onlineUserIds,
    hasPresenceSynced,
    connectionStatus,
    canClaimHost,
    realtimeError,
    resync,
    applySnapshot,
  } = useRoomRealtime({
    roomId: activeRoomId,
    userId,
    accessToken: session?.access_token ?? null,
    locale,
    initialState: initialRoomState,
    onRemovedFromRoom: handleRemovedFromRoom,
  });

  // Calibrate monotonic server clock offset when entering a room or reconnecting
  useEffect(() => {
    if (!activeRoomId || authStatus !== 'ready' || connectionStatus !== 'connected') {
      return;
    }

    let cancelled = false;
    calibrateClock(getServerTime)
      .then((snapshot) => {
        if (!cancelled) {
          setClockSync(snapshot);
        }
      })
      .catch(() => {
        // Fallback offset remains active until next calibration
      });

    return () => {
      cancelled = true;
    };
  }, [activeRoomId, authStatus, connectionStatus]);

  // Attempt session/room recovery on reload once anonymous auth is ready
  useEffect(() => {
    if (authStatus !== 'ready' || !userId || activeRoomId) return;

    const storedRoomId = loadActiveRoomId();
    if (!storedRoomId) return;

    let cancelled = false;
    setRestoringRoom(true);

    getRoomState(storedRoomId)
      .then((snapshot) => {
        if (cancelled) return;
        setInitialRoomState(snapshot);
        setActiveRoomId(snapshot.room.id);
        setGlobalNoticeKey(null);
      })
      .catch(() => {
        if (cancelled) return;
        clearActiveRoomId();
      })
      .finally(() => {
        if (!cancelled) {
          setRestoringRoom(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [authStatus, userId, activeRoomId]);

  const handleCreateRoom = useCallback(
    async (nickname: string) => {
      saveNickname(nickname);
      setSavedNickname(nickname);
      setGlobalNoticeKey(null);

      try {
        const activeSession = await ensureAnonymousSession();
        const snapshot = await createRoom(nickname);
        const isMember = snapshot.players.some(
          (player) => player.user_id === activeSession.user.id && player.status !== 'left'
        );
        if (!isMember) {
          throw new Error(t.landing.roomMemberMissing);
        }
        clearCodeFromUrl();
        saveActiveRoomId(snapshot.room.id);
        setInitialRoomState(snapshot);
        setActiveRoomId(snapshot.room.id);
      } catch (err) {
        throw new Error(mapSupabaseError(err, locale));
      }
    },
    [locale, t.landing.roomMemberMissing]
  );

  const handleJoinRoom = useCallback(
    async (code: string, nickname: string) => {
      saveNickname(nickname);
      setSavedNickname(nickname);
      setGlobalNoticeKey(null);

      try {
        const activeSession = await ensureAnonymousSession();
        const snapshot = await joinRoom(code, nickname);
        const isMember = snapshot.players.some(
          (player) => player.user_id === activeSession.user.id && player.status !== 'left'
        );
        if (!isMember) {
          throw new Error(t.landing.joinMemberMissing);
        }
        clearCodeFromUrl();
        saveActiveRoomId(snapshot.room.id);
        setInitialRoomState(snapshot);
        setActiveRoomId(snapshot.room.id);
      } catch (err) {
        throw new Error(mapSupabaseError(err, locale));
      }
    },
    [locale, t.landing.joinMemberMissing]
  );

  const handleToggleReady = useCallback(
    async (nextReady: boolean) => {
      if (!activeRoomId) return;
      try {
        const snapshot = await setReady(activeRoomId, nextReady);
        applySnapshot(snapshot);
      } catch (err) {
        throw new Error(mapSupabaseError(err, locale));
      }
    },
    [activeRoomId, applySnapshot, locale]
  );

  const handleStartGame = useCallback(async () => {
    if (!activeRoomId) return;
    try {
      const snapshot = await startGame(activeRoomId);
      applySnapshot(snapshot);
    } catch (err) {
      throw new Error(mapSupabaseError(err, locale));
    }
  }, [activeRoomId, applySnapshot, locale]);

  const handleAdvanceRound = useCallback(async () => {
    if (!activeRoomId || !roomState) return;
    try {
      const isFinalRound = roomState.room.current_round >= roomState.room.total_rounds;
      const snapshot = isFinalRound
        ? await finishGame(activeRoomId)
        : await startNextRound(activeRoomId);
      applySnapshot(snapshot);
    } catch (err) {
      throw new Error(mapSupabaseError(err, locale));
    }
  }, [activeRoomId, roomState, applySnapshot, locale]);

  const handlePlayAgain = useCallback(async () => {
    if (!activeRoomId) return;
    try {
      const snapshot = await playAgain(activeRoomId);
      applySnapshot(snapshot);
    } catch (err) {
      throw new Error(mapSupabaseError(err, locale));
    }
  }, [activeRoomId, applySnapshot, locale]);

  const handleTimeoutDue = useCallback(
    async (roundId: string): Promise<void> => {
      const snapshot = await finalizeRoundTimeout(roundId);
      applySnapshot(snapshot);
    },
    [applySnapshot]
  );

  const handleDeadlineRejected = useCallback((roundId: string) => {
    setDeadlineNoticeRoundId(roundId);
  }, []);

  const handleLeaveRoom = useCallback(async () => {
    if (!activeRoomId) return;
    try {
      await leaveRoom(activeRoomId);
    } catch {
      // Clear local state regardless so player is never stuck
    } finally {
      clearActiveRoomId();
      setActiveRoomId(null);
      setInitialRoomState(null);
      setDeadlineNoticeRoundId(null);
      setGlobalNoticeKey(null);
    }
  }, [activeRoomId]);

  const handleClaimHost = useCallback(async () => {
    if (!activeRoomId) return;
    try {
      const snapshot = await claimHost(activeRoomId);
      applySnapshot(snapshot);
    } catch (err) {
      throw new Error(mapSupabaseError(err, locale));
    }
  }, [activeRoomId, applySnapshot, locale]);

  const authError = authRawError ? mapSupabaseError(authRawError, locale) : null;
  const globalNotice = (() => {
    if (!globalNoticeKey) return null;
    if (globalNoticeKey in t.notices) {
      return t.notices[globalNoticeKey as keyof typeof t.notices];
    }
    return mapSupabaseError(globalNoticeKey, locale);
  })();

  if (restoringRoom) {
    return <ScreenLoader label={t.common.reconnectingToRoom} />;
  }

  if (roomState && userId) {
    if (roomState.room.status === 'playing') {
      if (roomState.current_round?.status === 'results') {
        return (
          <Suspense fallback={<ScreenLoader label={t.common.loadingResults} />}>
            <RoundResultsScreen
              roomState={roomState}
              userId={userId}
              connectionStatus={connectionStatus}
              canClaimHost={canClaimHost}
              realtimeError={realtimeError}
              wasDeadlineRejected={deadlineNoticeRoundId === roomState.current_round.id}
              onAdvance={handleAdvanceRound}
              onClaimHost={handleClaimHost}
              onLeaveRoom={handleLeaveRoom}
              onResync={resync}
            />
          </Suspense>
        );
      }
      return (
        <Suspense fallback={<ScreenLoader label={t.common.preparingRound} />}>
          <GameplayScreen
            roomState={roomState}
            userId={userId}
            clockSync={clockSync}
            connectionStatus={connectionStatus}
            realtimeError={realtimeError}
            onStateUpdate={applySnapshot}
            onDeadlineRejected={handleDeadlineRejected}
            onTimeoutDue={handleTimeoutDue}
            onLeaveRoom={handleLeaveRoom}
            onResync={resync}
          />
        </Suspense>
      );
    }

    if (roomState.room.status === 'finished') {
      return (
        <Suspense fallback={<ScreenLoader label={t.common.loadingStandings} />}>
          <FinalResultsScreen
            roomState={roomState}
            userId={userId}
            connectionStatus={connectionStatus}
            canClaimHost={canClaimHost}
            realtimeError={realtimeError}
            onPlayAgain={handlePlayAgain}
            onClaimHost={handleClaimHost}
            onLeaveRoom={handleLeaveRoom}
            onResync={resync}
          />
        </Suspense>
      );
    }

    return (
      <LobbyScreen
        roomState={roomState}
        userId={userId}
        onlineUserIds={onlineUserIds}
        hasPresenceSynced={hasPresenceSynced}
        connectionStatus={connectionStatus}
        canClaimHost={canClaimHost}
        realtimeError={realtimeError}
        onToggleReady={handleToggleReady}
        onStartGame={handleStartGame}
        onLeaveRoom={handleLeaveRoom}
        onClaimHost={handleClaimHost}
        onResync={resync}
      />
    );
  }

  return (
    <LandingScreen
      initialNickname={savedNickname}
      initialRoomCode={initialRoomCode}
      authStatus={authStatus}
      authError={authError}
      globalNotice={globalNotice}
      onRetryAuth={() => void retryAuth()}
      onCreateRoom={handleCreateRoom}
      onJoinRoom={handleJoinRoom}
    />
  );
}

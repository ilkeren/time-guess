import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { GAME_CONFIG } from '../config/gameConfig.ts';
import { getDictionary } from '../i18n/I18nContext.tsx';
import type { Locale } from '../i18n/types.ts';
import { mapSupabaseError } from '../lib/formatters.ts';
import { supabase } from '../lib/supabase.ts';
import { getRoomState, sendHeartbeat } from '../services/roomService.ts';
import type { Room, RoomPlayer, RoomStateSnapshot, Round } from '../types/database.ts';
import type { ConnectionStatus } from '../types/game.ts';

type NoticeKey = 'roomClosed' | 'roomInactive' | 'removedFromRoom' | 'leftRoom';

interface UseRoomRealtimeOptions {
  roomId: string | null;
  userId: string | null;
  accessToken: string | null;
  locale: Locale;
  initialState: RoomStateSnapshot | null;
  onRemovedFromRoom?: (noticeKeyOrError: NoticeKey | string) => void;
}

interface UseRoomRealtimeResult {
  roomState: RoomStateSnapshot | null;
  onlineUserIds: Set<string>;
  hasPresenceSynced: boolean;
  connectionStatus: ConnectionStatus;
  canClaimHost: boolean;
  realtimeError: string | null;
  resync: () => Promise<void>;
  applySnapshot: (snapshot: RoomStateSnapshot) => void;
}

function sortPlayers(players: RoomPlayer[]): RoomPlayer[] {
  return [...players].sort((a, b) => {
    const timeDiff = Date.parse(a.joined_at) - Date.parse(b.joined_at);
    return timeDiff !== 0 ? timeDiff : a.id.localeCompare(b.id);
  });
}

export function useRoomRealtime({
  roomId,
  userId,
  accessToken,
  locale,
  initialState,
  onRemovedFromRoom,
}: UseRoomRealtimeOptions): UseRoomRealtimeResult {
  const [roomState, setRoomState] = useState<RoomStateSnapshot | null>(initialState);
  const [onlineUserIds, setOnlineUserIds] = useState<Set<string>>(() => new Set());
  const [hasPresenceSynced, setHasPresenceSynced] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('connecting');
  const [rawRealtimeError, setRawRealtimeError] = useState<'interrupted' | unknown>(null);
  const [hostAbsentSinceMs, setHostAbsentSinceMs] = useState<number | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const onRemovedRef = useRef(onRemovedFromRoom);
  onRemovedRef.current = onRemovedFromRoom;
  const inFlightResyncRef = useRef<Promise<void> | null>(null);

  useEffect(() => {
    setRoomState(initialState);
  }, [initialState]);

  const isActiveMember = useMemo(() => {
    if (!roomState || !userId) return false;
    return roomState.players.some(
      (player) => player.user_id === userId && player.status !== 'left'
    );
  }, [roomState, userId]);

  const applySnapshot = useCallback((snapshot: RoomStateSnapshot) => {
    setRoomState({
      room: snapshot.room,
      players: sortPlayers(snapshot.players.filter((p) => p.status !== 'left')),
      current_round: snapshot.current_round,
    });
    setRawRealtimeError(null);
  }, []);

  const resync = useCallback(async () => {
    if (!roomId) return;
    if (inFlightResyncRef.current) {
      return inFlightResyncRef.current;
    }

    const request = (async () => {
      try {
        const snapshot = await getRoomState(roomId);
        applySnapshot(snapshot);
      } catch (err) {
        const raw =
          err instanceof Error ? err.message : typeof err === 'string' ? err : '';
        if (raw.includes('NOT_A_MEMBER') || raw.includes('ROOM_NOT_FOUND')) {
          onRemovedRef.current?.(raw);
          return;
        }
        setRawRealtimeError(err);
      }
    })().finally(() => {
      inFlightResyncRef.current = null;
    });

    inFlightResyncRef.current = request;
    return request;
  }, [roomId, applySnapshot]);

  // Realtime subscription + Presence (gated on validated active membership & JWT)
  useEffect(() => {
    if (!roomId || !userId || !accessToken || !isActiveMember || !supabase) {
      setOnlineUserIds(new Set());
      setHasPresenceSynced(false);
      setHostAbsentSinceMs(null);
      setConnectionStatus(navigator.onLine ? 'connecting' : 'offline');
      return;
    }

    const client = supabase;
    let cancelled = false;
    let isSubscribed = false;
    let activeChannel: ReturnType<typeof client.channel> | null = null;

    setHasPresenceSynced(false);
    setHostAbsentSinceMs(null);
    setConnectionStatus(navigator.onLine ? 'connecting' : 'offline');

    const startSubscription = async () => {
      await client.realtime.setAuth(accessToken);
      if (cancelled) return;

      const channel = client
        .channel(`room:${roomId}`, {
          config: {
            presence: { key: userId },
          },
        })
        .on('presence', { event: 'sync' }, () => {
          if (cancelled) return;
          const state = channel.presenceState<{ user_id: string; online_at: string }>();
          const activeIds = new Set<string>();
          for (const [key, metas] of Object.entries(state)) {
            if (Array.isArray(metas) && metas.length > 0) {
              activeIds.add(key);
            }
          }
          setOnlineUserIds(activeIds);
          if (isSubscribed) {
            setHasPresenceSynced(true);
          }
        })
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'rooms',
            filter: `id=eq.${roomId}`,
          },
          (payload) => {
            if (cancelled) return;
            if (payload.eventType === 'DELETE') {
              onRemovedRef.current?.('roomClosed');
              return;
            }
            const updatedRoom = payload.new as Room;
            if (updatedRoom.status === 'abandoned') {
              onRemovedRef.current?.('roomInactive');
              return;
            }
            setRoomState((prev) =>
              prev
                ? {
                    ...prev,
                    room: updatedRoom,
                  }
                : prev
            );
          }
        )
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'room_players',
            filter: `room_id=eq.${roomId}`,
          },
          (payload) => {
            if (cancelled) return;
            setRoomState((prev) => {
              if (!prev) return prev;

              if (payload.eventType === 'DELETE') {
                const removed = payload.old as Partial<RoomPlayer>;
                if (removed.user_id === userId) {
                  queueMicrotask(() => onRemovedRef.current?.('removedFromRoom'));
                  return prev;
                }
                return {
                  ...prev,
                  players: prev.players.filter((p) => p.id !== removed.id),
                };
              }

              const incoming = payload.new as RoomPlayer;
              if (incoming.status === 'left') {
                if (incoming.user_id === userId) {
                  queueMicrotask(() => onRemovedRef.current?.('leftRoom'));
                  return prev;
                }
                return {
                  ...prev,
                  players: prev.players.filter((p) => p.id !== incoming.id),
                };
              }

              const exists = prev.players.some((p) => p.id === incoming.id);
              const nextPlayers = exists
                ? prev.players.map((p) => (p.id === incoming.id ? incoming : p))
                : [...prev.players, incoming];

              return {
                ...prev,
                players: sortPlayers(nextPlayers),
              };
            });
          }
        )
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'rounds',
            filter: `room_id=eq.${roomId}`,
          },
          (payload) => {
            if (cancelled || payload.eventType === 'DELETE') return;
            const incomingRound = payload.new as Round;
            setRoomState((prev) => {
              if (!prev) return prev;
              if (
                incomingRound.game_number === prev.room.game_number &&
                incomingRound.round_number >= prev.room.current_round
              ) {
                return {
                  ...prev,
                  current_round: incomingRound,
                };
              }
              return prev;
            });
          }
        )
        .subscribe(async (status) => {
          if (cancelled) return;
          if (status === 'SUBSCRIBED') {
            isSubscribed = true;
            setConnectionStatus('connected');
            setRawRealtimeError(null);
            await channel.track({
              user_id: userId,
              online_at: new Date().toISOString(),
            });
            if (!cancelled) {
              void resync();
            }
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            isSubscribed = false;
            setHasPresenceSynced(false);
            setConnectionStatus(navigator.onLine ? 'reconnecting' : 'offline');
            setRawRealtimeError('interrupted');
          } else if (status === 'CLOSED') {
            isSubscribed = false;
            setHasPresenceSynced(false);
            setConnectionStatus('offline');
          }
        });

      activeChannel = channel;
    };

    void startSubscription();

    const handleOnline = () => {
      setConnectionStatus('reconnecting');
      void resync();
    };

    const handleOffline = () => {
      setHasPresenceSynced(false);
      setConnectionStatus('offline');
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void resync();
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      cancelled = true;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      document.removeEventListener('visibilitychange', handleVisibility);
      if (activeChannel) {
        void client.removeChannel(activeChannel);
      }
    };
  }, [roomId, userId, accessToken, isActiveMember, resync]);

  // Periodic heartbeat (only while validated as an active room member)
  useEffect(() => {
    if (!roomId || !userId || !accessToken || !isActiveMember || !supabase) return;

    const timer = window.setInterval(() => {
      void sendHeartbeat(roomId).catch(() => {
        // Handled softly by connection state / next resync
      });
    }, GAME_CONFIG.HEARTBEAT_INTERVAL_MS);

    return () => window.clearInterval(timer);
  }, [roomId, userId, accessToken, isActiveMember]);

  // Track host absence strictly via local wall time after Presence has synced
  const hostUserId = roomState?.room.host_user_id ?? null;
  const isHostOnline = Boolean(hostUserId && onlineUserIds.has(hostUserId));
  const shouldWatchHost = Boolean(
    isActiveMember &&
      connectionStatus === 'connected' &&
      hasPresenceSynced &&
      hostUserId &&
      hostUserId !== userId &&
      !isHostOnline
  );

  useEffect(() => {
    if (!shouldWatchHost) {
      setHostAbsentSinceMs(null);
      return;
    }

    setHostAbsentSinceMs((prev) => prev ?? Date.now());
  }, [shouldWatchHost]);

  useEffect(() => {
    if (!shouldWatchHost) return;
    setNowMs(Date.now());
    const tick = window.setInterval(() => setNowMs(Date.now()), 5000);
    return () => window.clearInterval(tick);
  }, [shouldWatchHost]);

  const canClaimHost = Boolean(
    shouldWatchHost &&
      hostAbsentSinceMs !== null &&
      nowMs - hostAbsentSinceMs >= GAME_CONFIG.STALE_HOST_MS
  );

  const realtimeError =
    rawRealtimeError === null
      ? null
      : rawRealtimeError === 'interrupted'
        ? getDictionary(locale).notices.realtimeInterrupted
        : mapSupabaseError(rawRealtimeError, locale);

  return {
    roomState,
    onlineUserIds,
    hasPresenceSynced,
    connectionStatus,
    canClaimHost,
    realtimeError,
    resync,
    applySnapshot,
  };
}

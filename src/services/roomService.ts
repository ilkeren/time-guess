import { STORAGE_KEYS } from '../config/gameConfig.ts';
import { getSupabaseClient } from '../lib/supabase.ts';
import { ensureAnonymousSession } from './authService.ts';
import type {
  HeartbeatResult,
  LeaveRoomResult,
  RoomStateSnapshot,
} from '../types/database.ts';

export async function createRoom(nickname: string): Promise<RoomStateSnapshot> {
  await ensureAnonymousSession();
  const client = getSupabaseClient();
  const { data, error } = await client.rpc('create_room', {
    p_nickname: nickname,
  });
  if (error) throw error;
  return data as RoomStateSnapshot;
}

export async function joinRoom(code: string, nickname: string): Promise<RoomStateSnapshot> {
  await ensureAnonymousSession();
  const client = getSupabaseClient();
  const { data, error } = await client.rpc('join_room', {
    p_code: code,
    p_nickname: nickname,
  });
  if (error) throw error;
  return data as RoomStateSnapshot;
}

export async function setReady(roomId: string, isReady: boolean): Promise<RoomStateSnapshot> {
  const client = getSupabaseClient();
  const { data, error } = await client.rpc('set_ready', {
    p_room_id: roomId,
    p_is_ready: isReady,
  });
  if (error) throw error;
  return data as RoomStateSnapshot;
}

export async function leaveRoom(roomId: string): Promise<LeaveRoomResult> {
  const client = getSupabaseClient();
  const { data, error } = await client.rpc('leave_room', {
    p_room_id: roomId,
  });
  if (error) throw error;
  return data as LeaveRoomResult;
}

export async function claimHost(roomId: string): Promise<RoomStateSnapshot> {
  const client = getSupabaseClient();
  const { data, error } = await client.rpc('claim_host', {
    p_room_id: roomId,
  });
  if (error) throw error;
  return data as RoomStateSnapshot;
}

export async function getRoomState(roomId: string): Promise<RoomStateSnapshot> {
  const client = getSupabaseClient();
  const { data, error } = await client.rpc('get_room_state', {
    p_room_id: roomId,
  });
  if (error) throw error;
  return data as RoomStateSnapshot;
}

export async function sendHeartbeat(roomId: string): Promise<HeartbeatResult> {
  const client = getSupabaseClient();
  const { data, error } = await client.rpc('heartbeat', {
    p_room_id: roomId,
  });
  if (error) throw error;
  return data as HeartbeatResult;
}

export function loadSavedNickname(): string {
  try {
    return window.localStorage.getItem(STORAGE_KEYS.NICKNAME) ?? '';
  } catch {
    return '';
  }
}

export function saveNickname(nickname: string): void {
  try {
    window.localStorage.setItem(STORAGE_KEYS.NICKNAME, nickname);
  } catch {
    // Ignore storage quota or privacy-mode errors
  }
}

export function loadActiveRoomId(): string | null {
  try {
    return window.sessionStorage.getItem(STORAGE_KEYS.ACTIVE_ROOM_ID);
  } catch {
    return null;
  }
}

export function saveActiveRoomId(roomId: string): void {
  try {
    window.sessionStorage.setItem(STORAGE_KEYS.ACTIVE_ROOM_ID, roomId);
  } catch {
    // Ignore storage errors
  }
}

export function clearActiveRoomId(): void {
  try {
    window.sessionStorage.removeItem(STORAGE_KEYS.ACTIVE_ROOM_ID);
  } catch {
    // Ignore storage errors
  }
}

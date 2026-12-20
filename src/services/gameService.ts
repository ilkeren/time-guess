import { getSupabaseClient } from '../lib/supabase.ts';
import type {
  RoomStateSnapshot,
  Round,
  RoundSubmission,
  RoundTargetResponse,
  ServerTimeResult,
  SubmitEstimateResponse,
} from '../types/database.ts';

export async function getServerTime(): Promise<number> {
  const client = getSupabaseClient();
  const { data, error } = await client.rpc('get_server_time');
  if (error) throw error;
  return (data as ServerTimeResult).server_time_ms;
}

export async function startGame(roomId: string): Promise<RoomStateSnapshot> {
  const client = getSupabaseClient();
  const { data, error } = await client.rpc('start_game', {
    p_room_id: roomId,
  });
  if (error) throw error;
  return data as RoomStateSnapshot;
}

export async function getRoundTarget(roundId: string): Promise<RoundTargetResponse> {
  const client = getSupabaseClient();
  const { data, error } = await client.rpc('get_round_target', {
    p_round_id: roundId,
  });
  if (error) throw error;
  return data as RoundTargetResponse;
}

export async function submitEstimate(
  roundId: string,
  clientElapsedMs: number
): Promise<SubmitEstimateResponse> {
  const client = getSupabaseClient();
  const { data, error } = await client.rpc('submit_estimate', {
    p_round_id: roundId,
    p_client_elapsed_ms: Math.max(0, Math.round(clientElapsedMs)),
  });
  if (error) throw error;
  return data as SubmitEstimateResponse;
}

export async function finalizeRoundTimeout(roundId: string): Promise<RoomStateSnapshot> {
  const client = getSupabaseClient();
  const { data, error } = await client.rpc('finalize_round_timeout', {
    p_round_id: roundId,
  });
  if (error) throw error;
  return data as RoomStateSnapshot;
}

export async function startNextRound(roomId: string): Promise<RoomStateSnapshot> {
  const client = getSupabaseClient();
  const { data, error } = await client.rpc('start_next_round', {
    p_room_id: roomId,
  });
  if (error) throw error;
  return data as RoomStateSnapshot;
}

export async function finishGame(roomId: string): Promise<RoomStateSnapshot> {
  const client = getSupabaseClient();
  const { data, error } = await client.rpc('finish_game', {
    p_room_id: roomId,
  });
  if (error) throw error;
  return data as RoomStateSnapshot;
}

export async function playAgain(roomId: string): Promise<RoomStateSnapshot> {
  const client = getSupabaseClient();
  const { data, error } = await client.rpc('play_again', {
    p_room_id: roomId,
  });
  if (error) throw error;
  return data as RoomStateSnapshot;
}

export async function fetchRoundSubmissions(roundId: string): Promise<RoundSubmission[]> {
  const client = getSupabaseClient();
  const { data, error } = await client
    .from('round_submissions')
    .select('*')
    .eq('round_id', roundId)
    .order('diff_ms', { ascending: true });
  if (error) throw error;
  return (data ?? []) as RoundSubmission[];
}

export interface GameSummaryData {
  rounds: Round[];
  submissions: RoundSubmission[];
}

export async function fetchGameSummary(
  roomId: string,
  gameNumber: number
): Promise<GameSummaryData> {
  const client = getSupabaseClient();

  const { data: roundsData, error: roundsError } = await client
    .from('rounds')
    .select('*')
    .eq('room_id', roomId)
    .eq('game_number', gameNumber)
    .order('round_number', { ascending: true });

  if (roundsError) throw roundsError;
  const rounds = (roundsData ?? []) as Round[];
  if (rounds.length === 0) {
    return { rounds: [], submissions: [] };
  }

  const roundIds = rounds.map((round) => round.id);
  const { data: subsData, error: subsError } = await client
    .from('round_submissions')
    .select('*')
    .eq('room_id', roomId)
    .in('round_id', roundIds);

  if (subsError) throw subsError;
  return {
    rounds,
    submissions: (subsData ?? []) as RoundSubmission[],
  };
}

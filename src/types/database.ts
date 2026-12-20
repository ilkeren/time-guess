export type RoomStatus = 'lobby' | 'playing' | 'finished' | 'abandoned';
export type PlayerStatus = 'active' | 'disconnected' | 'left';
export type RoundStatus = 'in_progress' | 'results';

export interface Room {
  id: string;
  code: string;
  host_user_id: string;
  status: RoomStatus;
  game_number: number;
  current_round: number;
  total_rounds: number;
  min_target_ms: number;
  max_target_ms: number;
  target_step_ms: number;
  min_players: number;
  max_players: number;
  created_at: string;
  updated_at: string;
}

export interface RoomPlayer {
  id: string;
  room_id: string;
  user_id: string;
  nickname: string;
  is_ready: boolean;
  score: number;
  status: PlayerStatus;
  submitted_round_key: string | null;
  joined_at: string;
  last_seen_at: string;
}

export interface Round {
  id: string;
  room_id: string;
  game_number: number;
  round_number: number;
  status: RoundStatus;
  display_starts_at: string;
  display_ends_at: string;
  estimation_starts_at: string;
  round_deadline_at: string;
  revealed_target_ms: number | null;
  winner_user_ids: string[] | null;
  resolved_at: string | null;
  created_at: string;
}

export interface RoomStateSnapshot {
  room: Room;
  players: RoomPlayer[];
  current_round: Round | null;
}

export interface LeaveRoomResult {
  left: boolean;
  room_id: string;
}

export interface HeartbeatResult {
  ok: boolean;
  server_time_ms: number;
}

export interface ServerTimeResult {
  server_time_ms: number;
}

export interface RoundSubmission {
  id: string;
  round_id: string;
  room_id: string;
  user_id: string;
  server_elapsed_ms: number;
  client_elapsed_ms: number | null;
  accepted_estimate_ms: number;
  diff_ms: number;
  signed_diff_ms: number;
  is_winner: boolean;
  submitted_at: string;
}

export interface RoundTargetResponse {
  round_id: string;
  target_ms: number | null;
  server_time_ms: number;
}

export interface SubmitEstimateResponse {
  accepted: boolean;
  already_submitted: boolean;
  deadline_exceeded?: boolean;
  error_code?: string;
  state: RoomStateSnapshot;
}

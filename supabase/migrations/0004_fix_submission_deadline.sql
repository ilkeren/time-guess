-- TIME GUESS — Migration 0004: Forward-Only Submission Deadline Security & Reliability Fix
-- Fixes deadline validation, stale/abandoned room-round checks, and concurrent
-- submit_estimate() / finalize_round_timeout() response consistency.
--
-- Changes:
--   1. public.submit_estimate(uuid, integer):
--      - Preserves strict rooms -> rounds -> room_players FOR UPDATE lock ordering.
--      - Explicitly validates room existence (not abandoned), round existence,
--        active membership, and active round match (game_number / round_number).
--      - Preserves idempotent duplicate check BEFORE deadline/status checks so retries
--        of valid on-time submissions still return already_submitted = true.
--      - Returns consistent JSON (never raises ROUND_ALREADY_FINISHED on a race)
--        when the active round has just transitioned to 'results' concurrently.
--      - Validates authoritative server timestamp (clock_timestamp()) against
--        rounds.round_deadline_at AFTER acquiring row locks:
--          v_now <= round_deadline_at -> accepted (inclusive of exact deadline)
--          v_now >  round_deadline_at -> rejected, round atomically finalized,
--                                        returns deadline_exceeded = true (no row inserted)
--      - Never trusts client-supplied p_client_elapsed_ms for deadline validity.
--      - Preserves bounded 500ms latency compensation only for on-time submissions.
--   2. public.finalize_round_timeout(uuid):
--      - Preserves strict rooms -> rounds -> room_players FOR UPDATE lock ordering.
--      - Explicitly validates room existence (not abandoned), round existence,
--        and active membership.
--      - Preserves idempotent return when v_round.status = 'results'.
--      - Validates room.status = 'playing' and active game_number / round_number
--        before finalizing an in_progress round.
--      - Uses exact complement boundary (clock_timestamp() <= round_deadline_at
--        raises ROUND_DEADLINE_NOT_REACHED).
--
-- Security invariants preserved:
--   - SECURITY DEFINER with fixed search_path = public, pg_temp
--   - anon / PUBLIC execute revoked; authenticated only
--   - Zero RLS weakening; zero early target or estimate exposure

-- ---------------------------------------------------------------------------
-- 1. public.submit_estimate (server-authoritative deadline & race consistency)
-- ---------------------------------------------------------------------------
create or replace function public.submit_estimate(
  p_round_id uuid,
  p_client_elapsed_ms integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := (select auth.uid());
  v_room_id uuid;
  v_room public.rooms%rowtype;
  v_round public.rounds%rowtype;
  v_player public.room_players%rowtype;
  v_existing_sub_id uuid;
  v_is_active_round boolean;
  v_resolved_by_deadline boolean;
  v_target_ms integer;
  v_now timestamptz;
  v_server_elapsed_ms integer;
  v_accepted_estimate_ms integer;
  v_signed_diff_ms integer;
  v_diff_ms integer;
  v_inserted_id uuid;
  v_max_latency_comp_ms constant integer := 500;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED';
  end if;

  -- Discover room_id first so locks always follow rooms -> rounds -> room_players order
  select r.room_id
  into v_room_id
  from public.rounds r
  where r.id = p_round_id;

  if v_room_id is null then
    raise exception 'ROUND_NOT_FOUND';
  end if;

  select *
  into v_room
  from public.rooms rm
  where rm.id = v_room_id
  for update;

  if v_room.id is null or v_room.status = 'abandoned' then
    raise exception 'ROOM_NOT_FOUND';
  end if;

  select *
  into v_round
  from public.rounds r
  where r.id = p_round_id
  for update;

  if v_round.id is null then
    raise exception 'ROUND_NOT_FOUND';
  end if;

  select *
  into v_player
  from public.room_players rp
  where rp.room_id = v_room.id
    and rp.user_id = v_uid
    and rp.status <> 'left'
  for update;

  if v_player.id is null then
    raise exception 'NOT_A_MEMBER';
  end if;

  v_is_active_round := (
    v_round.game_number = v_room.game_number
    and v_round.round_number = v_room.current_round
  );

  -- Idempotent duplicate protection BEFORE deadline/status checks so retries of valid
  -- on-time submissions return success cleanly instead of false deadline errors.
  select s.id
  into v_existing_sub_id
  from public.round_submissions s
  where s.round_id = p_round_id
    and s.user_id = v_uid;

  if v_existing_sub_id is not null then
    return jsonb_build_object(
      'accepted', true,
      'already_submitted', true,
      'deadline_exceeded', false,
      'state', private.build_room_state(v_room.id)
    );
  end if;

  -- Prevent stale or older round IDs from affecting a newer round or match
  if not v_is_active_round then
    raise exception 'ROUND_ALREADY_FINISHED';
  end if;

  if v_room.status <> 'playing' then
    raise exception 'GAME_NOT_IN_PROGRESS';
  end if;

  -- Capture authoritative server timestamp AFTER acquiring row locks
  v_now := clock_timestamp();

  -- Classify whether the already-resolved active round ended due to the deadline
  -- using its actual resolved_at timestamp (never just v_now > round_deadline_at).
  if v_round.status <> 'in_progress' then
    v_resolved_by_deadline := (
      v_round.resolved_at is not null
      and v_round.resolved_at > v_round.round_deadline_at
    );

    return jsonb_build_object(
      'accepted', false,
      'already_submitted', false,
      'deadline_exceeded', v_resolved_by_deadline,
      'error_code', case
        when v_resolved_by_deadline then 'ROUND_DEADLINE_EXCEEDED'
        else 'ROUND_ALREADY_FINISHED'
      end,
      'state', private.build_room_state(v_room.id)
    );
  end if;

  if v_now < v_round.estimation_starts_at then
    raise exception 'ESTIMATION_NOT_STARTED';
  end if;

  -- STRICT SERVER-AUTHORITATIVE DEADLINE VALIDATION:
  -- Client-supplied p_client_elapsed_ms is NEVER consulted for deadline eligibility.
  -- Returning JSON (instead of raising) commits the atomic round finalization immediately.
  if v_now > v_round.round_deadline_at then
    perform private.resolve_round_locked(p_round_id);

    return jsonb_build_object(
      'accepted', false,
      'already_submitted', false,
      'deadline_exceeded', true,
      'error_code', 'ROUND_DEADLINE_EXCEEDED',
      'state', private.build_room_state(v_room.id)
    );
  end if;

  v_server_elapsed_ms := floor(extract(epoch from (v_now - v_round.estimation_starts_at)) * 1000)::integer;

  -- Bounded latency compensation applies ONLY to valid on-time submissions
  if p_client_elapsed_ms is null then
    v_accepted_estimate_ms := v_server_elapsed_ms;
  else
    v_accepted_estimate_ms := greatest(
      greatest(0, v_server_elapsed_ms - v_max_latency_comp_ms),
      least(v_server_elapsed_ms, p_client_elapsed_ms)
    );
  end if;

  select rs.target_ms
  into v_target_ms
  from public.round_secrets rs
  where rs.round_id = p_round_id;

  if v_target_ms is null then
    raise exception 'ROUND_SECRET_MISSING';
  end if;

  v_signed_diff_ms := v_accepted_estimate_ms - v_target_ms;
  v_diff_ms := abs(v_signed_diff_ms);

  insert into public.round_submissions (
    round_id,
    room_id,
    user_id,
    server_elapsed_ms,
    client_elapsed_ms,
    accepted_estimate_ms,
    diff_ms,
    signed_diff_ms,
    is_winner,
    submitted_at
  ) values (
    p_round_id,
    v_room.id,
    v_uid,
    v_server_elapsed_ms,
    case when p_client_elapsed_ms is null then null else greatest(0, p_client_elapsed_ms) end,
    v_accepted_estimate_ms,
    v_diff_ms,
    v_signed_diff_ms,
    false,
    v_now
  )
  on conflict (round_id, user_id) do nothing
  returning id into v_inserted_id;

  if v_inserted_id is null then
    return jsonb_build_object(
      'accepted', true,
      'already_submitted', true,
      'deadline_exceeded', false,
      'state', private.build_room_state(v_room.id)
    );
  end if;

  update public.room_players
  set
    submitted_round_key = v_round.game_number::text || ':' || v_round.round_number::text,
    status = 'active',
    last_seen_at = now()
  where id = v_player.id;

  perform private.maybe_resolve_round_locked(p_round_id);

  return jsonb_build_object(
    'accepted', true,
    'already_submitted', false,
    'deadline_exceeded', false,
    'state', private.build_room_state(v_room.id)
  );
end;
$$;

revoke all on function public.submit_estimate(uuid, integer) from public, anon;
grant execute on function public.submit_estimate(uuid, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. public.finalize_round_timeout (strict room/round validation & aligned boundary)
-- ---------------------------------------------------------------------------
create or replace function public.finalize_round_timeout(p_round_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := (select auth.uid());
  v_room_id uuid;
  v_room public.rooms%rowtype;
  v_round public.rounds%rowtype;
  v_player public.room_players%rowtype;
  v_is_active_round boolean;
  v_is_finished_final_round boolean;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED';
  end if;

  select r.room_id
  into v_room_id
  from public.rounds r
  where r.id = p_round_id;

  if v_room_id is null then
    raise exception 'ROUND_NOT_FOUND';
  end if;

  -- Preserve strict rooms -> rounds -> room_players lock ordering
  select *
  into v_room
  from public.rooms rm
  where rm.id = v_room_id
  for update;

  if v_room.id is null or v_room.status = 'abandoned' then
    raise exception 'ROOM_NOT_FOUND';
  end if;

  select *
  into v_round
  from public.rounds r
  where r.id = p_round_id
  for update;

  if v_round.id is null then
    raise exception 'ROUND_NOT_FOUND';
  end if;

  select *
  into v_player
  from public.room_players rp
  where rp.room_id = v_room_id
    and rp.user_id = v_uid
    and rp.status <> 'left'
  for update;

  if v_player.id is null then
    raise exception 'NOT_A_MEMBER';
  end if;

  v_is_active_round := (
    v_round.game_number = v_room.game_number
    and v_round.round_number = v_room.current_round
  );
  v_is_finished_final_round := (
    v_room.status = 'finished'
    and v_round.game_number = v_room.game_number
    and v_round.round_number = v_room.total_rounds
  );

  if v_room.status = 'lobby' then
    raise exception 'GAME_NOT_IN_PROGRESS';
  end if;

  -- Idempotent return is strictly scoped to valid current match/round contexts:
  -- active playing round OR the final round of a newly finished match.
  if v_round.status = 'results' then
    if (v_room.status = 'playing' and v_is_active_round)
       or v_is_finished_final_round then
      return private.build_room_state(v_room_id);
    end if;
    raise exception 'ROUND_ALREADY_FINISHED';
  end if;

  if v_room.status <> 'playing' then
    raise exception 'GAME_NOT_IN_PROGRESS';
  end if;

  if not v_is_active_round then
    raise exception 'ROUND_ALREADY_FINISHED';
  end if;

  -- Exact complement of submit_estimate(): valid only when strictly past deadline
  if clock_timestamp() <= v_round.round_deadline_at then
    raise exception 'ROUND_DEADLINE_NOT_REACHED';
  end if;

  perform private.resolve_round_locked(p_round_id);

  return private.build_room_state(v_room_id);
end;
$$;

revoke all on function public.finalize_round_timeout(uuid) from public, anon;
grant execute on function public.finalize_round_timeout(uuid) to authenticated;

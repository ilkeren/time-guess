-- TIME GUESS — Migration 0003: Server-Authoritative Gameplay & Scoring RPCs
-- Implements:
--   Private helpers : generate_target_ms, create_round_with_secret,
--                     resolve_round_locked, maybe_resolve_round_locked
--   Public RPCs     : get_server_time, start_game, get_round_target,
--                     submit_estimate, finalize_round_timeout,
--                     start_next_round, finish_game, play_again
--   Updated RPC     : leave_room (resolves active round if last pending player leaves)
--
-- Security invariants:
--   - All functions are SECURITY DEFINER with fixed search_path = public, pg_temp.
--   - All public RPCs require authenticated JWT (auth.uid() IS NOT NULL).
--   - Secret targets live in public.round_secrets and are never exposed before
--     the synchronized 3-second display window or after it closes until results.
--   - Lock ordering is strictly rooms -> rounds to prevent deadlocks.
--   - Ties award +1 point to every player matching min(diff_ms); no arrival-order tiebreak.
--   - Never relies on PL/pgSQL FOUND after SELECT COUNT(*).

-- ---------------------------------------------------------------------------
-- Private helpers
-- ---------------------------------------------------------------------------

-- Uniform, independent random target selection using rejection sampling (zero modulo bias).
create or replace function private.generate_target_ms(
  p_min_ms integer,
  p_max_ms integer,
  p_step_ms integer
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_buckets integer;
  v_max_unbiased integer;
  v_bytes bytea;
  v_rand integer;
begin
  if p_step_ms <= 0 or p_max_ms < p_min_ms or ((p_max_ms - p_min_ms) % p_step_ms) <> 0 then
    raise exception 'INVALID_TARGET_RANGE';
  end if;

  v_buckets := ((p_max_ms - p_min_ms) / p_step_ms) + 1;
  v_max_unbiased := (65536 / v_buckets) * v_buckets;

  loop
    v_bytes := extensions.gen_random_bytes(2);
    v_rand := (get_byte(v_bytes, 0) * 256) + get_byte(v_bytes, 1);
    if v_rand < v_max_unbiased then
      return p_min_ms + ((v_rand % v_buckets) * p_step_ms);
    end if;
  end loop;
end;
$$;

revoke all on function private.generate_target_ms(integer, integer, integer) from public;

-- Creates a new round row and its matching server-only secret target.
create or replace function private.create_round_with_secret(
  p_room public.rooms,
  p_round_number integer
)
returns public.rounds
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_target_ms integer;
  v_display_starts_at timestamptz;
  v_display_ends_at timestamptz;
  v_estimation_starts_at timestamptz;
  v_timeout_ms integer;
  v_deadline_at timestamptz;
  v_round public.rounds%rowtype;
begin
  v_target_ms := private.generate_target_ms(
    p_room.min_target_ms,
    p_room.max_target_ms,
    p_room.target_step_ms
  );

  -- 1500ms lead-in sync buffer + exactly 3 seconds target reveal window
  v_display_starts_at := clock_timestamp() + interval '1500 milliseconds';
  v_display_ends_at := v_display_starts_at + interval '3 seconds';
  v_estimation_starts_at := v_display_ends_at;

  -- Dynamic timeout failsafe: target * 2 + 10s, clamped to [20s, 45s]
  v_timeout_ms := greatest(20000, least(45000, (v_target_ms * 2) + 10000));
  v_deadline_at := v_estimation_starts_at + make_interval(secs => v_timeout_ms / 1000.0);

  insert into public.rounds (
    room_id,
    game_number,
    round_number,
    status,
    display_starts_at,
    display_ends_at,
    estimation_starts_at,
    round_deadline_at,
    revealed_target_ms,
    winner_user_ids,
    resolved_at
  ) values (
    p_room.id,
    p_room.game_number,
    p_round_number,
    'in_progress',
    v_display_starts_at,
    v_display_ends_at,
    v_estimation_starts_at,
    v_deadline_at,
    null,
    null,
    null
  )
  returning * into v_round;

  insert into public.round_secrets (round_id, target_ms)
  values (v_round.id, v_target_ms);

  return v_round;
end;
$$;

revoke all on function private.create_round_with_secret(public.rooms, integer) from public;

-- Resolves an in-progress round (caller MUST hold FOR UPDATE locks on rooms -> rounds).
create or replace function private.resolve_round_locked(p_round_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_round public.rounds%rowtype;
  v_target_ms integer;
  v_min_diff integer;
  v_winner_ids uuid[];
begin
  select *
  into v_round
  from public.rounds r
  where r.id = p_round_id;

  if v_round.id is null or v_round.status = 'results' then
    return false;
  end if;

  select rs.target_ms
  into v_target_ms
  from public.round_secrets rs
  where rs.round_id = p_round_id;

  if v_target_ms is null then
    raise exception 'ROUND_SECRET_MISSING';
  end if;

  select min(s.diff_ms)
  into v_min_diff
  from public.round_submissions s
  where s.round_id = p_round_id;

  if v_min_diff is not null then
    -- Award equal victory (+1 point) to every submission tied for smallest diff_ms
    update public.round_submissions
    set is_winner = true
    where round_id = p_round_id
      and diff_ms = v_min_diff;

    select coalesce(array_agg(s.user_id order by s.user_id), '{}'::uuid[])
    into v_winner_ids
    from public.round_submissions s
    where s.round_id = p_round_id
      and s.diff_ms = v_min_diff;

    update public.room_players rp
    set score = rp.score + 1
    where rp.room_id = v_round.room_id
      and rp.user_id = any(v_winner_ids);
  else
    v_winner_ids := '{}'::uuid[];
  end if;

  update public.rounds
  set
    status = 'results',
    revealed_target_ms = v_target_ms,
    winner_user_ids = v_winner_ids,
    resolved_at = clock_timestamp()
  where id = p_round_id;

  return true;
end;
$$;

revoke all on function private.resolve_round_locked(uuid) from public;

-- Resolves the round if all active (non-left) players have submitted.
create or replace function private.maybe_resolve_round_locked(p_round_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_round public.rounds%rowtype;
  v_active_count integer;
  v_submitted_active_count integer;
begin
  select *
  into v_round
  from public.rounds r
  where r.id = p_round_id;

  if v_round.id is null or v_round.status <> 'in_progress' then
    return false;
  end if;

  select count(*)
  into v_active_count
  from public.room_players rp
  where rp.room_id = v_round.room_id
    and rp.status <> 'left';

  if v_active_count = 0 then
    return false;
  end if;

  select count(*)
  into v_submitted_active_count
  from public.round_submissions s
  join public.room_players rp
    on rp.room_id = s.room_id
   and rp.user_id = s.user_id
  where s.round_id = p_round_id
    and rp.status <> 'left';

  if v_submitted_active_count >= v_active_count then
    return private.resolve_round_locked(p_round_id);
  end if;

  return false;
end;
$$;

revoke all on function private.maybe_resolve_round_locked(uuid) from public;

-- ---------------------------------------------------------------------------
-- 1. get_server_time
-- ---------------------------------------------------------------------------
create or replace function public.get_server_time()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED';
  end if;

  return jsonb_build_object(
    'server_time_ms', floor(extract(epoch from clock_timestamp()) * 1000)::bigint
  );
end;
$$;

revoke all on function public.get_server_time() from public, anon;
grant execute on function public.get_server_time() to authenticated;

-- ---------------------------------------------------------------------------
-- 2. start_game
-- ---------------------------------------------------------------------------
create or replace function public.start_game(p_room_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := (select auth.uid());
  v_room public.rooms%rowtype;
  v_active_count integer;
  v_unready_count integer;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED';
  end if;

  select *
  into v_room
  from public.rooms r
  where r.id = p_room_id
  for update;

  if v_room.id is null or v_room.status = 'abandoned' then
    raise exception 'ROOM_NOT_FOUND';
  end if;

  if v_room.host_user_id <> v_uid then
    raise exception 'NOT_HOST';
  end if;

  if v_room.status <> 'lobby' then
    raise exception 'GAME_ALREADY_STARTED';
  end if;

  select count(*)
  into v_active_count
  from public.room_players rp
  where rp.room_id = p_room_id
    and rp.status <> 'left';

  if v_active_count < v_room.min_players then
    raise exception 'NOT_ENOUGH_PLAYERS';
  end if;

  if v_active_count > v_room.max_players then
    raise exception 'ROOM_FULL';
  end if;

  select count(*)
  into v_unready_count
  from public.room_players rp
  where rp.room_id = p_room_id
    and rp.status <> 'left'
    and rp.user_id <> v_room.host_user_id
    and rp.is_ready = false;

  if v_unready_count > 0 then
    raise exception 'PLAYERS_NOT_READY';
  end if;

  update public.room_players
  set
    score = 0,
    submitted_round_key = null,
    status = 'active',
    is_ready = true,
    last_seen_at = case when user_id = v_uid then now() else last_seen_at end
  where room_id = p_room_id
    and status <> 'left';

  update public.rooms
  set
    status = 'playing',
    current_round = 1
  where id = p_room_id
  returning * into v_room;

  perform private.create_round_with_secret(v_room, 1);

  return private.build_room_state(p_room_id);
end;
$$;

revoke all on function public.start_game(uuid) from public, anon;
grant execute on function public.start_game(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. get_round_target (strictly time-gated during the 3-second reveal window)
-- ---------------------------------------------------------------------------
create or replace function public.get_round_target(p_round_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := (select auth.uid());
  v_round public.rounds%rowtype;
  v_now timestamptz := clock_timestamp();
  v_target_ms integer := null;
  v_is_member boolean := false;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED';
  end if;

  select *
  into v_round
  from public.rounds r
  where r.id = p_round_id;

  if v_round.id is null then
    raise exception 'ROUND_NOT_FOUND';
  end if;

  select exists (
    select 1
    from public.room_players rp
    where rp.room_id = v_round.room_id
      and rp.user_id = v_uid
      and rp.status <> 'left'
  )
  into v_is_member;

  if not v_is_member then
    raise exception 'NOT_A_MEMBER';
  end if;

  if v_round.status = 'results' then
    v_target_ms := v_round.revealed_target_ms;
  elsif v_now >= (v_round.display_starts_at - interval '350 milliseconds')
    and v_now <= v_round.display_ends_at then
    select rs.target_ms
    into v_target_ms
    from public.round_secrets rs
    where rs.round_id = p_round_id;
  end if;

  return jsonb_build_object(
    'round_id', p_round_id,
    'target_ms', v_target_ms,
    'server_time_ms', floor(extract(epoch from v_now) * 1000)::bigint
  );
end;
$$;

revoke all on function public.get_round_target(uuid) from public, anon;
grant execute on function public.get_round_target(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. submit_estimate (server-authoritative, latency-clamped, idempotent)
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

  -- Discover room_id first so locks always follow rooms -> rounds order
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

  if v_room.status <> 'playing' then
    raise exception 'GAME_NOT_IN_PROGRESS';
  end if;

  -- Idempotent duplicate protection
  select s.id
  into v_existing_sub_id
  from public.round_submissions s
  where s.round_id = p_round_id
    and s.user_id = v_uid;

  if v_existing_sub_id is not null then
    return jsonb_build_object(
      'accepted', true,
      'already_submitted', true,
      'state', private.build_room_state(v_room.id)
    );
  end if;

  if v_round.status <> 'in_progress' then
    raise exception 'ROUND_ALREADY_FINISHED';
  end if;

  v_now := clock_timestamp();
  v_server_elapsed_ms := floor(extract(epoch from (v_now - v_round.estimation_starts_at)) * 1000)::integer;

  if v_server_elapsed_ms < 0 then
    raise exception 'ESTIMATION_NOT_STARTED';
  end if;

  -- Bounded latency compensation: prevents mobile uplink penalties while blocking forged values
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
    'state', private.build_room_state(v_room.id)
  );
end;
$$;

revoke all on function public.submit_estimate(uuid, integer) from public, anon;
grant execute on function public.submit_estimate(uuid, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. finalize_round_timeout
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
  v_is_member boolean := false;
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

  select *
  into v_room
  from public.rooms rm
  where rm.id = v_room_id
  for update;

  select *
  into v_round
  from public.rounds r
  where r.id = p_round_id
  for update;

  select exists (
    select 1
    from public.room_players rp
    where rp.room_id = v_room_id
      and rp.user_id = v_uid
      and rp.status <> 'left'
  )
  into v_is_member;

  if not v_is_member then
    raise exception 'NOT_A_MEMBER';
  end if;

  if v_round.status = 'results' then
    return private.build_room_state(v_room_id);
  end if;

  if clock_timestamp() < v_round.round_deadline_at then
    raise exception 'ROUND_DEADLINE_NOT_REACHED';
  end if;

  perform private.resolve_round_locked(p_round_id);

  return private.build_room_state(v_room_id);
end;
$$;

revoke all on function public.finalize_round_timeout(uuid) from public, anon;
grant execute on function public.finalize_round_timeout(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. start_next_round
-- ---------------------------------------------------------------------------
create or replace function public.start_next_round(p_room_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := (select auth.uid());
  v_room public.rooms%rowtype;
  v_current_round public.rounds%rowtype;
  v_next_round_num integer;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED';
  end if;

  select *
  into v_room
  from public.rooms r
  where r.id = p_room_id
  for update;

  if v_room.id is null or v_room.status = 'abandoned' then
    raise exception 'ROOM_NOT_FOUND';
  end if;

  if v_room.host_user_id <> v_uid then
    raise exception 'NOT_HOST';
  end if;

  if v_room.status <> 'playing' then
    raise exception 'GAME_NOT_IN_PROGRESS';
  end if;

  if v_room.current_round >= v_room.total_rounds then
    raise exception 'FINAL_ROUND_REACHED';
  end if;

  select *
  into v_current_round
  from public.rounds rd
  where rd.room_id = p_room_id
    and rd.game_number = v_room.game_number
    and rd.round_number = v_room.current_round
  for update;

  if v_current_round.id is null or v_current_round.status <> 'results' then
    raise exception 'ROUND_NOT_FINISHED';
  end if;

  v_next_round_num := v_room.current_round + 1;

  update public.rooms
  set current_round = v_next_round_num
  where id = p_room_id
  returning * into v_room;

  perform private.create_round_with_secret(v_room, v_next_round_num);

  return private.build_room_state(p_room_id);
end;
$$;

revoke all on function public.start_next_round(uuid) from public, anon;
grant execute on function public.start_next_round(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. finish_game
-- ---------------------------------------------------------------------------
create or replace function public.finish_game(p_room_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := (select auth.uid());
  v_room public.rooms%rowtype;
  v_final_round public.rounds%rowtype;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED';
  end if;

  select *
  into v_room
  from public.rooms r
  where r.id = p_room_id
  for update;

  if v_room.id is null or v_room.status = 'abandoned' then
    raise exception 'ROOM_NOT_FOUND';
  end if;

  if v_room.host_user_id <> v_uid then
    raise exception 'NOT_HOST';
  end if;

  if v_room.status = 'finished' then
    return private.build_room_state(p_room_id);
  end if;

  if v_room.status <> 'playing' then
    raise exception 'GAME_NOT_IN_PROGRESS';
  end if;

  if v_room.current_round < v_room.total_rounds then
    raise exception 'GAME_NOT_COMPLETE';
  end if;

  select *
  into v_final_round
  from public.rounds rd
  where rd.room_id = p_room_id
    and rd.game_number = v_room.game_number
    and rd.round_number = v_room.total_rounds
  for update;

  if v_final_round.id is null or v_final_round.status <> 'results' then
    raise exception 'ROUND_NOT_FINISHED';
  end if;

  update public.rooms
  set status = 'finished'
  where id = p_room_id;

  return private.build_room_state(p_room_id);
end;
$$;

revoke all on function public.finish_game(uuid) from public, anon;
grant execute on function public.finish_game(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 8. play_again (resets scores/round state, keeps room & players in ready state)
-- ---------------------------------------------------------------------------
create or replace function public.play_again(p_room_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := (select auth.uid());
  v_room public.rooms%rowtype;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED';
  end if;

  select *
  into v_room
  from public.rooms r
  where r.id = p_room_id
  for update;

  if v_room.id is null or v_room.status = 'abandoned' then
    raise exception 'ROOM_NOT_FOUND';
  end if;

  if v_room.host_user_id <> v_uid then
    raise exception 'NOT_HOST';
  end if;

  if v_room.status <> 'finished' then
    raise exception 'GAME_NOT_FINISHED';
  end if;

  update public.rooms
  set
    status = 'lobby',
    game_number = game_number + 1,
    current_round = 0
  where id = p_room_id;

  -- Preserve existing room membership and return players to ready state
  update public.room_players
  set
    score = 0,
    submitted_round_key = null,
    is_ready = true,
    status = 'active',
    last_seen_at = case when user_id = v_uid then now() else last_seen_at end
  where room_id = p_room_id
    and status <> 'left';

  return private.build_room_state(p_room_id);
end;
$$;

revoke all on function public.play_again(uuid) from public, anon;
grant execute on function public.play_again(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 9. Updated leave_room (prevents departing players from stalling active rounds)
-- ---------------------------------------------------------------------------
create or replace function public.leave_room(p_room_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := (select auth.uid());
  v_room public.rooms%rowtype;
  v_player public.room_players%rowtype;
  v_next_host_id uuid;
  v_active_round public.rounds%rowtype;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED';
  end if;

  select *
  into v_room
  from public.rooms r
  where r.id = p_room_id
  for update;

  if v_room.id is null then
    return jsonb_build_object('left', true, 'room_id', p_room_id);
  end if;

  select *
  into v_player
  from public.room_players rp
  where rp.room_id = p_room_id
    and rp.user_id = v_uid
    and rp.status <> 'left'
  for update;

  if v_player.id is null then
    return jsonb_build_object('left', true, 'room_id', p_room_id);
  end if;

  if v_room.status = 'lobby' then
    delete from public.room_players where id = v_player.id;
  else
    update public.room_players
    set
      status = 'left',
      is_ready = false,
      last_seen_at = now()
    where id = v_player.id;
  end if;

  select rp.user_id
  into v_next_host_id
  from public.room_players rp
  where rp.room_id = p_room_id
    and rp.status <> 'left'
  order by rp.joined_at asc, rp.id asc
  limit 1;

  if v_next_host_id is null then
    update public.rooms
    set status = 'abandoned'
    where id = p_room_id;
  else
    if v_room.host_user_id = v_uid then
      update public.rooms
      set host_user_id = v_next_host_id
      where id = p_room_id;

      update public.room_players
      set is_ready = true
      where room_id = p_room_id
        and user_id = v_next_host_id;
    end if;

    -- If a player leaves mid-round, resolve immediately if all remaining players submitted
    if v_room.status = 'playing' then
      select *
      into v_active_round
      from public.rounds rd
      where rd.room_id = p_room_id
        and rd.game_number = v_room.game_number
        and rd.round_number = v_room.current_round
        and rd.status = 'in_progress'
      for update;

      if v_active_round.id is not null then
        perform private.maybe_resolve_round_locked(v_active_round.id);
      end if;
    end if;
  end if;

  return jsonb_build_object('left', true, 'room_id', p_room_id);
end;
$$;

revoke all on function public.leave_room(uuid) from public, anon;
grant execute on function public.leave_room(uuid) to authenticated;

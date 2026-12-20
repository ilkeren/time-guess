-- TIME GUESS — Migration 0002: Room & Lobby RPCs
-- All mutations run via validated SECURITY DEFINER functions with fixed search_path.
-- Never trusts client-supplied user_id or host_user_id values.

-- ---------------------------------------------------------------------------
-- Private helpers
-- ---------------------------------------------------------------------------
create or replace function private.generate_room_code()
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_alpha_len constant integer := char_length(v_alphabet);
  v_bytes bytea;
  v_code text := '';
  v_i integer;
  v_idx integer;
begin
  v_bytes := extensions.gen_random_bytes(6);
  for v_i in 0..5 loop
    v_idx := (get_byte(v_bytes, v_i) % v_alpha_len) + 1;
    v_code := v_code || substr(v_alphabet, v_idx, 1);
  end loop;
  return v_code;
end;
$$;

revoke all on function private.generate_room_code() from public;

create or replace function private.build_room_state(p_room_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_room jsonb;
  v_players jsonb;
  v_current_round jsonb;
begin
  select to_jsonb(r.*)
  into v_room
  from public.rooms r
  where r.id = p_room_id;

  if v_room is null then
    raise exception 'ROOM_NOT_FOUND';
  end if;

  select coalesce(
    jsonb_agg(to_jsonb(rp.*) order by rp.joined_at asc, rp.id asc),
    '[]'::jsonb
  )
  into v_players
  from public.room_players rp
  where rp.room_id = p_room_id
    and rp.status <> 'left';

  select to_jsonb(rd.*)
  into v_current_round
  from public.rounds rd
  join public.rooms r on r.id = rd.room_id
  where rd.room_id = p_room_id
    and rd.game_number = r.game_number
    and rd.round_number = r.current_round
  limit 1;

  return jsonb_build_object(
    'room', v_room,
    'players', v_players,
    'current_round', v_current_round
  );
end;
$$;

revoke all on function private.build_room_state(uuid) from public;

-- ---------------------------------------------------------------------------
-- 1. create_room
-- ---------------------------------------------------------------------------
create or replace function public.create_room(p_nickname text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := (select auth.uid());
  v_nickname text := btrim(coalesce(p_nickname, ''));
  v_code text;
  v_room_id uuid;
  v_attempt integer := 0;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED';
  end if;

  if char_length(v_nickname) < 2 or char_length(v_nickname) > 16 then
    raise exception 'INVALID_NICKNAME';
  end if;

  loop
    v_attempt := v_attempt + 1;
    if v_attempt > 20 then
      raise exception 'ROOM_CODE_GENERATION_FAILED';
    end if;

    v_code := private.generate_room_code();

    begin
      insert into public.rooms (
        code,
        host_user_id,
        status,
        game_number,
        current_round,
        total_rounds,
        min_target_ms,
        max_target_ms,
        target_step_ms,
        min_players,
        max_players
      ) values (
        v_code,
        v_uid,
        'lobby',
        1,
        0,
        3,
        1000,
        15000,
        500,
        2,
        8
      )
      returning id into v_room_id;

      exit;
    exception
      when unique_violation then
        continue;
    end;
  end loop;

  insert into public.room_players (
    room_id,
    user_id,
    nickname,
    is_ready,
    score,
    status,
    joined_at,
    last_seen_at
  ) values (
    v_room_id,
    v_uid,
    v_nickname,
    true,
    0,
    'active',
    now(),
    now()
  );

  return private.build_room_state(v_room_id);
end;
$$;

revoke all on function public.create_room(text) from public, anon;
grant execute on function public.create_room(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. join_room
-- ---------------------------------------------------------------------------
create or replace function public.join_room(p_code text, p_nickname text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := (select auth.uid());
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_nickname text := btrim(coalesce(p_nickname, ''));
  v_room public.rooms%rowtype;
  v_existing public.room_players%rowtype;
  v_active_count integer;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED';
  end if;

  if v_code !~ '^[A-HJ-NP-Z2-9]{6}$' then
    raise exception 'INVALID_ROOM_CODE';
  end if;

  if char_length(v_nickname) < 2 or char_length(v_nickname) > 16 then
    raise exception 'INVALID_NICKNAME';
  end if;

  select *
  into v_room
  from public.rooms r
  where r.code = v_code
  for update;

  if not found then
    raise exception 'ROOM_NOT_FOUND';
  end if;

  if v_room.status = 'abandoned' then
    raise exception 'ROOM_NOT_FOUND';
  end if;

  select *
  into v_existing
  from public.room_players rp
  where rp.room_id = v_room.id
    and rp.user_id = v_uid
  for update;

  -- Reconnect existing non-left player (allowed even mid-game)
  if v_existing.id is not null and v_existing.status <> 'left' then
    update public.room_players
    set
      nickname = v_nickname,
      status = 'active',
      is_ready = case when v_room.host_user_id = v_uid then true else is_ready end,
      last_seen_at = now()
    where id = v_existing.id;

    return private.build_room_state(v_room.id);
  end if;

  -- Block new entrants from silently entering an active or finished game
  if v_room.status <> 'lobby' then
    raise exception 'GAME_ALREADY_STARTED';
  end if;

  select count(*)
  into v_active_count
  from public.room_players rp
  where rp.room_id = v_room.id
    and rp.status <> 'left';

  if v_active_count >= v_room.max_players then
    raise exception 'ROOM_FULL';
  end if;

  -- Use v_existing.id instead of FOUND because SELECT COUNT(*) overwrites FOUND to true
  if v_existing.id is not null then
    -- Previously left player re-entering while still in lobby
    update public.room_players
    set
      nickname = v_nickname,
      is_ready = (v_room.host_user_id = v_uid),
      score = 0,
      status = 'active',
      submitted_round_key = null,
      joined_at = now(),
      last_seen_at = now()
    where id = v_existing.id;
  else
    insert into public.room_players (
      room_id,
      user_id,
      nickname,
      is_ready,
      score,
      status,
      joined_at,
      last_seen_at
    ) values (
      v_room.id,
      v_uid,
      v_nickname,
      (v_room.host_user_id = v_uid),
      0,
      'active',
      now(),
      now()
    );
  end if;

  return private.build_room_state(v_room.id);
end;
$$;

revoke all on function public.join_room(text, text) from public, anon;
grant execute on function public.join_room(text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. set_ready
-- ---------------------------------------------------------------------------
create or replace function public.set_ready(p_room_id uuid, p_is_ready boolean)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := (select auth.uid());
  v_room public.rooms%rowtype;
  v_player public.room_players%rowtype;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED';
  end if;

  select *
  into v_room
  from public.rooms r
  where r.id = p_room_id
  for update;

  if not found or v_room.status = 'abandoned' then
    raise exception 'ROOM_NOT_FOUND';
  end if;

  if v_room.status <> 'lobby' then
    raise exception 'ROOM_NOT_IN_LOBBY';
  end if;

  select *
  into v_player
  from public.room_players rp
  where rp.room_id = p_room_id
    and rp.user_id = v_uid
    and rp.status <> 'left'
  for update;

  if not found then
    raise exception 'NOT_A_MEMBER';
  end if;

  -- Host is always automatically ready
  update public.room_players
  set
    is_ready = case
      when v_room.host_user_id = v_uid then true
      else coalesce(p_is_ready, false)
    end,
    status = 'active',
    last_seen_at = now()
  where id = v_player.id;

  return private.build_room_state(p_room_id);
end;
$$;

revoke all on function public.set_ready(uuid, boolean) from public, anon;
grant execute on function public.set_ready(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. leave_room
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
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED';
  end if;

  select *
  into v_room
  from public.rooms r
  where r.id = p_room_id
  for update;

  if not found then
    return jsonb_build_object('left', true, 'room_id', p_room_id);
  end if;

  select *
  into v_player
  from public.room_players rp
  where rp.room_id = p_room_id
    and rp.user_id = v_uid
    and rp.status <> 'left'
  for update;

  if not found then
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
  elsif v_room.host_user_id = v_uid then
    update public.rooms
    set host_user_id = v_next_host_id
    where id = p_room_id;

    update public.room_players
    set is_ready = true
    where room_id = p_room_id
      and user_id = v_next_host_id;
  end if;

  return jsonb_build_object('left', true, 'room_id', p_room_id);
end;
$$;

revoke all on function public.leave_room(uuid) from public, anon;
grant execute on function public.leave_room(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. claim_host
-- ---------------------------------------------------------------------------
create or replace function public.claim_host(p_room_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := (select auth.uid());
  v_room public.rooms%rowtype;
  v_caller public.room_players%rowtype;
  v_host public.room_players%rowtype;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED';
  end if;

  select *
  into v_room
  from public.rooms r
  where r.id = p_room_id
  for update;

  if not found or v_room.status = 'abandoned' then
    raise exception 'ROOM_NOT_FOUND';
  end if;

  select *
  into v_caller
  from public.room_players rp
  where rp.room_id = p_room_id
    and rp.user_id = v_uid
    and rp.status <> 'left'
  for update;

  if not found then
    raise exception 'NOT_A_MEMBER';
  end if;

  if v_room.host_user_id = v_uid then
    return private.build_room_state(p_room_id);
  end if;

  select *
  into v_host
  from public.room_players rp
  where rp.room_id = p_room_id
    and rp.user_id = v_room.host_user_id;

  if found
     and v_host.status <> 'left'
     and v_host.last_seen_at > (now() - interval '25 seconds') then
    raise exception 'HOST_STILL_ACTIVE';
  end if;

  update public.rooms
  set host_user_id = v_uid
  where id = p_room_id;

  update public.room_players
  set
    is_ready = true,
    status = 'active',
    last_seen_at = now()
  where id = v_caller.id;

  return private.build_room_state(p_room_id);
end;
$$;

revoke all on function public.claim_host(uuid) from public, anon;
grant execute on function public.claim_host(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. get_room_state
-- ---------------------------------------------------------------------------
create or replace function public.get_room_state(p_room_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := (select auth.uid());
  v_player_id uuid;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED';
  end if;

  select rp.id
  into v_player_id
  from public.room_players rp
  join public.rooms r on r.id = rp.room_id
  where rp.room_id = p_room_id
    and rp.user_id = v_uid
    and rp.status <> 'left'
    and r.status <> 'abandoned';

  if v_player_id is null then
    raise exception 'NOT_A_MEMBER';
  end if;

  update public.room_players
  set
    status = 'active',
    last_seen_at = now()
  where id = v_player_id;

  return private.build_room_state(p_room_id);
end;
$$;

revoke all on function public.get_room_state(uuid) from public, anon;
grant execute on function public.get_room_state(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. heartbeat
-- ---------------------------------------------------------------------------
create or replace function public.heartbeat(p_room_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := (select auth.uid());
  v_updated integer;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED';
  end if;

  update public.room_players
  set
    status = 'active',
    last_seen_at = now()
  where room_id = p_room_id
    and user_id = v_uid
    and status <> 'left';

  get diagnostics v_updated = row_count;

  if v_updated = 0 then
    raise exception 'NOT_A_MEMBER';
  end if;

  return jsonb_build_object(
    'ok', true,
    'server_time_ms', floor(extract(epoch from clock_timestamp()) * 1000)::bigint
  );
end;
$$;

revoke all on function public.heartbeat(uuid) from public, anon;
grant execute on function public.heartbeat(uuid) to authenticated;

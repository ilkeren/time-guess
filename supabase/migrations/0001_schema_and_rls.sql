-- TIME GUESS — Migration 0001: Core Schema, Constraints, Indexes, RLS & Realtime Publication
-- Confirmed game configuration:
--   Target duration range : 1000ms to 15000ms (1.0s to 15.0s)
--   Target precision step : 500ms (0.5s increments)
--   Target display window : 3000ms (3 seconds)
--   Total rounds per game : 3
--   Players per room      : 2 minimum to start, 8 maximum

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- 1. Private helper schema (not exposed via Data API)
-- ---------------------------------------------------------------------------
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

-- Updated-at trigger helper
create or replace function private.set_updated_at()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

revoke all on function private.set_updated_at() from public;

-- ---------------------------------------------------------------------------
-- 2. Tables
-- ---------------------------------------------------------------------------
create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-HJ-NP-Z2-9]{6}$'),
  host_user_id uuid not null,
  status text not null default 'lobby' check (status in ('lobby', 'playing', 'finished', 'abandoned')),
  game_number integer not null default 1 check (game_number >= 1),
  current_round integer not null default 0 check (current_round between 0 and 3),
  total_rounds integer not null default 3 check (total_rounds = 3),
  min_target_ms integer not null default 1000 check (min_target_ms = 1000),
  max_target_ms integer not null default 15000 check (max_target_ms = 15000),
  target_step_ms integer not null default 500 check (target_step_ms = 500),
  min_players integer not null default 2 check (min_players = 2),
  max_players integer not null default 8 check (max_players = 8),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_rooms_set_updated_at on public.rooms;
create trigger trg_rooms_set_updated_at
  before update on public.rooms
  for each row
  execute function private.set_updated_at();

create table if not exists public.room_players (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  user_id uuid not null,
  nickname text not null check (char_length(btrim(nickname)) between 2 and 16),
  is_ready boolean not null default false,
  score integer not null default 0 check (score >= 0),
  status text not null default 'active' check (status in ('active', 'disconnected', 'left')),
  submitted_round_key text null,
  joined_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  constraint room_players_room_user_unique unique (room_id, user_id)
);

create table if not exists public.rounds (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  game_number integer not null check (game_number >= 1),
  round_number integer not null check (round_number between 1 and 3),
  status text not null default 'in_progress' check (status in ('in_progress', 'results')),
  display_starts_at timestamptz not null,
  display_ends_at timestamptz not null,
  estimation_starts_at timestamptz not null,
  round_deadline_at timestamptz not null,
  revealed_target_ms integer null check (
    revealed_target_ms is null
    or (revealed_target_ms between 1000 and 15000 and revealed_target_ms % 500 = 0)
  ),
  winner_user_ids uuid[] null,
  resolved_at timestamptz null,
  created_at timestamptz not null default now(),
  constraint rounds_timing_check check (
    display_ends_at = display_starts_at + interval '3 seconds'
    and estimation_starts_at = display_ends_at
    and round_deadline_at > estimation_starts_at
  ),
  constraint rounds_room_game_round_unique unique (room_id, game_number, round_number)
);

-- Server-only secret target table (zero client grants, zero RLS policies)
create table if not exists public.round_secrets (
  round_id uuid primary key references public.rounds(id) on delete cascade,
  target_ms integer not null check (target_ms between 1000 and 15000 and target_ms % 500 = 0),
  created_at timestamptz not null default now()
);

create table if not exists public.round_submissions (
  id uuid primary key default gen_random_uuid(),
  round_id uuid not null references public.rounds(id) on delete cascade,
  room_id uuid not null references public.rooms(id) on delete cascade,
  user_id uuid not null,
  server_elapsed_ms integer not null check (server_elapsed_ms >= 0),
  client_elapsed_ms integer null check (client_elapsed_ms is null or client_elapsed_ms >= 0),
  accepted_estimate_ms integer not null check (accepted_estimate_ms >= 0),
  diff_ms integer not null check (diff_ms >= 0),
  signed_diff_ms integer not null,
  is_winner boolean not null default false,
  submitted_at timestamptz not null default now(),
  constraint round_submissions_round_user_unique unique (round_id, user_id)
);

-- ---------------------------------------------------------------------------
-- 3. Indexes
-- ---------------------------------------------------------------------------
create index if not exists idx_room_players_room_status
  on public.room_players (room_id, status);

create index if not exists idx_room_players_user_active
  on public.room_players (user_id, room_id)
  where status <> 'left';

create index if not exists idx_rounds_room_game_round
  on public.rounds (room_id, game_number, round_number desc);

create index if not exists idx_round_submissions_round_diff
  on public.round_submissions (round_id, diff_ms);

create index if not exists idx_round_submissions_room_user
  on public.round_submissions (room_id, user_id);

-- ---------------------------------------------------------------------------
-- 4. Non-recursive RLS membership helper
-- ---------------------------------------------------------------------------
create or replace function private.is_room_member(p_room_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.room_players rp
    where rp.room_id = p_room_id
      and rp.user_id = (select auth.uid())
      and rp.status <> 'left'
  );
$$;

revoke all on function private.is_room_member(uuid) from public;
grant execute on function private.is_room_member(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Privileges (strict RPC-only writes; no client access to round_secrets)
-- ---------------------------------------------------------------------------
revoke all on table public.rooms from anon, authenticated;
revoke all on table public.room_players from anon, authenticated;
revoke all on table public.rounds from anon, authenticated;
revoke all on table public.round_secrets from anon, authenticated;
revoke all on table public.round_submissions from anon, authenticated;

grant select on table public.rooms to authenticated;
grant select on table public.room_players to authenticated;
grant select on table public.rounds to authenticated;
grant select on table public.round_submissions to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Row Level Security Policies
-- ---------------------------------------------------------------------------
alter table public.rooms enable row level security;
alter table public.room_players enable row level security;
alter table public.rounds enable row level security;
alter table public.round_secrets enable row level security;
alter table public.round_submissions enable row level security;

-- rooms: only non-left members can view their room
drop policy if exists rooms_select_members on public.rooms;
create policy rooms_select_members
  on public.rooms
  for select
  to authenticated
  using (private.is_room_member(id));

-- room_players: only non-left members of the room can view the roster
drop policy if exists room_players_select_members on public.room_players;
create policy room_players_select_members
  on public.room_players
  for select
  to authenticated
  using (private.is_room_member(room_id));

-- rounds: only non-left members of the room can view rounds
drop policy if exists rounds_select_members on public.rounds;
create policy rounds_select_members
  on public.rounds
  for select
  to authenticated
  using (private.is_room_member(room_id));

-- round_secrets: intentionally ZERO policies (deny all direct client reads/writes)

-- round_submissions: unreadable by all clients until the round is resolved ('results')
drop policy if exists round_submissions_select_revealed on public.round_submissions;
create policy round_submissions_select_revealed
  on public.round_submissions
  for select
  to authenticated
  using (
    private.is_room_member(room_id)
    and exists (
      select 1
      from public.rounds r
      where r.id = round_submissions.round_id
        and r.status = 'results'
    )
  );

-- ---------------------------------------------------------------------------
-- 7. Realtime Configuration
-- ---------------------------------------------------------------------------
-- Ensures filtered DELETE events on room_players carry room_id
alter table public.room_players replica identity full;

-- Publish ONLY safe tables to supabase_realtime (never round_secrets or round_submissions)
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'rooms'
    ) then
      alter publication supabase_realtime add table public.rooms;
    end if;

    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'room_players'
    ) then
      alter publication supabase_realtime add table public.room_players;
    end if;

    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'rounds'
    ) then
      alter publication supabase_realtime add table public.rounds;
    end if;
  end if;
end;
$$;

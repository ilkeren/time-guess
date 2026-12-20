# TIME GUESS — Phase 1: Technical Architecture & Implementation Plan

> **Phase:** Liquid Glass Visual Experience (Post-Prompt 4 Update)  
> **Status:** Complete local Liquid Glass redesign built and verified (`0001`–`0004` migrations preserved untouched)  
> **Last Updated:** 2026-12-20

---

## Confirmed Game Rules (Final & Immutable)

| Rule | Confirmed Value |
| :--- | :--- |
| Target display duration | **3 seconds** (`3000ms`) |
| Target duration range | **1.0 – 15.0 seconds** (`1000ms` – `15000ms`) |
| Random selection precision | **0.5 seconds** (`500ms` increments: `1.0, 1.5, 2.0 ... 14.5, 15.0`) |
| Target generation | **Independent random target** generated per round |
| Total rounds per game | **3 rounds** |
| Players per room | **2 minimum, 8 maximum** |
| Host readiness | **Host is automatically ready**; all other active players must be ready before Start Game is enabled |
| Scoring | Closest estimate wins **1 point**; all players tied for closest receive **1 point each** |
| Results reveal | Revealed **only after all active players have submitted** (or round timeout failsafe triggers) |
| Departures mid-game | Players who leave during a game must **not** block remaining players from continuing |
| Multiplayer | Real-time shared rooms with unique 6-character room codes |
| Player authentication | Nickname-based entry (2–16 chars, trimmed) via Supabase Anonymous Sign-Ins |
| Target devices | Mobile, tablet, and desktop (mobile-first) |

---

## 1. Technical Architecture Overview

### Workspace Inspection
- **Path:** `c:\Users\ilkerencyl\Desktop\TimeGuess`
- **Current State:** Empty directory (clean slate — no existing files or configurations to overwrite).
- **Local Toolchain Verified:** Node `v24.22.1`, npm `12.2.3`, Git `2.56.0`.

### High-Level Stack
- **Frontend:** React + TypeScript + Vite + Tailwind CSS
- **Minimal Runtime Dependencies:** `react`, `react-dom`, `@supabase/supabase-js`, `lucide-react` (for crisp minimal iconography). State management uses native React hooks and reducers; animations use lightweight CSS transitions (no heavy animation or state libraries).
- **Backend & Real-Time Engine:** Supabase (PostgreSQL + Anonymous Auth + Realtime Postgres Changes & Presence + `SECURITY DEFINER` Postgres RPCs + Row Level Security).

```mermaid
flowchart TB
    subgraph Client["Browser Client (Mobile / Tablet / Desktop)"]
        UI["React + TS + Tailwind UI"]
        CS["clockSync.ts (Monotonic Offset)"]
        RT["useRoomRealtime (Postgres Changes + Presence)"]
    end

    subgraph Supabase["Supabase Backend"]
        AUTH["Anonymous Auth (JWT / auth.uid)"]
        RPC["SECURITY DEFINER Postgres RPCs"]
        DB["PostgreSQL + RLS Policies"]
        REALTIME["Supabase Realtime Server"]
    end

    UI -->|"signInAnonymously()"| AUTH
    UI -->|"Validated RPC calls"| RPC
    CS -->|"get_server_time() pings"| RPC
    RPC -->|"Transactional writes & row locking"| DB
    DB -->|"WAL broadcast (rooms, room_players, rounds)"| REALTIME
    REALTIME -->|"Live updates & Presence"| RT
    RT --> UI
```

### Evaluation of Supabase Components

| Component | Decision | Rationale |
| :--- | :--- | :--- |
| **PostgreSQL** | **Core — Source of Truth** | Stores rooms, players, rounds, server-only target secrets, and submissions. Provides transactional atomicity, `SELECT ... FOR UPDATE` row locking against final-submission race conditions, `UNIQUE` constraints against duplicate submissions, and `CHECK` constraints for game invariants. |
| **PostgreSQL Functions (`SECURITY DEFINER` RPCs)** | **Primary Server Engine** | Handles all state mutations (`create_room`, `join_room`, `set_ready`, `leave_room`, `start_game`, `get_round_target`, `submit_estimate`, `finalize_round_timeout`, `start_next_round`, `finish_game`, `play_again`, `heartbeat`, `claim_host`, `get_server_time`, `get_room_state`). Eliminates cold starts, reduces millisecond timing jitter, runs inside the DB transaction with native row locking, enforces `auth.uid()` directly, and requires zero extra deployment runtime. |
| **Supabase Edge Functions** | **Omitted for MVP** | Adds cold-start latency, bundling overhead, and extra deployment complexity with no benefit for core game logic. Revisit only if future requirements introduce external webhooks, CAPTCHA verification, or scheduled cleanup outside `pg_cron`. |
| **Row Level Security (RLS)** | **Mandatory — Defense-in-Depth** | Enabled on every table. Direct client `INSERT`, `UPDATE`, and `DELETE` are completely disabled across all game tables — every write goes through validated RPCs. Strict room-scoped `SELECT` policies isolate rooms; `round_secrets` has zero client policies (deny all); `round_submissions` is unreadable until `rounds.status = 'results'`. |

### Player Identity Without Mandatory Registration
TIME GUESS uses **Supabase Anonymous Sign-Ins** (`supabase.auth.signInAnonymously()`):
- **Zero registration friction:** Players only enter a nickname.
- **Real cryptographic identity:** Each player receives a signed JWT with a persistent `auth.uid()` across reloads and reconnects.
- **Genuine RLS enforcement:** Server-side policies and RPCs authenticate `auth.uid()` directly, preventing spoofing or unauthorized room manipulation without building fragile custom localStorage token auth.

---

## 2. Recommended Folder Structure

```text
TimeGuess/
├── docs/
│   └── architecture-and-plan.md
├── supabase/
│   ├── config.toml
│   └── migrations/
│       ├── 0001_schema_and_rls.sql
│       └── 0002_game_rpcs.sql
├── public/
│   └── favicon.svg
├── src/
│   ├── main.tsx
│   ├── App.tsx
│   ├── index.css
│   ├── config/
│   │   └── gameConfig.ts          # Game constants (3 rounds, 3s display, sync lead-in, latency cap)
│   ├── lib/
│   │   ├── supabase.ts            # Typed Supabase client singleton
│   │   ├── clockSync.ts           # Cristian/NTP-style monotonic server clock offset calibration
│   │   └── formatters.ts          # Millisecond formatting (7.50s, +0.12s), room code normalization
│   ├── types/
│   │   ├── database.ts            # Database row & RPC types
│   │   └── game.ts                # Client screen/phase state machine types
│   ├── services/
│   │   ├── authService.ts         # Anonymous sign-in bootstrap & session recovery
│   │   ├── roomService.ts         # Room/lobby RPC wrappers
│   │   └── gameService.ts         # Gameplay, target retrieval, estimate submission & results RPC wrappers
│   ├── hooks/
│   │   ├── useAuthSession.ts      # Anonymous session lifecycle
│   │   ├── useClockSync.ts        # Server clock offset sync & refresh
│   │   ├── useRoomRealtime.ts     # Realtime Postgres Changes + Presence + reconnect state resync
│   │   └── useRoundPhase.ts       # Monotonic timer driving lead-in -> 3s display -> hidden estimation
│   ├── components/
│   │   ├── ui/                    # Button, Card, Input, Badge, Modal
│   │   ├── layout/                # AppShell, TopBar
│   │   └── game/                  # TargetDisplay, SubmissionPips, EstimateButton, PlayerRow
│   └── screens/
│       ├── LandingScreen.tsx
│       ├── LobbyScreen.tsx
│       ├── GameplayScreen.tsx
│       ├── RoundResultsScreen.tsx
│       └── FinalResultsScreen.tsx
├── .env.example
├── index.html
├── package.json
├── tsconfig.json
└── vite.config.ts
```

---

## 3. Database Schema and Relationships

```mermaid
erDiagram
    rooms ||--o{ room_players : "has"
    rooms ||--o{ rounds : "contains"
    rounds ||--|| round_secrets : "protects"
    rounds ||--o{ round_submissions : "records"
    rooms ||--o{ round_submissions : "scopes"

    rooms {
        uuid id PK
        text code UK
        uuid host_user_id
        text status
        int game_number
        int current_round
        int total_rounds
        int min_target_ms
        int max_target_ms
        int max_players
        timestamptz created_at
        timestamptz updated_at
    }

    room_players {
        uuid id PK
        uuid room_id FK
        uuid user_id
        text nickname
        boolean is_ready
        int score
        text status
        text submitted_round_key
        timestamptz joined_at
        timestamptz last_seen_at
    }

    rounds {
        uuid id PK
        uuid room_id FK
        int game_number
        int round_number
        text status
        timestamptz display_starts_at
        timestamptz display_ends_at
        timestamptz estimation_starts_at
        timestamptz round_deadline_at
        int revealed_target_ms
        uuid[] winner_user_ids
        timestamptz resolved_at
        timestamptz created_at
    }

    round_secrets {
        uuid round_id PK, FK
        int target_ms
        timestamptz created_at
    }

    round_submissions {
        uuid id PK
        uuid round_id FK
        uuid room_id FK
        uuid user_id
        int server_elapsed_ms
        int client_elapsed_ms
        int accepted_estimate_ms
        int diff_ms
        int signed_diff_ms
        boolean is_winner
        timestamptz submitted_at
    }
```

### Table Definitions & Constraints

#### 1. `rooms`
| Column | Type & Constraints | Purpose |
| :--- | :--- | :--- |
| `id` | `uuid PK DEFAULT gen_random_uuid()` | Internal room identifier |
| `code` | `text UNIQUE NOT NULL CHECK (code ~ '^[A-HJ-NP-Z2-9]{6}$')` | 6-char unambiguous join code |
| `host_user_id` | `uuid NOT NULL` | Current host's `auth.uid()` |
| `status` | `text NOT NULL CHECK (status IN ('lobby','playing','finished','abandoned')) DEFAULT 'lobby'` | Room lifecycle state |
| `game_number` | `int NOT NULL DEFAULT 1` | Increments on "Play Again" |
| `current_round` | `int NOT NULL DEFAULT 0 CHECK (current_round BETWEEN 0 AND 3)` | Active round index (1–3 when playing) |
| `total_rounds` | `int NOT NULL DEFAULT 3 CHECK (total_rounds = 3)` | Locked confirmed rule |
| `min_target_ms` | `integer NOT NULL DEFAULT 1000 CHECK (min_target_ms = 1000)` | Lower bound for random target (`1.0s`) |
| `max_target_ms` | `integer NOT NULL DEFAULT 15000 CHECK (max_target_ms = 15000)` | Upper bound for random target (`15.0s`) |
| `target_step_ms` | `integer NOT NULL DEFAULT 500 CHECK (target_step_ms = 500)` | Target precision increment (`0.5s`) |
| `min_players` | `integer NOT NULL DEFAULT 2 CHECK (min_players = 2)` | Minimum players required to start |
| `max_players` | `integer NOT NULL DEFAULT 8 CHECK (max_players = 8)` | Room capacity |
| `created_at` | `timestamptz NOT NULL DEFAULT now()` | Creation timestamp |
| `updated_at` | `timestamptz NOT NULL DEFAULT now()` | Last state update |

#### 2. `room_players`
| Column | Type & Constraints | Purpose |
| :--- | :--- | :--- |
| `id` | `uuid PK DEFAULT gen_random_uuid()` | Row identifier |
| `room_id` | `uuid NOT NULL FK -> rooms(id) ON DELETE CASCADE` | Parent room |
| `user_id` | `uuid NOT NULL` | Player's `auth.uid()` |
| `nickname` | `text NOT NULL CHECK (char_length(btrim(nickname)) BETWEEN 2 AND 16)` | Display name |
| `is_ready` | `boolean NOT NULL DEFAULT false` | Lobby readiness state |
| `score` | `int NOT NULL DEFAULT 0` | Current game score (server-managed) |
| `status` | `text NOT NULL CHECK (status IN ('active','disconnected','left')) DEFAULT 'active'` | Participation status |
| `submitted_round_key` | `text NULL` | e.g. `'1:2'` (`game_number:round_number`) — drives live checkmarks **without exposing `round_submissions`** |
| `joined_at` | `timestamptz NOT NULL DEFAULT now()` | Tie-breaker order for automatic host transfer |
| `last_seen_at` | `timestamptz NOT NULL DEFAULT now()` | Updated by heartbeat for stale-host detection |
| **Unique** | `UNIQUE (room_id, user_id)` | One entry per user per room |

#### 3. `rounds`
| Column | Type & Constraints | Purpose |
| :--- | :--- | :--- |
| `id` | `uuid PK DEFAULT gen_random_uuid()` | Round identifier |
| `room_id` | `uuid NOT NULL FK -> rooms(id) ON DELETE CASCADE` | Parent room |
| `game_number` | `int NOT NULL` | Groups rounds by match |
| `round_number` | `int NOT NULL CHECK (round_number BETWEEN 1 AND 3)` | Round 1, 2, or 3 |
| `status` | `text NOT NULL CHECK (status IN ('in_progress','results')) DEFAULT 'in_progress'` | Binary authoritative state |
| `display_starts_at` | `timestamptz NOT NULL` | Synced start of 3s target display |
| `display_ends_at` | `timestamptz NOT NULL` | `display_starts_at + interval '3 seconds'` |
| `estimation_starts_at` | `timestamptz NOT NULL` | Equal to `display_ends_at` |
| `round_deadline_at` | `timestamptz NOT NULL` | Failsafe timeout for dropped/AFK players |
| `revealed_target_ms` | `int NULL` | **Populated only when `status = 'results'`** |
| `winner_user_ids` | `uuid[] NULL` | Supports single winner or tied round winners |
| `resolved_at` | `timestamptz NULL` | Resolution timestamp |
| `created_at` | `timestamptz NOT NULL DEFAULT now()` | Creation timestamp |
| **Unique** | `UNIQUE (room_id, game_number, round_number)` | Guarantees one row per round |

#### 4. `round_secrets` *(Server-Only — Zero Client Access)*
| Column | Type & Constraints | Purpose |
| :--- | :--- | :--- |
| `round_id` | `uuid PK FK -> rounds(id) ON DELETE CASCADE` | 1:1 link to round |
| `target_ms` | `int NOT NULL` | Randomly generated secret target |
| `created_at` | `timestamptz NOT NULL DEFAULT now()` | Creation timestamp |

#### 5. `round_submissions`
| Column | Type & Constraints | Purpose |
| :--- | :--- | :--- |
| `id` | `uuid PK DEFAULT gen_random_uuid()` | Submission identifier |
| `round_id` | `uuid NOT NULL FK -> rounds(id) ON DELETE CASCADE` | Parent round |
| `room_id` | `uuid NOT NULL FK -> rooms(id) ON DELETE CASCADE` | Denormalized for fast RLS scoping |
| `user_id` | `uuid NOT NULL` | Submitting player's `auth.uid()` |
| `server_elapsed_ms` | `int NOT NULL` | Raw `clock_timestamp() - estimation_starts_at` |
| `client_elapsed_ms` | `int NULL` | Monotonic client-captured elapsed time |
| `accepted_estimate_ms` | `int NOT NULL` | Latency-compensated, server-clamped estimate |
| `diff_ms` | `int NOT NULL` | `abs(accepted_estimate_ms - target_ms)` |
| `signed_diff_ms` | `int NOT NULL` | `accepted_estimate_ms - target_ms` (`-` early, `+` late) |
| `is_winner` | `boolean NOT NULL DEFAULT false` | Set atomically on round resolution |
| `submitted_at` | `timestamptz NOT NULL DEFAULT now()` | Server receipt timestamp |
| **Unique** | `UNIQUE (round_id, user_id)` | Hard guarantee against duplicate submissions |

### Key Design Choices
- **`game_number` for "Play Again":** Incrementing `game_number`, resetting `room_players.score = 0`, `is_ready = false`, `submitted_round_key = null`, and returning `rooms.status = 'lobby'` allows seamless rematches without deleting past match history.
- **Binary `rounds.status` (`in_progress` vs `results`):** Avoids brittle server-side cron/timers to transition between "showing target" and "hiding target". Clients deterministically derive sub-phases (`lead_in` → `displaying` → `estimating`) from synchronized server timestamps.
- **Live Submission Status Without Leaks:** Updating `room_players.submitted_round_key` (e.g. `'1:2'`) lets everyone see who has finished immediately while keeping `round_submissions` completely locked until reveal.
- **Indexes:** Composite indexes on `room_players(room_id, status)`, `rounds(room_id, game_number, round_number)`, and `round_submissions(round_id, diff_ms)` for fast lookups and RLS evaluation.

---

## 4. Multiplayer Communication & Synchronization Architecture

### Room Creation & Unique Codes
- Codes use a **6-character unambiguous alphabet** (`ABCDEFGHJKLMNPQRSTUVWXYZ23456789` — excludes `0/O/1/I`), yielding $32^6 = 1{,}073{,}741{,}824$ combinations.
- Generated server-side inside `create_room` with collision-retry loop.
- Rooms are joinable via manual code entry or shareable URL (`?code=XXXXXX`).

### Realtime Channel Strategy
Each active room uses a single Supabase Realtime channel: `room:<room_id>`.

- **Postgres Changes (Published Tables Only):**
  - `rooms` (filtered by `id=eq.<room_id>`)
  - `room_players` (filtered by `room_id=eq.<room_id>`)
  - `rounds` (filtered by `room_id=eq.<room_id>`)
  - **`round_secrets` and `round_submissions` are NOT added to `supabase_realtime` publication**, ensuring zero accidental broadcast of hidden targets or opponent estimates.
- **Realtime Presence:**
  - Tracks live socket connections (`user_id`, `online_at`) for responsive online/offline indicators without writing to PostgreSQL on every connection flicker.
  - On socket reconnect (`SUBSCRIBED` after disconnect), the client immediately calls `get_room_state(room_id)` to pull a fresh authoritative snapshot.

### Synchronized 3-Second Target Display Across Devices

```mermaid
sequenceDiagram
    participant Host as Host Device
    participant Player as Other Players
    participant DB as Postgres RPCs & DB
    participant RT as Supabase Realtime

    Note over Host,Player: On join / pre-game / reconnect: 3× get_server_time() RTT calibration
    Host->>DB: start_game() / start_next_round()
    DB->>DB: Generate target_ms -> round_secrets<br/>display_starts_at = now + 1500ms<br/>display_ends_at = display_starts_at + 3000ms
    DB-->>RT: Broadcast new rounds row (no target_ms)
    RT-->>Host: rounds row received during 1.5s lead-in
    RT-->>Player: rounds row received during 1.5s lead-in

    Note over Host,Player: Lead-in window ends simultaneously (synchronized monotonic clock)
    Host->>DB: get_round_target(round_id)
    Player->>DB: get_round_target(round_id)
    DB-->>Host: target_ms (allowed only during display window)
    DB-->>Player: target_ms (allowed only during display window)

    Note over Host,Player: 3.00s Display Window -> Auto-hide at display_ends_at
    Host->>DB: submit_estimate(round_id, client_elapsed_ms)
    DB->>DB: Clamp & score; update submitted_round_key
    DB-->>RT: room_players checkmark broadcast

    Player->>DB: submit_estimate(round_id, client_elapsed_ms)
    DB->>DB: SELECT ... FOR UPDATE rounds<br/>All active submitted -> resolve round<br/>Set revealed_target_ms, winners, score += 1
    DB-->>RT: rounds.status = 'results' broadcast
    Host->>DB: Fetch round_submissions (now readable via RLS)
    Player->>DB: Fetch round_submissions (now readable via RLS)
```

1. **Clock Offset Calibration (`clockSync.ts`):**
   - Runs 3 lightweight `get_server_time()` RPC pings on room join, pre-game, and reconnect.
   - Measures round-trip time (RTT) with monotonic `performance.now()`.
   - Uses the **lowest-RTT sample** (Cristian's algorithm) to compute `server_offset`, anchored to `performance.now()` so OS clock jumps cannot distort timing.
2. **Lead-In Synchronization Buffer (`1500 ms`):**
   - When the host starts a round, Postgres sets:
     - `display_starts_at = clock_timestamp() + interval '1500 milliseconds'`
     - `display_ends_at = display_starts_at + interval '3000 milliseconds'`
     - `estimation_starts_at = display_ends_at`
   - All connected devices receive the Realtime event during the 1.5s countdown and reveal the target at the same synchronized instant.
3. **Time-Gated Target Retrieval:**
   - Clients call `get_round_target(round_id)` just as `display_starts_at` opens.
   - The RPC returns `target_ms` from `round_secrets` **only** when `clock_timestamp()` is within `[display_starts_at - 300ms, display_ends_at]` (and the caller is an active member of the room). Outside that window, it returns `null`.
   - At the exact monotonic timestamp corresponding to `display_ends_at`, clients immediately clear the target from state and transition to the hidden estimation phase.
4. **Transparent Security Caveat:**
   - Because the target must be rendered visually on every player's screen for 3 seconds, client-side screenshot or memory inspection during those 3 seconds is inherently impossible to fully prevent in a browser. The architecture strictly enforces **zero pre-round leakage**, **zero hidden-phase database exposure**, and **zero exposure of opponent estimates before reveal**.

### Latency-Compensated, Server-Authoritative Estimate Recording
1. Client records monotonic `client_elapsed_ms` immediately on `pointerdown` (avoiding 300ms tap delays) and calls `submit_estimate(round_id, client_elapsed_ms)`.
2. Postgres computes `server_elapsed_ms = floor(extract(epoch from (clock_timestamp() - estimation_starts_at)) * 1000)` and rejects calls where `server_elapsed_ms < 0`.
3. **Bounded Latency Compensation (`MAX_LATENCY_COMPENSATION_MS = 500`):**
   ```text
   accepted_estimate_ms = clamp(
     coalesce(client_elapsed_ms, server_elapsed_ms),
     server_elapsed_ms - 500,
     server_elapsed_ms
   )
   ```
   - Protects mobile 4G players from being penalized by uplink latency relative to fiber desktop players.
   - Prevents cheating: forged client values (e.g. submitting the exact target 3 seconds early or late) are strictly clamped to within `[server_elapsed_ms - 500ms, server_elapsed_ms]`.
4. **Duplicate Submission Prevention:**
   - Immediate client button lock on press.
   - `UNIQUE (round_id, user_id)` constraint + `ON CONFLICT DO NOTHING` inside `submit_estimate`.
   - `SELECT ... FOR UPDATE` row lock on `rounds` prevents concurrent final submissions from double-scoring.

### Atomic Round Progression & Resolution
- Inside `submit_estimate` (under the `rounds` row lock):
  1. Insert submission row with computed `diff_ms` and `signed_diff_ms`.
  2. Set `room_players.submitted_round_key = game_number || ':' || round_number` (triggers checkmark broadcast).
  3. Count `active` players (`status = 'active'`) vs. submissions for `round_id`.
  4. When all active players have submitted:
     - Find `min(diff_ms)`.
     - Mark matching submission(s) `is_winner = true`.
     - Increment `room_players.score = score + 1` for winner(s).
     - Set `rounds.revealed_target_ms = target_ms`, `rounds.winner_user_ids`, `rounds.resolved_at = clock_timestamp()`, and `rounds.status = 'results'`.
- Clients observe `rounds.status = 'results'` via Realtime and fetch `round_submissions` (now unlocked by RLS).
- Host triggers `start_next_round()` (rounds 1 → 2 → 3) or `finish_game()` (after round 3 → `rooms.status = 'finished'`).

### Disconnections, Reconnections, Departures & Host Transfer
- **Intentional Leave (`leave_room`):**
  - In `lobby`: deletes player row (or marks `left`).
  - In `playing`: marks player `status = 'left'`.
  - If the leaving player was host, atomically promotes the earliest-joined remaining active player (`ORDER BY joined_at ASC`).
  - Re-checks if all remaining active players have submitted for the current round and resolves immediately if so.
- **Accidental Disconnect & Reconnect:**
  - Realtime Presence provides a **15-second grace period** before showing a subtle offline indicator.
  - Refreshing the browser or switching apps restores the anonymous `auth.uid()` session and calls `get_room_state(room_id)` to rejoin the exact screen and round sub-phase seamlessly.
- **Stale Host Failsafe:**
  - Active clients send a lightweight `heartbeat(room_id)` every **15 seconds**, updating `room_players.last_seen_at`.
  - If the host's `last_seen_at` is older than **25 seconds**, any active player can invoke `claim_host(room_id)` (server validates staleness before transferring).
- **AFK / Dropped Player Round Timeout:**
  - Every round stores `round_deadline_at = estimation_starts_at + target_ms * 2 + 10s` (clamped between `20s` and `45s`).
  - Once `clock_timestamp() >= round_deadline_at`, any active client may call idempotent `finalize_round_timeout(round_id)` to resolve the round using submitted players (missing players appear as DNF and are never awarded a win).

---

## 5. Security and RLS Strategy

### Table-by-Table RLS Matrix
All tables have `ALTER TABLE ... ENABLE ROW LEVEL SECURITY;`. **Direct client `INSERT`, `UPDATE`, and `DELETE` are denied on every table.**

| Table | Realtime Published? | `SELECT` Policy | `INSERT / UPDATE / DELETE` |
| :--- | :---: | :--- | :--- |
| `rooms` | Yes | Allowed if `auth.uid()` is a non-left member of `room_id` | **Denied** (RPC only) |
| `room_players` | Yes | Allowed if `auth.uid()` is a non-left member of `room_id` | **Denied** (RPC only) |
| `rounds` | Yes | Allowed if `auth.uid()` is a non-left member of `room_id` | **Denied** (RPC only) |
| `round_secrets` | **No** | **Zero policies (deny all)** | **Denied** (RPC only) |
| `round_submissions` | **No** | Allowed only if caller is a member of `room_id` **AND** parent `rounds.status = 'results'` (blocks reading even own `diff_ms` before all active players submit) | **Denied** (RPC only) |

### RPC Authorization Rules
Every `SECURITY DEFINER` function:
- Pins `SET search_path = public, pg_temp;` to prevent search-path hijacking.
- Explicitly validates `auth.uid() IS NOT NULL` at entry.
- Validates room membership (`status != 'left'`) and exact room/round state transitions.
- Host-only RPCs (`start_game`, `start_next_round`, `finish_game`, `play_again`) strictly verify `rooms.host_user_id = auth.uid()`.
- Grants `EXECUTE` only to `authenticated` role (revoked from `PUBLIC` and `anon`).

### Threat Model & Mitigations

| Threat / Attack Vector | Mitigation |
| :--- | :--- |
| Reading `target_ms` before round starts | `round_secrets` has zero RLS policies and is excluded from Realtime; `get_round_target` returns `null` before `display_starts_at - 300ms`. |
| Reading `target_ms` from DB after 3s display | `get_round_target` returns `null` after `display_ends_at`; `rounds.revealed_target_ms` remains `null` until `status = 'results'`. |
| Seeing opponents' estimates before reveal | `round_submissions` is excluded from Realtime and RLS blocks reading other players' rows until `rounds.status = 'results'`. |
| Forging an estimate or submitting a fake score | Scores are never accepted from clients. `accepted_estimate_ms` is server-clamped within `[server_elapsed_ms - 500ms, server_elapsed_ms]`. |
| Duplicate submissions / race on final tap | `UNIQUE (round_id, user_id)` + `ON CONFLICT DO NOTHING` + `SELECT ... FOR UPDATE` on `rounds`. |
| Impersonating host or starting out-of-turn | `auth.uid()` is derived from signed Supabase JWT and verified against `rooms.host_user_id` inside RPCs. |
| Scraping active rooms / room codes | `rooms` `SELECT` policy restricts visibility strictly to joined members; joining requires knowing the 6-char code ($>1\text{B}$ keyspace). |

---

## 6. UI/UX Design Specification (Final — Liquid Glass on Deep Navy)

### Visual Language
- **Aesthetic:** Premium Liquid Glass multiplayer gaming experience layered over a Deep Navy (`#111B36`) animated ambient backdrop with slow GPU-composited radial-gradient Cobalt Wing (`#0057FF`) and Warm Coral (`#FF6B4A`) light forms (`LiquidBackdrop.tsx`, `pointer-events: none`, zero canvas/WebGL).
- **Desktop-First Responsive Composition:** Wide desktop containers (`max-w-[1280px]`), purposeful multi-column layouts across all five screens, adaptive tablet grids, and touch-friendly single-column mobile layouts (`min-h-dvh`, full safe-area insets, reduced mobile blur `--glass-blur: 12px` / `--glass-orb-blur: 48px`).

### Palette, Glass Tokens & WCAG 2.2 AA Contrast (`src/index.css`)
| Token | Hex / Value | Usage |
| :--- | :--- | :--- |
| `--color-navy` / `--color-background` | `#111B36` | Primary Deep Navy canvas |
| `--color-cobalt` / `--color-accent` | `#0057FF` | Primary CTAs, brand highlight, ambient light form (white text: 5.52:1 AA) |
| `--color-cobalt-text` | `#7FB0FF` | Blue-accented text on dark Liquid Glass (≥6.5:1 AA) |
| `--color-coral` / `--color-accent-secondary` | `#FF6B4A` | Secondary CTAs, winner/rank chips, ambient light form (Deep Navy `#111B36` text: 6.03:1 AA — never white text) |
| `--color-coral-text` | `#FF947A` | Coral-tinted text on dark Liquid Glass (≥6.5:1 AA) |
| `--color-text-primary` / `--color-text-secondary` / `--color-text-muted` | `#F5F7FC` / `#C8D6F4` / `#9EB4E0` | High-contrast dark-glass text hierarchy |
| `.lg-glass` / `.lg-glass-blue` / `.lg-glass-coral` | `backdrop-filter: blur(20px) saturate(145%)` (`12px` mobile) | Translucent glass surfaces with reflective `1px` borders, top specular highlight, and controlled inner/depth shadows |
| `.lg-glass-inset` | `rgba(10, 17, 36, 0.54)` | Nested recessed well (no nested `backdrop-filter` to avoid mobile GPU overdraw) |
| `.lg-glass-modal` | `backdrop-filter: blur(24px) saturate(150%)` | Frosted modal dialog preserving focus trap & keyboard accessibility |

### Motion & Timing Independence
- Ambient orbs drift slowly using GPU-only `transform: translate3d(...) scale(...)` inside an isolated `contain: strict` layer.
- During Gameplay `estimating`, `AppShell` receives `calmBackdrop`, pausing orb motion and dimming orb intensity so nothing distracts the player's internal count.
- **Strict timing invariant:** Animations never control game timing. The 3-second target reveal window, monotonic clock sync, estimate capture, deadline enforcement, and scoring remain strictly driven by server timestamps and `performance.now()`.
- Full `@media (prefers-reduced-motion: reduce)` disables all orb, card hover lift, and UI animations.

### Typography (Coordinated Three-Font System)
- **Display Font (`--font-display`):** `Manrope` (600, 700, 800) — main headings, screen titles, modal headings, and winner presentations (`.font-display`).
- **Body Font (`--font-body`):** `Inter` (400, 500, 600, 700) — paragraphs, descriptions, buttons, form labels, and supporting UI text.
- **Numeric / Monospace Font (`--font-mono`):** `IBM Plex Mono` (400, 500, 600, 700) — stopwatch values, target durations, room codes, scores, and timing readouts (`.tabular-nums-mono` with `font-variant-numeric: tabular-nums`).

### Localization Architecture (`src/i18n/`)
- **Default Language:** Turkish (`tr`) on first visit (`DEFAULT_LOCALE = 'tr'`, `<html lang="tr">`).
- **Secondary Language:** English (`en`).
- **Persistence & Live Switching:** Preference stored in `localStorage['timeguess:locale']`; switching via the compact `TR | EN` Neumorphic control updates all screens, validation errors, connection notices, and mapped RPC errors instantly without reload or interrupting an active game. Room codes, nicknames, and game state are never translated.
- **Structure:** `src/i18n/types.ts`, `src/i18n/tr.ts` (proper Turkish characters: `ç, ğ, ı, İ, ö, ş, ü`), `src/i18n/en.ts`, `src/i18n/I18nContext.tsx`, and Node-compatible `src/lib/i18nCompat.ts`.

### Accessibility Upgrades
- `Modal.tsx`: full keyboard focus trap (`Tab` / `Shift+Tab`), `Escape` close, focus restoration to the triggering element on close, body scroll lock, unique `useId()` `aria-labelledby`, `role="dialog"`, `aria-modal="true"`, and localized close button label.
- `Input.tsx`: unique `useId()`, `aria-invalid`, and `aria-describedby` linking validation errors and hints.
- `Button.tsx`, `LanguageSwitcher.tsx`, and gameplay **Stop** trigger: `aria-busy`, `aria-pressed`, `role="group"`, clear `:focus-visible` deep-navy outlines, and full keyboard operation (`Space`/`Enter` with `!event.repeat`).

### Screen-by-Screen Specification

1. **Landing Screen**
   - Minimal TIME GUESS wordmark + crisp one-line subtitle.
   - Nickname input + **Create Room** primary CTA + **Join Room** code input/CTA (supports `?code=XXXXXX` pre-fill).
   - Compact **How to Play** modal (3-step visual summary).

2. **Multiplayer Lobby**
   - Prominent monospace room code with one-tap **Copy Code** / **Copy Invite Link** feedback.
   - Player list showing nickname, **Host** indicator, Ready pill, and subtle presence dot.
   - Player **Ready / Not Ready** toggle; Host **Start Game** button (enabled when rules are satisfied) and **Leave** action.

3. **Gameplay Screen *(Visual Centerpiece)***
   - Minimal top bar: `ROUND X / 3` + subtle player submission pips (filled checkmark when a player submits, never showing their estimate).
   - **Lead-In Sub-Phase (1.5s):** Crisp `3…` / `GET READY` sync cue.
   - **Display Sub-Phase (3.0s):** Huge target duration centered on screen (e.g., `7.50s`) with a thin, quiet amber hairline progress bar draining smoothly over 3 seconds.
   - **Hidden Estimation Sub-Phase:** Target disappears completely into calm, minimal stillness — **intentionally NO pulsing 1-second animation** so the UI never acts as a metronome or timing hint.
   - **Finish Estimate Button:** Positioned in the lower mobile thumb zone, full-width tactile surface. Fires immediately on `pointerdown` (plus desktop `Space` / `Enter` with `!e.repeat`). Transitions instantly to a calm `Waiting for other players…` state with live submission pips.

4. **Round Results Screen**
   - Actual target duration revealed prominently at top (`7.50s`).
   - Sorted results list (closest first): rank, nickname, estimate, signed difference (`-0.14s` / `+0.08s`), winner highlight + `+1` badge (DNF shown cleanly if timed out).
   - Host sees **Next Round** (or **View Final Results** after Round 3); others see `Waiting for host…`.

5. **Final Results Screen**
   - Overall winner spotlight with total score (`X / 3 pts`).
   - Full leaderboard ranked by total points (with total cumulative error tie-breaker display if adopted).
   - **Play Again** (Host triggers reset back to lobby with incremented `game_number`) and **Leave Room** actions.

### Interaction & Resilience States
Every screen handles: `loading` (disabled spinners), `error` (non-blocking inline banner/toast), `reconnecting` (top amber strip while resyncing), `copied` (checkmark confirmation), `submitted` (locked estimate button), and `DNF` (timeout badge).

---

## 7. Confirmed Configuration & Manual Supabase Setup

All previously unresolved game rules are now **finalized and enforced** in both frontend (`src/config/gameConfig.ts`) and database constraints (`supabase/migrations/0001_schema_and_rls.sql`):

| Configuration | Final Value |
| :--- | :--- |
| Target duration range | **`1.0s – 15.0s`** (`1000ms` – `15000ms`) |
| Target precision step | **`0.5s`** (`500ms` increments) |
| Target generation | Independent random target per round |
| Target display duration | **`3.0s`** (`3000ms`) |
| Total rounds per game | **`3`** |
| Min / Max players per room | **Min `2`, Max `8`** |
| Host ready behavior | **Host automatically ready**; all non-host active players must be ready to start |
| Tie-breaking (round) | All players tied for closest estimate earn **`+1` point each** |
| Mid-game departures | Departing players do not block remaining players |
| Round timeout failsafe | Dynamic (to be wired in Prompt 3 gameplay RPCs) |

### Supabase Configuration Checklist (Manual Connection)
Because the currently connected Supabase organization (`ilkeren`) only contains an unrelated `AutoCare` project, TIME GUESS migrations have **not** been applied remotely yet. When connecting your dedicated Supabase project:

1. Create a new Supabase project (e.g. `TimeGuess`).
2. Under **Authentication → Sign In / Providers**, enable **Anonymous Sign-Ins**.
3. Apply both SQL migrations in order:
   - `supabase/migrations/0001_schema_and_rls.sql`
   - `supabase/migrations/0002_room_rpcs.sql`
4. Copy `.env.example` to `.env.local` and set:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_PUBLISHABLE_KEY` (or legacy `VITE_SUPABASE_ANON_KEY`)
5. Never place the `service_role` or secret key in frontend `.env` files.
6. Run `npm run dev` locally to verify anonymous sign-in, room creation/joining, and real-time lobby sync.

### Implemented Database & RPC Inventory (Prompts 2 & 3)
- **`0001_schema_and_rls.sql` (Applied):** `private` helper schema, `private.set_updated_at()`, `private.is_room_member(uuid)`, tables `rooms`, `room_players`, `rounds`, `round_secrets`, `round_submissions`, indexes, strict RLS policies, `REPLICA IDENTITY FULL` on `room_players`, and `supabase_realtime` publication for `rooms`, `room_players`, and `rounds` only.
- **`0002_room_rpcs.sql` (Applied):** `private.generate_room_code()` (using `extensions.gen_random_bytes(6)`), `private.build_room_state(uuid)`, and validated `SECURITY DEFINER` RPCs (`SET search_path = public, pg_temp`):
  - `create_room(p_nickname text)`
  - `join_room(p_code text, p_nickname text)` *(fixed to check `v_existing.id is not null` instead of `FOUND` after `SELECT COUNT(*)`)*
  - `set_ready(p_room_id uuid, p_is_ready boolean)`
  - `leave_room(p_room_id uuid)`
  - `claim_host(p_room_id uuid)`
  - `get_room_state(p_room_id uuid)`
  - `heartbeat(p_room_id uuid)`
- **`0003_game_rpcs.sql` (Ready to Apply):**
  - Private helpers: `generate_target_ms(min, max, step)` (rejection-sampled uniform RNG via `extensions.gen_random_bytes(2)` — zero modulo bias, independent per round), `create_round_with_secret`, `resolve_round_locked` (awards `+1` to every submission matching `min(diff_ms)` — no arrival-order tiebreak), and `maybe_resolve_round_locked`.
  - New public RPCs (all `SECURITY DEFINER`, `SET search_path = public, pg_temp`, `anon` revoked, strict `rooms -> rounds` lock order):
    - `get_server_time()`
    - `start_game(p_room_id uuid)`
    - `get_round_target(p_round_id uuid)` *(strictly time-gated to `[display_starts_at - 350ms, display_ends_at]` while `in_progress`)*
    - `submit_estimate(p_round_id uuid, p_client_elapsed_ms integer)` *(idempotent, bounded `500ms` latency compensation, never exposes target/diff early)*
    - `finalize_round_timeout(p_round_id uuid)` *(dynamic deadline `clamp(target*2 + 10s, 20s, 45s)`)*
    - `start_next_round(p_room_id uuid)`
    - `finish_game(p_room_id uuid)`
    - `play_again(p_room_id uuid)` *(increments `game_number`, resets scores/round state, keeps players in ready state)*
  - Updated `leave_room(p_room_id uuid)` to resolve an active `in_progress` round immediately if the departing player was the last pending active player.

### Implemented Frontend Gameplay Modules (Prompt 3)
- `src/lib/clockSync.ts` — Cristian/NTP-style monotonic clock calibration anchored to `performance.now()`.
- `src/lib/gameLogic.ts` — target validation, phase derivation, latency-compensation helper, tie-safe round ranking (no arrival-order tiebreak), and final leaderboard ranking.
- `src/services/gameService.ts` — typed wrappers for all gameplay RPCs and RLS-protected `round_submissions` / game summary queries.
- `src/hooks/useRoundPhase.ts` — drives `lead_in → displaying (3s hairline) → estimating (silent stillness, clears targetMs) → results` with time-gated target fetching and automatic timeout failsafe.
- Live `GameplayScreen.tsx`, `RoundResultsScreen.tsx`, and `FinalResultsScreen.tsx` replacing all Prompt 2 placeholders.

---

## 8. Implementation Status & Roadmap (3 Phases / 4 Primary Prompts)

| Phase | Prompt | Status & Deliverables |
| :--- | :--- | :--- |
| **Phase 1: Planning & Architecture** | **Prompt 1** | **Done** — Workspace inspection, architecture, schema design, sync/security model, UI/UX spec, roadmap. |
| **Phase 2: Complete Application Development** | **Prompt 2** | **Done (Applied & Lobby Tested)** — Vite/React/TS/Tailwind scaffold, dark design system, `0001_schema_and_rls.sql`, `0002_room_rpcs.sql`, Anonymous Auth (per-tab `sessionStorage`), `LandingScreen`, `LobbyScreen` with Realtime/Presence & host claim. |
| **Phase 2: Complete Application Development** | **Prompt 3** | **Done (Local Complete; `0003` Pending Remote Apply)** — `0003_game_rpcs.sql` (`get_server_time`, `start_game`, `get_round_target`, `submit_estimate`, `finalize_round_timeout`, `start_next_round`, `finish_game`, `play_again`, updated `leave_room`), `clockSync.ts`, `gameLogic.ts`, `gameService.ts`, `useRoundPhase.ts`, live `GameplayScreen`, `RoundResultsScreen`, `FinalResultsScreen` with Play Again loop, unit & static security tests. |
| **Phase 3: Testing & Finalization** | **Prompt 4** | **Done** — Finalized Moonstone Soft Neumorphism design system (`#F3F5F9`, `#D8DFF0`, `#A7B6D6`, `#6F7FA6`, `#2B3350`), GPU-composited motion (strictly decoupled from timing, `prefers-reduced-motion`), `ErrorBoundary`, responsive portrait/landscape/tablet/desktop pass, manual chunk splitting & lazy-loaded gameplay/results screens, ref-driven 3s progress bar (zero 60fps React re-renders), `React.memo` on `PlayerRow`, `resync()` deduplication, and final security & build validation. |

### Performance & Reliability Hardening (Prompt 4)
- **Code Splitting:** `vite.config.ts` splits `vendor-supabase`, `vendor-react`, and `vendor-icons`; `GameplayScreen`, `RoundResultsScreen`, and `FinalResultsScreen` are lazy-loaded via `React.lazy` + `Suspense`.
- **Render Efficiency:** Ref-driven `scaleX` progress bar inside `useRoundPhase.ts` eliminates 60fps React state updates during the 3-second reveal; `leadInSeconds` updates only on integer changes; `PlayerRow` uses `React.memo`; `RoundResultsScreen` and `FinalResultsScreen` memoize ranking computations.
- **Realtime Resilience:** Overlapping `resync()` calls are deduplicated with `inFlightResyncRef`; global `ErrorBoundary` prevents blank-screen crashes.

- **`0004_fix_submission_deadline.sql` (Forward-Only Security Fix — Ready to Apply):**
  - Replaces `public.submit_estimate(uuid, integer)` and `public.finalize_round_timeout(uuid)` with strict non-overlapping server-authoritative deadline boundaries (`v_now <= round_deadline_at` accepted; `v_now > round_deadline_at` rejected and atomically resolved via `private.resolve_round_locked`, returning `deadline_exceeded: true, error_code: 'ROUND_DEADLINE_EXCEEDED'`).
  - Preserves `rooms -> rounds -> room_players` lock ordering, idempotent duplicate check before deadline enforcement, `SECURITY DEFINER` with fixed `search_path = public, pg_temp`, and bounded `500ms` latency compensation only for on-time submissions. Client timestamps are never trusted for deadline eligibility.

### Production Deployment Checklist
1. Apply `supabase/migrations/0003_game_rpcs.sql` and **`0004_fix_submission_deadline.sql`** in order in the Supabase SQL Editor (after `0001` and `0002`).
2. Confirm **Anonymous Sign-Ins** are enabled under Supabase **Authentication → Sign In / Providers**.
3. Configure production environment variables on your static host (Vercel / Netlify / Cloudflare Pages):
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_PUBLISHABLE_KEY` (never add `service_role` or secret keys)
4. Run `npm run build` and deploy `dist/` with SPA fallback routing (`index.html`).
5. Run final multi-device live smoke test (mobile portrait/landscape + desktop): Turkish default load, live `TR ↔ EN` switch mid-game, create/join room, 3 rounds, tie handling, deadline expiry, mid-round leave, and Play Again.

# Database schema

`supabase/migrations/001_init.sql`, then `002_games.sql` (both safe to re-run). Postgres 16 on Supabase.

**Several games:** every event and typed row has a `game` (e.g. `spin-a-saber`; lowercase letters,
digits, dashes; checked by the database). Every `dash_*` function takes `p_game` (default
`spin-a-saber`) and only reads that game's rows. `002_games.sql` is generated from 001 by
`tools/make_002.py`, so the two never drift apart.

## Tables

| Table | One row per | Key columns |
|---|---|---|
| `events` | event the game sent (source of truth) | `id` uuid PK (from the game), `type`, `ts`, `server_id`, `env` (`live`/`studio`), `place_version`, `severity`, `payload` jsonb, `received_at` |
| `relic_openings` | `relic.open` event | `cache_id`, `saber_id`, `rarity`, `modifier`, `currency`, `cost`, `is_new`, `notable`, `config_version` |
| `currency_flows` | `currency.flow` event (one source, one minute, one server) | `currency`, `direction`, `source`, `amount`, `n` |
| `server_heartbeats` | `server.heartbeat` | `players`, `uptime_s`, `credits_online/median/mean`, `shards_online`, `queue_dropped`, `send_failures` |
| `game_configs` | config version | `version` PK, `config` jsonb (sabers, rarities, caches with chances, modifiers), `first_seen`, `last_seen` |
| `admins` | dashboard admin | `user_id` → `auth.users`, `email` |
| `admin_audit` | sign-in / action on the dashboard | `ts`, `user_id`, `email`, `action`, `detail` |
| `ingest_rate` | server per minute | batch count for the rate limit |

The three typed tables (`relic_openings`, `currency_flows`, `server_heartbeats`) are filled by
`ingest_batch` in the same transaction as `events`, and are deleted with their event
(`on delete cascade`). They exist so the busiest charts don't have to read JSON.

No column holds a player's UserId, username or display name.

## Indexes

`events (env, ts desc)`, `(type, ts desc)`, `(severity, ts desc) where severity <> 'info'`;
`relic_openings` by `(env, ts)`, `(rarity, ts)`, `(saber_id, ts)`, `(cache_id, ts)`, modifier;
`currency_flows (env, ts)`, `(currency, direction, ts)`; `server_heartbeats (env, ts)`, `(server_id, ts)`;
`admin_audit (ts desc)`.

## Functions

| Function | Who can run it | What it does |
|---|---|---|
| `ingest_batch(server, env, place_version, events)` | service role (the Edge Function) | inserts events, skipping ids it already has; fills the typed tables; sets severity; stores the config |
| `ingest_rate_hit(server, limit)` | service role | counts a batch; false past the per-minute limit |
| `dash_overview(from, to, env)` | admins | totals (players now, DAU/WAU/MAU, new, openings, Credits, sessions), time series, rarity counts, retention by day, latest rare pulls, notable events |
| `dash_economy(from, to, env)` | admins | Credits and Shards in/out by source, series, balances online, Robux by product |
| `dash_openings(from, to, env)` | admins | openings by rarity (observed vs expected from each opening's config), cache, modifier, top sabers, rare feed |
| `dash_sabers(from, to, env)` | admins | every saber in the latest config with pulls, discoveries, first/last pulled, modifiers seen, chances per cache |
| `dash_progression(from, to, env)` | admins | levels, skills, quests, achievements, crafts, salvage, streak days, play rewards |
| `dash_events(from, to, env, type, severity, search, limit, offset)` | admins | the event log, filtered and paged on the server (`type` matches a prefix, e.g. `progress`) |
| `dash_servers(from, to, env)` | admins | active servers (heartbeat in the last 3 min), history, series, errors, failures, drops, last data received |
| `dash_audit(limit)`, `log_admin_action(action, detail)` | admins | the access log |
| `whoami()` | signed-in users | `{ admin: true/false }` |
| `purge_old_events(days)` | service role / SQL Editor | deletes events older than `days` (minimum 30) |

Time series use hourly buckets for ranges up to 2 days and daily buckets beyond (`step_for`).

### Expected odds

For each opening, `dash_openings` looks up the chance of every saber in that cache in the config
version the opening carried, and adds them up per rarity. So "expected" stays right across odds
changes. Rare tiers need large samples: at 1 in 5,000, a 2× gap over 5 openings means nothing.

## Size

Roughly 300–500 bytes per event with indexes, so the free 500 MB holds about a million events.
Every opening is one event, so volume mostly follows openings; heartbeats and currency flows add
about 400 events per server-hour on top. Watch **Database → Usage** in Supabase for the first week
and trim with `purge_old_events` (see the Supabase guide) when needed.

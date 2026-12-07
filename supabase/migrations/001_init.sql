-- Spin a Saber analytics: schema, security and dashboard functions.
-- Run once in Supabase: Dashboard > SQL Editor > New query > paste this file > Run.
-- Safe to re-run: every object is created with "if not exists" or "create or replace".
--
-- Security model
--   * Row level security is ON for every table and there are NO policies, so the public
--     (anon) key and signed-in users cannot read or write any table directly.
--   * The Roblox ingestion function writes through ingest_batch(), callable only by the
--     service role (the Edge Function holds that key; it never reaches a browser).
--   * The website reads only through the dash_* functions below. Each one checks is_admin()
--     first: a signed-in account that is not in public.admins gets "access denied".
--   * No player identity is stored anywhere (no usernames, no UserIds).

-- ============================================================================ tables
create table if not exists public.admins (
  user_id   uuid primary key references auth.users(id) on delete cascade,
  email     text,
  added_at  timestamptz not null default now()
);

-- every event the game sends (the source of truth; typed tables below are copies for fast queries)
create table if not exists public.events (
  id             uuid primary key,             -- made by the game: a repeat of the same id is ignored
  type           text not null,
  ts             timestamptz not null,         -- when it happened (game server clock)
  server_id      text not null,
  env            text not null check (env in ('live', 'studio')),
  place_version  int,
  severity       text not null default 'info' check (severity in ('info', 'notable', 'warning', 'error')),
  payload        jsonb not null default '{}'::jsonb,
  received_at    timestamptz not null default now()
);
create index if not exists events_env_ts_idx      on public.events (env, ts desc);
create index if not exists events_type_ts_idx     on public.events (type, ts desc);
create index if not exists events_severity_ts_idx on public.events (severity, ts desc) where severity <> 'info';

create table if not exists public.relic_openings (
  event_id        uuid primary key references public.events(id) on delete cascade,
  ts              timestamptz not null,
  env             text not null,
  server_id       text not null,
  cache_id        text not null,
  saber_id        text not null,
  rarity          text not null,
  modifier        text,
  currency        text,
  cost            numeric,
  is_new          boolean not null default false,
  notable         boolean not null default false,
  config_version  text
);
create index if not exists relic_env_ts_idx    on public.relic_openings (env, ts desc);
create index if not exists relic_rarity_ts_idx on public.relic_openings (rarity, ts desc);
create index if not exists relic_saber_ts_idx  on public.relic_openings (saber_id, ts desc);
create index if not exists relic_cache_ts_idx  on public.relic_openings (cache_id, ts desc);
create index if not exists relic_mod_ts_idx    on public.relic_openings (modifier, ts desc) where modifier is not null;

-- Credits / Shards in and out, summed per minute per server per source by the game
create table if not exists public.currency_flows (
  event_id   uuid primary key references public.events(id) on delete cascade,
  ts         timestamptz not null,
  env        text not null,
  server_id  text not null,
  currency   text not null check (currency in ('credits', 'shards')),
  direction  text not null check (direction in ('in', 'out')),
  source     text not null,
  amount     numeric not null,
  n          int not null default 1
);
create index if not exists flows_env_ts_idx on public.currency_flows (env, ts desc);
create index if not exists flows_kind_idx   on public.currency_flows (currency, direction, ts desc);

create table if not exists public.server_heartbeats (
  event_id        uuid primary key references public.events(id) on delete cascade,
  ts              timestamptz not null,
  env             text not null,
  server_id       text not null,
  players         int not null default 0,
  uptime_s        int,
  credits_online  numeric,
  credits_median  numeric,
  credits_mean    numeric,
  shards_online   numeric,
  queue_dropped   int,
  send_failures   int
);
create index if not exists beats_env_ts_idx    on public.server_heartbeats (env, ts desc);
create index if not exists beats_server_ts_idx on public.server_heartbeats (server_id, ts desc);

-- the game's sabers, caches (with per-saber chances), rarities and modifiers, one row per version
create table if not exists public.game_configs (
  version     text primary key,
  env         text,
  first_seen  timestamptz not null default now(),
  last_seen   timestamptz not null default now(),
  config      jsonb not null
);

create table if not exists public.ingest_rate (
  server_id  text not null,
  minute     timestamptz not null,
  batches    int not null default 0,
  primary key (server_id, minute)
);

create table if not exists public.admin_audit (
  id       bigserial primary key,
  ts       timestamptz not null default now(),
  user_id  uuid,
  email    text,
  action   text not null,
  detail   jsonb not null default '{}'::jsonb
);
create index if not exists audit_ts_idx on public.admin_audit (ts desc);

alter table public.admins            enable row level security;
alter table public.events            enable row level security;
alter table public.relic_openings    enable row level security;
alter table public.currency_flows    enable row level security;
alter table public.server_heartbeats enable row level security;
alter table public.game_configs      enable row level security;
alter table public.ingest_rate       enable row level security;
alter table public.admin_audit       enable row level security;
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;

-- ============================================================================ helpers
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;

create or replace function public.require_admin() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'access denied' using errcode = '42501';
  end if;
end $$;

-- hour buckets for ranges up to 2 days, day buckets beyond
create or replace function public.step_for(p_from timestamptz, p_to timestamptz) returns text
language sql immutable as $$
  select case when p_to - p_from <= interval '2 days' then 'hour' else 'day' end;
$$;

-- ============================================================================ ingestion (service role only)
-- true while this server has sent at most p_limit batches in the current minute
create or replace function public.ingest_rate_hit(p_server text, p_limit int) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_n int;
begin
  insert into public.ingest_rate (server_id, minute, batches)
  values (p_server, date_trunc('minute', now()), 1)
  on conflict (server_id, minute) do update set batches = public.ingest_rate.batches + 1
  returning batches into v_n;
  delete from public.ingest_rate where minute < now() - interval '1 hour';
  return v_n <= p_limit;
end $$;

-- Stores one validated batch. Events already stored (same id) are skipped, so a retried batch
-- never counts twice. Returns { inserted, duplicates }.
create or replace function public.ingest_batch(p_server text, p_env text, p_place_version int, p_events jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  e jsonb; v_id uuid; v_type text; v_ts timestamptz; v_p jsonb; v_store jsonb; v_sev text;
  v_inserted int := 0; v_dup int := 0; v_rows int;
begin
  for e in select value from jsonb_array_elements(p_events) loop
    v_id   := (e->>'id')::uuid;
    v_type := e->>'type';
    v_ts   := to_timestamp((e->>'ts')::double precision);
    v_p    := coalesce(e->'p', '{}'::jsonb);
    v_sev  := case
      when v_type = 'error' then 'error'
      when v_type = 'purchase' then 'notable'
      when v_type = 'relic.open' and (v_p->>'notable')::boolean is true then 'notable'
      when v_type = 'server.heartbeat' and coalesce((v_p->>'sendFailures')::int, 0) > 0 then 'warning'
      else 'info' end;
    -- the config itself goes to game_configs; the event keeps only its version
    v_store := case when v_type = 'config.snapshot' then jsonb_build_object('version', v_p->>'version') else v_p end;

    insert into public.events (id, type, ts, server_id, env, place_version, severity, payload)
    values (v_id, v_type, v_ts, p_server, p_env, p_place_version, v_sev, v_store)
    on conflict (id) do nothing;
    get diagnostics v_rows = row_count;
    if v_rows = 0 then
      v_dup := v_dup + 1;
      continue;
    end if;
    v_inserted := v_inserted + 1;

    if v_type = 'relic.open' then
      insert into public.relic_openings (event_id, ts, env, server_id, cache_id, saber_id, rarity, modifier, currency, cost, is_new, notable, config_version)
      values (v_id, v_ts, p_env, p_server, v_p->>'cache', v_p->>'saber', v_p->>'rarity', nullif(v_p->>'mod', ''),
              v_p->>'currency', (v_p->>'cost')::numeric, coalesce((v_p->>'isNew')::boolean, false),
              coalesce((v_p->>'notable')::boolean, false), v_p->>'config');
    elsif v_type = 'currency.flow' then
      insert into public.currency_flows (event_id, ts, env, server_id, currency, direction, source, amount, n)
      values (v_id, v_ts, p_env, p_server, v_p->>'currency', v_p->>'dir', v_p->>'source', (v_p->>'amount')::numeric, coalesce((v_p->>'n')::int, 1));
    elsif v_type = 'server.heartbeat' then
      insert into public.server_heartbeats (event_id, ts, env, server_id, players, uptime_s, credits_online, credits_median, credits_mean, shards_online, queue_dropped, send_failures)
      values (v_id, v_ts, p_env, p_server, coalesce((v_p->>'players')::int, 0), (v_p->>'uptime')::int,
              (v_p->>'creditsOnline')::numeric, (v_p->>'creditsMedian')::numeric, (v_p->>'creditsMean')::numeric,
              (v_p->>'shardsOnline')::numeric, (v_p->>'queueDropped')::int, (v_p->>'sendFailures')::int);
    elsif v_type = 'config.snapshot' then
      insert into public.game_configs (version, env, config)
      values (v_p->>'version', p_env, v_p)
      on conflict (version) do update set last_seen = now();
    end if;
  end loop;
  return jsonb_build_object('inserted', v_inserted, 'duplicates', v_dup);
end $$;

-- ============================================================================ dashboard (admins only)
-- Totals, activity and retention for a time range.
create or replace function public.dash_overview(p_from timestamptz, p_to timestamptz, p_env text default 'live')
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_step text := public.step_for(p_from, p_to); r jsonb;
begin
  perform public.require_admin();
  with
  joins as (
    select ts, payload from public.events
    where env = p_env and type = 'session.join' and ts >= p_from and ts < p_to
  ),
  leaves as (
    select (payload->>'seconds')::numeric as s from public.events
    where env = p_env and type = 'session.leave' and ts >= p_from and ts < p_to
  ),
  opens as (
    select * from public.relic_openings where env = p_env and ts >= p_from and ts < p_to
  ),
  flows as (
    select * from public.currency_flows where env = p_env and ts >= p_from and ts < p_to and currency = 'credits'
  ),
  latest_beat as (
    select distinct on (server_id) server_id, players, credits_online, ts
    from public.server_heartbeats where env = p_env and ts > now() - interval '3 minutes'
    order by server_id, ts desc
  ),
  minute_players as (
    select date_trunc('minute', ts) as m, sum(players) as players
    from public.server_heartbeats where env = p_env and ts >= p_from and ts < p_to
    group by 1
  ),
  buckets as (
    select generate_series(date_trunc(v_step, p_from), date_trunc(v_step, p_to - interval '1 second'), ('1 ' || v_step)::interval) as b
  ),
  series as (
    select b,
      (select count(*) from joins j where date_trunc(v_step, j.ts) = b) as joins,
      (select count(*) from joins j where date_trunc(v_step, j.ts) = b and (j.payload->>'newPlayer')::boolean) as new_players,
      (select count(*) from opens o where date_trunc(v_step, o.ts) = b) as openings,
      (select coalesce(sum(amount), 0) from flows f where date_trunc(v_step, f.ts) = b and direction = 'in') as credits_in,
      (select coalesce(sum(amount), 0) from flows f where date_trunc(v_step, f.ts) = b and direction = 'out') as credits_out,
      (select coalesce(max(players), 0) from minute_players mp where date_trunc(v_step, mp.m) = b) as peak_players
    from buckets
  ),
  days as (
    select generate_series(date_trunc('day', p_from), date_trunc('day', p_to - interval '1 second'), interval '1 day') as d
  ),
  retention as (
    select d,
      (select count(*) from public.events e where e.env = p_env and e.type = 'session.join' and (e.payload->>'newPlayer')::boolean
         and e.ts >= d - interval '1 day' and e.ts < d) as new_prev_day,
      (select count(*) from joins j where j.ts >= d and j.ts < d + interval '1 day' and (j.payload->>'daysSinceFirst')::int = 1
         and (j.payload->>'firstToday')::boolean) as back_d1,
      (select count(*) from public.events e where e.env = p_env and e.type = 'session.join' and (e.payload->>'newPlayer')::boolean
         and e.ts >= d - interval '7 days' and e.ts < d - interval '6 days') as new_week_ago,
      (select count(*) from joins j where j.ts >= d and j.ts < d + interval '1 day' and (j.payload->>'daysSinceFirst')::int = 7
         and (j.payload->>'firstToday')::boolean) as back_d7,
      (select count(*) from joins j where j.ts >= d and j.ts < d + interval '1 day' and (j.payload->>'firstToday')::boolean) as dau
    from days
  )
  select jsonb_build_object(
    'step', v_step,
    'totals', jsonb_build_object(
      'players_now', (select coalesce(sum(players), 0) from latest_beat),
      'servers_now', (select count(*) from latest_beat),
      'credits_online', (select coalesce(sum(credits_online), 0) from latest_beat),
      'registered', (select count(*) from public.events where env = p_env and type = 'session.join' and (payload->>'newPlayer')::boolean),
      'new_players', (select count(*) from joins where (payload->>'newPlayer')::boolean),
      'joins', (select count(*) from joins),
      'dau', (select count(*) from public.events where env = p_env and type = 'session.join' and (payload->>'firstToday')::boolean
                and ts >= date_trunc('day', p_to - interval '1 second') and ts < p_to),
      'wau', (select count(*) from public.events where env = p_env and type = 'session.join' and (payload->>'firstThisWeek')::boolean
                and ts >= date_trunc('week', p_to - interval '1 second') and ts < p_to),
      'mau', (select count(*) from public.events where env = p_env and type = 'session.join' and (payload->>'firstThisMonth')::boolean
                and ts >= date_trunc('month', p_to - interval '1 second') and ts < p_to),
      'openings', (select count(*) from opens),
      'discoveries', (select count(*) from opens where is_new),
      'credits_in', (select coalesce(sum(amount), 0) from flows where direction = 'in'),
      'credits_out', (select coalesce(sum(amount), 0) from flows where direction = 'out'),
      'avg_session_s', (select round(avg(s)) from leaves),
      'sessions', (select count(*) from leaves)
    ),
    'series', coalesce((select jsonb_agg(jsonb_build_object('t', b, 'joins', joins, 'new', new_players, 'openings', openings,
              'credits_in', credits_in, 'credits_out', credits_out, 'peak', peak_players) order by b) from series), '[]'::jsonb),
    'rarity', coalesce((select jsonb_agg(jsonb_build_object('rarity', rarity, 'n', n)) from
              (select rarity, count(*) n from opens group by rarity) x), '[]'::jsonb),
    'retention', coalesce((select jsonb_agg(jsonb_build_object('day', d, 'dau', dau, 'new_prev_day', new_prev_day, 'back_d1', back_d1,
              'new_week_ago', new_week_ago, 'back_d7', back_d7) order by d) from retention), '[]'::jsonb),
    'recent_rare', coalesce((select jsonb_agg(x order by x->>'ts' desc) from (
              select jsonb_build_object('ts', ts, 'saber', saber_id, 'rarity', rarity, 'cache', cache_id, 'mod', modifier) x
              from opens where notable order by ts desc limit 10) y), '[]'::jsonb),
    'recent_events', coalesce((select jsonb_agg(x order by x->>'ts' desc) from (
              select jsonb_build_object('ts', ts, 'type', type, 'severity', severity, 'payload', payload) x
              from public.events where env = p_env and ts >= p_from and ts < p_to
                and (severity in ('notable', 'warning', 'error') or type = 'reward.code')
              order by ts desc limit 12) y), '[]'::jsonb)
  ) into r;
  return r;
end $$;

-- Credits and Shards: totals, sources and sinks, over time, and balances of players online.
create or replace function public.dash_economy(p_from timestamptz, p_to timestamptz, p_env text default 'live')
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_step text := public.step_for(p_from, p_to); r jsonb;
begin
  perform public.require_admin();
  with
  flows as (select * from public.currency_flows where env = p_env and ts >= p_from and ts < p_to),
  buckets as (
    select generate_series(date_trunc(v_step, p_from), date_trunc(v_step, p_to - interval '1 second'), ('1 ' || v_step)::interval) as b
  ),
  series as (
    select b,
      (select coalesce(sum(amount), 0) from flows f where date_trunc(v_step, f.ts) = b and currency = 'credits' and direction = 'in')  as c_in,
      (select coalesce(sum(amount), 0) from flows f where date_trunc(v_step, f.ts) = b and currency = 'credits' and direction = 'out') as c_out,
      (select coalesce(sum(amount), 0) from flows f where date_trunc(v_step, f.ts) = b and currency = 'shards' and direction = 'in')   as s_in,
      (select coalesce(sum(amount), 0) from flows f where date_trunc(v_step, f.ts) = b and currency = 'shards' and direction = 'out')  as s_out,
      (select avg(credits_median) from public.server_heartbeats h where h.env = p_env and date_trunc(v_step, h.ts) = b and h.players > 0) as median_online
    from buckets
  ),
  latest_beat as (
    select distinct on (server_id) * from public.server_heartbeats
    where env = p_env and ts > now() - interval '3 minutes' order by server_id, ts desc
  ),
  purchases as (
    select payload from public.events where env = p_env and type = 'purchase' and ts >= p_from and ts < p_to
  )
  select jsonb_build_object(
    'step', v_step,
    'totals', jsonb_build_object(
      'credits_in',  (select coalesce(sum(amount), 0) from flows where currency = 'credits' and direction = 'in'),
      'credits_out', (select coalesce(sum(amount), 0) from flows where currency = 'credits' and direction = 'out'),
      'shards_in',   (select coalesce(sum(amount), 0) from flows where currency = 'shards' and direction = 'in'),
      'shards_out',  (select coalesce(sum(amount), 0) from flows where currency = 'shards' and direction = 'out'),
      'credits_online', (select coalesce(sum(credits_online), 0) from latest_beat),
      'shards_online',  (select coalesce(sum(shards_online), 0) from latest_beat),
      'players_online', (select coalesce(sum(players), 0) from latest_beat),
      'mean_online',    (select case when sum(players) > 0 then sum(credits_online) / sum(players) end from latest_beat),
      'robux',     (select coalesce(sum((payload->>'robux')::numeric), 0) from purchases),
      'purchases', (select count(*) from purchases)
    ),
    'sources', coalesce((select jsonb_agg(jsonb_build_object('currency', currency, 'dir', direction, 'source', source, 'amount', amount, 'n', n) order by amount desc)
              from (select currency, direction, source, sum(amount) amount, sum(n) n from flows group by 1, 2, 3) x), '[]'::jsonb),
    'series', coalesce((select jsonb_agg(jsonb_build_object('t', b, 'credits_in', c_in, 'credits_out', c_out, 'shards_in', s_in,
              'shards_out', s_out, 'median_online', median_online) order by b) from series), '[]'::jsonb),
    'products', coalesce((select jsonb_agg(jsonb_build_object('product', p, 'n', n, 'robux', rbx) order by rbx desc) from
              (select payload->>'product' p, count(*) n, sum((payload->>'robux')::numeric) rbx from purchases group by 1) x), '[]'::jsonb)
  ) into r;
  return r;
end $$;

-- Relic openings: by rarity, cache, modifier and saber, over time, and observed vs configured odds.
create or replace function public.dash_openings(p_from timestamptz, p_to timestamptz, p_env text default 'live')
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_step text := public.step_for(p_from, p_to); r jsonb;
begin
  perform public.require_admin();
  with
  opens as (select * from public.relic_openings where env = p_env and ts >= p_from and ts < p_to),
  -- configured chance of each rarity in each cache, per config version (from the game's own data)
  odds as (
    select g.version, c->>'id' as cache_id, s.rarity, sum((o->>1)::numeric) / 100 as p
    from public.game_configs g,
         jsonb_array_elements(g.config->'caches') c,
         jsonb_array_elements(c->'outcomes') o,
         lateral (select x->>2 as rarity from jsonb_array_elements(g.config->'sabers') x where x->>0 = o->>0 limit 1) s
    where g.version in (select distinct config_version from opens)
    group by 1, 2, 3
  ),
  per_cache as (
    select config_version, cache_id, count(*) n from opens group by 1, 2
  ),
  expected as (
    select o.rarity, sum(pc.n * o.p) as expected
    from per_cache pc join odds o on o.version = pc.config_version and o.cache_id = pc.cache_id
    group by 1
  ),
  observed as (select rarity, count(*) n from opens group by 1),
  buckets as (
    select generate_series(date_trunc(v_step, p_from), date_trunc(v_step, p_to - interval '1 second'), ('1 ' || v_step)::interval) as b
  )
  select jsonb_build_object(
    'step', v_step,
    'total', (select count(*) from opens),
    'discoveries', (select count(*) from opens where is_new),
    'with_modifier', (select count(*) from opens where modifier is not null),
    'series', coalesce((select jsonb_agg(jsonb_build_object('t', b, 'n', (select count(*) from opens o where date_trunc(v_step, o.ts) = b),
              'notable', (select count(*) from opens o where date_trunc(v_step, o.ts) = b and o.notable)) order by b) from buckets), '[]'::jsonb),
    'by_rarity', coalesce((select jsonb_agg(jsonb_build_object('rarity', coalesce(ob.rarity, ex.rarity), 'observed', coalesce(ob.n, 0),
              'expected', round(coalesce(ex.expected, 0), 2)))
              from observed ob full join expected ex on ex.rarity = ob.rarity), '[]'::jsonb),
    'by_cache', coalesce((select jsonb_agg(jsonb_build_object('cache', cache_id, 'n', n, 'credits', credits, 'shards', shards) order by n desc) from
              (select cache_id, count(*) n, sum(case when currency = 'credits' then cost else 0 end) credits,
                      sum(case when currency = 'shards' then cost else 0 end) shards from opens group by 1) x), '[]'::jsonb),
    'by_modifier', coalesce((select jsonb_agg(jsonb_build_object('modifier', modifier, 'n', n) order by n desc) from
              (select modifier, count(*) n from opens where modifier is not null group by 1) x), '[]'::jsonb),
    'top_sabers', coalesce((select jsonb_agg(jsonb_build_object('saber', saber_id, 'rarity', rarity, 'n', n) order by n desc) from
              (select saber_id, rarity, count(*) n from opens group by 1, 2 order by 3 desc limit 15) x), '[]'::jsonb),
    'rare_feed', coalesce((select jsonb_agg(x order by x->>'ts' desc) from (
              select jsonb_build_object('ts', ts, 'saber', saber_id, 'rarity', rarity, 'cache', cache_id, 'mod', modifier, 'new', is_new) x
              from opens where notable order by ts desc limit 50) y), '[]'::jsonb)
  ) into r;
  return r;
end $$;

-- Every saber in the latest game config with its discoveries and openings in the range.
create or replace function public.dash_sabers(p_from timestamptz, p_to timestamptz, p_env text default 'live')
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb; v_cfg jsonb;
begin
  perform public.require_admin();
  select config into v_cfg from public.game_configs where env = p_env or p_env is null order by last_seen desc limit 1;
  if v_cfg is null then
    select config into v_cfg from public.game_configs order by last_seen desc limit 1;
  end if;
  with
  opens as (select * from public.relic_openings where env = p_env and ts >= p_from and ts < p_to),
  stats as (
    select saber_id, count(*) n, count(*) filter (where is_new) discovered, min(ts) first_seen, max(ts) last_seen,
           jsonb_object_agg(coalesce(modifier, '-'), 1) filter (where modifier is not null) mods
    from opens group by 1
  ),
  alltime as (
    select saber_id, count(*) filter (where is_new) discovered_all from public.relic_openings where env = p_env group by 1
  )
  select jsonb_build_object(
    'config_version', v_cfg->>'version',
    'sabers', coalesce((select jsonb_agg(jsonb_build_object(
        'id', s->>0, 'name', s->>1, 'rarity', s->>2, 'income', (s->>3)::numeric,
        'n', coalesce(st.n, 0), 'discovered', coalesce(st.discovered, 0), 'discovered_all', coalesce(a.discovered_all, 0),
        'first_seen', st.first_seen, 'last_seen', st.last_seen,
        'modifiers', coalesce((select jsonb_agg(k) from jsonb_object_keys(st.mods) k), '[]'::jsonb),
        'chances', coalesce((select jsonb_agg(jsonb_build_object('cache', c->>'id', 'chance', (o->>1)::numeric))
                    from jsonb_array_elements(v_cfg->'caches') c, jsonb_array_elements(c->'outcomes') o where o->>0 = s->>0), '[]'::jsonb)
      )) from jsonb_array_elements(coalesce(v_cfg->'sabers', '[]'::jsonb)) s
        left join stats st on st.saber_id = s->>0
        left join alltime a on a.saber_id = s->>0), '[]'::jsonb),
    'rarities', coalesce(v_cfg->'rarities', '[]'::jsonb),
    'caches', coalesce((select jsonb_agg(jsonb_build_object('id', c->>'id', 'name', c->>'name')) from jsonb_array_elements(v_cfg->'caches') c), '[]'::jsonb),
    'modifiers', coalesce(v_cfg->'mods', '[]'::jsonb)
  ) into r;
  return r;
end $$;

-- Levels reached, skills, quests, achievements, crafting and salvage.
create or replace function public.dash_progression(p_from timestamptz, p_to timestamptz, p_env text default 'live')
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  perform public.require_admin();
  with ev as (select type, payload from public.events where env = p_env and ts >= p_from and ts < p_to
              and type in ('progress.level', 'progress.skill', 'progress.quest', 'progress.achievement', 'gear.craft', 'gear.salvage', 'reward.streak', 'reward.play'))
  select jsonb_build_object(
    'levels', coalesce((select jsonb_agg(jsonb_build_object('level', lv, 'n', n) order by lv) from
              (select (payload->>'to')::int lv, count(*) n from ev where type = 'progress.level' group by 1) x), '[]'::jsonb),
    'skills', coalesce((select jsonb_agg(jsonb_build_object('node', node, 'n', n) order by n desc) from
              (select payload->>'node' node, count(*) n from ev where type = 'progress.skill' group by 1) x), '[]'::jsonb),
    'quests', coalesce((select jsonb_agg(jsonb_build_object('key', k, 'kind', kind, 'n', n) order by n desc) from
              (select payload->>'key' k, payload->>'kind' kind, count(*) n from ev where type = 'progress.quest' group by 1, 2) x), '[]'::jsonb),
    'achievements', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'n', n) order by n desc) from
              (select payload->>'id' id, count(*) n from ev where type = 'progress.achievement' group by 1) x), '[]'::jsonb),
    'crafts', coalesce((select jsonb_agg(jsonb_build_object('item', item, 'n', n) order by n desc) from
              (select payload->>'item' item, count(*) n from ev where type = 'gear.craft' group by 1) x), '[]'::jsonb),
    'salvage', coalesce((select jsonb_agg(jsonb_build_object('rarity', rarity, 'count', cnt, 'credits', credits) order by cnt desc) from
              (select payload->>'rarity' rarity, sum((payload->>'count')::int) cnt, sum((payload->>'credits')::numeric) credits
               from ev where type = 'gear.salvage' group by 1) x), '[]'::jsonb),
    'streak', coalesce((select jsonb_agg(jsonb_build_object('day', d, 'n', n) order by d) from
              (select (payload->>'day')::int d, count(*) n from ev where type = 'reward.streak' group by 1) x), '[]'::jsonb),
    'play', coalesce((select jsonb_agg(jsonb_build_object('rung', d, 'n', n) order by d) from
              (select (payload->>'rung')::int d, count(*) n from ev where type = 'reward.play' group by 1) x), '[]'::jsonb)
  ) into r;
  return r;
end $$;

-- The event log, newest first, filtered and paged (p_limit at most 200).
create or replace function public.dash_events(p_from timestamptz, p_to timestamptz, p_env text default 'live',
  p_type text default null, p_severity text default null, p_search text default null,
  p_limit int default 50, p_offset int default 0)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb; v_limit int := least(greatest(coalesce(p_limit, 50), 1), 200);
begin
  perform public.require_admin();
  with f as (
    select id, type, ts, server_id, severity, payload from public.events
    where env = p_env and ts >= p_from and ts < p_to
      and (p_type is null or p_type = '' or type = p_type or type like p_type || '.%')
      and (p_severity is null or p_severity = '' or severity = p_severity)
      and (p_search is null or p_search = '' or payload::text ilike '%' || p_search || '%' or type ilike '%' || p_search || '%')
  )
  select jsonb_build_object(
    'total', (select count(*) from f),
    'rows', coalesce((select jsonb_agg(x order by x->>'ts' desc) from (
              select jsonb_build_object('id', id, 'type', type, 'ts', ts, 'server', server_id, 'severity', severity, 'payload', payload) x
              from f order by ts desc limit v_limit offset greatest(coalesce(p_offset, 0), 0)) y), '[]'::jsonb)
  ) into r;
  return r;
end $$;

-- Servers: who is up now, history, errors and delivery health.
create or replace function public.dash_servers(p_from timestamptz, p_to timestamptz, p_env text default 'live')
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_step text := public.step_for(p_from, p_to); r jsonb;
begin
  perform public.require_admin();
  with
  beats as (select * from public.server_heartbeats where env = p_env and ts >= p_from and ts < p_to),
  latest as (
    select distinct on (server_id) * from public.server_heartbeats
    where env = p_env and ts > now() - interval '3 minutes' order by server_id, ts desc
  ),
  buckets as (
    select generate_series(date_trunc(v_step, p_from), date_trunc(v_step, p_to - interval '1 second'), ('1 ' || v_step)::interval) as b
  )
  select jsonb_build_object(
    'step', v_step,
    'active', coalesce((select jsonb_agg(jsonb_build_object('server', server_id, 'players', players, 'uptime', uptime_s, 'ts', ts) order by players desc) from latest), '[]'::jsonb),
    'history', coalesce((select jsonb_agg(jsonb_build_object('server', server_id, 'first', first_seen, 'last', last_seen, 'max_players', max_players,
              'avg_players', avg_players, 'uptime', uptime, 'failures', failures, 'dropped', dropped) order by last_seen desc) from (
              select server_id, min(ts) first_seen, max(ts) last_seen, max(players) max_players, round(avg(players), 1) avg_players,
                     max(uptime_s) uptime, max(send_failures) failures, max(queue_dropped) dropped
              from beats group by 1 order by 3 desc limit 100) x), '[]'::jsonb),
    'series', coalesce((select jsonb_agg(jsonb_build_object('t', b,
              'servers', (select count(distinct server_id) from beats h where date_trunc(v_step, h.ts) = b),
              'avg_players', (select round(avg(players), 1) from beats h where date_trunc(v_step, h.ts) = b)) order by b) from buckets), '[]'::jsonb),
    'errors', (select count(*) from public.events where env = p_env and type = 'error' and ts >= p_from and ts < p_to),
    'last_received', (select max(received_at) from public.events where env = p_env),
    'failures', (select coalesce(sum(f), 0) from (select max(send_failures) f from beats group by server_id) x),
    'dropped', (select coalesce(sum(d), 0) from (select max(queue_dropped) d from beats group by server_id) x)
  ) into r;
  return r;
end $$;

-- Who looked at what (the website records sign-ins, exports and page views of the event log).
create or replace function public.log_admin_action(p_action text, p_detail jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.require_admin();
  insert into public.admin_audit (user_id, email, action, detail)
  values (auth.uid(), (select email from public.admins where user_id = auth.uid()), left(p_action, 60), coalesce(p_detail, '{}'::jsonb));
end $$;

create or replace function public.dash_audit(p_limit int default 100)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.require_admin();
  return coalesce((select jsonb_agg(x order by x->>'ts' desc) from (
    select jsonb_build_object('ts', ts, 'email', email, 'action', action, 'detail', detail) x
    from public.admin_audit order by ts desc limit least(greatest(coalesce(p_limit, 100), 1), 500)) y), '[]'::jsonb);
end $$;

-- Whether the signed-in account may see the dashboard (the website asks this right after sign-in).
create or replace function public.whoami() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('admin', public.is_admin(), 'user_id', auth.uid());
$$;

-- ============================================================================ retention (manual)
-- Deletes events older than p_days (typed rows go with them). NOT scheduled: run it by hand,
-- or schedule it only after reading SUPABASE_SETUP_GUIDE.md, "Keeping the database small".
create or replace function public.purge_old_events(p_days int) returns bigint
language plpgsql security definer set search_path = public as $$
declare v bigint;
begin
  if p_days < 30 then
    raise exception 'keep at least 30 days';
  end if;
  delete from public.events where ts < now() - make_interval(days => p_days);
  get diagnostics v = row_count;
  return v;
end $$;

-- ============================================================================ who may call what
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function public.ingest_batch(text, text, int, jsonb) to service_role;
grant execute on function public.ingest_rate_hit(text, int) to service_role;
grant execute on function public.purge_old_events(int) to service_role;
grant execute on function public.whoami() to authenticated;
grant execute on function public.dash_overview(timestamptz, timestamptz, text) to authenticated;
grant execute on function public.dash_economy(timestamptz, timestamptz, text) to authenticated;
grant execute on function public.dash_openings(timestamptz, timestamptz, text) to authenticated;
grant execute on function public.dash_sabers(timestamptz, timestamptz, text) to authenticated;
grant execute on function public.dash_progression(timestamptz, timestamptz, text) to authenticated;
grant execute on function public.dash_events(timestamptz, timestamptz, text, text, text, text, int, int) to authenticated;
grant execute on function public.dash_servers(timestamptz, timestamptz, text) to authenticated;
grant execute on function public.log_admin_action(text, jsonb) to authenticated;
grant execute on function public.dash_audit(int) to authenticated;

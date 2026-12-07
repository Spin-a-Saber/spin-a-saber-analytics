// Runs supabase/migrations/001_init.sql in an in-memory Postgres 16 (PGlite) with a stub of
// Supabase's auth schema, sends batches through ingest_batch() and checks every dashboard
// function, including "access denied" for a signed-in account that is not an admin.
// Run: node tests/sql.test.mjs
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";

const db = new PGlite();
await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create schema auth;
  create table auth.users (id uuid primary key, email text);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
`);
await db.exec(readFileSync(new URL("../supabase/migrations/001_init.sql", import.meta.url), "utf8"));
// run it twice: the migration must be safe to re-run
await db.exec(readFileSync(new URL("../supabase/migrations/001_init.sql", import.meta.url), "utf8"));
// 002 (several games) on top, also twice
for (let i = 0; i < 2; i++) await db.exec(readFileSync(new URL("../supabase/migrations/002_games.sql", import.meta.url), "utf8"));

const admin = randomUUID(), stranger = randomUUID();
await db.query("insert into auth.users values ($1, 'liam@example.com'), ($2, 'someone@example.com')", [admin, stranger]);
await db.query("insert into public.admins (user_id, email) values ($1, 'liam@example.com')", [admin]);
const as = (uid) => db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [uid ?? ""]);

const now = Math.floor(Date.now() / 1000);
const ev = (type, p, ago = 60) => ({ id: randomUUID(), type, ts: now - ago, p });
const config = {
  version: "cfg1",
  sabers: [["a", "Ion Reed", "Common", 30], ["b", "Thorn", "Rare", 480], ["c", "Monolith", "Secret", 3600000]],
  caches: [{ id: "drift", name: "Drift Cache", outcomes: [["a", 90], ["b", 9.9], ["c", 0.1]] }],
  rarities: [["Common", "Common", 1, "#bbbbbb"], ["Rare", "Rare", 3, "#5aa0ff"], ["Secret", "Secret", 8, "#ffffff"]],
  mods: [["cracked", "Cracked", 1]],
};
const opens = [];
for (let i = 0; i < 40; i++) opens.push(ev("relic.open", { cache: "drift", saber: i < 36 ? "a" : (i < 39 ? "b" : "c"), rarity: i < 36 ? "Common" : (i < 39 ? "Rare" : "Secret"), mod: i === 5 ? "cracked" : null, currency: "credits", cost: 5000, isNew: i === 0 || i === 36 || i === 39, notable: i === 39, config: "cfg1" }, 100 + i));
const batch = [
  ev("config.snapshot", config, 3000),
  ev("session.join", { newPlayer: true, firstToday: true, firstThisWeek: true, firstThisMonth: true, daysSinceFirst: 0 }, 2000),
  ev("session.join", { newPlayer: false, firstToday: true, firstThisWeek: false, firstThisMonth: false, daysSinceFirst: 1 }, 1900),
  ev("session.leave", { seconds: 600 }, 50),
  ev("currency.flow", { currency: "credits", dir: "in", source: "Bench income", amount: 1200000, n: 60 }, 120),
  ev("currency.flow", { currency: "credits", dir: "out", source: "Relic caches", amount: 200000, n: 40 }, 120),
  ev("currency.flow", { currency: "shards", dir: "in", source: "New discoveries", amount: 12, n: 3 }, 120),
  ev("server.heartbeat", { players: 2, uptime: 600, creditsOnline: 5e6, creditsMedian: 2.5e6, creditsMean: 2.5e6, shardsOnline: 40, queueDropped: 0, sendFailures: 0 }, 30),
  ev("progress.level", { from: 4, to: 5 }, 400),
  ev("progress.skill", { node: "P01", rank: 1 }, 390),
  ev("progress.quest", { key: "daily:d_open", kind: "daily" }, 380),
  ev("progress.achievement", { id: "col_first" }, 370),
  ev("gear.craft", { item: "salvager_belt" }, 360),
  ev("gear.salvage", { rarity: "Common", count: 3, credits: 900 }, 350),
  ev("reward.code", { code: "LAUNCH" }, 340),
  ev("reward.streak", { day: 1 }, 330),
  ev("purchase", { product: "shards_100", robux: 199, kind: "product" }, 320),
  ev("error", { message: "attempt to index nil", script: "ServerScriptService.Main:10", count: 1 }, 310),
  ...opens,
];

// ingestion (the Edge Function calls this with the service role)
let r = (await db.query("select public.ingest_batch('job-1', 'live', 42, $1::jsonb) as r", [JSON.stringify(batch)])).rows[0].r;
assert.equal(r.inserted, batch.length, "all inserted");
r = (await db.query("select public.ingest_batch('job-1', 'live', 42, $1::jsonb) as r", [JSON.stringify(batch)])).rows[0].r;
assert.equal(r.duplicates, batch.length, "a retried batch is ignored");
assert.equal((await db.query("select count(*)::int n from public.relic_openings")).rows[0].n, 40);
assert.equal((await db.query("select count(*)::int n from public.events where severity = 'notable'")).rows[0].n, 2, "secret pull + purchase are notable");
assert.equal((await db.query("select payload from public.events where type = 'config.snapshot'")).rows[0].payload.version, "cfg1");

// rate limit
for (let i = 0; i < 3; i++) await db.query("select public.ingest_rate_hit('job-9', 3)");
assert.equal((await db.query("select public.ingest_rate_hit('job-9', 3) as ok")).rows[0].ok, false, "4th batch in a minute refused");

const from = new Date((now - 86400) * 1000).toISOString(), to = new Date((now + 60) * 1000).toISOString();
const call = async (fn, extra = "") => (await db.query(`select public.${fn}($1::timestamptz, $2::timestamptz, 'live'${extra}) as r`, [from, to])).rows[0].r;

// a signed-in non-admin is refused
await as(stranger);
await assert.rejects(call("dash_overview"), /access denied/);
await assert.rejects(db.query("select public.dash_audit(10)"), /access denied/);
assert.equal((await db.query("select public.whoami() as r")).rows[0].r.admin, false);

await as(admin);
assert.equal((await db.query("select public.whoami() as r")).rows[0].r.admin, true);
const ov = await call("dash_overview");
assert.equal(ov.totals.openings, 40);
assert.equal(ov.totals.discoveries, 3);
assert.equal(ov.totals.new_players, 1);
assert.equal(ov.totals.players_now, 2);
assert.equal(Number(ov.totals.credits_in), 1200000);
assert.equal(Number(ov.totals.avg_session_s), 600);
assert.equal(ov.step, "hour");
assert.ok(ov.series.length >= 24, "hourly buckets");
assert.equal(ov.recent_rare.length, 1);

const eco = await call("dash_economy");
assert.equal(Number(eco.totals.credits_out), 200000);
assert.equal(Number(eco.totals.robux), 199);
assert.equal(eco.sources.length, 3);

const op = await call("dash_openings");
const secret = op.by_rarity.find((x) => x.rarity === "Secret");
assert.equal(secret.observed, 1);
assert.equal(Number(secret.expected), 0.04, "expected = 40 openings x 0.1%");
assert.equal(op.by_modifier[0].modifier, "cracked");

const sab = await call("dash_sabers");
assert.equal(sab.sabers.length, 3);
assert.equal(sab.sabers.find((s) => s.id === "a").n, 36);
assert.equal(sab.sabers.find((s) => s.id === "c").chances[0].chance, 0.1);

const pr = await call("dash_progression");
assert.equal(pr.levels[0].level, 5);
assert.equal(pr.salvage[0].count, 3);

const evs = (await db.query(`select public.dash_events($1::timestamptz, $2::timestamptz, 'live', p_type => 'progress', p_limit => 2, p_offset => 0) as r`, [from, to])).rows[0].r;
assert.equal(evs.total, 4, "type prefix filter");
assert.equal(evs.rows.length, 2, "page size");
const found = (await db.query(`select public.dash_events($1::timestamptz, $2::timestamptz, 'live', p_search => 'LAUNCH') as r`, [from, to])).rows[0].r;
assert.equal(found.total, 1, "search");

const sv = await call("dash_servers");
assert.equal(sv.active.length, 1);
assert.equal(sv.errors, 1);

await db.query("select public.log_admin_action('export', '{\"page\":\"events\"}')");
assert.equal((await db.query("select public.dash_audit(10) as r")).rows[0].r[0].action, "export");

await assert.rejects(db.query("select public.purge_old_events(7)"), /at least 30 days/);

// a second game: its data stays out of Spin a Saber's pages and shows under its own id
const before = (await call("dash_overview")).totals.joins;
await db.query("select public.ingest_batch('job-9', 'live', 1, $1::jsonb, 'nightshift')", [JSON.stringify([
  ev("session.join", { newPlayer: true, firstToday: true, firstThisWeek: true, firstThisMonth: true }, 30),
  ev("relic.open", { cache: "drift", saber: "a", rarity: "Common", currency: "credits", cost: 1, isNew: false, notable: false }, 30),
])]);
assert.equal((await call("dash_overview")).totals.joins, before, "another game's joins don't count for Spin a Saber");
const other = await call("dash_overview", ", 'nightshift'");
assert.equal(other.totals.joins, 1, "the other game's own page sees its join");
assert.equal(other.totals.openings, 1);
assert.equal((await db.query("select count(*)::int n from public.relic_openings where game = 'nightshift'")).rows[0].n, 1, "typed tables carry the game");
await assert.rejects(db.query("insert into public.events (id, type, ts, server_id, env, game, severity, payload) values (gen_random_uuid(), 'x', now(), 's', 'live', 'Bad Game!', 'info', '{}')"), /check/i, "game ids are checked");

// the public roles: no table access at all, no ingestion, and anonymous callers get nothing
await db.query("set role authenticated");
await assert.rejects(db.query("select * from public.events limit 1"), /permission denied/, "signed-in users can't read tables");
await assert.rejects(db.query("select * from public.admins limit 1"), /permission denied/);
await assert.rejects(db.query("insert into public.admins (user_id) values (gen_random_uuid())"), /permission denied/, "nobody can make themselves admin");
await assert.rejects(db.query("select public.ingest_batch('x', 'live', 1, '[]'::jsonb)"), /permission denied/, "only the service role ingests");
assert.ok((await call("dash_overview")).totals, "admins still get data through the functions");
await db.query("reset role");
await as(null);
await db.query("set role anon");
await assert.rejects(db.query("select * from public.relic_openings limit 1"), /permission denied/, "anon can't read tables");
await assert.rejects(call("dash_overview"), /permission denied|access denied/, "anon can't call the dashboard");
await db.query("reset role");
console.log("SQL: all checks passed (" + batch.length + " events)");

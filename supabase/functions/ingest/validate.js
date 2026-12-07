// Checks one batch from a Roblox server before anything is stored. Pure (no I/O), so it is
// unit-tested in tests/validate.test.mjs and used unchanged by the Edge Function (index.ts).
//
// Batch: { v: 1, server: string, env: "live"|"studio", placeVersion: int, events: [Event] }
// Event: { id: uuid, type: string, ts: unix seconds, p: object }
// Invalid events are dropped one by one (counted in `rejected`); a malformed batch is refused.

export const LIMITS = {
  bodyBytes: 262144, // 256 KB per request
  events: 500, // per batch
  payloadBytes: 2048, // per event (config.snapshot: configBytes)
  configBytes: 98304,
  pastSeconds: 2 * 86400, // events older than 2 days are refused (replays)
  futureSeconds: 300,
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SAFE = /^[\w .:+'()\-!/&,]{1,80}$/; // ids, names, labels sent by the game

const str = (v, max = 80) => typeof v === "string" && v.length > 0 && v.length <= max;
const safe = (v) => typeof v === "string" && SAFE.test(v);
const int = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
const num = (v, min = 0) => typeof v === "number" && Number.isFinite(v) && v >= min;
const bool = (v) => typeof v === "boolean";
const opt = (v, check) => v === undefined || v === null || check(v);

// payload rules per event type: every listed field is checked; unknown fields are dropped
const TYPES = {
  "session.join": {
    newPlayer: bool, firstToday: bool, firstThisWeek: bool, firstThisMonth: bool,
    daysSinceFirst: (v) => opt(v, (x) => int(x, 0, 100000)), players: (v) => opt(v, (x) => int(x, 0, 1000)),
  },
  "session.leave": { seconds: (v) => int(v, 0, 7 * 86400), players: (v) => opt(v, (x) => int(x, 0, 1000)) },
  "relic.open": {
    cache: safe, saber: safe, rarity: safe, mod: (v) => opt(v, safe), currency: safe,
    cost: (v) => opt(v, (x) => num(x)), isNew: bool, notable: bool, config: (v) => opt(v, safe),
  },
  "currency.flow": {
    currency: (v) => v === "credits" || v === "shards", dir: (v) => v === "in" || v === "out",
    source: safe, amount: (v) => num(v), n: (v) => int(v, 1, 1e9),
  },
  "progress.level": { from: (v) => int(v, 0, 1e6), to: (v) => int(v, 1, 1e6) },
  "progress.skill": { node: safe, rank: (v) => int(v, 0, 1000) },
  "progress.quest": { key: safe, kind: safe },
  "progress.achievement": { id: safe },
  "gear.craft": { item: safe },
  "gear.salvage": { rarity: safe, count: (v) => int(v, 1, 1e6), credits: (v) => num(v) },
  "reward.code": { code: safe },
  "reward.streak": { day: (v) => int(v, 1, 365) },
  "reward.play": { rung: (v) => int(v, 1, 100) },
  purchase: { product: safe, robux: (v) => num(v), kind: (v) => v === "product" || v === "pass" },
  "server.heartbeat": {
    players: (v) => int(v, 0, 1000), uptime: (v) => int(v, 0, 1e8),
    creditsOnline: (v) => opt(v, (x) => num(x)), creditsMedian: (v) => opt(v, (x) => num(x)),
    creditsMean: (v) => opt(v, (x) => num(x)), shardsOnline: (v) => opt(v, (x) => num(x)),
    queueDropped: (v) => int(v, 0, 1e9), sendFailures: (v) => int(v, 0, 1e9),
  },
  error: { message: (v) => str(v, 300), script: (v) => str(v, 120), count: (v) => int(v, 1, 1e6) },
  "config.snapshot": null, // checked by checkConfig
};
export const EVENT_TYPES = Object.keys(TYPES);

function checkConfig(p) {
  if (!safe(p.version) || !Array.isArray(p.sabers) || !Array.isArray(p.caches) || !Array.isArray(p.rarities)) return null;
  const sabers = p.sabers.filter((s) => Array.isArray(s) && safe(s[0]) && str(s[1]) && safe(s[2]) && num(s[3])).slice(0, 2000);
  const caches = p.caches
    .filter((c) => c && safe(c.id) && str(c.name) && Array.isArray(c.outcomes))
    .slice(0, 100)
    .map((c) => ({ id: c.id, name: c.name, outcomes: c.outcomes.filter((o) => Array.isArray(o) && safe(o[0]) && num(o[1]) && o[1] <= 100).slice(0, 2000) }));
  const rarities = p.rarities.filter((r) => Array.isArray(r) && safe(r[0]) && str(r[1]) && int(r[2], 0, 1000) && /^#[0-9a-f]{6}$/i.test(r[3]));
  const mods = Array.isArray(p.mods) ? p.mods.filter((m) => Array.isArray(m) && safe(m[0]) && str(m[1]) && num(m[2])) : [];
  return { version: p.version, sabers, caches, rarities, mods };
}

function cleanPayload(type, p) {
  if (p === null || typeof p !== "object" || Array.isArray(p)) return null;
  if (type === "config.snapshot") {
    const c = checkConfig(p);
    return c && JSON.stringify(c).length <= LIMITS.configBytes ? c : null;
  }
  const rules = TYPES[type];
  const out = {};
  for (const [k, check] of Object.entries(rules)) {
    if (!check(p[k])) return null;
    if (p[k] !== undefined && p[k] !== null) out[k] = p[k];
  }
  return JSON.stringify(out).length <= LIMITS.payloadBytes ? out : null;
}

// -> { ok: true, batch, rejected } | { ok: false, error }
export function validateBatch(body, nowSeconds) {
  if (body === null || typeof body !== "object") return { ok: false, error: "body must be a JSON object" };
  if (body.v !== 1) return { ok: false, error: "unsupported version" };
  if (!str(body.server, 64) || !/^[\w-]+$/.test(body.server)) return { ok: false, error: "bad server id" };
  if (body.env !== "live" && body.env !== "studio") return { ok: false, error: "bad env" };
  // which game sent it (Outer Rim Development runs several); older builds of Spin a Saber send none
  const game = body.game ?? "spin-a-saber";
  if (typeof game !== "string" || !/^[a-z0-9][a-z0-9-]{1,39}$/.test(game)) return { ok: false, error: "bad game id" };
  if (!int(body.placeVersion, 0, 1e9)) return { ok: false, error: "bad placeVersion" };
  if (!Array.isArray(body.events) || body.events.length === 0) return { ok: false, error: "no events" };
  if (body.events.length > LIMITS.events) return { ok: false, error: "too many events" };
  const seen = new Set();
  const events = [];
  let rejected = 0;
  for (const e of body.events) {
    const ok =
      e && typeof e === "object" && typeof e.id === "string" && UUID.test(e.id) && !seen.has(e.id.toLowerCase()) &&
      Object.prototype.hasOwnProperty.call(TYPES, e.type) &&
      typeof e.ts === "number" && e.ts >= nowSeconds - LIMITS.pastSeconds && e.ts <= nowSeconds + LIMITS.futureSeconds;
    const p = ok ? cleanPayload(e.type, e.p) : null;
    if (!p) {
      rejected++;
      continue;
    }
    seen.add(e.id.toLowerCase());
    events.push({ id: e.id.toLowerCase(), type: e.type, ts: e.ts, p });
  }
  return { ok: true, batch: { server: body.server, env: body.env, game, placeVersion: body.placeVersion, events }, rejected };
}

// constant-time string comparison for the ingest key
export function sameKey(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length === 0 || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

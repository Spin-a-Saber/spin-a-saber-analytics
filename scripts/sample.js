// Sample data for sample mode, in exactly the shapes the database functions return.
// Generated from a fixed seed with the game's real sabers, caches and odds, so pages look
// realistic, but NONE of it is real: the page shows a "Sample data" banner the whole time.
import { SAMPLE_CONFIG as CFG } from "./sample-config.js";

let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const pick = (list) => list[Math.floor(rnd() * list.length)];
const rarityOf = Object.fromEntries(CFG.sabers.map((s) => [s[0], s[2]]));
const order = Object.fromEntries(CFG.rarities.map((r) => [r[0], r[2]]));
const notable = (r) => order[r] >= order.Mythic;

function buckets(from, to) {
  const step = to - from <= 2 * 86400000 ? "hour" : "day";
  const ms = step === "hour" ? 3600000 : 86400000;
  const out = [];
  for (let t = Math.floor(from / ms) * ms; t < to; t += ms) out.push(t);
  return { step, out, ms };
}
// players through the day: low at night (UTC), a peak in the evening
const wave = (t) => 0.35 + 0.65 * Math.max(0, Math.sin(((new Date(t).getUTCHours() - 8) / 24) * 2 * Math.PI));

function rollCache(cache) {
  const c = CFG.caches.find((x) => x.id === cache);
  let x = rnd() * 100;
  for (const [id, p] of c.outcomes) if ((x -= p) <= 0) return id;
  return c.outcomes[0][0];
}
const CACHE_MIX = [["drift", 46], ["courier", 22], ["forge", 14], ["bastion", 8], ["ascendant", 5], ["eclipse", 3], ["regalia", 1.4], ["ark", 0.6]];
function someCache() {
  let x = rnd() * 100;
  for (const [id, w] of CACHE_MIX) if ((x -= w) <= 0) return id;
  return "drift";
}
function opensBetween(from, to, n) {
  const list = [];
  for (let i = 0; i < n; i++) {
    const cache = someCache();
    const saber = rollCache(cache);
    const r = rnd();
    list.push({ ts: new Date(from + rnd() * (to - from)).toISOString(), cache, saber, rarity: rarityOf[saber], mod: r < 0.004 ? "void" : r < 0.012 ? "prismatic" : r < 0.03 ? "pure" : r < 0.07 ? "cracked" : null, isNew: rnd() < 0.05 });
  }
  return list;
}

export function sample(name, p) {
  seed = 7 + name.length * 31 + (Math.floor(new Date(p.from ?? 0).getTime() / 3600000) % 97); // stable per page and period
  const to = new Date(p.to ?? Date.now()).getTime();
  const from = new Date(p.from ?? to - 86400000).getTime();
  const { step, out, ms } = buckets(from, to);
  const perBucket = step === "hour" ? 1 : 24;

  if (name === "dash_overview") {
    const series = out.map((t) => {
      const w = wave(t) * perBucket;
      const joins = Math.round(40 * w * (0.8 + rnd() * 0.4));
      return { t: new Date(t).toISOString(), joins, new: Math.round(joins * 0.22), openings: Math.round(joins * 55), credits_in: 3.2e9 * w * (0.8 + rnd() * 0.4), credits_out: 2.6e9 * w * (0.8 + rnd() * 0.4), peak: Math.round(90 * wave(t) * (0.85 + rnd() * 0.3)) };
    });
    const sum = (k) => series.reduce((a, b) => a + b[k], 0);
    const opens = opensBetween(from, to, 4000);
    const rarity = {};
    for (const o of opens) rarity[o.rarity] = (rarity[o.rarity] ?? 0) + 1;
    const days = [];
    for (let d = Math.floor(from / 86400000) * 86400000; d < to; d += 86400000) days.push({ day: new Date(d).toISOString(), dau: Math.round(380 + rnd() * 80), new_prev_day: 90 + Math.round(rnd() * 20), back_d1: 30 + Math.round(rnd() * 10), new_week_ago: 85 + Math.round(rnd() * 20), back_d7: 9 + Math.round(rnd() * 6) });
    return {
      step,
      totals: { players_now: 74, servers_now: 9, credits_online: 4.1e12, registered: 5320, new_players: sum("new"), joins: sum("joins"), dau: 412, wau: 1580, mau: 3940, openings: sum("openings"), discoveries: Math.round(sum("openings") * 0.04), credits_in: sum("credits_in"), credits_out: sum("credits_out"), avg_session_s: 1260, sessions: sum("joins") },
      series,
      rarity: Object.entries(rarity).map(([r, n]) => ({ rarity: r, n: Math.round((n * sum("openings")) / 4000) })),
      retention: days,
      recent_rare: opens.filter((o) => notable(o.rarity)).sort((a, b) => b.ts.localeCompare(a.ts)).slice(0, 10).map((o) => ({ ts: o.ts, saber: o.saber, rarity: o.rarity, cache: o.cache, mod: o.mod })),
      recent_events: [
        { ts: new Date(to - 420000).toISOString(), type: "purchase", severity: "notable", payload: { product: "shards_100", robux: 199, kind: "product" } },
        { ts: new Date(to - 1500000).toISOString(), type: "reward.code", severity: "info", payload: { code: "LAUNCH" } },
        { ts: new Date(to - 2600000).toISOString(), type: "error", severity: "error", payload: { message: "attempt to index nil with 'cash'", script: "ServerScriptService.Main:612", count: 3 } },
      ],
    };
  }

  if (name === "dash_economy") {
    const series = out.map((t) => {
      const w = wave(t) * perBucket;
      return { t: new Date(t).toISOString(), credits_in: 3.2e9 * w * (0.8 + rnd() * 0.4), credits_out: 2.6e9 * w * (0.8 + rnd() * 0.4), shards_in: 900 * w * (0.8 + rnd() * 0.4), shards_out: 640 * w * (0.8 + rnd() * 0.4), median_online: 2.1e9 * (0.9 + rnd() * 0.2) };
    });
    const tot = (k) => series.reduce((a, b) => a + b[k], 0);
    const cin = tot("credits_in"), cout = tot("credits_out"), sin = tot("shards_in"), sout = tot("shards_out");
    const src = (currency, dir, parts) => parts.map(([source, share]) => ({ currency, dir, source, amount: share * (currency === "credits" ? (dir === "in" ? cin : cout) : dir === "in" ? sin : sout), n: Math.round(share * 9000) }));
    return {
      step,
      totals: { credits_in: cin, credits_out: cout, shards_in: sin, shards_out: sout, credits_online: 4.1e12, shards_online: 61000, players_online: 74, mean_online: 5.5e10, robux: 18450, purchases: 61 },
      sources: [
        ...src("credits", "in", [["Bench income", 0.71], ["Offline earnings", 0.12], ["Quests", 0.09], ["Daily rewards & codes", 0.05], ["Salvage", 0.03]]),
        ...src("credits", "out", [["Relic caches", 0.78], ["Benches", 0.13], ["Skills & upgrades", 0.07], ["Gear", 0.02]]),
        ...src("shards", "in", [["New discoveries", 0.46], ["Bought (Robux)", 0.31], ["Quests", 0.13], ["Daily rewards & codes", 0.1]]),
        ...src("shards", "out", [["Relic caches", 0.83], ["Shard shop", 0.17]]),
      ],
      series,
      products: [{ product: "shards_100", n: 28, robux: 5572 }, { product: "starter_pack", n: 17, robux: 6783 }, { product: "shards_220", n: 9, robux: 3591 }, { product: "credits_45", n: 7, robux: 2504 }],
    };
  }

  if (name === "dash_openings") {
    const total = Math.round(out.length * perBucket * 1900);
    const opens = opensBetween(from, to, 6000);
    const scale = total / 6000;
    const obs = {}, exp = {}, byCache = {}, byMod = {}, bySaber = {};
    for (const o of opens) {
      obs[o.rarity] = (obs[o.rarity] ?? 0) + scale;
      byCache[o.cache] = (byCache[o.cache] ?? 0) + scale;
      if (o.mod) byMod[o.mod] = (byMod[o.mod] ?? 0) + scale;
      bySaber[o.saber] = (bySaber[o.saber] ?? 0) + scale;
      const c = CFG.caches.find((x) => x.id === o.cache);
      for (const [id, p] of c.outcomes) exp[rarityOf[id]] = (exp[rarityOf[id]] ?? 0) + (p / 100) * scale;
    }
    const rare = opens.filter((o) => notable(o.rarity)).sort((a, b) => b.ts.localeCompare(a.ts));
    return {
      step, total, discoveries: Math.round(total * 0.04), with_modifier: Math.round(Object.values(byMod).reduce((a, b) => a + b, 0)),
      series: out.map((t) => { const n = Math.round(1900 * wave(t) * perBucket * (0.8 + rnd() * 0.4)); return { t: new Date(t).toISOString(), n, notable: Math.round(n * 0.03) }; }),
      by_rarity: Object.keys(exp).map((r) => ({ rarity: r, observed: Math.round(obs[r] ?? 0), expected: Math.round((exp[r] ?? 0) * 100) / 100 })),
      by_cache: Object.entries(byCache).map(([cache, n]) => ({ cache, n: Math.round(n), credits: 0, shards: 0 })).sort((a, b) => b.n - a.n),
      by_modifier: Object.entries(byMod).map(([modifier, n]) => ({ modifier, n: Math.round(n) })).sort((a, b) => b.n - a.n),
      top_sabers: Object.entries(bySaber).sort((a, b) => b[1] - a[1]).slice(0, 15).map(([saber, n]) => ({ saber, rarity: rarityOf[saber], n: Math.round(n) })),
      rare_feed: rare.slice(0, 50).map((o) => ({ ts: o.ts, saber: o.saber, rarity: o.rarity, cache: o.cache, mod: o.mod, new: o.isNew })),
    };
  }

  if (name === "dash_sabers") {
    return {
      config_version: "sample",
      sabers: CFG.sabers.map(([id, nm, rarity, income]) => {
        const chances = CFG.caches.flatMap((c) => c.outcomes.filter((o) => o[0] === id).map((o) => ({ cache: c.id, chance: o[1] })));
        const best = Math.max(...chances.map((c) => c.chance), 0);
        const n = Math.round(best * 300 * (0.7 + rnd() * 0.6));
        return { id, name: nm, rarity, income, n, discovered: Math.round(n * 0.05), discovered_all: Math.round(n * 0.4), first_seen: n ? new Date(from + rnd() * 3600000).toISOString() : null, last_seen: n ? new Date(to - rnd() * 3600000).toISOString() : null, modifiers: n > 200 ? ["cracked", "pure"] : n > 40 ? ["cracked"] : [], chances };
      }),
      rarities: CFG.rarities,
      caches: CFG.caches.map((c) => ({ id: c.id, name: c.name })),
      modifiers: CFG.mods,
    };
  }

  if (name === "dash_progression") {
    return {
      levels: Array.from({ length: 40 }, (_, i) => ({ level: i + 2, n: Math.round(900 * Math.exp(-i / 9) * (0.85 + rnd() * 0.3)) })),
      skills: ["P01", "E01", "F01", "P02", "F02", "E03", "P07", "P15", "E18", "E20"].map((node, i) => ({ node, n: Math.round(420 / (1 + i * 0.6)) })),
      quests: [["main", "main", 210], ["daily:d_open", "daily", 340], ["daily:d_discover", "daily", 298], ["daily:d_play", "daily", 287], ["line:guardian", "line", 120], ["weekly:w_open", "weekly", 64], ["line:archivist", "line", 101]].map(([key, kind, n]) => ({ key, kind, n })),
      achievements: [["col_first", 230], ["rel_open_1", 228], ["col_first_common", 221], ["col_unique_3", 190], ["prg_level_5", 170], ["rel_open_10", 166], ["pro_bench_3", 121], ["col_first_rare", 97]].map(([id, n]) => ({ id, n })),
      crafts: [{ item: "salvager_belt", n: 44 }, { item: "tempered_cuirass", n: 12 }, { item: "coil_belt", n: 7 }],
      salvage: [{ rarity: "Common", count: 4100, credits: 1.23e6 }, { rarity: "Uncommon", count: 2300, credits: 2.07e6 }, { rarity: "Rare", count: 640, credits: 2.56e6 }, { rarity: "Epic", count: 95, credits: 2.85e6 }],
      streak: [1, 2, 3, 4, 5, 6, 7].map((d) => ({ day: d, n: Math.round(400 * Math.pow(0.72, d - 1)) })),
      play: [1, 2, 3, 4, 5, 6].map((r) => ({ rung: r, n: Math.round(500 * Math.pow(0.7, r - 1)) })),
    };
  }

  if (name === "dash_events") {
    const types = ["relic.open", "session.join", "session.leave", "progress.level", "progress.quest", "currency.flow", "reward.streak", "purchase", "error"];
    const rows = [];
    for (let i = 0; i < 400; i++) {
      const type = pick(types);
      const ts = new Date(to - i * 47000).toISOString();
      const cache = someCache(), saber = rollCache(cache);
      const payload = {
        "relic.open": { cache, saber, rarity: rarityOf[saber], currency: "credits", cost: 5000, isNew: false, notable: notable(rarityOf[saber]) },
        "session.join": { newPlayer: rnd() < 0.2, firstToday: true, firstThisWeek: false, firstThisMonth: false, daysSinceFirst: 1 },
        "session.leave": { seconds: Math.round(300 + rnd() * 2400) },
        "progress.level": { from: 11, to: 12 },
        "progress.quest": { key: "daily:d_open", kind: "daily" },
        "currency.flow": { currency: "credits", dir: "in", source: "Bench income", amount: 4.2e7, n: 60 },
        "reward.streak": { day: 3 },
        purchase: { product: "shards_100", robux: 199, kind: "product" },
        error: { message: "attempt to index nil with 'cash'", script: "ServerScriptService.Main:612", count: 1 },
      }[type];
      const severity = type === "error" ? "error" : type === "purchase" || (type === "relic.open" && payload.notable) ? "notable" : "info";
      rows.push({ id: "sample-" + i, type, ts, server: "sample-server-" + (1 + (i % 4)), severity, payload });
    }
    const q = (p.search ?? "").toLowerCase();
    const f = rows.filter((r) => (!p.type || r.type === p.type || r.type.startsWith(p.type + ".")) && (!p.severity || r.severity === p.severity) && (!q || JSON.stringify(r).toLowerCase().includes(q)));
    return { total: f.length, rows: f.slice(p.offset ?? 0, (p.offset ?? 0) + (p.limit ?? 50)) };
  }

  if (name === "dash_servers") {
    const active = Array.from({ length: 9 }, (_, i) => ({ server: "sample-" + (1000 + i * 37).toString(16), players: Math.round(4 + rnd() * 8), uptime: Math.round(600 + rnd() * 30000), ts: new Date(to - rnd() * 60000).toISOString() }));
    return {
      step,
      active,
      history: active.map((a) => ({ server: a.server, first: new Date(to - a.uptime * 1000).toISOString(), last: a.ts, max_players: a.players + 2, avg_players: a.players - 0.5, uptime: a.uptime, failures: 0, dropped: 0 })),
      series: out.map((t) => ({ t: new Date(t).toISOString(), servers: Math.round(4 + 7 * wave(t)), avg_players: Math.round((6 + 3 * wave(t)) * 10) / 10 })),
      errors: 3, last_received: new Date(to - 8000).toISOString(), failures: 0, dropped: 0,
    };
  }

  if (name === "dash_audit") {
    return [{ ts: new Date(to - 60000).toISOString(), email: "you@example.com", action: "sign-in", detail: {} }];
  }
  return null;
}

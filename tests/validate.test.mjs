// Unit checks for the ingest validator. Run: node tests/validate.test.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { LIMITS, sameKey, validateBatch } from "../supabase/functions/ingest/validate.js";

const now = 1_800_000_000;
const ev = (type, p, extra = {}) => ({ id: randomUUID(), type, ts: now - 10, p, ...extra });
const base = (events) => ({ v: 1, server: "job-abc_1", env: "live", placeVersion: 42, events });

// a good batch passes and keeps only known fields
let r = validateBatch(base([ev("relic.open", { cache: "drift", saber: "ion_reed", rarity: "Common", currency: "credits", cost: 5000, isNew: true, notable: false, config: "v1", extra: "dropped" })]), now);
assert.equal(r.ok, true);
assert.equal(r.rejected, 0);
assert.equal(r.batch.events[0].p.extra, undefined, "unknown fields are dropped");

// envelope errors
assert.equal(validateBatch(null, now).ok, false);
assert.equal(validateBatch({ ...base([ev("error", { message: "x", script: "y", count: 1 })]), v: 2 }, now).ok, false);
assert.equal(validateBatch({ ...base([ev("error", { message: "x", script: "y", count: 1 })]), env: "prod" }, now).ok, false);
assert.equal(validateBatch({ ...base([ev("error", { message: "x", script: "y", count: 1 })]), server: "bad id!" }, now).ok, false);
assert.equal(validateBatch(base([]), now).ok, false);
assert.equal(validateBatch(base(new Array(LIMITS.events + 1).fill(ev("reward.streak", { day: 1 }))), now).ok, false);

// per-event rejections
const good = ev("reward.streak", { day: 3 });
r = validateBatch(base([
  good,
  { ...good }, // same id twice
  ev("nope", {}), // unknown type
  ev("reward.streak", { day: 0 }), // out of range
  ev("reward.streak", { day: 2 }, { ts: now - LIMITS.pastSeconds - 1 }), // too old (replay)
  ev("reward.streak", { day: 2 }, { ts: now + 999 }), // in the future
  ev("reward.streak", { day: 2 }, { id: "not-a-uuid" }),
  ev("relic.open", { cache: "drift<script>", saber: "a", rarity: "Common", currency: "credits", isNew: false, notable: false }), // unsafe text
  ev("currency.flow", { currency: "gems", dir: "in", source: "x", amount: 1, n: 1 }),
  ev("currency.flow", { currency: "credits", dir: "in", source: "Daily rewards & codes", amount: 1e30, n: 1 }), // fine: huge numbers are real here
]), now);
assert.equal(r.ok, true);
assert.equal(r.batch.events.length, 2);
assert.equal(r.rejected, 8);

// config snapshot is cleaned and size-limited
r = validateBatch(base([ev("config.snapshot", {
  version: "abc123", sabers: [["ion_reed", "Ion Reed", "Common", 30], ["bad"]],
  caches: [{ id: "drift", name: "Drift Cache", outcomes: [["ion_reed", 60], ["x", 500]] }],
  rarities: [["Common", "Common", 1, "#AABBCC"], ["Bad", "Bad", 2, "red"]], mods: [["cracked", "Cracked", 1.5]],
})]), now);
const cfg = r.batch.events[0].p;
assert.equal(cfg.sabers.length, 1);
assert.equal(cfg.caches[0].outcomes.length, 1, "a chance over 100% is dropped");
assert.equal(cfg.rarities.length, 1);

// key comparison
assert.equal(sameKey("abc", "abc"), true);
assert.equal(sameKey("abc", "abd"), false);
assert.equal(sameKey("", ""), false, "an empty key never matches");
assert.equal(sameKey("abc", "abcd"), false);
console.log("validate: all checks passed");

// game id: optional (defaults to Spin a Saber), checked when given
assert.equal(validateBatch(base([good]), now).batch.game, "spin-a-saber");
assert.equal(validateBatch({ ...base([ev("reward.streak", { day: 1 })]), game: "nightshift" }, now).batch.game, "nightshift");
assert.equal(validateBatch({ ...base([ev("reward.streak", { day: 1 })]), game: "Night Shift!" }, now).ok, false);
console.log("validate: game id checks passed");

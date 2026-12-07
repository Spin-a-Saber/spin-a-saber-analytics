// A real batch the game queued in a Studio play test (7 Dec 2026), checked against the validator.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { validateBatch } from "../supabase/functions/ingest/validate.js";
const { SAMPLE_CONFIG } = await import("../scripts/sample-config.js");
const b = JSON.parse(readFileSync(new URL("./fixtures/studio-batch.json", import.meta.url), "utf8"));
const cfg = { version: "v0-13eacd5d", sabers: SAMPLE_CONFIG.sabers, rarities: SAMPLE_CONFIG.rarities.map((r) => [r[0], r[1], r[2], r[3].toLowerCase()]),
  caches: SAMPLE_CONFIG.caches, mods: [["cracked", "Cracked", 0.2898550724637681], ["void", "Void-Touched", 0.11594202898550725]] };
b.events.unshift({ id: "b0649608-132d-4860-a3ce-ba8f4ef85e2e", type: "config.snapshot", ts: 1796663637.245, p: cfg });
const r = validateBatch(b, 1796663710);
assert.equal(r.ok, true, r.error);
assert.equal(r.rejected, 0, "every event from the game passes");
const c = r.batch.events[0].p;
assert.equal(c.sabers.length, 94); assert.equal(c.caches.length, 8); assert.equal(c.rarities.length, 11);
console.log("studio batch:", r.batch.events.length, "events, 0 rejected, config bytes", JSON.stringify(c).length);

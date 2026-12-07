// Supabase Edge Function "ingest": receives analytics batches from Outer Rim Development's Roblox games
// (each batch names its game; Spin a Saber's first builds send none and default to it).
//
// Deploy (see docs/SUPABASE_SETUP_GUIDE.md): the function must be deployed WITHOUT JWT checks
// (Roblox servers have no Supabase login), because it does its own check: the `key` query
// parameter must equal the INGEST_KEY secret. Roblox can only add a Secret to a URL, not to a
// header, which is why the key travels in the query string (over HTTPS, never logged here).
//
// Secrets it reads (Dashboard > Edge Functions > Secrets): INGEST_KEY. SUPABASE_URL and
// SUPABASE_SERVICE_ROLE_KEY are provided by Supabase automatically.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { LIMITS, sameKey, validateBatch } from "./validate.js";

const RATE_LIMIT_PER_MINUTE = 30; // batches per server per minute (the game sends about 7)

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

function reply(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return reply(405, { error: "POST only" });

  const expected = Deno.env.get("INGEST_KEY") ?? "";
  const key = (new URL(req.url).searchParams.get("key") ?? "").trim();
  if (!expected || !sameKey(key, expected)) return reply(401, { error: "unauthorised" });

  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > LIMITS.bodyBytes) return reply(413, { error: "too large" });
  const text = await req.text();
  if (text.length > LIMITS.bodyBytes) return reply(413, { error: "too large" });

  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return reply(400, { error: "not JSON" });
  }
  const checked = validateBatch(body, Date.now() / 1000);
  if (!checked.ok) return reply(400, { error: checked.error });
  const { batch, rejected } = checked;

  const rate = await db.rpc("ingest_rate_hit", { p_server: batch.server, p_limit: RATE_LIMIT_PER_MINUTE });
  if (rate.error) return reply(503, { error: "rate check failed" });
  if (rate.data !== true) return reply(429, { error: "too many batches this minute" });

  if (batch.events.length === 0) return reply(200, { ok: true, inserted: 0, duplicates: 0, rejected });
  const stored = await db.rpc("ingest_batch", {
    p_server: batch.server,
    p_env: batch.env,
    p_place_version: batch.placeVersion,
    p_events: batch.events,
    p_game: batch.game,
  });
  if (stored.error) {
    console.error("ingest_batch failed", stored.error.message);
    return reply(503, { error: "store failed" });
  }
  return reply(200, { ok: true, ...stored.data, rejected });
});

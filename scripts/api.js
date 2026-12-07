// Data access. Live mode calls the admin-only database functions through Supabase; sample mode
// (no project configured yet, or ?demo in the address) returns generated data of the same shape,
// and the page shows a "Sample data" banner the whole time.
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "./config.js";

export const DEMO = !SUPABASE_URL || !SUPABASE_ANON_KEY || new URLSearchParams(location.search).has("demo");
let client = null;

export async function supabase() {
  if (DEMO) return null;
  if (!client) {
    const { createClient } = await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm");
    client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true } });
  }
  return client;
}

// name: a dash_* function; params: { from, to, env, ... } -> its JSON result
export async function load(name, params = {}) {
  if (DEMO) {
    const { sample } = await import("./sample.js");
    await new Promise((r) => setTimeout(r, 250)); // so loading states are visible in sample mode too
    return sample(name, params);
  }
  const db = await supabase();
  const args = {};
  for (const [k, v] of Object.entries(params)) args["p_" + k] = v instanceof Date ? v.toISOString() : v;
  const { data, error } = await db.rpc(name, args);
  if (error) {
    const e = new Error(error.code === "42501" ? "This account doesn't have access to the dashboard." : error.message);
    e.denied = error.code === "42501";
    throw e;
  }
  return data;
}

export async function audit(action, detail = {}) {
  if (DEMO) return;
  try {
    const db = await supabase();
    await db.rpc("log_admin_action", { p_action: action, p_detail: detail });
  } catch {
    // the access log must never get in the way of the dashboard
  }
}

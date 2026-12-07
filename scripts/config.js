// Public website settings. These two values are SAFE to publish: the anon key only lets a
// browser call the dashboard functions, and every one of them checks that the signed-in
// account is in the admins table. Never put the service-role key or the ingest key here.
// Fill them in from Supabase: Project Settings > API (see docs/SUPABASE_SETUP_GUIDE.md).
export const SUPABASE_URL = "https://mzvpfiebebwvqfokrerq.supabase.co/rest/v1/"; // e.g. "https://mzvpfiebebwvqfokrerq.supabase.co/rest/v1/"
export const SUPABASE_ANON_KEY = "sb_publishable__f-CnFcOwktPpmUj1C7rtA_WZhkjhHN"; // the "anon public" key

// How often open pages refresh their numbers (seconds). Pages also refresh on demand.
export const REFRESH_SECONDS = 60;

// While the two values above are empty, the site runs on clearly labelled sample data.

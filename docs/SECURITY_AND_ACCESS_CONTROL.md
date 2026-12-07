# Security and access control

## Who can do what

| Who | Can | Can't |
|---|---|---|
| Anyone with the website address | load the sign-in page | read any data, create an account |
| A signed-in account **not** in `admins` | sign in | read any data (every dashboard function answers "access denied") |
| An admin (you) | read every dashboard page, export CSV | change or delete data from the website, edit the access log |
| A Roblox game server | send events through the ingest function, with the ingest key | read anything back, write any table directly |
| The ingest function | call `ingest_batch` and `ingest_rate_hit` with the service role | — |

## Where the secrets are

| Secret | Stored in | Never in |
|---|---|---|
| Supabase `service_role` key | Supabase (given to the Edge Function automatically) | the website, GitHub, Roblox |
| Ingest key | Supabase function secret `INGEST_KEY`; Roblox Secret `sas_ingest_key` | the website, GitHub, any script's source, chat |
| Database password | your password manager | anywhere else |
| Discord relay key, webhook | (unchanged) Roblox Secret `sas_relay_key`, Cloudflare Worker | — |

Public by design: the Supabase project URL and the **anon** key (in `scripts/config.js`) and the
function URL (in `AnalyticsCollector.URL`). They grant nothing on their own.

The website never sees the ingest key. The Roblox Secret is resolved on the game server with
`HttpService:GetSecret` and added to the request URL by Roblox (`AddPrefix`); the plain value is not
readable by scripts, and it never reaches a client because the collector is a server module.

## Database (Postgres, row level security)

- RLS is **on** for every table and there are **no policies**, and all table privileges are revoked
  from `anon` and `authenticated`. Direct table reads with the public key return nothing.
- The website reads only through `security definer` functions (`dash_*`, `whoami`, `dash_audit`).
  Each begins with `require_admin()`, which raises `42501 access denied` unless the signed-in user is
  in `public.admins`. Their `search_path` is pinned to `public`.
- `ingest_batch`, `ingest_rate_hit` and `purge_old_events` can only be run by `service_role`.
- Admins can't change data from the website: there's no write function apart from
  `log_admin_action` (append-only access log).
- Tested in `tests/sql.test.mjs`: a signed-in non-admin and an anonymous caller are refused by every
  function, and direct `select` on the tables is refused.

## Ingestion (Edge Function `ingest`)

- **Authentication**: `?key=` must equal `INGEST_KEY`, compared in constant time. Wrong or missing →
  401. (Roblox can only place a Secret in the URL, not a header. The URL travels over HTTPS; the
  function never logs it.)
- **Size limits**: 256 KB body (checked from `Content-Length` and again after reading), 500 events
  per batch, 2 KB per event, 96 KB for the config.
- **Validation**: a whitelist of event types and, per type, of fields with types, ranges and a
  character whitelist for text. Unknown fields are dropped; a bad event is rejected without
  affecting the rest of the batch.
- **Replay / duplicates**: every event id is a UUID; `on conflict do nothing` means a repeated
  event is stored once. Events older than 2 days or more than 5 minutes in the future are refused,
  so an old captured batch can't be replayed into recent charts.
- **Rate limit**: 30 batches per server id per minute (the game sends about 6), counted in the
  database so it holds across function instances.
- **JWT checks off** (`verify_jwt = false`) only for this function, because the game has no Supabase
  session; the key check above replaces it.

## Website

- Content-Security-Policy: scripts only from the site and `cdn.jsdelivr.net`; data only to
  `*.supabase.co`; no forms posting elsewhere; no `<base>` changes.
- Chart.js is pinned (4.4.4) with a Subresource Integrity hash. supabase-js is pinned (2.45.4) but
  loaded as an ES module, which browsers can't SRI-check on a dynamic import; to remove even that
  CDN trust, download the file into `scripts/vendor/` and import it from there.
- All text from the database is inserted as text (`textContent`), never as HTML, so a saber name or
  an error message can't inject script.
- CSV exports prefix cells that start with `= + - @` so they can't run as spreadsheet formulas.
- Sign-ups are disabled in Supabase; accounts are created by you in the Supabase dashboard.
- `noindex, nofollow`; no referrer sent.
- The access log records each admin sign-in (time, email).

## Player privacy

No usernames, display names or UserIds are sent or stored. Daily/weekly/monthly players and
retention are worked out from flags in each player's own save (`data.seen`) and sent as plain
booleans, so the database can count players but can't tell who they are.

## If something leaks

- **Ingest key**: rotate it (Supabase guide, "Rotating the ingest key"). Anyone holding the old one
  could only add events; they can't read anything. Delete junk with SQL by time range if needed.
- **service_role key**: Supabase → Project Settings → API → roll the key immediately. Redeploy the
  function (it picks up the new key automatically).
- **Your admin password**: change it in Supabase → Authentication → Users; sign-out other sessions.

## Discord report

The existing Discord report is untouched and stays on until the website has shown live data for a
while. Then set `Analytics.DISCORD_REPORT = false` in `Services/Analytics` (it stops only the hourly
post; the admin panel's test button and everything else keep working).

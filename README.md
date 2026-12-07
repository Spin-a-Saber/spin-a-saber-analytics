# Outer Rim Development — studio analytics

A private dashboard for Outer Rim Development's Roblox games, starting with Spin a Saber: players,
economy, relic openings, sabers, progression, an event log and server health. Each game's data is
kept apart and picked with the game switcher; add a game in `scripts/games.js`. Data comes straight from the game's servers into a Supabase database;
the website is static files on GitHub Pages and shows data only to admin accounts you create.

No player identity is collected: no usernames, display names or UserIds.

## Status

- Website: done. Runs in **sample mode** (clearly labelled made-up numbers) until Supabase is set up.
- Database + ingestion function: done and tested locally.
- Roblox collector: installed in the place, **off** until you set its URL and secret.
- Discord report: unchanged and still on. Switch it off only after the website shows live data
  (`Analytics.DISCORD_REPORT = false`).

## Set it up (about 30 minutes)

1. `docs/SUPABASE_SETUP_GUIDE.md`: create the project, run the SQL, make your admin account, deploy
   the function, make the ingest key.
2. `docs/GITHUB_PAGES_DEPLOYMENT_GUIDE.md`: put the website online.
3. `docs/ROBLOX_ANALYTICS_INTEGRATION.md`: switch the collector on in Studio.
4. Run the go-live checklist at the end of `docs/ANALYTICS_QA_REPORT.md`.

To look at it right now: `python -m http.server 8000` in this folder, then open
<http://localhost:8000>.

## Folder

```
index.html, styles/, scripts/, assets/   the website (static, no build)
supabase/migrations/001_init.sql          tables, security, dashboard functions
supabase/migrations/002_games.sql         a game on every row (run after 001)
tools/make_002.py                         regenerates 002 from 001
supabase/functions/ingest/                the endpoint the game posts to
roblox/AnalyticsCollector.lua             copy of the module installed in the place
tests/                                    npm install && npm test (database, validation, a real Studio batch)
docs/                                     guides and references (below)
```

| Doc | For |
|---|---|
| `ANALYTICS_INTEGRATION_AUDIT.md` | what the game had before, and the plan |
| `ANALYTICS_WEBSITE_DESIGN.md` | pages, look, states, accessibility |
| `ANALYTICS_DATABASE_SCHEMA.md` | tables and functions |
| `ANALYTICS_EVENT_REFERENCE.md` | every event and field |
| `ROBLOX_ANALYTICS_INTEGRATION.md` | the collector in the game |
| `SECURITY_AND_ACCESS_CONTROL.md` | who can see what, where secrets live |
| `SUPABASE_SETUP_GUIDE.md`, `GITHUB_PAGES_DEPLOYMENT_GUIDE.md` | step-by-step setup |
| `ANALYTICS_QA_REPORT.md` | what was tested, what wasn't, go-live checklist |

## Secrets

None are in this folder, and none should ever be added. The Supabase URL and anon key in
`scripts/config.js` are public by design. The service-role key stays in Supabase; the ingest key
lives only in Supabase's function secrets and the Roblox Secret `sas_ingest_key`.

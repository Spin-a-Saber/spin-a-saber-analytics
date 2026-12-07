# QA report — 7 December 2026

**Status: READY TO SET UP, NOT YET LIVE.** Everything that could be tested without your Supabase
account has been. The live connection (website ↔ Supabase ↔ Roblox) can only be checked after you
do the Supabase guide; the last section is that checklist.

## Passed

| Area | Check | Evidence |
|---|---|---|
| Database | Migration runs twice cleanly; 58-event batch ingested; repeat batch stored 0 times | `tests/sql.test.mjs` (PGlite, Postgres 16) |
| Database | Every dashboard function returns the expected totals (openings, discoveries, new players, Credits, sessions, expected-odds maths, servers, search, prefix filter, paging) | same |
| Security | Signed-in non-admin: "access denied" from dashboard functions and the access log | same |
| Security | `authenticated` and `anon` roles: direct table reads, making yourself admin, and calling ingestion all refused | same |
| Security | Rate limit refuses the batch over the limit; purge refuses under 30 days | same |
| Ingest | Every event type, field types, ranges, text whitelist, unknown fields dropped, size and time limits, duplicate ids in a batch, constant-time key compare | `tests/validate.test.mjs` |
| Roblox | Collector installed; off with an empty URL (no hooks, no queue) | Studio, 7 Dec |
| Roblox | In a Play test (collecting switched on, no secret, so nothing sent): config, join, 3 openings, salvage, level, achievement, skill, 4 currency-flow sources and a heartbeat were queued with correct values; the send loop failed safely without a secret and backed off | Studio Play test; queue exported |
| Roblox | That real batch passes the function's validator with 0 rejected; real config is 16 KB (limit 96 KB) | `tests/studio-batch.test.mjs` |
| Roblox | Hooks return the original results unchanged (salvage, skill unlock gave their normal results in the test) | Play test |
| Saves | Save-test protocol: snapshot → test → restore → 65 s → **0 differences** | Studio |
| Website | All 8 pages render in sample mode at 1440 px and 390 px, no console errors | headless Chrome screenshots |
| Website | Saber search + drawer + Escape; event type filter + paging + row expand; custom range; 7 d switch; unknown address → Overview; phone menu opens and closes on navigation | headless Chrome script |
| Website | Chart.js loads with its integrity hash | same |
| Website | Sample-mode banner on every page; sample data never used when Supabase is configured (`DEMO` is false unless `?demo`) | code + render |

## Fixed during QA

- Charts showed bucket numbers instead of times (a blank tick formatter overrode Chart.js's) — fixed.
- Horizontal bar charts were empty (value axis on the wrong side) — fixed.
- "1 in N" figures were off by 100× in three places — fixed.
- Bar lists didn't line up between rows — fixed.
- Desktop showed the phone Menu button — fixed.
- Retention could count a returning player twice on the same day — now only their first join counts.
- `frame-ancestors` in a meta tag is ignored by browsers — removed (GitHub Pages can't send headers;
  the page has no actions worth clickjacking).

## Not tested (and why)

| Gap | Why | Risk |
|---|---|---|
| Edge Function running on Supabase (Deno) | needs your project; no Deno here. Its logic (`validate.js`) is tested; `index.ts` is 60 lines of glue | low–medium: first deploy may need a fix |
| Real sign-in, RLS on Supabase itself | needs your project | low: same SQL as tested |
| HTTP from Roblox to Supabase (Secret in URL) | needs the function and secret | medium: check Output for `[AnalyticsCollector]` |
| Quest-claim and craft events | no quest was ready and crafting needs the workbench in the test | low: same hook pattern as achievements and skills, which worked |
| Purchases, codes, streak, play-reward events in Studio | not triggered in this test | low: one `track` call each, payloads covered by the validator tests |
| Many servers at once, shutdown flush timing | needs live servers | low |
| Phones and real browsers other than Chrome | headless Chrome only | low |

## Go-live checklist (after the Supabase guide)

1. `curl` with a wrong key → 401.
2. Studio: set `Collector.URL`, add the Local Secret, Play for 2 minutes.
3. Website → **Studio tests**: Servers shows 1 online; Sabers shows 94 sabers; Overview shows your
   join; open a cache and see it in **Event log** within ~15 s.
4. Sign in with a second, non-admin account → "No access".
5. Publish. Next day compare the website's numbers with the Discord report for the same hour.
6. After a few days of matching numbers: `Analytics.DISCORD_REPORT = false`.

## Outer Rim Development redesign — 7 December 2026 (evening)

| Check | Evidence |
|---|---|
| `002_games.sql` runs twice on top of 001; every earlier check still passes through the new functions | `tests/sql.test.mjs` |
| A second game's join and opening don't change Spin a Saber's totals, and show under their own game id; typed tables carry the game; bad game ids are refused by the database | same |
| The ingest validator defaults a missing game to `spin-a-saber` and refuses bad ids | `tests/validate.test.mjs` |
| All 8 pages render in the new design at 1440 px and 390 px, no console errors; game menu opens/closes (Escape), saber drawer, active nav state | headless Chrome with the real fonts |
| Chart colours re-checked for the new card colour: all six checks pass | dataviz palette validator |
| Studio: `Collector.GAME = "spin-a-saber"` added and sent with each batch (older function ignores it, so publishing first is safe) | Studio edit |

Not checked: the new pages against your live Supabase (run `002_games.sql` and redeploy the
function first, or the pages will show "Couldn't load this page"); a second real game.

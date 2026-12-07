# Roblox integration

How Spin a Saber's servers send data to the dashboard. Already installed in the place (7 Dec 2026);
**off** until you finish `SUPABASE_SETUP_GUIDE.md` steps 6–8.

## What changed in the place

| Script | Change |
|---|---|
| `ServerScriptService.Services.AnalyticsCollector` | **new** module: queue, batching, retries, heartbeats, hooks (source copy: `roblox/AnalyticsCollector.lua`) |
| `ServerScriptService.Services.Analytics` | requires the collector; forwards joins, openings, codes, play rewards, purchases and every Credit/Shard flow; new `Analytics.streak`; new `Analytics.DISCORD_REPORT` flag (true); `start()` also starts the collector |
| `ServerScriptService.Main` | one line in `claimStreak`: `Analytics.streak(player, n)` |
| `ServerScriptService.Services.DataService` | save template gains `seen = {}` (last UTC day/week/month + first day) |

Backups of the three changed scripts: `ServerStorage.AnalyticsBackups_7Dec.*__beforeCollector`.

## Games

`Collector.GAME = "spin-a-saber"` names the game on the dashboard. For another Outer Rim game:
copy `AnalyticsCollector` (and the forwarding calls it needs) into that game, set `Collector.GAME`
to a new id (e.g. `"nightshift"`), add the same id to `scripts/games.js` on the website, and give
that game the same `sas_ingest_key` Secret. Its pages appear under the game switcher.

## Switching it on

1. Supabase guide steps 6–8 (function deployed, `INGEST_KEY` set, Roblox Secret `sas_ingest_key` made
   with domain `*.supabase.co`).
2. In `AnalyticsCollector`, set `Collector.URL = "https://<project-ref>.supabase.co/functions/v1/ingest"`.
3. Ctrl+S, then publish when you're ready.

With the URL empty the collector does nothing at all (no queue, no hooks, no requests). With the URL
set but no secret, it warns once in the Output and sends nothing.

## How it works

```
game code ──▶ Analytics.* ──▶ Collector.track(type, fields) ──▶ queue (max 2,000)
                                     │                               │ every 10 s, ≤ 3 batches of ≤ 400
Collector hooks (levels, quests, …) ─┘                               ▼
                                                     POST …/functions/v1/ingest?key=<Secret>
                                                                     │
                       401/400/413: dropped (warned once)  ◀─────────┤
                       network / 429 / 503: kept, retried 10 s → 20 s → … → 5 min
```

- **Once a minute:** currency flows are summed per source (bench income is paid every second, so
  this keeps it to a handful of events), grouped errors are queued, and a heartbeat goes out with
  the server's player count and the Credits held by its players (total, mean, median).
- **On shutdown** (`BindToClose`): the minute's flows are added and the queue is sent for up to 20 s.
- **Overflow:** past 2,000 queued events new ones are counted as dropped (the heartbeat reports the
  count, the Servers page shows it).
- **Studio:** events are marked `env = "studio"` and shown only when the dashboard's **Studio tests**
  switch is on.

## Daily / weekly / monthly players and retention, without identity

On each join the collector compares the save's `seen` field with today (UTC):
`firstToday`, `firstThisWeek` (weeks start Monday), `firstThisMonth`, then updates it. New players
also get `seen.f` (their first day), and later joins send `daysSinceFirst`. The dashboard counts
joins with those flags. Saves from before this shipped have no `f`, so retention covers only players
who started after the collector went live.

`newPlayer` uses the same test as the Discord report: no openings yet and the "Joined" funnel step
not recorded.

## Hooks (inside `Collector.start()`)

| What | How |
|---|---|
| leave | `Players.PlayerRemoving` (session length from the join) |
| level | `ProgressService.leveled` event |
| achievement claimed | `ProgressService.notify` kind `achievementClaimed` |
| quest claimed | `QuestService.notify` kind `questClaimed` |
| skill rank | wraps `SkillService.unlock` |
| gear crafted | wraps `EquipmentService.craft` |
| salvage | wraps `CacheService.salvage`, `salvageMany`, `salvageSpare` |
| errors | `ScriptContext.Error`, grouped per message per minute, at most 20 kinds |

A wrapper calls the original with the same arguments and returns exactly what it returned; the
report runs in `pcall`, so a reporting bug can't break the game action.

## Testing in Studio

Studio has a test hook (`ServerStorage._Test`, Studio only). With Play running, in the server command
bar:

```lua
local T = game.ServerStorage._Test
T:Invoke("call", "AnalyticsCollector", "_studioStart", {})   -- collect without a real address
-- …play: open caches, salvage, level up…
local q = T:Invoke("call", "AnalyticsCollector", "_peek", {})  -- what would be sent
print(#q, game:GetService("HttpService"):JSONEncode(q[#q]))
```

`_studioStart` does nothing in a live server. With no `sas_ingest_key` secret nothing leaves Studio.

## Turning the Discord report off (later)

Only after the website has shown live numbers you trust for a few days: in `Services/Analytics` set
`Analytics.DISCORD_REPORT = false`. That stops the hourly post only. The relay, the admin panel's
test button and the Roblox Creator Hub analytics keep working. Your Discord webhook and relay key are
untouched either way.

## Rolling back

Copy the `*__beforeCollector` backups' sources back over the three scripts and delete
`AnalyticsCollector`. Saves keep the harmless `seen` field.

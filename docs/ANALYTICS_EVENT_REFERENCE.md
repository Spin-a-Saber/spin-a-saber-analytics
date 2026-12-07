# Analytics event reference

Every event the game sends to the dashboard. The game queues events and posts them in batches; the
Edge Function (`supabase/functions/ingest/validate.js`) checks every field. An event with a missing,
mistyped or unexpected value is **rejected on its own** (the rest of the batch is kept), and fields
not listed here are **dropped**.

**No player identity is sent.** No UserId, username or display name appears in any event.

## Batch shape

```json
{
  "v": 1,
  "game": "spin-a-saber",            // optional; Spin a Saber's first builds send none
  "server": "<game.JobId, or studio-<guid>>",
  "env": "live" | "studio",
  "placeVersion": 123,
  "events": [ { "id": "<uuid>", "type": "relic.open", "ts": 1765100000.123, "p": { ... } } ]
}
```

| Rule | Limit |
|---|---|
| Request body | 256 KB |
| Events per batch | 500 (the game sends ≤ 400) |
| One event's fields | 2 KB (config snapshot: 96 KB) |
| Event time | no older than 2 days, no more than 5 minutes in the future |
| Batches per server | 30 per minute (the game sends about 6) |
| Text ids and labels | 1–80 characters: letters, digits, space and `_ . : + ' ( ) - ! / & ,` |

`id` is a random UUID made by the game. The database ignores an id it already has, so a batch that
is retried after a timeout is never counted twice.

## Events

| Type | When | Fields |
|---|---|---|
| `session.join` | a player's save has loaded | `newPlayer`, `firstToday`, `firstThisWeek`, `firstThisMonth` (booleans, from the save's `seen` flags, UTC); `daysSinceFirst` (only for players first seen after the collector shipped); `players` (in server) |
| `session.leave` | a player leaves | `seconds` (session length), `players` |
| `relic.open` | every cache opening (not replays) | `cache`, `saber`, `rarity`, `mod` (modifier id or absent), `currency` (`credits`, `shards`, `intro`, …), `cost`, `isNew` (first time this player found it), `notable` (Mythic or rarer), `config` (config version for expected odds) |
| `currency.flow` | once a minute per source | `currency` (`credits`/`shards`), `dir` (`in`/`out`), `source` (e.g. "Bench income", "Relic caches"), `amount` (sum over the minute), `n` (how many payments) |
| `progress.level` | level up | `from`, `to` |
| `progress.skill` | a skill rank bought | `node` (skill id), `rank` |
| `progress.quest` | a quest reward claimed | `key` (e.g. `main`, `daily:d_open`, `line:guardian`), `kind` (`main`, `daily`, `weekly`, `line`, `secret`) |
| `progress.achievement` | an achievement claimed | `id` |
| `gear.craft` | a gear piece forged | `item` |
| `gear.salvage` | sabers salvaged | `rarity` (single salvage), `Bulk` (Archive multi-select) or `Spares up to <rarity>`; `count`; `credits` |
| `reward.code` | a promo code redeemed | `code` |
| `reward.streak` | a login-streak day claimed | `day` (1–7) |
| `reward.play` | a play-time reward reached | `rung` |
| `purchase` | a Developer Product granted | `product` (key), `robux` (price listed by Roblox), `kind` (`product`) |
| `server.heartbeat` | once a minute per server | `players`, `uptime` (s), `creditsOnline` / `creditsMedian` / `creditsMean` / `shardsOnline` (players in that server), `queueDropped`, `sendFailures` |
| `error` | server script errors, grouped per minute | `message` (≤ 300 chars), `script` (full name), `count` |
| `config.snapshot` | each server start | `version`, `sabers [id, name, rarity, income]`, `rarities [id, name, order, "#hex"]`, `caches [{id, name, outcomes [[saberId, chance %]]}]`, `mods [id, name, chance % per opening]` |

## Severity

Set by the database, not the game: `error` for errors; `notable` for purchases and Mythic-or-rarer
openings; `warning` for heartbeats that report failed sends; otherwise `info`.

## Where each event is sent from

| Event | Code |
|---|---|
| join, opening, code, play reward, purchase, all currency flows | `Services/Analytics` (already called by Main at those moments) → `AnalyticsCollector` |
| streak | `Main` `claimStreak` → `Analytics.streak` |
| leave, level, achievement, quest, skill, craft, salvage, errors | hooked inside `AnalyticsCollector.start()` |
| heartbeat, config | `AnalyticsCollector` itself |

## Adding an event

1. Add a rule to `TYPES` in `supabase/functions/ingest/validate.js` (and a test in `tests/validate.test.mjs`).
2. Call `Collector.track("your.type", { ... })` from server code.
3. If it needs its own chart, add a query to a `dash_*` function in a new migration, and a panel to the page.
4. Redeploy the function (`supabase functions deploy ingest --no-verify-jwt`).

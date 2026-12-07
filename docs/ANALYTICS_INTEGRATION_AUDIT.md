# Analytics integration audit

Spin a Saber, place 73098656759307 (universe 10775568597). Audited in Roblox Studio on 7 December 2026.

This document records how the game works today, what analytics it already produces, and how the new website plugs in. Every finding below was read from the scripts, not assumed.

## Decisions taken before the build

| Decision | Choice | Why |
| --- | --- | --- |
| Hosting | GitHub Pages (website) + Supabase (database, login, ingestion function) | As the brief asks. Supabase has authentication and row-level security built in. |
| Player-level data | **Not stored.** No usernames, no UserIds, no per-player profiles. | Liam's decision. It also means the website holds no personal data, so there are no Roblox "Right to Erasure" requests to handle. |
| Odds rebalance | Out of scope for now | Liam asked to leave it. |

Because player profiles are not stored, the brief's *Player Analytics* section (player directory, player profile tabs, per-player transaction history, search by username or UserId) is **not built**. Everything that can be measured without identifying players is built. Where a metric needs player identity, the website says how it is measured instead (see "Metrics measured without player identity").

## 1. Game architecture

Server code lives in `ServerScriptService`:

| Script | Role |
| --- | --- |
| `Main` (Script) | Entry point. Creates no services itself; wires remotes to services, runs the 1-second income tick, the daily play-time ladder, the login streak and promo-code redemption, offline earnings, and the rare-pull announcements. |
| `Services/DataService` | Player saves (DataStore `PlayerData_v1[_Studio][_s<slot>]`), session locks, save slots for "reset everyone". |
| `Services/Currency` | The only place Credits and Resonance Shards change. `add` and `spend` call the `Currency.onFlow(kind, direction, amount)` hook after every change. |
| `Services/CacheService` | Relic Cache openings: price check, server roll, saber + crystal modifier, pity, discovery Shards, salvage. Returns an `OpenResult`. |
| `Services/PlotService` | Benches: placing, removing, unlocking, income per second. |
| `Services/ProgressService` | Levels, XP, achievements (claimed manually). Events: `leveled(player, from, to)`, `notify(player, kind, text, extra)` with kind `achievementClaimed`. |
| `Services/SkillService` | Skill tree. `unlock(player, data, id, fromRank)` returns `{ ok, rank, price }`. |
| `Services/QuestService` | The Awakening, keeper questlines, daily contracts, weekly challenges, hidden quests. `notify` kinds include `questClaimed`. |
| `Services/EquipmentService` | Gear crafting (`craft`), equipping. |
| `Services/Monetization` | Developer Product receipts and game passes. Event: `granted(player, product, summary)`. |
| `Services/CodeService` | Promo codes (admin-created, one redemption per player). |
| `Services/AdminService` | Admin panel actions, audit log (DataStore `AdminLog_v1`). |
| `Services/Analytics` | Roblox AnalyticsService events + the hourly Discord report (below). |

Shared definitions in `ReplicatedStorage/Shared` are the source of truth for content: `Sabers` (94 sabers, name, rarity, income), `Rarities` (order, colours), `Caches` (8 caches, prices, rarity weights, `Caches.outcomes(cacheId)` = per-saber chances), `CrystalModifiers` (Cracked, Pure, Prismatic, Void-Touched).

## 2. Existing analytics

### 2.1 Roblox AnalyticsService (Creator Hub)

`Services/Analytics` already logs, through Roblox's own analytics:

- an onboarding funnel (joined → free cache → placed → Credits cache → second bench → level 5), once per player;
- economy events (Credits and Shards sources and sinks) for cache openings, discovery Shards, play rewards and Robux purchases;
- custom events `CacheOpened`, `PlayReward`, `CodeRedeemed`.

**Keep these.** They feed Roblox's retention, funnel and revenue dashboards, which the website cannot replace (Roblox owns that data).

### 2.2 Discord webhook (the only one in the game)

There is exactly one Discord integration. No other script calls `HttpService:RequestAsync`, `PostAsync` or any webhook.

| What | Detail |
| --- | --- |
| Producer | `Services/Analytics` |
| Transport | `HttpService:RequestAsync` POST to Liam's Cloudflare Worker relay (`sas-relay.csylord.workers.dev`), which forwards to the Discord webhook. The key is a Roblox Secret (`sas_relay_key`) added to the URL. |
| Trigger 1 | Hourly: each server adds its counts to a MemoryStore map every minute; one elected "leader" server posts the previous hour's report. Studio never posts automatically. |
| Trigger 2 | Admin panel → DISCORD ANALYTICS → "Send test report to Discord" (`AdminService` action `discordTest`). |
| Content | 4 messages: overview (players now, peak, joins/new, caches opened, play time per join, Robux, 24 h summary, codes redeemed, @everyone ping); pulls by rarity + caches opened; Credits earned vs spent with sources and sinks; Shards in/out + Robux. Charts via QuickChart. |

**Plan:** the website reproduces every one of these figures (see section 5). Once the website has been checked against live data, the hourly Discord report is switched off with one setting (`Analytics.DISCORD_REPORT = false`). The rare-pull chat announcements and the in-game notices are gameplay, not analytics, and stay.

### 2.3 Other things that look like analytics but are not

- Rare-pull announcements (`Main.announce`, MessagingService topic `SAS_Pulls_v1`): gameplay, shown to players. Untouched.
- Admin audit log (`AdminService`, DataStore): moderation history. Untouched.
- Hall of Records leaderboards (`SanctumService`): gameplay. Untouched.

## 3. Where each new event comes from

All events are produced on the server from the authoritative result, after the game has already applied the change. None comes from a client.

| Event | Source in the game | Hook |
| --- | --- | --- |
| `session.join` | `DataService.loaded` handler in `Main` | `Analytics.joined` (already called) |
| `session.leave` | `Players.PlayerRemoving` in `Main` | new call |
| `relic.open` | `OpenCache` remote handler in `Main`, after `CacheService.open` succeeds (not on replays) | `Analytics.opened` (already called; the result already holds cache, saber, rarity, modifier, currency, cost, isNew) |
| `currency.flow` | `Currency.onFlow` (every add/spend, labelled by the calling system) + bench income (`Analytics.income`) + offline earnings (`Analytics.offline`) | already wired; summed per minute before sending |
| `progress.level` | `ProgressService.leveled` | new listener |
| `progress.achievement` | `ProgressService.notify` kind `achievementClaimed` | new listener |
| `progress.skill` | `Skills` remote `unlock` in `Main`, when `ok` and not a replay | new call |
| `progress.quest` | `QuestService.notify` kind `questClaimed` | new listener |
| `gear.craft` | `EquipmentService.craft` success | new call |
| `gear.salvage` | `CacheService` salvage (single, bulk, spares) | new call in the shared salvage step |
| `reward.code`, `reward.streak`, `reward.play` | `Main` (promo codes, login streak, play ladder) | `Analytics.code` / `Analytics.reward` + new streak call |
| `purchase` | `Monetization.granted` (after the receipt is processed and saved) | `Analytics.purchase` (already called) |
| `server.heartbeat` | the collector itself, every 60 s | — |
| `config.snapshot` | the collector, once per server start | reads `Sabers`, `Caches.outcomes`, `Rarities`, `CrystalModifiers` |
| `error` | `ScriptContext.Error` on the server | new listener, rate-limited |

## 4. Metrics measured without player identity

| Metric | How it is measured |
| --- | --- |
| Daily / weekly / monthly active users | Each save keeps the last UTC day, week and month the player joined (`data.seen`). The first join of a new day/week/month sends `firstToday` / `firstThisWeek` / `firstThisMonth` on `session.join`. Counting those flags gives DAU / WAU / MAU without any identity leaving the game. |
| New players | `session.join` with `newPlayer = true` (a save that has never opened a cache and has no first-join record). |
| Day-1 / day-7 retention | `session.join` carries `daysSinceFirst` on the first join of each day. Retention D1 = joins with `daysSinceFirst = 1` on day N ÷ new players on day N−1. |
| Total registered players | New players counted since analytics started (labelled as such). |
| Session length | `session.leave` carries the session's seconds. |
| Credits in circulation | **Not measurable** without reading every save. The website shows *Credits held by players online* (summed from the heartbeat), labelled clearly. |
| Average / median balance | Of players online at each heartbeat (anonymous list of balances), labelled. |
| Unique owners of a saber | **Not measurable** without player identity. The saber page shows discoveries (first-time recoveries) instead: each `relic.open` carries `isNew`, so "discovered by N players" is the count of `isNew` openings of that saber. |

## 5. Discord report → website mapping

| Discord figure | Website location |
| --- | --- |
| Players now, peak this hour | Overview: "Players now" (latest heartbeats), peak chart |
| Joins (new), 24 h joins | Overview: joins + new players chart |
| Caches opened | Overview metric; Relic openings page |
| Play time per join | Overview: average session length |
| Robux, purchases | Overview metric; Economy page "Robux" |
| Pulls by rarity (hour and 24 h), Mythic+ list | Relic openings page; Overview "Recent rare discoveries" |
| Caches opened by cache | Relic openings page |
| Credits earned / spent / net, spent ÷ earned | Economy page |
| Where Credits came from / went | Economy page (sources and sinks) |
| Shards in / out, bought with Robux, sources/sinks | Economy page (Shards) |
| Codes redeemed | Event log filter `reward.code`; Overview "Recent important events" |

## 6. Proposed integration

```
Roblox servers (Services/AnalyticsCollector)
   │  HTTPS POST, batches of ≤ 200 events, every 10 s
   │  key in the URL (?key=), from the Roblox Secret "sas_ingest_key"
   ▼
Supabase Edge Function  ingest
   │  checks the key, size limits, event shapes, rate limit per server
   ▼
Postgres (Supabase)  ingest_batch()  → events, relic_openings, currency_flows, server_heartbeats, game_configs
   │  no direct table access for anyone; dashboard reads go through admin-only functions
   ▼
GitHub Pages website  (signs in with Supabase Auth; only accounts in the admins table see data)
```

The collector never blocks gameplay: tracking only adds to an in-memory queue (bounded at 2,000 events); sending happens on its own thread with retries and back-off; a failed or slow request changes nothing in the game.

## 7. Risks and limits found

- **Studio vs live.** Studio play tests use separate stores and must not pollute live analytics. The collector tags every batch with `env = studio | live` and the website filters to live by default.
- **Volume.** Bench income changes every second for every player. It is summed per minute per server before sending, so a full server sends about one currency event per source per minute, not 60 per player.
- **Roblox HTTP limit.** 500 requests per minute per server. The collector uses at most 7 (6 batches + 1 heartbeat).
- **Secrets.** Roblox Secrets can only be added to the URL, not to headers (checked during the Discord work). The ingest key therefore travels as `?key=` over HTTPS and is never logged by the function.

# Website design

A private, sign-in-only dashboard for one developer: read it in a minute, dig in when something
looks off. Plain HTML/CSS/JS modules (no build step), Chart.js 4, supabase-js 2.

## Look

Dark workshop feel matching the game's forge-and-relic world, without copying any franchise:

| Token | Value | Use |
|---|---|---|
| Background | `#121416` | page |
| Panel | `#1a1d21` (+ `#20242a`, `#272c33`) | cards, hover, tooltips |
| Bronze | `#a9824b` | panel corner brackets, bars |
| Gold | `#d9a441` | active states, brand |
| Text | `#dcd8cf` / dim `#a7a49c` / muted `#7f848b` | |
| Status | good `#0aac23`, warning `#fbb315`, error `#c8453b` | only for state, always with words |
| Chart series | `#d28e05`, `#338ced`, `#e24d8b`, `#9887ef`, `#00a888`, `#e76624` | fixed order, checked for colour-blind separation on the dark panel |
| Fonts | Chakra Petch (headings, numbers), Barlow (text) | |

Panels have bronze bracket corners, like the in-game plaques. The one signature element is the
**rarity spectrum** on the Overview: a single band split by rarity in the game's own rarity colours,
showing what players actually pulled.

Rarity colours always come from the game's config, so a new tier or colour change shows up without
touching the website.

## Pages

| Page | Answers |
|---|---|
| Overview | How many are playing, who came back, what's being pulled, is anything wrong |
| Economy | Where Credits and Shards come from and go; typical balance; Robux by product |
| Relic openings | Openings over time; observed vs expected per rarity; by cache, modifier, saber; rare pulls |
| Sabers | Every saber: odds, pulls, discoveries; click for per-cache chances |
| Progression | Levels, quests, skills, achievements, streak days, play rewards, gear |
| Event log | Every event, filtered and searched on the server, paged; click a row for its JSON |
| Servers | Servers online, uptime, failed sends, dropped events, last data received |
| Access log | Dashboard sign-ins |

Every page has: time range (24 h, 7 d, 30 d, custom up to 92 days), **Live / Studio tests**, Refresh,
"Updated …", auto-refresh every 60 s (not the event log, so it doesn't jump while you read).

## States

- **Loading**: skeleton blocks in the page's shape.
- **Empty**: says what's missing and what fills it ("Heartbeats arrive once a minute…").
- **Error**: the message and **Try again**.
- **No access**: the signed-in email and how to get added.
- **Sample mode**: when `config.js` is empty (or `?demo`), a banner on every page says the numbers
  are sample data. Sample data uses the real saber list and odds so pages look right, and it is
  never mixed with live data.

## Charts

One value axis per chart (never two scales), thin 2 px lines, rounded bar ends, recessive grid,
legend only with two or more series, hover tooltips. Horizontal bars for long labels; a log scale
where cache counts differ by orders of magnitude. Tables can be exported to CSV.

## Accessibility and devices

Keyboard: every control is a button or link; table headers sort with Enter/Space; rows open with
Enter; drawer and dialogs close with Escape. Visible focus rings. Colour is never the only signal
(every chip has its label). Text and numbers meet contrast on the dark panels. `prefers-reduced-motion`
turns animations off. Under 860 px the sidebar becomes a **Menu** button and grids stack; checked at
390 px wide.

## Files

```
index.html            CSP, fonts, Chart.js (pinned + integrity), app
styles/main.css       all styling
scripts/config.js     the two public Supabase values (empty = sample mode)
scripts/api.js        sign-in client, dashboard calls, access log
scripts/app.js        sign-in gate, admin check, sidebar, controls, router
scripts/ui.js         DOM helpers (text only, never innerHTML), formatting, tables, CSV
scripts/charts.js     Chart.js setup
scripts/pages/*.js    one file per page
scripts/sample*.js    sample mode
```

# Website design

A private, sign-in-only dashboard for one developer: read it in a minute, dig in when something
looks off. Plain HTML/CSS/JS modules (no build step), Chart.js 4, supabase-js 2.

## Look

Branded for **Outer Rim Development** (7 Dec 2026), from the studio logo and the reference
dashboards Liam supplied: near-black like the logo, soft graphite cards with large rounded corners,
pill controls, heavy grotesk headings, mono numbers, hatched "empty" tracks.

| Token | Value | Use |
|---|---|---|
| Background | `#0a0a0a` | page (the logo's black) |
| Card | `#1a1a1a` → `#151515` (top to bottom), raised `#202020` / `#2a2a2a` | cards, menus, hover |
| Lines | white at 6% / 12% | card borders, table rules |
| Text | `#f3f3f1` / dim `#a5a5a2` / muted `#6f6f6c` | |
| Accent | `#ffcc1f` | sample-data tag, focus rings, sort arrows only |
| Status | good `#3ccf6d`, down `#ef4a3a`, warning `#fbb315` | change badges (always with ↑/↓ and a sign) |
| Chart series | `#d28e05`, `#338ced`, `#e8552a`, `#00a888`, `#9887ef`, `#e24d8b` | fixed order, checked for colour-blind separation on the card colour |
| Hatching | 135° white lines at 7% | empty part of blocks, bars, gauges; area under the first line |
| Radii | cards 22 px, inner 14 px, controls fully round | |
| Fonts | Archivo (everything, 800 for titles, like the logo's heavy letters), Geist Mono (numbers) | |

The logo sits at the top of the sidebar (`assets/ord-logo.png`, white on transparent, cut from the
supplied image); the planet mark alone is the favicon.

**Several games.** Under the logo is the game switcher: the current game's tile and name, a menu
of every game in `scripts/games.js`, and a "Next game" placeholder row. The sidebar lists that
game's pages, then the studio's own pages (Access log). The chosen game is remembered per browser.

**Overview** compares every count with the period of the same length just before (↑ +12% / ↓ −4%
badges), shows players online as a gauge against the range's peak, and next-day / week-later
returns as tall blocks on hatched tracks. Each card with a detail page has a round ↗ button to it.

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
scripts/games.js      the studio's games and which pages each has
scripts/api.js        sign-in client, dashboard calls, access log
scripts/app.js        sign-in gate, admin check, sidebar, controls, router
scripts/ui.js         DOM helpers (text only, never innerHTML), formatting, tables, CSV
scripts/charts.js     Chart.js setup
scripts/pages/*.js    one file per page
scripts/sample*.js    sample mode
```

import { labelsFor, lineChart } from "../charts.js";
import { ago, blocks, cash, chip, duration, empty, gauge, h, linkPanel, metric, oneIn, pct, short, titleCase, whole } from "../ui.js";

// the rarity spectrum: one band per tier, width = share of openings (thin tiers keep a sliver)
export function spectrum(rows, L) {
  const list = [...rows].filter((r) => r.n > 0).sort((a, b) => L.rarityOrder(a.rarity) - L.rarityOrder(b.rarity));
  const total = list.reduce((a, r) => a + r.n, 0);
  if (!total) return empty("No openings in this range", "Relic openings will show here once the game sends them.");
  return h("div", {},
    h("div", { class: "spectrum", role: "img", "aria-label": "Share of openings by rarity" },
      list.map((r) => h("div", { title: `${r.rarity}: ${whole(r.n)} (${pct(r.n, total)})`, style: { flexGrow: String(r.n), background: L.rarityColor(r.rarity) } }))),
    h("div", { class: "spectrum-legend" }, list.map((r) =>
      h("div", {}, h("span", { class: "sw", style: { background: L.rarityColor(r.rarity) } }), h("strong", {}, r.rarity), " ", whole(r.n), h("span", { class: "dim" }, `, ${oneIn((r.n / total) * 100)}`)))));
}

export function rareFeed(rows, L, withNew = false) {
  if (!rows.length) return empty("No Mythic or rarer pulls yet", "They appear here the moment someone opens one.");
  return h("ul", { class: "feed" }, rows.map((r) => h("li", {},
    h("span", {}, chip(L.saberName(r.saber), L.rarityColor(r.rarity)), " ", h("span", { class: "dim" }, `${r.rarity} from ${L.cacheName(r.cache)}`),
      r.mod ? h("span", { class: "dim" }, `, ${L.modName(r.mod)}`) : null, withNew && r.new ? h("span", { class: "dim" }, ", first ever for them") : null),
    h("time", { datetime: r.ts, title: new Date(r.ts).toLocaleString() }, ago(r.ts)))));
}

export default {
  title: "Overview",
  description: "How the game is doing right now, compared with the period before.",
  async render({ from, to, env, game, load, lookup: L }) {
    // the same length of time just before, for the change badges
    const span = to - from;
    const [d, prev] = await Promise.all([
      load("dash_overview", { from, to, env }),
      load("dash_overview", { from: new Date(from - span), to: from, env }).catch(() => null),
    ]);
    const t = d.totals, p = prev?.totals ?? {};
    const vs = (k) => ({ now: t[k], before: p[k] });
    const labels = labelsFor(d.series, d.step);
    const relics = game.pages.includes("openings");
    const peak = Math.max(t.players_now, ...d.series.map((x) => x.peak || 0));
    // D1 / D7 over the whole range: returning new players / new players they could come from
    const sum = (k) => d.retention.reduce((a, r) => a + (r[k] || 0), 0);
    const d1 = sum("new_prev_day") ? sum("back_d1") / sum("new_prev_day") : null;
    const d7 = sum("new_week_ago") ? sum("back_d7") / sum("new_week_ago") : null;
    const notable = (e) => (e.severity === "error" ? "var(--red)" : e.severity === "warning" ? "var(--warning)" : "var(--s1)");
    return h("div", {},
      h("div", { class: "metrics" },
        metric("Daily players", whole(t.dau), `${whole(t.wau)} this week, ${whole(t.mau)} this month`),
        metric("New players", whole(t.new_players), `${whole(t.registered)} ever`, vs("new_players")),
        metric("Joins", whole(t.joins), `${whole(t.sessions)} sessions ended`, vs("joins")),
        metric("Average session", duration(t.avg_session_s), "from join to leave", vs("avg_session_s")),
        relics ? metric("Openings", short(t.openings), `${whole(t.discoveries)} first discoveries`, vs("openings")) : null,
        metric("Credits earned", cash(t.credits_in), `${cash(t.credits_out)} spent`, vs("credits_in"))),
      h("div", { class: "grid wide-left" },
        linkPanel("Players", "Joins and the busiest moment per " + d.step, "#/servers",
          lineChart(labels, [{ label: "Peak online", data: d.series.map((x) => x.peak) }, { label: "Joins", data: d.series.map((x) => x.joins) }], { format: whole })),
        linkPanel("Online now", `${whole(t.servers_now)} servers running`, "#/servers",
          gauge(t.players_now, peak, whole(t.players_now), `of ${whole(peak)} at the peak`),
          h("p", { class: "panel-note" }, `Players online hold ${cash(t.credits_online)} between them.`))),
      h("div", { class: "grid wide-left" },
        linkPanel("Credits", "Earned vs spent per " + d.step, "#/economy",
          lineChart(labels, [{ label: "Earned", data: d.series.map((x) => x.credits_in) }, { label: "Spent", data: d.series.map((x) => x.credits_out) }], { format: cash })),
        linkPanel("Coming back", "New players who returned the next day and a week later", null,
          d1 === null && d7 === null ? empty("Not enough days yet", "Needs new players from at least one earlier day.")
            : blocks([
              { name: "Next day", value: d1 ?? 0, label: d1 === null ? "–" : Math.round(d1 * 100) + "%", color: "var(--text)" },
              { name: "A week later", value: d7 ?? 0, label: d7 === null ? "–" : Math.round(d7 * 100) + "%", color: "var(--s1)" },
            ]))),
      relics ? linkPanel("What players pulled", "Every opening in the range, by rarity. Hover a band for its count.", "#/openings", spectrum(d.rarity, L)) : null,
      h("div", { class: relics ? "grid two" : "" },
        relics ? linkPanel("Latest rare pulls", "Mythic and rarer", "#/openings", rareFeed(d.recent_rare, L)) : null,
        linkPanel("Needs a look", "Purchases, errors and other notable events", "#/events",
          d.recent_events.length ? h("ul", { class: "feed" }, d.recent_events.map((e) => h("li", {},
            h("span", {}, chip(titleCase(e.type.replace(".", " ")), notable(e)), " ",
              h("span", { class: "dim" }, e.type === "error" ? e.payload.message : e.type === "purchase" ? `${e.payload.product}, ${e.payload.robux} Robux` : e.type === "relic.open" ? `${L.saberName(e.payload.saber)} (${e.payload.rarity})` : "")),
            h("time", { datetime: e.ts }, ago(e.ts)))))
            : empty("All quiet", "No errors or purchases in this range."))));
  },
};

import { barChart, labelsFor, lineChart } from "../charts.js";
import { ago, cash, chip, duration, empty, h, metric, oneIn, panel, pct, short, titleCase, whole } from "../ui.js";

// the rarity spectrum: one band per tier, width = share of openings (thin tiers keep a sliver)
export function spectrum(rows, L) {
  const list = [...rows].filter((r) => r.n > 0).sort((a, b) => L.rarityOrder(a.rarity) - L.rarityOrder(b.rarity));
  const total = list.reduce((a, r) => a + r.n, 0);
  if (!total) return empty("No openings in this range", "Relic openings will show here once the game sends them.");
  return h("div", {},
    h("div", { class: "spectrum", role: "img", "aria-label": "Share of openings by rarity" },
      list.map((r) => h("div", { title: `${r.rarity}: ${whole(r.n)} (${pct(r.n, total)})`, style: { flexGrow: String(r.n), background: L.rarityColor(r.rarity) } }))),
    h("div", { class: "spectrum-legend" }, list.map((r) =>
      h("div", {}, h("span", { class: "sw", style: { background: L.rarityColor(r.rarity) } }), h("strong", {}, r.rarity), " ", whole(r.n), h("span", { class: "dim" }, ` · ${oneIn((r.n / total) * 100)}`)))));
}

export function rareFeed(rows, L, withNew = false) {
  if (!rows.length) return empty("No Mythic or rarer pulls yet", "They appear here the moment someone opens one.");
  return h("ul", { class: "feed" }, rows.map((r) => h("li", {},
    h("span", {}, chip(L.saberName(r.saber), L.rarityColor(r.rarity)), " ", h("span", { class: "dim" }, `${r.rarity} from ${L.cacheName(r.cache)}`),
      r.mod ? h("span", { class: "dim" }, ` · ${L.modName(r.mod)}`) : null, withNew && r.new ? h("span", { class: "dim" }, " · first ever for them") : null),
    h("time", { datetime: r.ts, title: new Date(r.ts).toLocaleString() }, ago(r.ts)))));
}

export default {
  title: "Overview",
  description: "How the game is doing right now and across the chosen range.",
  async render({ from, to, env, load, lookup: L }) {
    const d = await load("dash_overview", { from, to, env });
    const t = d.totals;
    const labels = labelsFor(d.series, d.step);
    const retention = d.retention.filter((r) => r.new_prev_day > 0 || r.new_week_ago > 0);
    return h("div", {},
      h("div", { class: "metrics" },
        metric("Playing now", whole(t.players_now), `${whole(t.servers_now)} servers`),
        metric("Daily players", whole(t.dau), `${whole(t.wau)} this week · ${whole(t.mau)} this month`),
        metric("New players", whole(t.new_players), `${whole(t.registered)} ever`),
        metric("Relic openings", short(t.openings), `${whole(t.discoveries)} first discoveries`),
        metric("Credits earned", cash(t.credits_in), `${cash(t.credits_out)} spent`),
        metric("Average session", duration(t.avg_session_s), `${whole(t.sessions)} sessions ended`),
        metric("Credits held online", cash(t.credits_online), "players in game right now")),
      h("div", { class: "grid two" },
        panel("Players", "Joins and the busiest moment per " + d.step, lineChart(labels, [{ label: "Joins", data: d.series.map((p) => p.joins) }, { label: "Peak online", data: d.series.map((p) => p.peak) }], { format: whole })),
        panel("Credits", "Earned vs spent per " + d.step, lineChart(labels, [{ label: "Earned", data: d.series.map((p) => p.credits_in) }, { label: "Spent", data: d.series.map((p) => p.credits_out) }], { format: cash }))),
      panel("What players pulled", "Every opening in the range, by rarity. Hover a band for its count.", spectrum(d.rarity, L)),
      h("div", { class: "grid two" },
        panel("Latest rare pulls", "Mythic and rarer", rareFeed(d.recent_rare, L)),
        panel("Coming back", "Share of new players who returned the next day (D1) and a week later (D7)",
          retention.length ? barChart(retention.map((r) => new Date(r.day).toLocaleDateString("en-GB", { day: "numeric", month: "short" })),
            [{ label: "Day 1", data: retention.map((r) => (r.new_prev_day ? (r.back_d1 / r.new_prev_day) * 100 : 0)) }, { label: "Day 7", data: retention.map((r) => (r.new_week_ago ? (r.back_d7 / r.new_week_ago) * 100 : 0)) }],
            { format: (v) => Math.round(v) + "%" })
            : empty("Not enough days yet", "Retention needs new players from at least one earlier day."))),
      panel("Needs a look", "Purchases, errors and other notable events",
        d.recent_events.length ? h("ul", { class: "feed" }, d.recent_events.map((e) => h("li", {},
          h("span", {}, chip(titleCase(e.type.replace(".", " ")), e.severity === "error" ? "var(--red)" : e.severity === "warning" ? "var(--warning)" : "var(--gold)"), " ",
            h("span", { class: "dim" }, e.type === "error" ? e.payload.message : e.type === "purchase" ? `${e.payload.product} · ${e.payload.robux} Robux` : e.type === "relic.open" ? `${L.saberName(e.payload.saber)} (${e.payload.rarity})` : "")),
          h("time", { datetime: e.ts }, ago(e.ts)))))
          : empty("All quiet", "No errors or purchases in this range.")));
  },
};

import { barChart, labelsFor, lineChart } from "../charts.js";
import { dataTable, empty, h, metric, oneIn, panel, pct, short, whole } from "../ui.js";
import { rareFeed } from "./overview.js";

export default {
  title: "Relic openings",
  description: "What came out of every cache, and whether it matches the odds the game promises.",
  async render({ from, to, env, load, lookup: L }) {
    const d = await load("dash_openings", { from, to, env });
    const labels = labelsFor(d.series, d.step);
    const rows = [...d.by_rarity].sort((a, b) => L.rarityOrder(a.rarity) - L.rarityOrder(b.rarity))
      .map((r) => ({ ...r, ratio: r.expected > 0 ? r.observed / r.expected : null }));
    return h("div", {},
      h("div", { class: "metrics" },
        metric("Openings", whole(d.total)),
        metric("First discoveries", whole(d.discoveries), pct(d.discoveries, d.total) + " of openings"),
        metric("With a modifier", whole(d.with_modifier), pct(d.with_modifier, d.total))),
      panel("Openings over time", "All openings and Mythic-or-rarer per " + d.step,
        lineChart(labels, [{ label: "All", data: d.series.map((p) => p.n) }, { label: "Mythic+", data: d.series.map((p) => p.notable) }], { format: whole })),
      panel("Observed vs expected", "Expected = the cache's own odds at the time of each opening, added up. Rare tiers need thousands of openings before a gap means anything.",
        rows.length ? dataTable([
          { key: "rarity", label: "Rarity", format: (r) => h("span", {}, h("span", { class: "sw", style: { background: L.rarityColor(r.rarity) } }), r.rarity), sort: (r) => L.rarityOrder(r.rarity) },
          { key: "observed", label: "Pulled", align: "r", format: (r) => whole(r.observed) },
          { key: "expected", label: "Expected", align: "r", format: (r) => (r.expected < 10 ? r.expected.toFixed(2) : whole(r.expected)) },
          { key: "share", label: "Observed rate", align: "r", format: (r) => oneIn((r.observed / d.total) * 100), sort: (r) => r.observed },
          { key: "ratio", label: "Observed ÷ expected", align: "r", format: (r) => (r.ratio === null ? "–" : r.expected < 5 ? h("span", { class: "dim", title: "Too few expected to judge" }, r.ratio.toFixed(2) + "×") : r.ratio.toFixed(2) + "×") },
        ], rows, { pageSize: 20, exportName: "observed-vs-expected.csv" }) : empty("No openings in this range", "")),
      h("div", { class: "grid two" },
        panel("By cache", null, d.by_cache.length ? barChart(d.by_cache.map((c) => L.cacheName(c.cache)), [{ label: "Openings", data: d.by_cache.map((c) => c.n) }], { horizontal: true, log: true, format: short }) : empty("No openings", "")),
        panel("Most pulled sabers", null, d.top_sabers.length ? barChart(d.top_sabers.map((s) => L.saberName(s.saber)), [{ label: "Pulled", colors: d.top_sabers.map((s) => L.rarityColor(s.rarity)), data: d.top_sabers.map((s) => s.n) }], { horizontal: true, format: short, tall: true }) : empty("No openings", ""))),
      h("div", { class: "grid two" },
        panel("Modifiers", null, d.by_modifier.length ? barChart(d.by_modifier.map((m) => L.modName(m.modifier)), [{ label: "Rolled", data: d.by_modifier.map((m) => m.n) }], { format: whole }) : empty("No modifiers rolled", "")),
        panel("Rare pulls", "Mythic and rarer, newest first", rareFeed(d.rare_feed.slice(0, 10), L, true))));
  },
};

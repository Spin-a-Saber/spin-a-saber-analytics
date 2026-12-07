import { chip, dataTable, drawer, empty, h, oneIn, panel, short, when, whole } from "../ui.js";

export default {
  title: "Sabers",
  description: "Every saber in the game: how often it drops, how often it's been pulled, and where from.",
  async render({ from, to, env, load, lookup: L }) {
    const d = await load("dash_sabers", { from, to, env });
    if (!d.sabers.length) return empty("No game config yet", "The game sends its saber list when a server starts. Start a server, then refresh.");
    const best = (s) => Math.max(0, ...s.chances.map((c) => c.chance));
    const open = (s) => drawer(s.name,
      h("p", {}, chip(s.rarity, L.rarityColor(s.rarity)), h("span", { class: "dim" }, ` · earns $${short(s.income)}/s on a bench`)),
      h("dl", { class: "kv" },
        h("dt", {}, "Pulled in range"), h("dd", {}, whole(s.n)),
        h("dt", {}, "First discoveries in range"), h("dd", {}, whole(s.discovered)),
        h("dt", {}, "First discoveries ever"), h("dd", {}, whole(s.discovered_all)),
        h("dt", {}, "First pulled"), h("dd", {}, s.first_seen ? when(s.first_seen) : "–"),
        h("dt", {}, "Last pulled"), h("dd", {}, s.last_seen ? when(s.last_seen) : "–"),
        h("dt", {}, "Modifiers seen"), h("dd", {}, s.modifiers.length ? s.modifiers.map(L.modName).join(", ") : "none")),
      h("h3", {}, "Drops from"),
      s.chances.length ? h("ul", { class: "feed" }, [...s.chances].sort((a, b) => b.chance - a.chance).map((c) => h("li", {}, h("span", {}, L.cacheName(c.cache)), h("span", { class: "num" }, `${c.chance}% · ${oneIn(c.chance)}`))))
        : h("p", { class: "dim" }, "Not in any cache (event or reward only)."));
    return panel(`${d.sabers.length} sabers`, `From game config ${d.config_version}. Click a row for details.`,
      dataTable([
        { key: "name", label: "Saber", format: (s) => chip(s.name, L.rarityColor(s.rarity)) },
        { key: "rarity", label: "Rarity", sort: (s) => L.rarityOrder(s.rarity) },
        { key: "income", label: "Income/s", align: "r", format: (s) => "$" + short(s.income) },
        { key: "best", label: "Best odds", align: "r", sort: best, format: (s) => (best(s) ? oneIn(best(s)) : "–"), csv: best },
        { key: "n", label: "Pulled", align: "r", format: (s) => whole(s.n) },
        { key: "discovered", label: "Discovered", align: "r", format: (s) => whole(s.discovered) },
        { key: "last_seen", label: "Last pulled", format: (s) => (s.last_seen ? when(s.last_seen) : "–") },
      ], d.sabers, { sortKey: "rarity", dir: 1, pageSize: 30, onRow: open, search: (s) => `${s.name} ${s.rarity} ${s.id}`, placeholder: "Search sabers", exportName: "sabers.csv" }));
  },
};

import { barChart, labelsFor, lineChart } from "../charts.js";
import { barList, cash, empty, h, metric, panel, pct, short, whole } from "../ui.js";

export default {
  title: "Economy",
  description: "Where Credits and Shards come from and where they go.",
  async render({ from, to, env, load }) {
    const d = await load("dash_economy", { from, to, env });
    const t = d.totals;
    const labels = labelsFor(d.series, d.step);
    const part = (currency, dir) => d.sources.filter((s) => s.currency === currency && s.dir === dir).sort((a, b) => b.amount - a.amount);
    const list = (currency, dir) => {
      const rows = part(currency, dir);
      const sum = rows.reduce((a, r) => a + r.amount, 0);
      return barList(rows, { value: (r) => r.amount, label: (r) => `${r.source} (${pct(r.amount, sum)})`, format: currency === "credits" ? cash : short, out: dir === "out" });
    };
    const net = t.credits_in - t.credits_out;
    return h("div", {},
      h("div", { class: "metrics" },
        metric("Credits earned", cash(t.credits_in)),
        metric("Credits spent", cash(t.credits_out), `${pct(t.credits_out, t.credits_in)} of what was earned`),
        metric("Net Credits", (net < 0 ? "-" : "") + cash(Math.abs(net)), net > 0 ? "more is staying in the economy" : "more is leaving than coming in"),
        metric("Shards in / out", `${short(t.shards_in)} / ${short(t.shards_out)}`),
        metric("Held by players online", cash(t.credits_online), `${whole(t.players_online)} players · average ${cash(t.mean_online)}`),
        metric("Robux spent", whole(t.robux), `${whole(t.purchases)} purchases`)),
      h("div", { class: "grid two" },
        panel("Credits over time", "Earned vs spent per " + d.step, lineChart(labels, [{ label: "Earned", data: d.series.map((p) => p.credits_in) }, { label: "Spent", data: d.series.map((p) => p.credits_out) }], { format: cash })),
        panel("Typical balance online", "Median Credits held by players in game, per " + d.step,
          d.series.some((p) => p.median_online) ? lineChart(labels, [{ label: "Median balance", data: d.series.map((p) => p.median_online) }], { format: cash }) : empty("No heartbeats yet", "Servers report balances once a minute."))),
      h("div", { class: "grid two" },
        panel("Credits come from", null, list("credits", "in")),
        panel("Credits go to", null, list("credits", "out"))),
      h("div", { class: "grid two" },
        panel("Shards come from", null, list("shards", "in")),
        panel("Shards go to", null, list("shards", "out"))),
      panel("Purchases", "Robux by product. Values are what Roblox reports at purchase, before Roblox's share.",
        d.products.sort((a, b) => b.robux - a.robux).length ? barChart(d.products.map((p) => p.product), [{ label: "Robux", data: d.products.map((p) => p.robux) }], { horizontal: true, format: whole })
          : empty("No purchases in this range", "")));
  },
};

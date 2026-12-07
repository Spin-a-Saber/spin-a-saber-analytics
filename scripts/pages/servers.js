import { labelsFor, lineChart } from "../charts.js";
import { ago, dataTable, duration, empty, h, metric, panel, whole } from "../ui.js";

export default {
  title: "Servers",
  description: "Game servers sending data, their players, and whether anything is getting lost on the way.",
  async render({ from, to, env, load }) {
    const d = await load("dash_servers", { from, to, env });
    const stale = !d.last_received || Date.now() - new Date(d.last_received) > 5 * 60000;
    return h("div", {},
      h("div", { class: "metrics" },
        metric("Servers online", whole(d.active.length), "sent a heartbeat in the last 3 minutes"),
        metric("Last data received", d.last_received ? ago(d.last_received) : "never", stale ? "nothing in 5 minutes: check the game's analytics settings" : "on time"),
        metric("Errors in range", whole(d.errors)),
        metric("Failed sends", whole(d.failures), "batches the game had to retry"),
        metric("Dropped events", whole(d.dropped), d.dropped ? "the game's queue overflowed" : "none lost")),
      panel("Servers over time", "Servers reporting and average players per server, per " + d.step,
        d.series.length ? lineChart(labelsFor(d.series, d.step), [{ label: "Servers", data: d.series.map((p) => p.servers) }, { label: "Avg players", data: d.series.map((p) => p.avg_players) }], { format: whole }) : empty("No heartbeats in this range", "")),
      panel("Online now", null, d.active.length ? dataTable([
        { key: "server", label: "Server" },
        { key: "players", label: "Players", align: "r" },
        { key: "uptime", label: "Up for", align: "r", format: (s) => duration(s.uptime) },
        { key: "ts", label: "Last heartbeat", format: (s) => ago(s.ts) },
      ], d.active, { sortKey: "players" }) : empty("No servers online", "Heartbeats arrive once a minute from each running server.")),
      panel("All servers in range", null, dataTable([
        { key: "server", label: "Server" },
        { key: "max_players", label: "Most players", align: "r" },
        { key: "avg_players", label: "Average", align: "r", format: (s) => (s.avg_players ?? 0).toFixed(1) },
        { key: "uptime", label: "Longest uptime", align: "r", format: (s) => duration(s.uptime) },
        { key: "failures", label: "Failed sends", align: "r" },
        { key: "dropped", label: "Dropped", align: "r" },
        { key: "last", label: "Last seen", format: (s) => ago(s.last) },
      ], d.history, { sortKey: "last", exportName: "servers.csv" })));
  },
};

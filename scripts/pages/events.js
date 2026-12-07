import { chip, debounce, downloadCsv, empty, h, panel, when } from "../ui.js";

const TYPES = ["", "session", "relic.open", "currency.flow", "progress", "gear", "reward", "purchase", "server.heartbeat", "error", "config.snapshot"];
const SEV = ["", "info", "notable", "warning", "error"];
const sevColor = { error: "var(--red)", warning: "var(--warning)", notable: "var(--gold)", info: "var(--muted)" };
const filters = { type: "", severity: "", search: "", page: 0 };
const SIZE = 50;

export default {
  title: "Event log",
  description: "Every event the game sent, newest first. Search looks inside the event details.",
  autoRefresh: false,
  async render({ from, to, env, load }) {
    const body = h("div");
    const go = async () => {
      body.style.opacity = "0.55";
      try {
        const d = await load("dash_events", { from, to, env, type: filters.type || null, severity: filters.severity || null, search: filters.search || null, limit: SIZE, offset: filters.page * SIZE });
        const pages = Math.max(1, Math.ceil(d.total / SIZE));
        const rows = d.rows.map((e) => {
          const tr = h("tr", { class: "clickable", tabindex: "0" },
            h("td", {}, when(e.ts)), h("td", {}, chip(e.type, sevColor[e.severity])), h("td", {}, e.severity), h("td", { class: "dim" }, e.server),
            h("td", { class: "dim", style: { maxWidth: "420px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, JSON.stringify(e.payload)));
          const toggle = () => {
            const next = tr.nextElementSibling;
            if (next?.classList.contains("detail")) next.remove();
            else tr.after(h("tr", { class: "detail" }, h("td", { colspan: 5 }, h("pre", { class: "json" }, JSON.stringify(e, null, 2)))));
          };
          tr.addEventListener("click", toggle);
          tr.addEventListener("keydown", (k) => { if (k.key === "Enter") toggle(); });
          return tr;
        });
        body.replaceChildren(
          d.rows.length ? h("div", { class: "table-wrap" }, h("table", {}, h("thead", {}, h("tr", {}, ["Time", "Type", "Severity", "Server", "Details"].map((x) => h("th", { scope: "col" }, x)))), h("tbody", {}, rows)))
            : empty("No events match", "Change the filters or the time range."),
          h("div", { class: "pager" },
            h("span", {}, d.total ? `${filters.page * SIZE + 1}–${Math.min(d.total, (filters.page + 1) * SIZE)} of ${d.total.toLocaleString("en-GB")}` : ""),
            h("button", { class: "btn", disabled: filters.page === 0, onclick: () => { filters.page--; go(); } }, "Previous"),
            h("button", { class: "btn", disabled: filters.page >= pages - 1, onclick: () => { filters.page++; go(); } }, "Next"),
            h("button", { class: "btn", disabled: !d.rows.length, onclick: () => downloadCsv("events.csv", [{ key: "ts", label: "Time" }, { key: "type", label: "Type" }, { key: "severity", label: "Severity" }, { key: "server", label: "Server" }, { key: "payload", label: "Details" }], d.rows) }, "Export this page")));
      } catch (err) {
        body.replaceChildren(empty("Couldn't load events", err.message));
      }
      body.style.opacity = "";
    };
    const select = (list, key, label) => h("select", { class: "field", "aria-label": label, onchange: (e) => { filters[key] = e.target.value; filters.page = 0; go(); } },
      list.map((v) => h("option", { value: v, selected: filters[key] === v }, v || "All " + label.toLowerCase())));
    await go();
    return panel("Events", null,
      h("div", { class: "table-tools" },
        h("input", { class: "field", type: "search", value: filters.search, placeholder: "Search details (e.g. a saber or error text)", "aria-label": "Search events", maxlength: 80,
          oninput: debounce((e) => { filters.search = e.target.value.trim(); filters.page = 0; go(); }, 350) }),
        select(TYPES, "type", "Types"), select(SEV, "severity", "Severities")),
      body);
  },
};

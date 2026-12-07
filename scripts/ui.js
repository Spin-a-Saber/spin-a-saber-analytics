// Small DOM helpers shared by every page. All text goes in through textContent, never innerHTML,
// so nothing from the database can inject markup.

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
    else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, "");
    else el.setAttribute(k, v);
  }
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export function svgIcon(path) {
  const ns = "http://www.w3.org/2000/svg";
  const s = document.createElementNS(ns, "svg");
  s.setAttribute("viewBox", "0 0 24 24");
  s.setAttribute("aria-hidden", "true");
  const p = document.createElementNS(ns, "path");
  p.setAttribute("d", path);
  s.append(p);
  return s;
}

// ------------------------------------------------------------------ numbers and dates
const SUFFIX = [[1e21, "Sx"], [1e18, "Qi"], [1e15, "Qa"], [1e12, "T"], [1e9, "B"], [1e6, "M"], [1e3, "K"]];
export function short(n) {
  n = Number(n) || 0;
  const a = Math.abs(n);
  for (const [v, s] of SUFFIX) if (a >= v) return (n / v).toFixed(a / v >= 100 ? 0 : 1).replace(/\.0$/, "") + s;
  return Number.isInteger(n) ? n.toLocaleString("en-GB") : n.toFixed(1);
}
export const whole = (n) => Math.round(Number(n) || 0).toLocaleString("en-GB");
export const cash = (n) => "$" + short(n);
export const pct = (a, b) => (b > 0 ? ((a / b) * 100).toFixed(1).replace(/\.0$/, "") + "%" : "–");
export function duration(s) {
  s = Math.round(Number(s) || 0);
  if (s < 60) return s + " s";
  if (s < 3600) return Math.round(s / 60) + " min";
  return (s / 3600).toFixed(1).replace(/\.0$/, "") + " h";
}
export function oneIn(chance) {
  if (!chance) return "–";
  return chance >= 10 ? chance.toFixed(0) + "%" : "1 in " + Math.round(100 / chance).toLocaleString("en-GB");
}
export function when(ts) {
  const d = new Date(ts);
  return d.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}
export function ago(ts) {
  const s = (Date.now() - new Date(ts).getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return Math.floor(s / 60) + " min ago";
  if (s < 86400) return Math.floor(s / 3600) + " h ago";
  return Math.floor(s / 86400) + " d ago";
}
export const titleCase = (s) => String(s || "").replace(/[_-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

// ------------------------------------------------------------------ building blocks
// change: { now, before } -> a "+12%" badge against the previous period of the same length
export function metric(label, value, sub, change) {
  return h("div", { class: "metric" },
    h("div", { class: "top" }, h("div", { class: "label" }, label), change ? badge(change.now, change.before) : null),
    h("div", { class: "value" }, value), sub ? h("div", { class: "sub" }, sub) : null);
}
export function badge(now, before) {
  if (!(before > 0)) return null;
  const d = Math.round(((now - before) / before) * 100);
  const text = d === 0 ? "0%" : (d > 0 ? "↑ +" : "↓ ") + d + "%";
  return h("span", { class: "badge" + (d > 0 ? " up" : d < 0 ? " down" : ""), title: "Compared with the previous period of the same length" }, text);
}

// href: optional page link, shown as the round arrow button in the corner
export function panel(title, note, ...body) {
  return linkPanel(title, note, null, ...body);
}
export function linkPanel(title, note, href, ...body) {
  return h("section", { class: "panel" },
    h("div", { class: "panel-head" },
      h("div", {}, h("h2", {}, title), note ? h("p", {}, note) : null),
      href ? h("a", { class: "icon-btn", href, "aria-label": "Open " + title }, svgIcon("M7 17L17 7M9 7h8v8")) : null),
    ...body);
}

// tall blocks on a hatched track: [{ name, value (0-1), label, color }]
export function blocks(items) {
  return h("div", { class: "blocks", role: "img", "aria-label": items.map((i) => `${i.name}: ${i.label}`).join(", ") },
    items.map((i) => {
      const pctH = Math.max(6, Math.min(100, i.value * 100));
      const low = pctH < 22; // too short to hold its label: the label sits just above it
      return h("div", { class: "block" },
        h("div", { class: "track" },
          h("div", { class: "fill" + (i.light ? " light" : ""), style: { height: pctH + "%", background: i.color } }, low ? null : i.label),
          low ? h("span", { class: "above", style: { bottom: `calc(${pctH}% + 8px)` } }, i.label) : null),
        h("div", { class: "name" }, i.name));
    }));
}

// semicircle gauge: value of max, with a hatched remainder
export function gauge(value, max, valueText, sub) {
  const ns = "http://www.w3.org/2000/svg";
  const share = max > 0 ? Math.min(1, value / max) : 0;
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 200 112");
  svg.setAttribute("aria-hidden", "true");
  const arc = (stroke, dash, extra = {}) => {
    const p = document.createElementNS(ns, "path");
    p.setAttribute("d", "M 14 100 A 86 86 0 0 1 186 100");
    p.setAttribute("fill", "none");
    p.setAttribute("stroke", stroke);
    p.setAttribute("stroke-width", "14");
    p.setAttribute("stroke-linecap", "round");
    p.setAttribute("pathLength", "100");
    if (dash) p.setAttribute("stroke-dasharray", dash);
    for (const [k, v] of Object.entries(extra)) p.setAttribute(k, v);
    return p;
  };
  svg.append(arc("#1f1f1f"), arc("rgba(255,255,255,0.08)", "1 2.2"), arc("var(--good)", `${Math.max(0.5, share * 100)} 200`));
  return h("div", { class: "gauge", role: "img", "aria-label": `${valueText} ${sub ?? ""}` }, svg,
    h("div", { class: "read" }, h("div", { class: "value" }, valueText), sub ? h("div", { class: "sub" }, sub) : null));
}

export function empty(title, text) {
  return h("div", { class: "state" }, h("strong", {}, title), text);
}
export function errorState(text, retry) {
  return h("div", { class: "state error" }, h("strong", {}, "Couldn't load this page"), text, retry ? h("div", { style: { marginTop: "12px" } }, h("button", { class: "btn", onclick: retry }, "Try again")) : null);
}
export function skeleton() {
  return h("div", {},
    h("div", { class: "metrics" }, [1, 2, 3, 4, 5].map(() => h("div", { class: "skeleton", style: { height: "104px" } }))),
    h("div", { class: "grid two" }, [1, 2].map(() => h("div", { class: "skeleton", style: { height: "290px" } }))));
}

export function chip(text, color) {
  return h("span", { class: "chip" }, h("i", { style: { background: color || "var(--muted)" } }), text);
}

// horizontal bars with labels and values (for "top N" lists)
export function barList(rows, { value = (r) => r.n, label = (r) => r.label, format = whole, out = false, max } = {}) {
  if (!rows.length) return empty("Nothing in this range", "");
  const top = max ?? Math.max(...rows.map(value), 1);
  return h("div", { class: "bar-list" }, rows.map((r) =>
    h("div", { class: "bar-row" },
      h("span", { title: label(r) }, label(r)),
      h("div", { class: "track" }, h("div", { class: "fill" + (out ? " out" : ""), style: { width: Math.max(1, (value(r) / top) * 100) + "%" } })),
      h("span", { class: "num" }, format(value(r))))));
}

export function toast(text, bad = false) {
  const t = h("div", { class: "toast" + (bad ? " bad" : "") }, text);
  document.getElementById("toasts").append(t);
  setTimeout(() => t.remove(), 4500);
}

// a confirmation dialog; resolves true / false. Escape and the backdrop cancel.
export function confirmDialog(title, text, okLabel = "Confirm", danger = false) {
  return new Promise((resolve) => {
    const done = (v) => { back.remove(); document.removeEventListener("keydown", onKey); resolve(v); };
    const onKey = (e) => { if (e.key === "Escape") done(false); };
    const ok = h("button", { class: "btn " + (danger ? "danger" : "primary"), onclick: () => done(true) }, okLabel);
    const back = h("div", { class: "modal-back", onclick: (e) => { if (e.target === back) done(false); } },
      h("div", { class: "panel modal", role: "dialog", "aria-modal": "true", "aria-label": title },
        h("h2", {}, title), h("p", { class: "dim" }, text),
        h("div", { class: "actions" }, h("button", { class: "btn", onclick: () => done(false) }, "Cancel"), ok)));
    document.addEventListener("keydown", onKey);
    document.body.append(back);
    ok.focus();
  });
}

export function drawer(title, ...body) {
  const close = () => { back.remove(); d.remove(); document.removeEventListener("keydown", onKey); };
  const onKey = (e) => { if (e.key === "Escape") close(); };
  const back = h("div", { class: "drawer-back", onclick: close });
  const d = h("aside", { class: "drawer", role: "dialog", "aria-modal": "true", "aria-label": title },
    h("div", { class: "panel-head" }, h("h2", {}, title), h("button", { class: "btn", onclick: close }, "Close")), ...body);
  document.addEventListener("keydown", onKey);
  document.body.append(back, d);
  d.querySelector("button").focus();
}

export function debounce(fn, ms = 300) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

export function downloadCsv(name, columns, rows) {
  const esc = (v) => {
    const s = v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
    // a leading = + - @ would run as a formula in Excel: prefix it
    const safe = /^[=+\-@]/.test(s) ? "'" + s : s;
    return /[",\n]/.test(safe) ? '"' + safe.replace(/"/g, '""') + '"' : safe;
  };
  const text = [columns.map((c) => esc(c.label)).join(","), ...rows.map((r) => columns.map((c) => esc(c.csv ? c.csv(r) : r[c.key])).join(","))].join("\n");
  const a = h("a", { href: URL.createObjectURL(new Blob([text], { type: "text/csv" })), download: name });
  document.body.append(a);
  a.click();
  a.remove();
}

// A sortable, searchable, paged table. columns: [{ key, label, align, format(r), sort(r), csv(r) }]
// opts: { search: (row) => text, pageSize, onRow(row), exportName, detail(row) -> Node }
export function dataTable(columns, rows, opts = {}) {
  const state = { sortKey: opts.sortKey ?? null, dir: opts.dir ?? -1, q: "", page: 0 };
  const size = opts.pageSize ?? 25;
  const root = h("div");
  const body = h("tbody");
  const pager = h("div", { class: "pager" });
  const heads = columns.map((c) => {
    const th = h("th", { class: (c.align === "r" ? "r " : "") + (c.nosort ? "" : "sortable"), scope: "col", tabindex: c.nosort ? null : "0" }, c.label);
    if (!c.nosort) {
      const go = () => { state.dir = state.sortKey === c.key ? -state.dir : -1; state.sortKey = c.key; state.page = 0; draw(); };
      th.addEventListener("click", go);
      th.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } });
    }
    c._th = th;
    return th;
  });
  const visible = () => {
    let list = rows;
    if (state.q && opts.search) list = list.filter((r) => opts.search(r).toLowerCase().includes(state.q));
    if (state.sortKey) {
      const c = columns.find((x) => x.key === state.sortKey);
      const val = c.sort ?? ((r) => r[c.key]);
      list = [...list].sort((a, b) => {
        const x = val(a), y = val(b);
        return (typeof x === "number" && typeof y === "number" ? x - y : String(x ?? "").localeCompare(String(y ?? ""))) * state.dir;
      });
    }
    return list;
  };
  function draw() {
    const list = visible();
    const pages = Math.max(1, Math.ceil(list.length / size));
    state.page = Math.min(state.page, pages - 1);
    for (const c of columns) if (c._th) c._th.setAttribute("aria-sort", state.sortKey === c.key ? (state.dir > 0 ? "ascending" : "descending") : "none");
    body.replaceChildren(...list.slice(state.page * size, state.page * size + size).flatMap((r) => {
      const tr = h("tr", { class: opts.onRow || opts.detail ? "clickable" : "" }, columns.map((c) => h("td", { class: c.align === "r" ? "r" : "" }, c.format ? c.format(r) : r[c.key])));
      if (opts.onRow) tr.addEventListener("click", () => opts.onRow(r));
      if (opts.detail) {
        tr.addEventListener("click", () => {
          const next = tr.nextElementSibling;
          if (next && next.classList.contains("detail")) next.remove();
          else tr.after(h("tr", { class: "detail" }, h("td", { colspan: columns.length }, opts.detail(r))));
        });
      }
      return [tr];
    }));
    if (list.length === 0) body.replaceChildren(h("tr", {}, h("td", { colspan: columns.length }, empty(state.q ? "No matches" : "Nothing in this range", state.q ? "Try a different search." : ""))));
    pager.replaceChildren(
      h("span", {}, list.length ? `${state.page * size + 1}–${Math.min(list.length, (state.page + 1) * size)} of ${whole(list.length)}` : ""),
      h("button", { class: "btn", disabled: state.page === 0, onclick: () => { state.page--; draw(); } }, "Previous"),
      h("button", { class: "btn", disabled: state.page >= pages - 1, onclick: () => { state.page++; draw(); } }, "Next"));
  }
  const tools = h("div", { class: "table-tools" },
    opts.search ? h("input", { class: "field", type: "search", placeholder: opts.placeholder ?? "Search", "aria-label": "Search the table", oninput: debounce((e) => { state.q = e.target.value.trim().toLowerCase(); state.page = 0; draw(); }, 200) }) : h("span"),
    opts.exportName ? h("button", { class: "btn", onclick: () => downloadCsv(opts.exportName, columns, visible()) }, "Export CSV") : null);
  root.append(tools, h("div", { class: "table-wrap" }, h("table", {}, h("thead", {}, h("tr", {}, heads)), body)), pager);
  draw();
  return root;
}

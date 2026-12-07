// App shell: sign-in, the admin check, sidebar navigation, the time-range and environment
// controls, and page loading with loading / empty / error states.
import { DEMO, audit, load, supabase } from "./api.js";
import { REFRESH_SECONDS } from "./config.js";
import { destroyAll } from "./charts.js";
import { ago, errorState, h, skeleton, svgIcon, toast } from "./ui.js";

const PAGES = [
  { id: "overview", label: "Overview", icon: "M3 13h8V3H3zm10 8h8V11h-8zM3 21h8v-6H3zm10-18v6h8V3z" },
  { id: "economy", label: "Economy", icon: "M12 3v18M7 7h7.5a3.5 3.5 0 0 1 0 7H8m0 0h8" },
  { id: "openings", label: "Relic openings", icon: "M4 8l8-5 8 5v8l-8 5-8-5zM4 8l8 5 8-5M12 13v8" },
  { id: "sabers", label: "Sabers", icon: "M5 19l4-4M8 16l11-11M15 5h4v4M4 20l2-2" },
  { id: "progression", label: "Progression", icon: "M4 20V10M10 20V4M16 20v-7M22 20H2" },
  { id: "events", label: "Event log", icon: "M4 6h16M4 12h16M4 18h10" },
  { id: "servers", label: "Servers", icon: "M4 4h16v6H4zM4 14h16v6H4zM8 7h.01M8 17h.01" },
  { id: "access", label: "Access log", icon: "M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7z" },
];
const RANGES = [["24h", 86400000, "24 hours"], ["7d", 7 * 86400000, "7 days"], ["30d", 30 * 86400000, "30 days"]];

const app = document.getElementById("app");
const state = { range: "24h", from: null, to: null, env: "live", page: "overview", email: "", timer: null, lookup: null };

// ------------------------------------------------------------------ sign-in
async function start() {
  if (DEMO) return shell();
  const db = await supabase();
  const { data } = await db.auth.getSession();
  if (!data.session) return signIn();
  return checkAccess(data.session.user.email);
}

function signIn(message = "") {
  const err = h("div", { class: "form-error", role: "alert" }, message);
  const email = h("input", { class: "field", type: "email", autocomplete: "username", required: true });
  const pass = h("input", { class: "field", type: "password", autocomplete: "current-password", required: true });
  const go = h("button", { class: "btn primary", type: "submit" }, "Sign in");
  const form = h("form", {
    onsubmit: async (e) => {
      e.preventDefault();
      go.disabled = true;
      go.textContent = "Signing in…";
      err.textContent = "";
      const db = await supabase();
      const { data, error } = await db.auth.signInWithPassword({ email: email.value.trim(), password: pass.value });
      go.disabled = false;
      go.textContent = "Sign in";
      if (error) { err.textContent = error.message === "Invalid login credentials" ? "That email and password don't match an account." : error.message; return; }
      checkAccess(data.user.email, true);
    },
  }, h("label", {}, "Email", email), h("label", {}, "Password", pass), err, go);
  app.replaceChildren(h("div", { class: "gate" }, h("div", { class: "panel" },
    h("div", { class: "brand", style: { borderBottom: "0", padding: "0" } }, emblem(), h("div", {}, h("div", { class: "brand-name" }, "Spin a Saber"), h("div", { class: "brand-sub" }, "Developer analytics"))),
    h("p", { class: "dim" }, "Sign in with the developer account added in Supabase. Accounts can't be created from this page."), form)));
  email.focus();
}

async function checkAccess(email, fresh = false) {
  const db = await supabase();
  const { data, error } = await db.rpc("whoami");
  if (error) return signIn("Couldn't check access: " + error.message);
  if (!data?.admin) {
    app.replaceChildren(h("div", { class: "gate" }, h("div", { class: "panel" },
      h("h1", {}, "No access"),
      h("p", { class: "dim" }, `${email} is signed in but isn't on the dashboard's admin list. Ask the owner to add this account (Supabase: the admins table).`),
      h("button", { class: "btn", onclick: signOut }, "Sign out"))));
    return;
  }
  state.email = email;
  if (fresh) audit("sign-in");
  shell();
}

async function signOut() {
  if (!DEMO) await (await supabase()).auth.signOut();
  location.hash = "";
  location.reload();
}

// ------------------------------------------------------------------ shell
function emblem() {
  return h("img", { src: "assets/emblem.svg", width: 32, height: 32, alt: "" });
}

let sidebar, main, head, content, updated;
function shell() {
  sidebar = h("nav", { class: "sidebar", "aria-label": "Sections" },
    h("div", { class: "brand" }, emblem(), h("div", {}, h("div", { class: "brand-name" }, "Spin a Saber"), h("div", { class: "brand-sub" }, "Developer analytics"))),
    h("div", { class: "nav" }, PAGES.map((p) => {
      const a = h("a", { href: "#/" + p.id, "data-page": p.id }, svgIcon(p.icon), p.label);
      a.addEventListener("click", () => sidebar.classList.remove("open"));
      return a;
    })),
    h("div", { class: "sidebar-foot" },
      DEMO ? "Sample mode" : h("div", { title: state.email }, state.email),
      DEMO ? null : h("button", { class: "btn", onclick: signOut }, "Sign out")));
  head = h("header", { class: "page-head" });
  content = h("div", { id: "content" });
  updated = h("span", { class: "updated" });
  main = h("main", { class: "main" },
    DEMO ? h("div", { class: "banner", role: "note" }, h("strong", {}, "Sample data"), "Nothing here comes from the game yet. Connect Supabase in scripts/config.js (see the setup guide) to see real numbers.") : null,
    head, content);
  app.replaceChildren(h("div", { class: "shell" }, sidebar, main));
  window.addEventListener("hashchange", route);
  route();
}

function controls() {
  const custom = h("span", { class: "custom-range" + (state.range === "custom" ? " open" : "") });
  const fromIn = h("input", { class: "field", type: "datetime-local", "aria-label": "From" });
  const toIn = h("input", { class: "field", type: "datetime-local", "aria-label": "To" });
  const iso = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  if (state.from) { fromIn.value = iso(state.from); toIn.value = iso(state.to); }
  custom.append(fromIn, toIn, h("button", { class: "btn", onclick: () => {
    const f = new Date(fromIn.value), t = new Date(toIn.value);
    if (!(f < t)) { toast("Pick a start before the end.", true); return; }
    if (t - f > 92 * 86400000) { toast("Pick at most 92 days.", true); return; }
    state.range = "custom"; state.from = f; state.to = t; render();
  } }, "Apply"));
  const seg = h("div", { class: "seg", role: "group", "aria-label": "Time range" },
    RANGES.map(([id, , label]) => h("button", { "aria-pressed": String(state.range === id), title: "Last " + label, onclick: () => { state.range = id; render(); } }, id)),
    h("button", { "aria-pressed": String(state.range === "custom"), onclick: () => custom.classList.toggle("open") }, "Custom"));
  const env = h("div", { class: "seg", role: "group", "aria-label": "Which servers" },
    [["live", "Live"], ["studio", "Studio tests"]].map(([id, label]) => h("button", { "aria-pressed": String(state.env === id), onclick: () => { state.env = id; state.lookup = null; render(); } }, label)));
  return h("div", { class: "controls" },
    h("button", { class: "btn menu-toggle", "aria-label": "Open the menu", onclick: () => sidebar.classList.toggle("open") }, "Menu"),
    seg, custom, env, h("button", { class: "btn", onclick: () => render(), title: "Load the latest numbers" }, "Refresh"), updated);
}

function range() {
  if (state.range === "custom" && state.from) return { from: state.from, to: state.to };
  const ms = RANGES.find((r) => r[0] === state.range)?.[1] ?? 86400000;
  const to = new Date();
  return { from: new Date(to.getTime() - ms), to };
}

// names, rarities and colours from the game's latest config (sabers page data, cached)
async function lookup() {
  if (state.lookup) return state.lookup;
  const now = new Date();
  const d = await load("dash_sabers", { from: new Date(now - 3600000), to: now, env: state.env });
  const rarity = {};
  for (const r of d?.rarities ?? []) rarity[r[0]] = { name: r[1], order: r[2], color: r[3] };
  const saber = {};
  for (const s of d?.sabers ?? []) saber[s.id] = s;
  const cache = {};
  for (const c of d?.caches ?? []) cache[c.id] = c.name;
  const mods = {};
  for (const m of d?.modifiers ?? []) mods[m[0]] = m[1];
  state.lookup = {
    rarity, saber, cache, mods,
    rarityColor: (r) => rarity[r]?.color ?? "var(--muted)",
    saberName: (id) => saber[id]?.name ?? id,
    cacheName: (id) => cache[id] ?? id,
    modName: (id) => (id ? mods[id] ?? id : ""),
    rarityOrder: (r) => rarity[r]?.order ?? 0,
  };
  return state.lookup;
}

function route() {
  const id = (location.hash.match(/^#\/([\w-]+)/) || [])[1] || "overview";
  state.page = PAGES.some((p) => p.id === id) ? id : "overview";
  for (const a of sidebar.querySelectorAll("a")) a.toggleAttribute("aria-current", a.dataset.page === state.page) && a.setAttribute("aria-current", "page");
  render();
}

let renderToken = 0;
async function render() {
  const token = ++renderToken;
  clearTimeout(state.timer);
  const mod = await import(`./pages/${state.page}.js`);
  const page = mod.default;
  head.replaceChildren(h("div", {}, h("h1", {}, page.title), h("p", {}, page.description)), controls());
  document.title = page.title + " · Spin a Saber analytics";
  if (!content.firstChild || content.dataset.page !== state.page) {
    destroyAll();
    content.replaceChildren(skeleton());
  }
  try {
    const ctx = { ...range(), env: state.env, load, lookup: await lookup(), audit, refresh: render };
    const node = await page.render(ctx);
    if (token !== renderToken) return;
    destroyAll();
    node.classList.add("page-enter");
    content.replaceChildren(node);
    content.dataset.page = state.page;
    updated.textContent = "Updated " + ago(new Date());
    if (page.autoRefresh !== false) state.timer = setTimeout(render, REFRESH_SECONDS * 1000);
  } catch (e) {
    if (token !== renderToken) return;
    if (e.denied) return checkAccess(state.email);
    content.replaceChildren(errorState(e.message || "Something went wrong.", render));
    content.dataset.page = "";
  }
}

start().catch((e) => app.replaceChildren(errorState("The dashboard couldn't start: " + e.message)));

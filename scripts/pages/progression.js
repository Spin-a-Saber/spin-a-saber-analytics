import { barChart } from "../charts.js";
import { barList, cash, empty, h, panel, titleCase, whole } from "../ui.js";

const nothing = () => empty("Nothing in this range", "");
export default {
  title: "Progression",
  description: "Levels, skills, quests, achievements, gear and daily rewards reached in the range.",
  async render({ from, to, env, load }) {
    const d = await load("dash_progression", { from, to, env });
    const levels = [...d.levels].sort((a, b) => a.level - b.level);
    return h("div", {},
      panel("Levels reached", "How many times each level was reached", levels.length ? barChart(levels.map((l) => "Lv " + l.level), [{ label: "Reached", data: levels.map((l) => l.n) }], { format: whole }) : nothing()),
      h("div", { class: "grid two" },
        panel("Quests completed", null, barList([...d.quests].sort((a, b) => b.n - a.n), { label: (q) => `${titleCase(q.key.replace(/^\w+:/, ""))} (${q.kind})` })),
        panel("Skills unlocked", "Skill-tree nodes, most popular first", barList([...d.skills].sort((a, b) => b.n - a.n), { label: (s) => s.node }))),
      h("div", { class: "grid two" },
        panel("Achievements earned", null, barList([...d.achievements].sort((a, b) => b.n - a.n).slice(0, 15), { label: (a) => titleCase(a.id) })),
        panel("Login streak claims", "Each day of the 7-day streak", d.streak.length ? barChart(d.streak.map((s) => "Day " + s.day), [{ label: "Claims", data: d.streak.map((s) => s.n) }], { format: whole }) : nothing())),
      h("div", { class: "grid two" },
        panel("Play-time rewards", "Claims per reward tier", d.play.length ? barChart(d.play.map((p) => "Tier " + p.rung), [{ label: "Claims", data: d.play.map((p) => p.n) }], { format: whole }) : nothing()),
        panel("Gear", "Crafted items and salvage",
          barList([...d.crafts].sort((a, b) => b.n - a.n), { label: (c) => titleCase(c.item) }),
          d.salvage.length ? h("ul", { class: "feed", style: { marginTop: "12px" } }, d.salvage.map((s) => h("li", {}, h("span", {}, `${s.rarity}: ${whole(s.count)} salvaged`), h("span", { class: "num" }, cash(s.credits))))) : null)));
  },
};

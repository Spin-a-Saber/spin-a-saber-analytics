// Chart.js (loaded from the CDN in index.html) with the dashboard's look: recessive grid,
// thin lines, rounded bar ends, one axis per chart, hover tooltips, legends from 2 series up.
import { h, short } from "./ui.js";

const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
export const SERIES = ["--s1", "--s2", "--s3", "--s4", "--s5", "--s6"].map(css);
const live = new Set();

function base(type, labels, datasets, opts = {}) {
  const Chart = window.Chart;
  Chart.defaults.font.family = css("--font-body");
  Chart.defaults.color = css("--text-dim");
  const many = datasets.length > 1;
  return {
    type,
    data: { labels, datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 450 },
      interaction: { mode: type === "line" ? "index" : "nearest", intersect: type !== "line" },
      indexAxis: opts.horizontal ? "y" : "x",
      plugins: {
        legend: { display: many, position: "top", align: "end", labels: { boxWidth: 10, boxHeight: 10, usePointStyle: true, color: css("--text-dim") } },
        tooltip: {
          backgroundColor: css("--panel-3"), borderColor: css("--line-hi"), borderWidth: 1, titleColor: css("--text"), bodyColor: css("--text"),
          padding: 10, callbacks: { label: (c) => ` ${c.dataset.label ?? ""}${c.dataset.label ? ": " : ""}${(opts.format ?? short)(c.parsed[opts.horizontal ? "x" : "y"])}` },
        },
      },
      scales: (() => {
        // the value axis is y normally, x for horizontal bars; the other one lists the labels
        const fmt = (v) => (opts.format ?? short)(v);
        const value = { type: opts.log ? "logarithmic" : "linear", beginAtZero: !opts.log, stacked: !!opts.stacked, grid: { color: css("--line") }, border: { display: false }, ticks: { color: css("--muted"), maxTicksLimit: 6, callback: fmt } };
        const cat = { type: "category", stacked: !!opts.stacked, grid: { display: false }, border: { color: css("--line-hi") }, ticks: { color: css("--muted"), maxRotation: 0, autoSkip: !opts.horizontal, autoSkipPadding: 14 } };
        return opts.horizontal ? { x: value, y: cat } : { x: cat, y: value };
      })(),
    },
  };
}

// canvas in a sized box; returns the box. Destroys the chart when the page is replaced.
function mount(config, tall) {
  const canvas = h("canvas", { role: "img", "aria-label": config.ariaLabel ?? "chart" });
  const box = h("div", { class: "chart-box" + (tall ? " tall" : "") }, canvas);
  requestAnimationFrame(() => {
    if (!window.Chart || !canvas.isConnected) return;
    const c = new window.Chart(canvas, config);
    live.add(c);
  });
  return box;
}
export function destroyAll() {
  for (const c of live) c.destroy();
  live.clear();
}

export function labelsFor(series, step) {
  return series.map((p) => {
    const d = new Date(p.t);
    return step === "hour" ? d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) : d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  });
}

// sets: [{ label, data, color? }]
export function lineChart(labels, sets, opts = {}) {
  const ds = sets.map((s, i) => ({
    label: s.label, data: s.data, borderColor: s.color ?? SERIES[i], backgroundColor: s.color ?? SERIES[i],
    borderWidth: 2, pointRadius: 0, pointHoverRadius: 4, tension: 0.25,
  }));
  const cfg = base("line", labels, ds, opts);
  cfg.ariaLabel = opts.aria;
  return mount(cfg, opts.tall);
}

export function barChart(labels, sets, opts = {}) {
  const ds = sets.map((s, i) => ({
    label: s.label, data: s.data, backgroundColor: s.colors ?? s.color ?? SERIES[i],
    borderRadius: 4, borderSkipped: "start", maxBarThickness: 34, borderColor: css("--panel"), borderWidth: sets.length > 1 || opts.stacked ? 1 : 0,
  }));
  const cfg = base("bar", labels, ds, opts);
  cfg.ariaLabel = opts.aria;
  return mount(cfg, opts.tall);
}

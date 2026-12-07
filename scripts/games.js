// Outer Rim Development's games. Adding one:
//   1. copy Services/AnalyticsCollector into it and set Collector.GAME to its id below,
//   2. add an entry here (pages: which dashboard pages make sense for it),
//   3. upload this file. Its data appears as soon as its servers start sending.
// ids: lowercase letters, digits and dashes (the database checks this).
export const GAMES = [
  {
    id: "spin-a-saber",
    name: "Spin a Saber",
    tile: "SaS",
    pages: ["overview", "economy", "openings", "sabers", "progression", "events", "servers"],
  },
];

// Pages that work for any game (they only use sessions, currency flows, events and heartbeats).
export const COMMON_PAGES = ["overview", "economy", "events", "servers"];

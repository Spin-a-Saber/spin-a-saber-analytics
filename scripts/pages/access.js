import { dataTable, h, panel, when } from "../ui.js";

export default {
  title: "Access log",
  description: "Who signed in to this dashboard and when. Kept in the database; nobody can edit it from here.",
  async render({ load }) {
    const rows = await load("dash_audit", { limit: 200 });
    return panel("Recent sign-ins and actions", null, dataTable([
      { key: "ts", label: "Time", format: (r) => when(r.ts) },
      { key: "email", label: "Account" },
      { key: "action", label: "Action" },
      { key: "detail", label: "Details", format: (r) => (Object.keys(r.detail ?? {}).length ? JSON.stringify(r.detail) : "") },
    ], rows, { sortKey: "ts" }));
  },
};

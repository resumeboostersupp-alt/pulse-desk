// What each growing store keeps, and how pages read it without walking all of it (audit 2026-12, data hygiene).
//
// The owner's rule: data is KEPT. Nothing here deletes a row or shortens a retention. The audit's worry was page
// queries that grow without bound, so each store gets (1) an index (migrations/0019_audit_indexes.sql), (2) a window
// that bounds what a page reads, or a rollup kept in kv after each collector run, and (3) for the kv keys that only
// accumulate, a report of how many are older than REPORT_AFTER_DAYS, shown by the daily health check, so growth is
// seen. prunePlan() is the "pruning helper" in name only: it lists what a prune WOULD touch and always returns
// deletes: 0, so the report can be read without anything being removed.
//
// Pure. Part 2 wires the windows into the page queries in ledger.server.ts (see the patch list in the audit report).

export const REPORT_AFTER_DAYS = 90;

export type StoreRule = {
  /** The table, or a kv key prefix ending in ":" or "-". */
  store: string;
  kind: "table" | "kv-prefix";
  /** Always "keep": the owner wants every row. */
  keep: "keep";
  /** How a page reads it without walking all of it. */
  read: string;
  /** For a table read by a page, the window in days a list query should use (null: a rollup or an index serves it). */
  windowDays: number | null;
};

export const STORE_RULES: StoreRule[] = [
  { store: "price_points", kind: "table", keep: "keep", read: "Totals (rows, markets, first and last time) are kept in kv 'store-stats' after each collector run; pages read that, never count(*) over the table.", windowDays: null },
  { store: "collector_runs", kind: "table", keep: "keep", read: "Index on (at). Pages list the last 7 days of finished runs (note <> 'started'); 'started' markers stay, and are skipped by the index range.", windowDays: 7 },
  { store: "screen_days", kind: "table", keep: "keep", read: "Index on (day). The forward tally of each screen is computed after the scan and kept in kv; the page reads only the last 400 days when it must compute.", windowDays: 400 },
  { store: "estimates", kind: "table", keep: "keep", read: "Indexes on (kind, graded_at) and (kind, made_at). Calibration is bucketed in SQL with no row limit; lists are per kind.", windowDays: null },
  { store: "sec-facts:", kind: "kv-prefix", keep: "keep", read: "Index kv (key text_pattern_ops) serves LIKE 'sec-facts:%'.", windowDays: null },
  { store: "cheap-growth-figs:", kind: "kv-prefix", keep: "keep", read: "Read one key at a time.", windowDays: null },
  { store: "cheap-growth-news:", kind: "kv-prefix", keep: "keep", read: "Read one key at a time.", windowDays: null },
  { store: "analyst-target:", kind: "kv-prefix", keep: "keep", read: "Read one key at a time.", windowDays: null },
  { store: "earnings-outlook:", kind: "kv-prefix", keep: "keep", read: "Read one key at a time.", windowDays: null },
  { store: "exam-settle:", kind: "kv-prefix", keep: "keep", read: "Read one key at a time.", windowDays: null },
  { store: "picks-returns", kind: "kv-prefix", keep: "keep", read: "Read one key at a time.", windowDays: null },
];

/** The ISO time a windowed page query should start from; null when the store is read through a rollup or an index. */
export function windowStart(store: string, now: number): string | null {
  const rule = STORE_RULES.find((r) => r.kind === "table" && r.store === store);
  if (!rule || rule.windowDays == null) return null;
  return new Date(now - rule.windowDays * 86400_000).toISOString();
}

export type PrunePlan = {
  /** Always 0: nothing is deleted. */
  deletes: 0;
  /** Per kv prefix: keys held, and how many were last written more than REPORT_AFTER_DAYS ago. */
  prefixes: Array<{ prefix: string; keys: number; older: number; oldest: string | null }>;
};

/** What a prune would touch, for the report. `rows` are kv keys with their last write time. Never deletes anything. */
export function prunePlan(rows: Array<{ key: string; at: string | null }>, now: number): PrunePlan {
  const cutoff = now - REPORT_AFTER_DAYS * 86400_000;
  const prefixes = STORE_RULES.filter((r) => r.kind === "kv-prefix").map((r) => {
    const mine = rows.filter((x) => typeof x.key === "string" && x.key.startsWith(r.store));
    const times = mine.map((x) => (x.at ? Date.parse(x.at) : NaN)).filter(Number.isFinite);
    const oldest = times.length ? new Date(Math.min(...times)).toISOString() : null;
    return { prefix: r.store, keys: mine.length, older: times.filter((t) => t < cutoff).length, oldest };
  });
  return { deletes: 0, prefixes };
}

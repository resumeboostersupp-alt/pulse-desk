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
  { store: "saved_snapshots", kind: "table", keep: "keep", read: "Index on (part, saved_at desc). Pages read the newest row of one part; a copy is stored only when its content changed (snapdb).", windowDays: null },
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

/**
 * Rows that end by their own terms, with the code that removes them (database health round 2026-12-07). These are not
 * data the owner keeps: a lock whose own "until" has passed, or a cache key its writer already trims. Each rule names
 * the ONE place that deletes it, so no family is pruned twice and nothing outside this list is ever deleted by upkeep.
 * The db upkeep step (db-health.server.ts) deletes only the rules marked `by: "db upkeep"`; the others are listed so the
 * Database section can show them as bounded.
 */
export type ExpiryRule = { prefix: string; why: string; by: string };
export const EXPIRY_RULES: ExpiryRule[] = [
  { prefix: "page-lock:", why: "A page answer's refresh lock (stored-answer.server.ts). Its value says when it expires ({until}); a refresh that fails leaves the row behind, expired. Removed 10 minutes after its own expiry.", by: "db upkeep" },
  { prefix: "latency:", why: "Per-day server-time counts for the daily check, which reads two days. Older than 8 days.", by: "pruneLatency (stored-answer.server.ts), run by the page answers step" },
  { prefix: "options-live:", why: "A delayed option chain read for a page. Older than 2 days.", by: "options-chain.server.ts" },
  { prefix: "options-oi:", why: "Open interest kept beside a delayed chain. Older than 2 days.", by: "options-chain.server.ts" },
  { prefix: "options-flow-day:", why: "One day's options flow. Older than 7 days.", by: "options-flow.server.ts" },
  // Options round 2 (2026-12-07): the day's unusual prints across stocks are a page copy; the compact daily readings
  // that the forward tests and IV rank need are kept for good in estimates ("options-card-day"), not here.
  { prefix: "options-unusual-day:", why: "One day's unusual option prints across stocks (the Options tab's one read). Older than 7 days.", by: "options-unusual.server.ts" },
  // Options round 3 (2026-12-07 late): the chain explorer's compact chains; the always-kept liquid names are overwritten in place.
  { prefix: "options-explorer:", why: "A compact option chain kept for the Options tab's explorer. Older than 3 days, except the always-kept liquid names.", by: "options-explorer.server.ts" },
  { prefix: "short-interest:", why: "One settlement date's short interest; the newest dates are kept.", by: "short-interest.server.ts" },
  { prefix: "picks-monthly:", why: "Slices of a monthly picks run, removed when the run finishes.", by: "picks.server.ts" },
  // dataaudit2 M13 (2026-12-13): listed amber by the Database section with no rule; exchange-pacer.ts already deletes
  // these per-day request counts after two days.
  { prefix: "exchange-requests:", why: "Per-day request counts for each exchange (the pacer's tally). Older than 2 days.", by: "exchange-pacer.ts flushCounts" },
  { prefix: "exploder-forward-readings:", why: "Working readings of one forward pass, removed when it finishes.", by: "exploder-forward.server.ts" },
];

/** How long after its own expiry a lock row is removed: a refresh that is about to take it is never raced. */
export const LOCK_GRACE_MS = 10 * 60_000;

/**
 * kv families that only accumulate, one key per stock, day or market, found by the 2026-12-07 database read (keys,
 * bytes): they are KEPT (owner's rule) and bounded by what feeds them, not by age, so they carry a keep rule and the
 * Database section shows their key count each day. A family that grows with no rule at all turns that section amber.
 */
export const KEEP_FAMILIES: Array<{ prefix: string; bound: string }> = [
  { prefix: "feed:", bound: "One key per outside feed (about 150); each is overwritten in place." },
  { prefix: "page:", bound: "One key per page answer; overwritten in place." },
  { prefix: "saved-copy:", bound: "Two keys (under-10, explosive), the collector's saved copies (datafound stage A); overwritten in place." },
  { prefix: "growth-any-figs:", bound: "One key per listed stock (about 800); overwritten in place." },
  { prefix: "sentiment-news:", bound: "One key per stock with news; overwritten in place." },
  { prefix: "explosive-news:", bound: "One key per stock on the Explosive board; overwritten in place." },
  { prefix: "sec-fundamentals:", bound: "One key per stock read; overwritten in place." },
  { prefix: "sec-form4:", bound: "One key per stock read; overwritten in place." },
  { prefix: "board-quotes:", bound: "One key per board version; overwritten in place." },
  { prefix: "options-flow:", bound: "One key per stock in the options flow list; overwritten in place." },
  // Options round 2 (2026-12-07): one key per optionable stock on the site's list (about 2,000 at most), each holding a
  // compact card, today's snapshot volumes and 20 days of busy-contract volumes; whole chains are never kept.
  { prefix: "options-card:", bound: "One key per optionable stock read (about 2,000 at most); overwritten in place, 20 days of compact volumes inside." },
  // media: grows with every question opened on a bet page (a 6-hour headline count per question), so it is the one
  // family here with no natural ceiling. Kept by the owner's rule; its key count is shown in the Database section, and
  // whether copies older than 30 days may go is an owner question (database health round 2026-12-07).
  { prefix: "media:", bound: "One key per bet question opened (a 6-hour headline count); grows with the questions opened. Kept." },
  { prefix: "implied-move:", bound: "One key per stock whose implied move was opened (an hourly copy); overwritten in place." },
  // Platform health round 2026-12-08: the two families the daily Database section listed amber ("growing with no keep
  // or expiry rule": sec-history 120 -> 375 keys, catalysts 213 -> 390). Both are one key per company, overwritten in
  // place; sec-history is the research store "score sec history" grades (judged at 1,000 companies), so it is never
  // trimmed.
  { prefix: "sec-history:", bound: "One key per company in the SEC history study (aimed at 1,000); overwritten in place. Research store: kept." },
  // dataaudit2 M13 (2026-12-13): listed amber with no rule (0 -> 994 keys). One key per company, written by the "sec
  // figures" step from the filing it reads and overwritten in place.
  { prefix: "revgrowth-evidence:", bound: "One key per company whose SEC figures were read (the listed stocks); overwritten in place." },
  { prefix: "catalysts:", bound: "One key per stock with a catalysts read (the listed stocks, a few thousand at most); overwritten in place." },
];

/** The rule that covers a kv family (a prefix ending in ":"), or null when none does. */
export function ruleForFamily(family: string): { kind: "keep" | "expires"; text: string } | null {
  const keep = STORE_RULES.find((r) => r.kind === "kv-prefix" && (r.store === family || family.startsWith(r.store)));
  if (keep) return { kind: "keep", text: keep.read };
  const fam = KEEP_FAMILIES.find((r) => r.prefix === family);
  if (fam) return { kind: "keep", text: fam.bound };
  const exp = EXPIRY_RULES.find((r) => r.prefix === family);
  if (exp) return { kind: "expires", text: `${exp.why} Removed by ${exp.by}.` };
  return null;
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

// weak1 (W5, 2026-12-23): no registered test is decided on zero rows. bets14's scorer once read 0 stances (its model
// key lacked '#c1') and would have written a verdict on nothing; it was caught by hand. Here, every ledger entry whose
// results file gives a pass or fail is read, and each count the file carries (n, rows, graded, trades, sessions, …,
// nX, xCount, xRows) is collected: if the file has counts and every one is 0, the verdict was read from no data.
// Expected answer, written first: none today (read 2026-12-23: 154 decided entries, 125 with counts, 0 all-zero;
// 29 carry no count field: listed in research/weak1/audit.md for the next round).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { LEDGER, verdictFor, type RegisterEntry } from "../test-ledger.ts";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const register = (JSON.parse(readFileSync(`${root}research/register.json`, "utf8")) as { entries: RegisterEntry[] }).entries.filter((e) => typeof e?.id === "string");

// weak2 (W5, 2026-12-23): the 29 decided files weak1 found with no count field were read; 23 count their data under
// other names (months, dates, periods, units, weeks, fridays, stocks, files, scanned, seen, …Days, …Months, …Dates),
// now read too, and six carry their counts in a sibling export of the same file (COUNT_SOURCE below). A setting that
// looks like a count (blockMonths, minDays, draws, shuffles, lag) is not one. Expected answer, written first: every
// decided entry has counts, none all zero.
export const COUNT_KEY = /^(n|rows|count|graded|trades|bets|events|samples|signals|picks|days|sessions|months|dates|datesUsed|periods|units|weeks|fridays|stocks|stockDates|files|scanned|seen|markets|figures)$|^n[A-Z_]|Count$|^count[A-Z]|^rows[A-Z]|Rows$|^graded[A-Z]|[a-z](Days|Months|Dates|Weeks)$/;
export const NOT_A_COUNT = /^(block|min|max|need|lag|draws|shuffles|bootstrap|horizon|window|from|to)|Seed$|^seed/i;

/** Every count-like number in a results export, with its path (six levels deep at most). */
export function countsIn(x: unknown, path = "", out: Array<[string, number]> = [], depth = 0): Array<[string, number]> {
  if (depth > 6 || x == null || typeof x !== "object") return out;
  for (const [k, v] of Object.entries(x as Record<string, unknown>)) {
    if (typeof v === "number" && COUNT_KEY.test(k) && !NOT_A_COUNT.test(k)) out.push([`${path}${k}`, v]);
    else if (v && typeof v === "object") countsIn(v, `${path}${k}.`, out, depth + 1);
  }
  return out;
}

/** "zero" when the file has counts and all are 0; "none" when it has no count field; "rows" otherwise. */
export function rowsState(data: unknown): "rows" | "zero" | "none" {
  const c = countsIn(data);
  if (!c.length) return "none";
  return c.every(([, n]) => n === 0) ? "zero" : "rows";
}

/**
 * Entries whose ledger export is a summary line (verdict and headline only): the counts it was decided on are in a
 * sibling export of the same results file, at this path. Read-only: no results file is changed (weak2).
 */
export const COUNT_SOURCE: Record<string, { exportName: string; path: string[] }> = {
  "2026-12-08-sig-03-coin-xs-momentum": { exportName: "MODELS4_SIGNALS_RESULTS", path: ["results", "sig-03"] },
  "2026-12-08-sig-17-fx-carry": { exportName: "MODELS4_SIGNALS_RESULTS", path: ["results", "sig-17"] },
  "2026-12-08-m4-direction-once-history": { exportName: "MODELS4_RESULTS", path: ["dir"] },
  "2026-12-08-revgrowth-a-keeps-growing-history": { exportName: "revgrowthResults", path: ["scored", "entries", "a"] },
  "2026-12-08-revgrowth-c-next-quarter-range-history": { exportName: "revgrowthResults", path: ["scored", "entries", "c"] },
  "2026-12-08-revgrowth-d-year-ahead-history": { exportName: "revgrowthResults", path: ["scored", "entries", "d"] },
};

test("rowsState: counts found at any depth; all zero is caught; no counts is its own state", () => {
  assert.equal(rowsState({ registerId: "x", pass: true, blockMonths: 24, draws: 2000, arms: [{ months: 0 }] }), "zero", "a setting is not a count");
  assert.equal(rowsState({ registerId: "x", pass: false, halves: [{ months: 150 }, { pullbackDays: 0 }] }), "rows");
  assert.equal(rowsState({ registerId: "x", pass: true, arms: [{ n: 0 }, { nGraded: 0 }], summary: { rowsRead: 0 } }), "zero");
  assert.equal(rowsState({ registerId: "x", pass: false, arms: [{ n: 0 }, { n: 12 }] }), "rows");
  assert.equal(rowsState({ registerId: "x", pass: true, verdict: "passed" }), "none");
  assert.ok(COUNT_KEY.test("nStances") && COUNT_KEY.test("tradeCount") && COUNT_KEY.test("gradedRows") && !COUNT_KEY.test("name") && !COUNT_KEY.test("next"));
});

const decided = new Set(["passed", "passed in part", "did not pass"]);

test("no registered test with a pass or fail is decided on zero rows", async () => {
  const zero: string[] = [];
  const none: string[] = [];
  let withCounts = 0;
  for (const [id, src] of Object.entries(LEDGER)) {
    if (!src.file || !src.exportName) continue;
    const { verdict } = await verdictFor(id, register);
    if (!decided.has(verdict)) continue;
    const mod = (await import(`${root}${src.file}`)) as Record<string, unknown>;
    const alt = COUNT_SOURCE[id];
    const data = alt ? alt.path.reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined), mod[alt.exportName]) : mod[src.exportName];
    if (alt) assert.ok(data && typeof data === "object", `${id}: ${alt.exportName}.${alt.path.join(".")} is not in ${src.file}`);
    const state = rowsState(data);
    if (state === "none") none.push(id);
    if (state === "zero") zero.push(`${id} (${verdict}, ${src.file})`);
    if (state !== "none") withCounts++;
  }
  assert.ok(withCounts >= 100, `the count reader found counts in only ${withCounts} files: its key list no longer matches the files`);
  assert.deepEqual(zero, [], `decided on zero rows: ${zero.join("; ")}`);
  // weak2: every decided entry now has counts (weak1 left 29 without); a new one without must add a count or a COUNT_SOURCE row.
  assert.deepEqual(none, [], `decided with no count field anywhere: ${none.join("; ")}`);
});

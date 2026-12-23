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

export const COUNT_KEY = /^(n|rows|count|graded|trades|bets|events|samples|signals|picks|days|sessions)$|^n[A-Z_]|Count$|^count[A-Z]|^rows[A-Z]|Rows$|^graded[A-Z]/;

/** Every count-like number in a results export, with its path (six levels deep at most). */
export function countsIn(x: unknown, path = "", out: Array<[string, number]> = [], depth = 0): Array<[string, number]> {
  if (depth > 6 || x == null || typeof x !== "object") return out;
  for (const [k, v] of Object.entries(x as Record<string, unknown>)) {
    if (typeof v === "number" && COUNT_KEY.test(k)) out.push([`${path}${k}`, v]);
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

test("rowsState: counts found at any depth; all zero is caught; no counts is its own state", () => {
  assert.equal(rowsState({ registerId: "x", pass: true, arms: [{ n: 0 }, { nGraded: 0 }], summary: { rowsRead: 0 } }), "zero");
  assert.equal(rowsState({ registerId: "x", pass: false, arms: [{ n: 0 }, { n: 12 }] }), "rows");
  assert.equal(rowsState({ registerId: "x", pass: true, verdict: "passed" }), "none");
  assert.ok(COUNT_KEY.test("nStances") && COUNT_KEY.test("tradeCount") && COUNT_KEY.test("gradedRows") && !COUNT_KEY.test("name") && !COUNT_KEY.test("next"));
});

const decided = new Set(["passed", "passed in part", "did not pass"]);

test("no registered test with a pass or fail is decided on zero rows", async () => {
  const zero: string[] = [];
  let withCounts = 0;
  for (const [id, src] of Object.entries(LEDGER)) {
    if (!src.file || !src.exportName) continue;
    const { verdict } = await verdictFor(id, register);
    if (!decided.has(verdict)) continue;
    const mod = (await import(`${root}${src.file}`)) as Record<string, unknown>;
    const state = rowsState(mod[src.exportName]);
    if (state === "zero") zero.push(`${id} (${verdict}, ${src.file})`);
    if (state !== "none") withCounts++;
  }
  assert.ok(withCounts >= 100, `the count reader found counts in only ${withCounts} files: its key list no longer matches the files`);
  assert.deepEqual(zero, [], `decided on zero rows: ${zero.join("; ")}`);
});

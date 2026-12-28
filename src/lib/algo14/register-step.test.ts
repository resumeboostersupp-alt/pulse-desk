// algo14: the site's own answers never call a cell a pass before the whole-register step. Made-up rows, no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BEFORE, stepNote } from "./register-step.ts";
import { LIVE_RULE, liveTally, shownTally, type LiveDay, type LiveRow } from "../sentiment7/live.ts";
import { nextSession } from "../nyse-calendar.ts";

test("an answer with a cell over its bar says it is not a pass and names the step; any other answer says nothing more", () => {
  const cell = (name: string, before: string) => ({ cell: name, before });
  assert.match(stepNote([cell("K1h", BEFORE), cell("P1h", "did not pass")], "the script"), /^ K1h met the bar before the whole-register correction\. That is NOT a pass: the script says the word$/);
  assert.equal(stepNote([cell("K1h", "did not pass"), cell("P1h", "too few to tell")], "the script"), "");
  const text = (f: string) => readFileSync(new URL(f, import.meta.url), "utf8");
  assert.match(text("../bets14/stance-edge.ts"), new RegExp(`: "${BEFORE}"`));
  assert.match(text("../../../scripts/whole-register.mjs"), new RegExp(`export const BEFORE = "${BEFORE}"`));
  for (const f of ["../weak1/fast-entry.server.ts", "../weak2/maker-entry.server.ts"]) assert.equal(text(f).split("stepNote(").length, 3, f);
});

test("the news-tone record: a good record is not called a pass, and before its day its address shows counts only", () => {
  const days: Array<{ rec: LiveDay; out: { gradedAt: string; r5: Record<string, number>; dropped: string[] } }> = [];
  for (let i = 0, d = LIVE_RULE.firstDay as string; i < 70; i++, d = nextSession(d)) {
    const rows = ["A", "B", "C", "D", "E", "F"].map((s, k): LiveRow => [s, "equity", (k + i) % 2 ? -40 : 40, 5, 3, "shown", "e"]);
    days.push({ rec: { day: d, writtenAt: "", version: 1, rows }, out: { gradedAt: "", r5: Object.fromEntries(rows.map((r, k) => [r[0], Math.sign(r[2]!) * (0.01 + ((i * 7 + k) % 5) * 0.002)])), dropped: [] } });
  }
  const main = (t: ReturnType<typeof liveTally>) => t.cells.find((c) => c.cell === "L5(equity)")!;
  const judged = liveTally(days, LIVE_RULE.judgeOn);
  assert.equal(main(judged).verdict, "MEETS THE BAR BEFORE THE CORRECTION");
  assert.doesNotMatch(JSON.stringify(judged), /"PASS"/);
  assert.equal(shownTally(judged), judged);
  const early = liveTally(days, "2027-03-01");
  assert.ok(main(early).mean != null);
  const c = main(shownTally(early));
  assert.deepEqual([c.sessions, c.rows, c.mean, c.t, c.halves, c.placeboShare, c.verdict], [70, 420, null, null, [null, null], null, "collecting"]);
});

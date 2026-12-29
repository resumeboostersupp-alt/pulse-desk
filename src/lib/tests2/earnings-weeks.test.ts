// tests2: the earnings-week figures on the pages count every listed report.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { catalystRangeResults as r } from "../catalyst-range-results.ts";
import { FAMILIES } from "../evidence.ts";
import { earningsWeekNote } from "../market-card.ts";
import { EARNINGS_HEADLINE, EARNINGS_WEEKS, EARNINGS_WHY } from "./earnings-weeks.ts";

test("61.9% and 21.2 points, from the file's own count with no condition, and why it changed", () => {
  assert.deepEqual([(EARNINGS_WEEKS.held * 100).toFixed(1), EARNINGS_WEEKS.gapPoints.toFixed(1), EARNINGS_WEEKS.weeks], ["61.9", "21.2", r.ungated.n]);
  assert.ok(Math.abs(100 * (EARNINGS_WEEKS.other - EARNINGS_WEEKS.held) - EARNINGS_WEEKS.gapPoints) < 1e-9);
  assert.match(EARNINGS_HEADLINE, /held 61\.9% of the time against 83\.2% in weeks without one, a gap of 21\.2 points\. Passed in part/);
  assert.match(EARNINGS_WHY, /57\.4% and 25\.8 points.*nobody can know beforehand/);
  assert.equal(r.verdict, "PART");
});

test("the evidence line, the stock page's note and the Tests list say the same", async () => {
  assert.match(FAMILIES.catalyst.record, /held 61\.9% of the time against 83\.2% in other weeks/);
  assert.match(earningsWeekNote("2026-12-14", { date: "2026-12-16", confirmed: true })!, /held 62 in 100 in earnings weeks against 83 in 100/);
  const { verdictFor } = await import("../test-ledger.ts");
  assert.ok((await verdictFor(r.registerId, JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")).entries)).said!.startsWith(`${EARNINGS_HEADLINE} ${EARNINGS_WHY}`));
});

/** Places that would show the old count: its number typed out, or the results file's own headline or gated share read. */
export const OLD = [/57\.4%|25\.8 points|57% held|57 in 100 in earnings/, /catalystRangeResults\.headline|catalystRangeResults\.coverage\.event|\br\.coverage\.event\.cov80/];
const files = (dir: string): string[] => readdirSync(new URL(`../../../src/${dir}`, import.meta.url), { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f)).map((f) => `${dir}/${f}`);
test("no page file still quotes the old count", () => {
  const left = ["components", "lib", "routes"].flatMap(files).filter((f) => !/changelog|catalyst-range-results|tests2\/earnings-weeks/.test(f))
    .filter((f) => { const t = readFileSync(new URL(`../../../src/${f}`, import.meta.url), "utf8"); return OLD.some((x) => x.test(t)); });
  assert.deepEqual(left, []);
  for (const planted of ["held 57.4% of the time", "(57% held against 83%)", "line: catalystRangeResults.headline,", "p(r.coverage.event.cov80)"]) assert.ok(OLD.some((x) => x.test(planted)), planted);
});

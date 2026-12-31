// tests2: the Under $10 pages show the figures taken on prices as they traded, and the verdicts never move with them.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { cheapStocksResults } from "../cheap-stocks-results.ts";
import { m6NextOpenResults } from "../m6-next-open-results.ts";
import { m7VolMatchedResults } from "../m7-vol-matched-results.ts";
import { armBHistory, type Rescore } from "../under10-today.ts";
import * as U from "./under10-traded.ts";

const pct = (x: number | null) => `${(x! * 100).toFixed(1)}%`;
const arm = <A extends { id: string }>(arms: readonly A[], id: string) => arms.find((a) => a.id === id)!;

test("from the next open: list A 0.3%, list B 1.1%, any cheap stock 0.1%; leads of 6.0 and 6.8 points", () => {
  const x = U.under10NextOpen.oneX;
  assert.deepEqual([pct(arm(x.arms, "A").whole.avg), pct(arm(x.arms, "B").whole.avg), pct(x.base.whole.avg)], ["0.3%", "1.1%", "0.1%"]);
  assert.deepEqual([arm(x.arms, "A").whole.excess, arm(x.arms, "B").whole.excess].map((e) => (e * 100).toFixed(1)), ["6.0", "6.8"]);
});

test("the verdicts are the registered ones, and the rerun reaches the same", async () => {
  const { under10TradedResults: T } = await import("./under10-traded-results.ts");
  const words = (arms: ReadonlyArray<Record<string, any>>, k: string) => arms.map((a) => `${a.id} ${a[k]}`);
  assert.deepEqual(words(U.under10History.arms, "verdict"), words(cheapStocksResults.arms, "verdict"));
  assert.deepEqual(words(U.under10NextOpen.oneX.arms, "verdict"), words(m6NextOpenResults.oneX.arms, "verdict"));
  for (const k of ["jumpVerdict", "returnVerdict"]) assert.deepEqual(words(U.under10VolMatched.arms, k), words(m7VolMatchedResults.arms, k));
  assert.deepEqual(words(T.sameClose.arms, "verdict"), words(cheapStocksResults.arms, "verdict"));
  assert.deepEqual(words(T.nextOpen.oneX.arms, "verdict"), words(m6NextOpenResults.oneX.arms, "verdict"));
  for (const k of ["jumpVerdict", "returnVerdict"]) assert.deepEqual(words(T.volMatched.arms, k), words(m7VolMatchedResults.arms, k));
});

test("the same-close averages are the rerun's, lower than the published ones, and span the same days", () => {
  for (const id of ["A", "B"]) assert.ok(arm(U.under10History.arms, id).summary.flagged.avg! < arm(cheapStocksResults.arms, id).summary.flagged.avg!);
  assert.ok(U.under10History.base.whole.avg! < cheapStocksResults.base.whole.avg!);
  assert.deepEqual([U.under10History.from, U.under10History.to, U.under10History.registerId], [cheapStocksResults.from, cheapStocksResults.to, cheapStocksResults.registerId]);
});

test("one plain line says what the pages used to say and why it changed", () => {
  assert.match(U.earlierLine("A"), /as they really traded\. Before 2026-12-29 this page said an average gain of 1\.5%, against 0\.6% for any cheap stock, when bought at the next open .* changed by later share splits and merges\.$/);
  assert.match(U.earlierLine("B"), /gain of 2\.2%, against 0\.6%/);
  assert.match(U.EARLIER_BOTH, /1\.5% for list A, 2\.2% for list B and 0\.6% for any cheap stock/);
  // tests3: short enough for a phone, no sentence over 35 words.
  for (const l of [U.earlierLine("A"), U.earlierLine("B"), U.EARLIER_BOTH]) for (const q of l.split(/\.\s/)) assert.ok(q.split(/\s+/).length <= 35, q);
  assert.match(U.TRADED_NOTE, /list A averages 0\.3%, list B 1\.1% and any cheap stock 0\.1%, and the leads on 30% rises are 6\.0 and 6\.8 points\. The verdict stands\./);
  const h = armBHistory(U.under10NextOpen as unknown as Rescore, null)!;
  assert.match(h.ranges, /average \+1\.1% against \+0\.1%/);
  assert.match(h.says, /18\.7% of this rule's 8,091 picks rose 30%.*against 11\.9%/);
  assert.doesNotMatch([U.earlierLine("A"), U.EARLIER_BOTH, U.TRADED_NOTE, U.TRADED_CAVEAT].join(" "), /NaN|undefined|–/);
});

test("the pages print the line and read the rerun; the Tests list keeps the registered figures and adds the rerun's", async () => {
  const page = (f: string) => readFileSync(new URL(`../../components/${f}`, import.meta.url), "utf8");
  assert.match(page("cheap-stocks.tsx"), /\{earlierLine\(id\)\}/);
  assert.match(page("under10-today.tsx"), /\{earlierLine\("B"\)\}/);
  assert.match(page("best-plays.tsx"), /\{EARLIER_BOTH\}/);
  const { verdictFor } = await import("../test-ledger.ts");
  const register = JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")).entries;
  for (const id of [cheapStocksResults.registerId, m6NextOpenResults.registerId, m7VolMatchedResults.registerId]) assert.ok((await verdictFor(id, register)).said!.includes(U.TRADED_NOTE), id);
});

// The dividend safety score (version 1), worked by hand: each part's points at its thresholds, what is left out for a
// fund, a property trust and a listing with no SEC figures, the fixed fifths of the cut test, the table's two columns
// and the monthly mark row. No network, no database.
//
//   node --experimental-strip-types --test src/lib/dividend-safety.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { PART_ORDER, SAFETY_CUT_TEST, SAFETY_MAX, SAFETY_UNTESTED, SAFETY_VERSION, coverPoints, fifths, markRow, partWhyWords, safety, safetyCols } from "./dividend-safety.ts";
import { buildRow, monthAdd, summarise, type DivEvent, type DivSec, type DivSummary, type ListingInfo, type MonthBar } from "./dividends.ts";

const TODAY = "2026-12-12";
const STOCK: ListingInfo = { name: "Steady Corp", sector: "Industrials", kind: "Stock" };
function flat(price: number): MonthBar[] {
  const out: MonthBar[] = [];
  for (let m = "2014-10"; m <= "2026-12"; m = monthAdd(m, 1)) out.push({ m, close: price });
  return out;
}
function quarterly(amount: (y: number) => number): DivEvent[] {
  const out: DivEvent[] = [];
  for (let y = 2015; y <= 2026; y++) for (const mo of ["02", "05", "08", "11"]) out.push({ day: `${y}-${mo}-10`, amount: amount(y) });
  return out;
}
const steady = (): DivSummary => summarise({ months: flat(20), events: quarterly(() => 0.25), today: TODAY });
const sec = (o: Partial<DivSec>): DivSec => ({ end: "2026-09-30", basis: "four quarters", paid: 100, buybacks: null, dps: null, payoutEarnings: null, payoutFcf: null, lossEarnings: false, lossFcf: false, netDebt: null, netDebtToOperatingIncome: null, sharesChange: null, check: null, checkNote: null, ...o });

test("the weights add to 100 and the cover points step at 50%, 75% and 100%", () => {
  assert.equal(Object.values(SAFETY_MAX).reduce((a, b) => a + b, 0), 100);
  assert.deepEqual(PART_ORDER, ["earnings", "cash", "debt", "record", "recent"]);
  assert.deepEqual([0.2, 0.5, 0.51, 0.75, 0.76, 1, 1.01].map((p) => coverPoints(p, false, 30)), [30, 30, 20, 20, 10, 10, 0]);
  assert.deepEqual([0.5, 0.75, 1, 1.5].map((p) => coverPoints(p, false, 25)), [25, 17, 8, 0]);
  assert.equal(coverPoints(null, true, 30), 0, "paid out of a loss scores nothing");
  assert.equal(coverPoints(null, false, 30), null, "no figure: the part is not judged");
  assert.match(SAFETY_UNTESTED, new RegExp(SAFETY_CUT_TEST));
  assert.equal(SAFETY_VERSION, 1);
});

test("a steady payer with low payouts and more cash than debt scores 100; each part's words carry its own figure", () => {
  const s = { ...steady(), sec: sec({ payoutEarnings: 0.25, payoutFcf: 0.4, netDebt: -5e6 }) };
  assert.deepEqual([s.g.noCut, s.g.noCutCapped, s.cutPct, s.late, s.variable], [10, true, null, false, false]);
  const sf = safety(s, STOCK);
  assert.deepEqual(sf.parts.map((p) => [p.key, p.points]), [["earnings", 30], ["cash", 25], ["debt", 15], ["record", 20], ["recent", 10]]);
  assert.deepEqual([sf.score, sf.judged, sf.why], [100, 5, null]);
  assert.match(sf.parts[0].said, /Dividends were 25% of profit/);
  assert.match(sf.parts[1].said, /40% of free cash flow/);
  assert.equal(sf.parts[2].said, "More cash than debt.");
  assert.match(sf.parts[3].said, /^10\+ complete calendar years/);
});

test("a stretched payer that just cut: points earned over points judged, rounded", () => {
  const base = steady();
  const s: DivSummary = { ...base, cutPct: -0.2, g: { ...base.g, noCut: 4, noCutCapped: false }, sec: sec({ payoutEarnings: 0.6, payoutFcf: 0.9, netDebt: 2e9, netDebtToOperatingIncome: 2 }) };
  const sf = safety(s, STOCK);
  // 20 (60% of profit) + 8 (90% of free cash flow) + 8 (net debt 2 times) + 8 (four years) + 0 (cut) = 44 of 100.
  assert.deepEqual(sf.parts.map((p) => p.points), [20, 8, 8, 8, 0]);
  assert.equal(sf.score, 44);
  assert.match(sf.parts[2].said, /2\.0 times a year's operating profit/);
  assert.equal(sf.parts[4].said, "The latest regular payment was lower than the one before.");
  // Only the debt part on file: 8 + 8 + 0 of 15 + 20 + 10.
  const thin = safety({ ...s, sec: sec({ netDebt: 2e9, netDebtToOperatingIncome: 2 }) }, STOCK);
  assert.deepEqual(thin.parts.map((p) => p.points), [null, null, 8, 8, 0]);
  assert.equal(thin.score, Math.round((100 * 16) / 45));
  // Paid in a loss.
  assert.deepEqual(safety({ ...s, sec: sec({ lossEarnings: true, lossFcf: true }) }, STOCK).parts.slice(0, 2).map((p) => p.points), [0, 0]);
});

test("what is not scored: a fund, a gap in the payments, no SEC figures; a property trust is scored without its payout parts", () => {
  const s = steady();
  assert.equal(safety(s, { name: "Income Fund", sector: "", kind: "Fund" }).score, null);
  assert.match(safety(s, { name: "Income Fund", sector: "", kind: "Fund" }).why!, /fund/);
  assert.match(safety({ ...s, gap: { from: "2025-01-08", to: "2026-06-08" } }, STOCK).why!, /Source gap/);
  const none = safety(s, STOCK);
  assert.deepEqual([none.score, none.judged], [null, 2], "the two history parts are worked, but no SEC part: not scored");
  assert.match(none.why!, /no SEC figures on file/);
  const reit = safety({ ...s, sec: sec({ payoutEarnings: 3, payoutFcf: 2, netDebt: 1e9, netDebtToOperatingIncome: 1 }) }, { name: "Some Realty Trust", sector: "Real Estate", kind: "Stock" });
  assert.deepEqual(reit.parts.map((p) => p.points), [null, null, 15, 20, 10]);
  assert.equal(reit.score, 100);
  assert.match(reit.parts[0].said, /not comparable/);
  const notPayer = safety({ ...s, payer: false }, STOCK);
  assert.deepEqual([notPayer.score, notPayer.parts], [null, []]);
});

test("the fixed fifths: lowest scores first, ties to the lower fifth by symbol", () => {
  const f = fifths([60, 10, 90, 30, 50, 70, 20, 80, 40, 100].map((score, i) => ({ symbol: `S${i}`, score })));
  assert.deepEqual(["S1", "S6", "S3", "S8", "S4", "S0", "S5", "S7", "S2", "S9"].map((s) => f.get(s)), [1, 1, 2, 2, 3, 3, 4, 4, 5, 5]);
  const tie = fifths([{ symbol: "B", score: 50 }, { symbol: "A", score: 50 }, { symbol: "C", score: 90 }]);
  assert.deepEqual([tie.get("A"), tie.get("B"), tie.get("C")], [1, 2, 4]);
});

test("the table's columns and the monthly mark carry the score as it stood, with the row's own figures", () => {
  const s = { ...steady(), sec: sec({ payoutEarnings: 0.6, netDebt: -1 }) };
  const sf = safety(s, STOCK);
  const cols = safetyCols(sf);
  assert.deepEqual(cols, { sc: sf.score, scp: [20, null, 15, 20, 10], scw: [null, "nofig", null, null, null] });
  // tabs13: the row says why a part has no points
  assert.equal(partWhyWords("cash", "nofig").short, "not filed");
  assert.match(partWhyWords("debt", "nofig").long, /operating profit/);
  assert.equal(partWhyWords("earnings", "nc").short, "left out");
  assert.equal(partWhyWords("debt", "nosec").short, "no filings");
  assert.equal(partWhyWords("debt", undefined).short, "–");
  assert.equal(sf.score, Math.round((100 * 65) / 75));
  assert.deepEqual(safetyCols(safety({ ...s, payer: false }, STOCK)), { sc: null, scp: null });
  const row = buildRow("STDY", s, STOCK, { close: 20, day: "2026-12-11" }, cols);
  assert.deepEqual([row.sc, row.scp, row.scw], [87, [20, null, 15, 20, 10], [null, "nofig", null, null, null]]);
  const mark = markRow(row, s, sf);
  assert.deepEqual(
    [mark.month, mark.symbol, mark.day, mark.close, mark.kind, mark.sector, mark.freq, mark.variable, mark.no_cut, mark.gap, mark.flags, mark.score, mark.version, mark.years_on_file],
    ["2026-12", "STDY", "2026-12-11", 20, "Stock", "Industrials", "quarterly", false, 10, false, [], 87, 1, 11],
  );
  assert.ok(Math.abs(mark.yield_t! - 0.05) < 1e-12 && Math.abs(mark.ttm - 1) < 1e-12);
  assert.equal(mark.parts.length, 5);
  // A row built without the score (a table kept before stage B) carries nulls, not a guess.
  assert.deepEqual([buildRow("STDY", s, STOCK, { close: 20, day: "2026-12-11" }).sc, buildRow("STDY", s, STOCK, { close: 20, day: "2026-12-11" }).scp], [null, null]);
});

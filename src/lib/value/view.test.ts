// value1: the BUY / NOT A BUY verdict, the context figures, the filters and the monthly record's rows.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { ValueRow } from "./score.ts";
import { cleanQuery, filterRows, insiderOf, monthRecord, senateOf, sessionAfter, shortOf, targetOf, topBand, valueVerdict, verdictMissing, type ValueListRow } from "./view.ts";

const q = (tier: "passes" | "unclear" | "trap", why: string[] = []) => ({ fscore: { value: 6, why: null }, altmanZ: { value: 3, why: null }, interestCover: { value: null, why: "x" }, accruals: { value: null, why: "x" }, dilution3y: { value: null, why: "x" }, tier, why });
const r = (tier: "passes" | "unclear" | "trap", signal: ValueRow["signal"] = null, score = 80) => ({ quality: q(tier, tier === "trap" ? ["F-score 2 of 9 (3 or less)"] : tier === "unclear" ? ["F-score 4 of 9 (5 needed to pass)"] : ["F-score 6 of 9, Altman Z 3.00"]), signal, score });

test("verdict: BUY only in the top fifth, with quality passing and no sell signal; each NOT A BUY says why", () => {
  assert.equal(topBand(11), 3);
  assert.equal(topBand(10), 2);
  const buy = valueVerdict(r("passes", "buy"), 3, 11);
  assert.equal(buy.buy, true);
  // ratings3: the list's own words, not a plain "Buy", while its forward record runs.
  assert.match(buy.line, /^Leans up, not a proven edge: ranked 3 of 11 \(top fifth\), quality passes, indicator rule reads Buy/);
  assert.equal(valueVerdict(r("passes"), 1, 11).buy, true);
  const notCheap = valueVerdict(r("passes"), 4, 11);
  assert.deepEqual([notCheap.buy, notCheap.reason], [false, "not cheap enough"]);
  assert.match(notCheap.line, /outside the top fifth \(top 3\)/);
  assert.equal(valueVerdict(r("passes", "sell"), 1, 11).reason, "sell signal");
  const trap = valueVerdict(r("trap", "buy"), 1, 11);
  assert.deepEqual([trap.buy, trap.reason], [false, "value trap risk"]);
  assert.match(trap.line, /F-score 2 of 9/);
  assert.equal(valueVerdict(r("unclear"), 1, 11).reason, "quality unclear");
  // tabs13: quality whose every reason is a figure not kept yet reads "not read yet", not a judgement of the company
  const unread = { ...r("unclear"), quality: { ...r("unclear").quality, why: ["F-score: kept from the company's next SEC read", "Altman Z: kept from the company's next SEC read"] } };
  assert.deepEqual([valueVerdict(unread, 1, 11).buy, valueVerdict(unread, 1, 11).reason], [false, "quality not read yet"]);
  const mixed = { ...r("unclear"), quality: { ...r("unclear").quality, why: ["F-score 4 of 9 (5 needed to pass)", "Altman Z: kept from the company's next SEC read"] } };
  assert.equal(valueVerdict(mixed, 1, 11).reason, "quality unclear");
  // a trap with a sell signal reads the trap first
  assert.equal(valueVerdict(r("trap", "sell"), 1, 11).reason, "value trap risk");
  const missing = verdictMissing("no SEC figures kept for this company");
  assert.deepEqual([missing.buy, missing.reason, missing.line], [false, "missing data", "Not a buy: missing data (no SEC figures kept for this company)."]);
});

test("context: target gap, insiders over 90 days, senators over 365 days, short interest as a share of the count", () => {
  const t = targetOf({ mean: 30, buy: 5, hold: 3, sell: 1, readAt: "2026-12-05T10:00:00Z" }, 20, false);
  assert.equal(t.target?.gap, 0.5); // 30 / 20 - 1
  assert.equal(t.target?.analysts, 9);
  assert.equal(t.target?.day, "2026-12-05");
  assert.equal(targetOf({ mean: 30, readAt: "2026-12-05" }, 20, true).why, "a split since the target was read");
  assert.equal(targetOf(null, 20, false).why, "no analysts' target stored for this stock");
  const ins = insiderOf([
    { filed: "2026-12-01", code: "P", shares: 1000, price: 10 },
    { filed: "2026-11-01", code: "S", shares: 500, price: 12 },
    { filed: "2026-08-01", code: "P", shares: 9999, price: 10 }, // over 90 days before
    { filed: "2026-12-02", code: "A", shares: 100, price: 0 }, // a grant: left out
  ], "2026-12-11");
  assert.deepEqual(ins, { buys: 1, sells: 1, bought: 10_000, sold: 6_000, last: "2026-12-01" });
  assert.equal(insiderOf([], "2026-12-11"), null);
  const sen = senateOf([{ filed: "2026-06-01", tx: "Purchase", lo: 1001, hi: 15000 }, { filed: "2026-07-01", tx: "Sale (Full)", lo: 15001, hi: 50000 }, { filed: "2025-01-01", tx: "Purchase", lo: 1, hi: 2 }], "2026-12-11");
  assert.deepEqual(sen, { buys: 1, sells: 1, boughtLo: 1001, boughtHi: 15000, soldLo: 15001, soldHi: 50000, last: "2026-07-01" });
  const sh = shortOf({ settle: "2026-11-28", shares: 500_000, previous: 400_000, daysToCover: 2.5 }, 10_000_000);
  assert.equal(sh?.pctShares, 0.05);
  assert.equal(shortOf(null, 1), null);
});

function row(s: string, rank: number, o: Partial<ValueListRow> = {}): ValueListRow {
  const base = { s, n: `${s} Inc`, sector: "Energy", close: 20, day: "2026-12-11", marketValue: 1e9, ev: null, asOf: {} as ValueListRow["asOf"], ratios: { pe: { value: rank, why: null } } as unknown as ValueListRow["ratios"], yields: {} as ValueListRow["yields"], sectorPct: {}, peers: {}, ownPct: {}, ownMedian: {}, ownPoints: 0, ownWhy: null, valuation: 100 - rank, tilt: 0, score: 100 - rank, signal: null, quality: q("passes"), rank, fund: "XLE", ctx: { target: null, targetWhy: null, insider: null, senate: null, short: null, mood: null } };
  const out = { ...base, ...o } as ValueListRow;
  return { ...out, verdict: o.verdict ?? valueVerdict(out, rank, 5) };
}

test("filters and order: Buys only, quality, price under $10, BUY first by default, unknown sorts fall back", () => {
  const rows = [row("AAA", 1), row("BBB", 2, { close: 8 }), row("CCC", 3, { quality: q("trap", ["F-score 2 of 9 (3 or less)"]) }), row("DDD", 4), row("EEE", 5, { signal: "buy" })];
  // n = 5: top fifth is rank 1 only
  const d = cleanQuery({});
  assert.deepEqual([d.sort, d.dir], ["verdict", "asc"]);
  assert.deepEqual(filterRows(rows, d).rows.map((x) => x.s), ["AAA", "BBB", "CCC", "DDD", "EEE"]);
  assert.deepEqual(filterRows(rows, cleanQuery({ buy: true })).rows.map((x) => x.s), ["AAA"], "the value check");
  assert.deepEqual(filterRows(rows.map((x) => ({ ...x, shown: { buy: x.s === "DDD", reason: "", line: "" } })), cleanQuery({ buys: true })).rows.map((x) => x.s), ["DDD"], "buys6: the BUY word");
  assert.deepEqual(filterRows(rows, cleanQuery({ price: "u10" })).rows.map((x) => x.s), ["BBB"]);
  assert.equal(filterRows(rows, cleanQuery({ quality: true })).total, 4);
  assert.deepEqual(filterRows(rows, cleanQuery({ sort: "pe", dir: "asc" })).rows.map((x) => x.s), ["AAA", "BBB", "CCC", "DDD", "EEE"]);
  assert.equal(cleanQuery({ sort: "drop table", limit: 99999 }).sort, "verdict");
  assert.equal(cleanQuery({ limit: 99999 }).limit, 200);
  assert.deepEqual(filterRows(rows, cleanQuery({ search: "ddd" })).rows.map((x) => x.s), ["DDD"]);
});

test("the month's record: the list in order, its top fifth and the cheapest fifth by valuation, and the 63rd session after", () => {
  const rows = [row("AAA", 1, { valuation: 50 }), row("BBB", 2, { valuation: 90 }), row("CCC", 3, { valuation: 70 }), row("DDD", 4), row("EEE", 5), row("FFF", 6)];
  const rec = monthRecord("2026-12-11", rows);
  assert.equal(rec.registerId, "2026-12-14-value1-value-score-forward");
  assert.equal(rec.month, "2026-12");
  assert.deepEqual(rec.top, ["AAA", "BBB"]); // ceil(6 / 5) = 2
  assert.deepEqual(rec.cheapestByValuation, ["DDD", "EEE"]); // 96 and 95 (100 - rank) beat BBB 90
  assert.deepEqual(rec.names[0], ["AAA", "passes", 99, 50, 20, "XLE"]);
  // 63 NYSE sessions after 2026-12-11 (holidays 2026-12-25, 2027-01-01, 2027-01-18, 2027-02-15) is 2027-03-16
  assert.equal(sessionAfter("2026-12-11", 63), "2027-03-16");
  assert.equal(rec.horizonDay, "2027-03-16");
});

test("the Signal card's own verdict is read from its stored code and worded by its own REASON_WORDS", async () => {
  const { signalVerdictOf } = await import("./view.ts");
  const { REASON_WORDS } = await import("../signals/asset-signal.ts");
  assert.deepEqual(signalVerdictOf(2), { code: 2, buy: true, word: "BUY", reason: "strong" });
  assert.deepEqual(signalVerdictOf(-1), { code: -1, buy: false, word: "NOT A BUY", reason: REASON_WORDS[-1] });
  assert.equal(signalVerdictOf(undefined), null);
});

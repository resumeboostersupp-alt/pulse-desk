import assert from "node:assert/strict";
import { test } from "node:test";
import { HISTORY_KEYS, cleanHistory, historyFigures, historyRows, storedVersion, type HistoryRow } from "./history.ts";
import { REVENUE_EVIDENCE_TAGS } from "../sig19/revenue.ts";
import { compactFacts, compactTags, type Compact, type Pt } from "./xbrl.ts";

/** Made-up company: calendar quarters 2012 to 2015, each filed 40 days after its end; 2014's year restated in 2015. */
function company(): Compact {
  const rev: Pt[] = [], ni: Pt[] = [], cfo: Pt[] = [], assets: Pt[] = [], equity: Pt[] = [], shares: Pt[] = [];
  const ends = ["03-31", "06-30", "09-30", "12-31"], starts = ["01-01", "04-01", "07-01", "10-01"];
  for (let y = 2012; y <= 2015; y++) for (let q = 0; q < 4; q++) {
    const end = `${y}-${ends[q]}`, start = `${y}-${starts[q]}`;
    const filed = new Date(Date.parse(end) + 40 * 86_400_000).toISOString().slice(0, 10), acc = `0000001234-${String(y % 100)}-${String(q).padStart(6, "0")}`;
    rev.push([start, end, 100, acc, filed]); ni.push([start, end, 10, acc, filed]); cfo.push([start, end, 12, acc, filed]);
    assets.push(["", end, 1000 + 10 * (y - 2012) * 4 + 10 * q, acc, filed]); equity.push(["", end, 500, acc, filed]);
    shares.push(["", filed, 1_000_000, acc, filed]);
  }
  ni.push(["2014-10-01", "2014-12-31", -90, "0000001234-15-000099", "2015-08-20"]);
  const s = (a: Pt[]) => a.sort((p, q) => (p[4] < q[4] ? -1 : 1));
  return { revenue: { Revenues: s(rev) }, ni: { NetIncomeLoss: s(ni) }, cfo: { NetCashProvidedByUsedInOperatingActivities: s(cfo) }, assets: { Assets: s(assets) }, equity: { StockholdersEquity: s(equity) }, shares: { EntityCommonStockSharesOutstanding: s(shares) } };
}

test("each day holds what had been filed by then: a restated quarter counts only from the day it was filed", () => {
  const rows = historyRows(company());
  const at = (d: string) => historyFigures(rows.find((r) => r[0] === d)!);
  assert.equal(rows.length, 17);
  assert.equal(at("2015-05-10").ttm_ni, 40);
  assert.equal(at("2015-08-09").ttm_ni, 40, "eleven days before the restatement nothing of it is seen");
  assert.equal(at("2015-08-20").ttm_ni, -60);
  assert.equal(at("2015-08-20").ttm_rev, 400);
  assert.equal(at("2015-08-20").equity, 500);
  assert.equal(at("2015-08-20").xbrl_end, "2015-06-30");
  assert.equal(at("2012-05-10").ttm_ni, null, "one quarter on file is no twelve-month figure");
});

test("cutting off everything filed later changes no earlier day", () => {
  const whole = company(), cut = "2014-06-01";
  const early = Object.fromEntries(Object.entries(whole).map(([k, t]) => [k, Object.fromEntries(Object.entries(t).map(([tag, p]) => [tag, p.filter((x) => x[4] <= cut)]))])) as Compact;
  assert.deepEqual(historyRows(whole).filter((r) => r[0] <= cut), historyRows(early));
});

test("the store takes only history rows, in day order", () => {
  const rows = historyRows(company());
  assert.deepEqual(cleanHistory(JSON.parse(JSON.stringify(rows))), rows);
  assert.equal(cleanHistory([rows[1], rows[0]]), null);
  assert.equal(cleanHistory([["2015-01-01", "2014-12-31", null, HISTORY_KEYS.map(() => "x")]]), null);
  assert.equal(cleanHistory([["2015-01-01", "2014-12-31", null, [1]]]), null);
  assert.equal(cleanHistory({}), null);
});

// ---------------------------------------------------------------- buys10: sales by heading, the optional fifth value
const rent = (): Record<string, Pt[]> => ({ OperatingLeaseLeaseIncome: company().revenue.Revenues.map(([a, b, , c, f]) => [a, b, 900, c, f]), LeaseIncome: company().revenue.Revenues.slice(0, 2) });

test("the fifth value holds each sales heading's own twelve months as filed by that day, and changes nothing else in the row", () => {
  const old = historyRows(company()), now = historyRows(company(), rent());
  assert.ok(old.every((r) => r.length === 4) && now.every((r) => r.length === 5));
  assert.deepEqual(now.map((r) => r.slice(0, 4)), old, "same days, same figures");
  assert.deepEqual(now.map(historyFigures), old.map(historyFigures), "what the registered study reads is the same");
  assert.deepEqual(now.find((r) => r[0] === "2015-08-20")![4], { Revenues: 400, OperatingLeaseLeaseIncome: 3600 });
  assert.deepEqual(now[0][4], {}, "one quarter on file is no twelve months; a heading with two never has them");
});

test("a heading filed later is not seen earlier, and a day only it was filed on adds no row", () => {
  const late = { OperatingLeaseLeaseIncome: rent().OperatingLeaseLeaseIncome.map(([a, b, v, c]): Pt => [a, b, v, c, "2015-06-01"]) };
  const rows = historyRows(company(), late), at = (d: string) => rows.find((r) => r[0] === d)![4]!;
  assert.equal(at("2015-05-10").OperatingLeaseLeaseIncome, undefined);
  assert.equal(at("2015-08-09").OperatingLeaseLeaseIncome, 3600);
  assert.equal(rows.length, historyRows(company()).length);
});

test("old rows, new rows and a mix are all kept; a mix counts as old, so it is read once more", () => {
  const old = historyRows(company()), now = historyRows(company(), rent()), mix = [...old.slice(0, 5), ...now.slice(5)];
  for (const rows of [old, now, mix]) assert.deepEqual(cleanHistory(JSON.parse(JSON.stringify(rows))), rows);
  assert.deepEqual([old, now, mix].map(storedVersion), ["fh1", "fh1+sales", "fh1"]);
  const bad = (x: unknown) => cleanHistory([[...old[0], x]]);
  for (const x of [null, [], 5, { Revenues: "5" }, { Revenues: NaN }, { NotAHeading: 5 }]) assert.equal(bad(x), null);
  assert.equal(cleanHistory([[...now[0], 1] as unknown as HistoryRow]), null);
});

test("the other headings are read by sig19's list, apart from the figures every study reads", () => {
  const pt = [{ start: "2014-01-01", end: "2014-12-31", val: 7, accn: "a", form: "10-K", filed: "2015-02-01" }];
  const facts = { facts: { "us-gaap": Object.fromEntries([...REVENUE_EVIDENCE_TAGS, "SomethingElse"].map((t) => [t, { units: { USD: pt } }])) } };
  const c = compactFacts(facts), other = compactTags(facts, REVENUE_EVIDENCE_TAGS);
  assert.deepEqual([...Object.keys(c.revenue), ...Object.keys(other)].sort(), [...REVENUE_EVIDENCE_TAGS].sort(), "every heading once, none twice");
  assert.deepEqual(other.PremiumsEarnedNet, [["2014-01-01", "2014-12-31", 7, "", "2015-02-01"]]);
  assert.deepEqual(compactTags(null, REVENUE_EVIDENCE_TAGS), {});
});

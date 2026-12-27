import assert from "node:assert/strict";
import { test } from "node:test";
import { HISTORY_KEYS, cleanHistory, historyFigures, historyRows } from "./history.ts";
import type { Compact, Pt } from "./xbrl.ts";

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

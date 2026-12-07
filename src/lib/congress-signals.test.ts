// Politicians' trades: clusters, per-stock and per-member sums, the chip's sentence, the record line and the CSV.
//   node --experimental-strip-types --test src/lib/congress-signals.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { activityLine, clusterEvents, groupSums, memberSums, mostTraded, nwT, quantile, recordLine, signalLabel, spearman, stockActivity, stockSums, toCsv, LEAD_LINE, type Trade } from "./congress-signals.ts";
import { congressClustersResults, congressFastFilersResults, congressMemberRecord, congressPersistenceResults, congressSellsResults } from "./congress-signals-results.ts";

const b = (member: string, filingDate: string, txDate: string | null, ticker = "AAA") => ({ ticker, member, filingDate, txDate });

test("a cluster fires when the third distinct member's buy is disclosed, not before", () => {
  const c = clusterEvents([b("A", "2025-01-10", "2025-01-02"), b("B", "2025-01-20", "2025-01-15"), b("C", "2025-02-05", "2025-01-28")]);
  assert.equal(c.length, 1);
  assert.equal(c[0].day, "2025-02-05");
  assert.deepEqual(c[0].members.map((m) => m.member).sort(), ["A", "B", "C"]);
});

test("the same member twice is one member; trade dates over 30 days apart do not cluster", () => {
  assert.equal(clusterEvents([b("A", "2025-01-10", "2025-01-02"), b("A", "2025-01-12", "2025-01-05"), b("B", "2025-01-20", "2025-01-15")]).length, 0);
  assert.equal(clusterEvents([b("A", "2025-01-10", "2025-01-01"), b("B", "2025-03-01", "2025-02-15"), b("C", "2025-03-05", "2025-03-04")]).length, 0);
});

test("a later disclosure cannot make an earlier day fire (no look-ahead), and a ticker fires once per 30 days", () => {
  // C trades early but discloses late: the group completes only on C's disclosure day.
  const c = clusterEvents([b("A", "2025-01-10", "2025-01-05"), b("B", "2025-01-12", "2025-01-06"), b("C", "2025-02-15", "2025-01-07"), b("D", "2025-02-20", "2025-01-08")]);
  assert.equal(c.length, 1);
  assert.equal(c[0].day, "2025-02-15");
  // A fourth member 5 days later does not fire again; one 40 days later (with two others) does.
  const d = clusterEvents([b("A", "2025-01-10", "2025-01-05"), b("B", "2025-01-11", "2025-01-06"), b("C", "2025-01-12", "2025-01-07"), b("D", "2025-01-17", "2025-01-10"), b("E", "2025-02-25", "2025-02-20"), b("F", "2025-02-26", "2025-02-21"), b("G", "2025-02-27", "2025-02-22")]);
  assert.deepEqual(d.map((x) => x.day), ["2025-02-27", "2025-01-12"]);
});

test("statistics: Spearman, quantile and the Newey-West t", () => {
  assert.equal(spearman([1, 2, 3, 4], [10, 20, 30, 40]), 1);
  assert.equal(spearman([1, 2, 3, 4], [4, 3, 2, 1]), -1);
  assert.equal(quantile([1, 2, 3, 4, 5], 0.25), 2);
  assert.equal(nwT([1, 1], 1), null);
  assert.ok((nwT([0.01, 0.02, 0.015, 0.012, 0.018], 0) ?? 0) > 2);
});

const T = (o: Partial<Trade> & { amount?: string }): Trade & { amount: string } => ({ bioguide: "M1", member: "Ann Lee", party: "D", district: "CA12", ticker: "AAA", asset: "Aaa Inc", assetType: "stock", tx: "buy", txDate: "2026-11-01", disclosed: "2026-11-20", lagDays: 19, amountLo: 1001, overlap: false, sector: "Technology", seats: [{ code: "HSBA", name: "Financial Services" }], amount: "$1,001 - $15,000", ...o });

test("per stock: buyers, sellers, net and floors; most bought and sold", () => {
  const rows = [T({}), T({ bioguide: "M2", member: "Bo Diaz", party: "R", amountLo: 15001 }), T({ bioguide: "M3", member: "Cy Ng", tx: "sell" }), T({ ticker: "BBB", tx: "partial sale" }), T({ ticker: "CCC", disclosed: "2026-01-01" })];
  const sums = stockSums(rows, "2026-10-01");
  const a = sums.find((s) => s.ticker === "AAA")!;
  assert.equal(a.buys, 2);
  assert.equal(a.sells, 1);
  assert.equal(a.net, 1);
  assert.equal(a.buyFloor, 16002);
  assert.ok(!sums.some((s) => s.ticker === "CCC"), "outside the window");
  const m = mostTraded(sums);
  assert.equal(m.bought[0].ticker, "AAA");
  assert.deepEqual(m.sold.map((s) => s.ticker).sort(), ["AAA", "BBB"]);
});

test("per member and per group sums", () => {
  const rows = [T({}), T({ tx: "sell", lagDays: 5 }), T({ bioguide: "M2", member: "Bo Diaz", sector: "Energy", seats: [] })];
  const ms = memberSums(rows);
  const ann = ms.find((x) => x.bioguide === "M1")!;
  assert.equal(ann.trades, 2);
  assert.equal(ann.fast, 1);
  assert.deepEqual(ann.committees, ["Financial Services"]);
  assert.equal(groupSums(rows, "committee")[0].trades, 2);
  assert.equal(groupSums(rows, "sector").find((g) => g.key === "Energy")?.members, 1);
});

test("the chip's sentence and the stock activity", () => {
  const rows = [T({}), T({ bioguide: "M2", member: "Bo Diaz" }), T({ bioguide: "M3", member: "Cy Ng" }), T({ bioguide: "M4", member: "Di Fox", tx: "sell" }), T({ bioguide: "M5", disclosed: "2026-01-01" })];
  const a = stockActivity(rows, "AAA", "2026-12-07");
  assert.equal(a.buyers, 3);
  assert.equal(a.sellers, 1);
  assert.equal(activityLine(a), "3 members bought in the last 90 days, 1 sold");
  assert.equal(activityLine({ buyers: 0, sellers: 1 }), "1 member sold in the last 90 days");
  assert.equal(activityLine({ buyers: 0, sellers: 0 }), null);
  assert.match(signalLabel({ status: "scored", verdict: "did not pass" }, "disclosed buys"), /untested as a signal: the House test found no edge/);
});

test("a member's record says too few to tell under 30 buys", () => {
  assert.match(recordLine({ n: 12, mean: 0.01, q1: -0.05, q3: 0.06, beat: 0.5 }), /Too few to tell/);
  assert.doesNotMatch(recordLine({ n: 40, mean: 0.01, q1: -0.05, q3: 0.06, beat: 0.5 }), /Too few/);
  assert.match(recordLine(null), /No priced buys/);
});

test("the CSV carries the law line first and escapes cells", () => {
  const csv = toCsv([{ a: 'x,"y"', b: 2 }], [["a", "A"], ["b", "B"]], "LAW");
  const lines = csv.split("\n");
  assert.match(lines[0], /^# LAW Personal use only\.$/);
  assert.equal(lines[2], '"x,""y""",2');
});

test("the lead line says plainly that copying disclosed buys has not beaten the market", () => {
  assert.match(LEAD_LINE, /has not beaten the market/);
});

test("the generated results carry their register ids and the script's verdict words", () => {
  const words = ["PASSED", "NO EDGE", "TOO FEW TO TELL"];
  for (const r of [congressClustersResults, congressFastFilersResults, congressSellsResults, congressPersistenceResults]) {
    assert.ok(["passed", "passed in part", "did not pass"].includes(r.verdict), r.registerId);
    for (const p of r.parts) assert.ok(words.includes(p.verdict), `${r.registerId}: ${p.label}`);
    assert.ok(r.headline.length > 20);
  }
  assert.ok(Object.keys(congressMemberRecord.members).length > 50);
});

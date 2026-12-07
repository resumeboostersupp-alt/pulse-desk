// The catalyst size maths, words, ranking, date-confidence rule and the forward tally (catalyst-size.ts); the new
// catalyst kinds (FDA advisory committees from a saved fixture, the Nasdaq-100 reconstitution) and the size on the
// earnings chip (catalysts.ts). No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  SIZE_RULE,
  chipSize,
  confidenceOfEarnings,
  forwardTally,
  judge,
  pctMove,
  rankBySize,
  ranks,
  reportMove,
  sizeOfRow,
  sizeScore,
  sizeWords,
  spearman,
  topDecileHit,
  typicalOf,
  verdictOf,
  volOf,
  type ForwardRow,
  type Scored,
  type SizeRow,
  type SizedEvent,
} from "./catalyst-size.ts";
import { catalystsFor, chipText, marketCatalysts, parseFdaAdcomm, secondFriday, sectorCatalysts, sectorTag, sizeSentence, withSize, type Catalyst } from "./catalysts.ts";
import { catalystSizeResults } from "./catalyst-size-results.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));

test("size maths: report move, volatility, typical move and the registered blend", () => {
  assert.ok(Math.abs((reportMove(100, 110) as number) - Math.log(1.1)) < 1e-12);
  assert.ok(Math.abs((reportMove(110, 100) as number) - Math.log(1.1)) < 1e-12);
  assert.equal(reportMove(0, 10), null);
  const closes = Array.from({ length: 22 }, (_, i) => 100 * Math.exp(0.01 * (i % 2 ? 1 : -1)));
  assert.ok(volOf(closes)! > 0.019 && volOf(closes)! < 0.022);
  assert.equal(volOf(closes.slice(0, 20)), null, "20 closes give only 19 returns");
  assert.deepEqual(typicalOf([0.01, 0.02, 0.03, 0.04, 0.05, 0.06, 0.07, 0.08, 0.5]), { m8: 0.055, m: 8 }, "only the last 8");
  // m = 4 and an equal prior give the same number back; no history gives c x V; no volatility gives M8.
  assert.ok(Math.abs(sizeScore(0.05, 4, 0.025, 2)! - 0.05) < 1e-12);
  assert.ok(Math.abs(sizeScore(null, 0, 0.02, 2)! - 0.04) < 1e-12);
  assert.equal(sizeScore(0.07, 5, null, 2), 0.07);
  assert.equal(sizeScore(null, 0, null, 2), null);
  const s = sizeScore(0.1, 8, 0.01, 2)!;
  assert.ok(s < 0.1 && s > 0.02, "shrunk toward the volatility prior");
  assert.ok(Math.abs(s - Math.sqrt((8 * 0.01 + 4 * 0.0004) / 12)) < 1e-12);
});

test("ranks, Spearman and the top-decile hit rate", () => {
  assert.deepEqual(ranks([10, 20, 20, 5]), [2, 3.5, 3.5, 1]);
  assert.equal(spearman([1, 2, 3, 4], [10, 20, 30, 40]), 1);
  assert.equal(spearman([1, 2, 3, 4], [4, 3, 2, 1]), -1);
  assert.equal(spearman([1, 1, 1], [1, 2, 3]), null);
  const x = Array.from({ length: 20 }, (_, i) => i);
  assert.equal(topDecileHit(x, x), 1);
  assert.equal(topDecileHit(x, x.map((v) => -v)), 0);
  assert.equal(topDecileHit(x.slice(0, 9), x.slice(0, 9)), null);
});

test("the judge: a score that tracks the move beats noisy parts; verdict words", () => {
  const rows: Scored[] = [];
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let q = 0; q < 12; q++)
    for (let i = 0; i < 40; i++) {
      const move = rnd();
      rows.push({ group: `20${10 + Math.floor(q / 4)}Q${(q % 4) + 1}`, move, score: move + 0.1 * rnd(), vol: move + 0.8 * rnd(), m8: move + 0.6 * rnd() });
    }
  const r = judge(rows);
  assert.equal(r.groups, 12);
  assert.ok(r.rho.score! > r.rho.m8! && r.rho.m8! > r.rho.vol!);
  assert.ok(r.partA && r.partB);
  assert.equal(judge(rows, 41).groups, 0, "groups under the minimum are dropped");
  assert.equal(verdictOf(true, true), "passed");
  assert.equal(verdictOf(false, true), "passed in part");
  assert.equal(verdictOf(false, false), "did not pass");
});

test("words: the plain sentence, the chip and percentages", () => {
  const row: SizeRow = [Math.log(1.041), 8, 0.02, Math.log(1.05), "2026-12-18", 0.04, 7.5, "2026-12-07"];
  const s = sizeOfRow(row)!;
  assert.equal(pctMove(Math.log(1.041)), "±4.1%");
  assert.equal(pctMove(Math.log(1.123)), "±12%");
  assert.equal(pctMove(null), "–");
  assert.equal(sizeWords(s), "typically moves ±4.1% (last 8), options imply ±5.0% to Dec 18");
  assert.equal(chipSize(s), "±4.1% typical");
  assert.equal(chipSize(sizeOfRow([null, 0, 0.02, null, null, 0.04, null, null])), "±4.1% expected");
  const c: Catalyst = { kind: "earnings", scope: "company", title: "Earnings", date: "2026-12-10", time: "after the close", confidence: "confirmed", source: "x", url: null };
  const [sized] = withSize([c], row);
  assert.equal(sizeSentence("AAPL", sized), "AAPL earnings Thu after close (confirmed): typically moves ±4.1% (last 8), options imply ±5.0% to Dec 18");
  assert.equal(chipText(sized, "2026-12-07"), "Earnings Thu after close · 3 days · ±4.1% typical");
  assert.equal(chipText(c, "2026-12-07"), "Earnings Thu after close · 3 days", "no size, no size words");
  assert.match(sized.title, /±4\.1% typical$/);
  // Only earnings take a size.
  const ex: Catalyst = { ...c, kind: "ex-dividend", title: "Ex-dividend" };
  assert.equal(withSize([ex], row)[0], ex);
  // catalystsFor carries it through.
  const list = catalystsFor({ from: "2026-12-07", rec: { symbol: "AAPL", earningsAt: "x", dividendsAt: null, earnings: { date: "2026-12-10", timing: "after the close", fiscalQuarter: null, consensus: null, confirmed: true, sources: [] }, dividends: null, split: null, ipoDate: null }, includeMarket: false, size: row });
  assert.equal(list[0].size?.m, 8);
});

test("ranking by expected size and the filters (kind, size, days ahead, under $10)", () => {
  const ev = (symbol: string, score: number | null, days: number, close: number | null, kind = "earnings"): SizedEvent => ({ symbol, kind, date: `2026-12-${String(7 + days).padStart(2, "0")}`, days, confidence: "estimated", size: score == null ? null : sizeOfRow([score, 8, 0.02, null, null, score, close, null]) });
  const list = [ev("A", 0.03, 1, 50), ev("B", 0.09, 5, 8), ev("C", null, 0, null), ev("D", 0.06, 2, 4), ev("E", null, 3, null, "lockup")];
  assert.deepEqual(rankBySize(list).map((e) => e.symbol), ["B", "D", "A", "C", "E"], "largest first; unknown last by date");
  assert.deepEqual(rankBySize(list, { minSize: 0.05 }).map((e) => e.symbol), ["B", "D"]);
  assert.deepEqual(rankBySize(list, { maxDays: 2 }).map((e) => e.symbol), ["D", "A", "C"]);
  assert.deepEqual(rankBySize(list, { under10: true }).map((e) => e.symbol), ["B", "D"]);
  assert.deepEqual(rankBySize(list, { kinds: ["lockup"] }).map((e) => e.symbol), ["E"]);
});

test("date confidence: confirmed only when two sources give the same day", () => {
  assert.equal(confidenceOfEarnings(["Nasdaq (Zacks)", "Finnhub"], ["2026-12-10", "2026-12-10"]), "confirmed");
  assert.equal(confidenceOfEarnings(["Nasdaq (Zacks)", "Finnhub"], ["2026-12-10", "2026-12-11"]), "estimated");
  assert.equal(confidenceOfEarnings(["Nasdaq (Zacks)"], ["2026-12-10"]), "estimated");
});

test("FDA advisory committee calendar (saved fda.gov answer): parsed, dated, routed to drug, device and tobacco names", () => {
  const json = JSON.parse(readFileSync(`${root}data/fixtures/fda-adcomm/calendar-2026-12-07.json`, "utf8")) as unknown;
  const all = parseFdaAdcomm(json, "2026-01-01");
  assert.ok(all.length >= 5);
  assert.ok(all.every((m, i) => i === 0 || all[i - 1].date <= m.date), "sorted by date");
  assert.ok(all.every((m) => !/<|\d{2}\/\d{2}\/\d{4}$/.test(m.title)), "no markup, no trailing date");
  const ahead = parseFdaAdcomm(json, "2026-12-07");
  assert.deepEqual(ahead.map((m) => [m.date, m.center]), [["2027-01-21", "tobacco"]]);
  assert.match(ahead[0].url!, /^https:\/\/www\.fda\.gov\/advisory-committees\//);
  assert.deepEqual(parseFdaAdcomm({ not: "a list" }, "2026-01-01"), []);
  assert.equal(sectorTag("Health Care", "Biotechnology: Pharmaceutical Preparations"), "biotech");
  assert.equal(sectorTag("Health Care", "Medical/Dental Instruments"), "devices");
  assert.equal(sectorTag("Consumer Staples", "Tobacco"), "tobacco");
  const derm = all.find((m) => /Dermatologic/.test(m.title))!;
  assert.equal(derm.center, "drugs");
  assert.equal(sectorCatalysts("biotech", "2026-10-25", 30, all).map((c) => c.date).join(), "2026-10-30");
  assert.equal(sectorCatalysts("devices", "2026-10-25", 30, all).length, 1, "the November device panel");
  assert.equal(sectorCatalysts("energy", "2026-10-25", 3, all).every((c) => c.kind !== "fda-adcomm"), true);
});

test("Nasdaq-100 annual reconstitution: announced the second Friday of December, effective the Monday after the third", () => {
  assert.equal(secondFriday(2026, 11), "2026-12-11");
  const recon = marketCatalysts("2026-12-07", 30).filter((c) => c.kind === "index-reconstitution");
  assert.deepEqual(recon.map((c) => c.date), ["2026-12-11", "2026-12-21"]);
  assert.ok(recon.every((c) => c.confidence === "computed"));
});

test("forward tally: running until 1,500 graded or the end date; too few groups then is too few to tell", () => {
  const rows: ForwardRow[] = [];
  for (let i = 0; i < 200; i++) {
    const move = (i % 37) / 100;
    rows.push({ written: "2026-12-07", symbol: `S${i}`, date: `2027-0${1 + (i % 3)}-15`, confirmed: i % 2 === 0, m8: move + 0.05, m: 8, vol: 0.02 + (i % 5) / 100, implied: i % 4 ? null : move, score: move + 0.01, move });
  }
  rows.push({ written: "2026-12-07", symbol: "X", date: "2027-01-15", confirmed: false, m8: null, m: 0, vol: null, implied: null, score: null });
  const t = forwardTally(rows, "2027-04-01");
  assert.equal(t.status, "running");
  assert.equal(t.written, 201);
  assert.equal(t.graded, 200);
  assert.equal(t.result?.groups, 3);
  assert.equal(t.withImplied, 50);
  assert.equal(forwardTally(rows, SIZE_RULE.forwardEnd).status, "too few to tell");
});

test("the history results file matches the register's parts and the site's verdict words", () => {
  const r = catalystSizeResults;
  assert.equal(r.registerId, "2026-12-07-catalyst-size-history");
  assert.equal(String(r.verdict), verdictOf(r.main.partA, r.main.partB));
  assert.deepEqual(r.parts.map((p) => p.ok), [r.main.partA, r.main.partB]);
  assert.ok(r.main.events > 1000);
});

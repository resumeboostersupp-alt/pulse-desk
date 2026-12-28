// The Swing setups tab's pure parts: what the page may claim, the filters, the forward record's grading and tally.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { swingHistory } from "./swing-results.ts";
import { FAMILIES } from "./swing-rules.ts";
import { afterCostLine, applyFilters, barsFromChart, familyStatus, gradeRow, prefilter, regimeLine, sectorWeak, stillOpen, summaryLine, tallyOf, type Candidate, type SwingDay, type SwingOutcome, type SwingView } from "./swing.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));

test("the history file is the registered test's, with every family, and nothing passed", () => {
  const reg = JSON.parse(readFileSync(`${root}research/register.json`, "utf8")).entries.map((e: { id: string }) => e.id);
  assert.ok(reg.includes(swingHistory.registerId));
  assert.deepEqual(swingHistory.families.map((f) => f.id), FAMILIES.map((f) => f.id));
  assert.equal(swingHistory.data.survivorsOnly, true);
  // The page's headline says no setup has an edge after costs: true only while no family passed.
  assert.ok(swingHistory.families.every((f) => f.verdict !== "passed"));
  for (const f of swingHistory.families) assert.equal(f.verdict, f.bars.a && f.bars.b && f.bars.c && f.bars.d ? "passed" : f.bars.d ? (f.random.drawsMeetingA / f.random.draws > 0.07 ? "void" : "did not pass") : "too few to tell");
});

test("Passed a test needs the history AND the forward record; history alone stays watching", () => {
  const h = (verdict: string) => ({ id: "P", verdict, full: { trades: 500, meanExcess: 0.01, meanNetR: 0.1, winRate: 0.55, worstTrade: -0.2, worstFall: -0.1 } });
  const fwd = (status: "running" | "passed" | "no edge" | "too few to tell") => ({ id: "P" as const, graded: 300, open: 0, winRate: 0.5, meanNetR: 0.1, meanExcess: 0.01, t: 2.5, halves: [0.01, 0.01] as [number, number], target: 0.2, stop: 0.1, status });
  assert.equal(familyStatus(h("passed"), fwd("passed")).passed, true);
  assert.equal(familyStatus(h("passed"), fwd("running")).passed, false);
  assert.equal(familyStatus(h("did not pass"), fwd("passed")).passed, false);
  assert.equal(familyStatus(undefined, undefined).label, "Not yet tested");
  assert.match(familyStatus(h("did not pass"), undefined).label, /No edge after costs/);
});

test("the after-cost line states the figure without an up or down call", () => {
  const line = afterCostLine({ id: "P", verdict: "did not pass", full: { trades: 81592, meanExcess: -0.005, meanNetR: -0.05, winRate: 0.47, worstTrade: -0.9, worstFall: -1.1 } });
  assert.equal(line, "81,592 past trades: 0.50% behind SPY a trade after a 0.5% round trip.");
  assert.doesNotMatch(line, /\b(buy|sell|up|down)\b/i);
});

const cand = (over: Partial<Candidate>): Candidate => ({ s: "X", n: "X Co", sec: "Technology", fam: "P", day: "2026-12-09", close: 50, atr: 1, stop: 48, target: 53, rr: 1.5, dv: 50e6, earn: null, earnRead: true, why: "", ...over });

test("filters: family, sector, price band, liquidity and stop distance", () => {
  const rows = [cand({ s: "A" }), cand({ s: "B", fam: "G", close: 150, stop: 130, sec: "Finance", dv: 600e6 }), cand({ s: "C", close: 10, stop: 9.6, dv: 25e6 })];
  const f = { fam: "any", sec: "", price: "any", liq: "any", stop: "any" } as const;
  assert.deepEqual(applyFilters(rows, { ...f, fam: "G" }).map((r) => r.s), ["B"]);
  assert.deepEqual(applyFilters(rows, { ...f, sec: "finance" }).map((r) => r.s), ["B"]);
  assert.deepEqual(applyFilters(rows, { ...f, price: "5-20" }).map((r) => r.s), ["C"]);
  assert.deepEqual(applyFilters(rows, { ...f, liq: "500m" }).map((r) => r.s), ["B"]);
  assert.deepEqual(applyFilters(rows, { ...f, stop: "near" }).map((r) => r.s), ["A", "C"]);
  assert.deepEqual(applyFilters(rows, { ...f, stop: "far" }).map((r) => r.s), ["B"]);
});

test("summary and backdrop lines", () => {
  assert.match(summaryLine(null), /No list yet/);
  const view = { day: "2026-12-09", complete: true, prefiltered: 3, read: 3, notRead: 0, candidates: [cand({}), cand({ s: "Y" }), cand({ s: "Z", fam: "RS" })] } as unknown as SwingView;
  assert.equal(summaryLine(view), "3 setups fired after the close of 2026-12-09: 2 pullback in an uptrend, 1 relative-strength leader.");
  assert.equal(regimeLine({ breadth50: 0.58, median20: 0.01, spyAbove200: true, spyVol20: 0.11, spyRet20: 0.02 }), "SPY above its 200-day average; SPY's 20-day swing 11% a year (calm); 58% of stocks above their 50-day average");
  assert.deepEqual(sectorWeak({ Energy: -0.06 }, "Energy", 0.0), { weak: true, move: -0.06 });
  assert.deepEqual(sectorWeak({ Energy: -0.01 }, "Energy", 0.0), { weak: false, move: -0.01 });
});

test("the prefilter names the families a stock's closes are too short for", () => {
  const close = Array.from({ length: 70 }, () => 10);
  const days = close.map((_, i) => `2026-0${1 + Math.floor(i / 28)}-${String(1 + (i % 28)).padStart(2, "0")}`);
  const p = prefilter(close, days, new Map(days.map((d) => [d, 400])));
  assert.deepEqual(p.short.sort(), ["P", "V"]);
  assert.deepEqual(p.hits, []);
});

test("a chart becomes bars; a bar without a volume is dropped", () => {
  const json = { chart: { result: [{ timestamp: [1765290600, 1765377000], indicators: { quote: [{ open: [10, 11], high: [10.5, 11.5], low: [9.5, 10.5], close: [10, 11], volume: [100, null] }] } }] } };
  const b = barsFromChart(json)!;
  assert.equal(b.days.length, 1);
  assert.equal(b.close[0], 10);
});

test("grading and the overlap rule follow the history's trade rule", () => {
  const days = ["d0", "d1", "d2", "d3", "d4", "d5", "d6", "d7"];
  const spy = new Map(days.map((d) => [d, 100]));
  // P holds 5: entry close(d1) = 100, ATR 1: stop 98, target 103; d3 reaches 103.
  const g = gradeRow(["X", "P", 99, 1, "Tech"], days, [99, 100, 101, 103, 90, 90, 90, 90], spy)!;
  assert.deepEqual(g.slice(0, 5), ["X", "P", "d1", "d3", "T"]);
  assert.ok(Math.abs(g[5] - (0.03 - 0.005)) < 1e-9);
  // Open on the entry session and until the stop or target; on the exit session itself still counted open (as history).
  const c = [99, 100, 101, 103, 90, 90, 90, 90];
  assert.equal(stillOpen("d0", 1, 5, days, c, "d1"), true);
  assert.equal(stillOpen("d0", 1, 5, days, c, "d2"), true);
  assert.equal(stillOpen("d0", 1, 5, days, c, "d3"), true);
  assert.equal(stillOpen("d0", 1, 5, days, c, "d4"), false);
});

test("the forward tally stays 'running' until 300 trades or the judging day, then needs t >= 2 and both halves", () => {
  const rec = (day: string, n: number): SwingDay => ({ day, version: 1, writtenAt: "", rows: Array.from({ length: n }, (_, i) => [`S${i}`, "P", 10, 1, "T"]), skippedOpen: 0, notRead: 0 });
  const out = (day: string, n: number, ex: (i: number) => number): SwingOutcome => ({ gradedAt: "", missing: 0, trades: Array.from({ length: n }, (_, i) => [`S${i}`, "P", day, day, "W", ex(i), ex(i) * 10, 0, ex(i)]) });
  const weeks: Array<{ rec: SwingDay; out: SwingOutcome | null }> = [];
  for (let w = 0; w < 40; w++) {
    const day = new Date(Date.UTC(2027, 0, 4 + 7 * w)).toISOString().slice(0, 10);
    weeks.push({ rec: rec(day, 10), out: out(day, 10, (i) => 0.01 + (i % 2 ? 0.004 : -0.004) + (w % 3) * 0.001) });
  }
  const running = tallyOf(weeks.slice(0, 20), "2027-06-01");
  assert.equal(running.families.find((f) => f.id === "P")?.status, "running");
  const judged = tallyOf(weeks, "2027-12-31");
  const p = judged.families.find((f) => f.id === "P")!;
  assert.equal(p.graded, 400);
  assert.equal(p.status, "passed");
  assert.equal(judged.families.find((f) => f.id === "V")?.status, "too few to tell");
  weeks.push({ rec: rec("2027-12-20", 2), out: null });
  assert.equal(tallyOf(weeks, "2027-12-31").families.find((f) => f.id === "P")?.open, 2);
});

test("the setups folded away are the two whose stored test is clearly behind SPY, read from the record", async () => {
  const { clearlyBehindSpy } = await import("./swing.ts");
  const { swingHistory } = await import("./swing-results.ts");
  assert.deepEqual(swingHistory.families.filter((f) => clearlyBehindSpy(f)).map((f) => f.id), ["P", "RS"]);
  assert.equal(clearlyBehindSpy({ halves: [{ nw: { t: -1.4 } }, { nw: { t: -1.4 } }] }), false, "just short of two standard errors");
  assert.equal(clearlyBehindSpy({ halves: [{ nw: { t: -1.5 } }, { nw: { t: -1.5 } }] }), true);
  assert.equal(clearlyBehindSpy({ halves: [{ nw: { t: 5 } }, { nw: { t: 5 } }] }), false, "ahead is not behind");
  assert.equal(clearlyBehindSpy({ halves: [{ nw: { t: -9 } }] }), false, "one half is not enough");
  assert.equal(clearlyBehindSpy(undefined), false);
});

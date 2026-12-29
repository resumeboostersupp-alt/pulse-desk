// tests2: the reader of stored rows, on made-up rows shaped like the real ones.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { afterItsClose, readRow, SESSIONS, timesOf, type StoredRow } from "./rows.ts";

const row = (kind: string, slot: string, made_at: string, detail: unknown): StoredRow => ({ kind, subject: "ABC", slot, made_at, detail });
const problems = (r: StoredRow) => readRow(r).findings.map((f) => `${f.kind}: ${f.problem}`);

test("clean rows of ten shapes pass", () => {
  const clean = [
    row("m5-vol", "2026-12-15", "2026-12-15 22:05:01.5+00", { v: 1, day: "2026-12-15", madeAt: "2026-12-15T22:05:01.400Z" }),
    row("m5-vol", "2026-12-24", "2026-12-24T18:20:00+00:00", { day: "2026-12-24", madeAt: "2026-12-24T18:20:00Z" }),
    row("crowd", "2026-12-20", "2026-12-20T14:00:00Z", { priceAt: "2026-12-20T13:59:50Z", forecastAt: "2026-12-20T13:30:00Z", injAt: "2026-12-20T13:00:00Z", kickoffAt: "2026-12-20T18:00:00Z", nbmCycle: "2026-12-20T12:00:00Z", correctionDays: { newest: "2026-12-18" }, runs: { gfs: ["2026-12-20T00:00:00Z"], ecmwf: ["2026-12-20T00:00:00Z"], icon: ["2026-12-20T06:00:00Z"] } }),
    row("buying-window", "2026-12-18|breakout-trend-futures", "2026-12-18T22:32:41Z", { opened: "2026-12-18", endsOn: "2027-03-18" }),
    row("coin-drivers-day", "2026-12-19", "2026-12-20T00:09:00Z", { day: "2026-12-19", writtenAt: "2026-12-20T00:09:00Z" }),
    row("explosive4-day", "2026-12-18", "2026-12-20T00:30:00Z", { day: "2026-12-18", rows: [["GC", "GC=F", 0.1, 1, 2, "2026-12-18"], ["BTC", "BTC-USD", 0.1, 1, 2, "2026-12-19"]] }),
    row("props-book", "2026-12-19T06:00", "2026-12-19T06:00:46Z", { bookAt: "2026-12-19T06:00:40Z", kalshiAt: 1797660041000, kickoff: "2026-12-20T18:00:00Z" }),
    row("squeeze-v3-day", "2026-12-28", "2026-12-28T23:03:00Z", { day: "2026-12-28", siDate: "2026-12-15", siFirstSeen: "2026-12-24T21:20:00Z", writtenAt: "2026-12-28T23:03:00Z" }),
    row("cheap-growth-g", "2026-12-14", "2026-12-14T21:48:00Z", { day: "2026-12-14", figuresReadAt: "2026-12-14T20:40:00Z", facts: { cash: 2_197_952_000, latestEnd: "2026-09-30" } }),
    row("halt", "2026-12-02T10:09:00.218", "2026-12-02T21:52:54Z", { haltAt: "2026-12-02T15:09:00Z", resumption: { at: "2026-12-14T13:00:00Z" }, resumptionFirstSeen: "2026-12-14T13:31:30Z" }),
  ];
  for (const r of clean) {
    const x = readRow(r);
    assert.deepEqual([x.findings, x.unnamed], [[], []], r.kind);
  }
});

test("twelve planted mistakes in the same shapes are each caught", () => {
  const bad: Array<[StoredRow, string]> = [
    [row("m5-vol", "2026-12-21", "2026-12-23T13:50:12Z", { day: "2026-12-21", madeAt: "2026-12-23T13:50:12Z" }), "row: too late"],
    [row("m5-vol", "2026-12-15", "2026-12-15T20:30:00Z", { day: "2026-12-15", madeAt: "2026-12-15T20:30:00Z" }), "close: too late"],
    [row("signals1-day", "2026-12-24", "2026-12-28T14:32:00Z", { day: "2026-12-24" }), "row: too late"],
    [row("crowd", "2026-12-20", "2026-12-20T14:00:00Z", { injAt: "2026-12-20T14:20:00Z" }), "injury report: too late"],
    [row("crowd", "2026-12-20", "2026-12-20T14:00:00Z", { priceAt: "2026-12-20T14:02:00Z" }), "quote: too late"],
    [row("crowd", "2026-12-20", "2026-12-20T14:00:00Z", { nbmCycle: "2026-12-20T13:30:00Z" }), "forecast: too late"],
    [row("wx-morning", "2026-12-20", "2026-12-20T14:00:00Z", { runs: { ecmwf: ["2026-12-20T12:00:00Z"] } }), "forecast: too late"],
    [row("crowd", "2026-12-20", "2026-12-20T14:00:00Z", { correctionDays: { newest: "2026-12-20" } }), "daily climate report: too late"],
    [row("crowd", "2026-12-20", "2026-12-20T14:00:00Z", { obsLatestAt: "2026-12-20T14:10:00Z" }), "station reading: too late"],
    [row("squeeze-v3-day", "2026-12-28", "2026-12-28T23:03:00Z", { siDate: "2026-12-24" }), "short interest: too late"],
    [row("c4-explode", "2026-12-24:2027-01-26", "2026-12-24T21:39:00Z", { reportDate: "2027-01-26", dilution: { date: "2026-12-24" } }), "filing: too late"],
    [row("btc15", "2026-12-27T22:00:00.000Z", "2026-12-27T21:45:55Z", { kxPast: [{ close: "2026-12-27T22:00:00Z" }] }), "settlement: too late"],
  ];
  for (const [r, want] of bad) assert.deepEqual(problems(r), [want], `${r.kind} ${r.slot} ${JSON.stringify(r.detail)}`);
});

test("a time in a place nobody has named is said, not passed over", () => {
  assert.deepEqual(readRow(row("crowd", "2026-12-20", "2026-12-20T14:00:00Z", { brandNew: { seenAt: "2026-12-20T13:00:00Z" } })).unnamed, [".brandNew.seenAt"]);
});

test("what came out after the close a record counts from is named apart", () => {
  assert.deepEqual(afterItsClose(row("squeeze-v3-day", "2026-12-24", "2026-12-24T23:00:00Z", { siFirstSeen: "2026-12-24T21:20:00Z" })), [".siFirstSeen"]);
  assert.deepEqual(afterItsClose(row("squeeze-v3-day", "2026-12-28", "2026-12-28T23:00:00Z", { siFirstSeen: "2026-12-24T21:20:00Z" })), []);
  assert.deepEqual(afterItsClose(row("cheap-growth-g", "2026-12-14", "2026-12-14T21:48:00Z", { figuresReadAt: "2026-12-14T21:40:00Z" })), [".figuresReadAt"]);
});

test("nothing here can hold how a row ended, and the walk folds names", () => {
  const src = readFileSync(new URL("./rows.ts", import.meta.url), "utf8").replace(/\/\/.*|\/\*[\s\S]*?\*\//g, "");
  assert.ok(!/\b(graded_at|outcome|hit)\b/.test(src));
  assert.deepEqual(timesOf({ facts: { ABC: { ttm: 2_000_000_000 } }, list: ["2026-12-01"] }), [{ path: ".facts.{}.ttm", value: 2_000_000_000 }, { path: ".list[]", value: "2026-12-01" }]);
  assert.ok(Object.keys(SESSIONS).length > 45);
});

test("two places the first full read found unnamed: an insider trade's own list, and the day of the options file", () => {
  const trade = ["A Person", "Director", "2026-12-10", "buy", 100, 12.5, "2026-12-14T21:00:00Z"];
  assert.deepEqual(readRow(row("analyst-insider", "2026-12-14", "2026-12-14T21:00:10Z", { newTrades: [trade] })), { findings: [], inputs: 2, unnamed: [], evening: false });
  assert.equal(readRow(row("analyst-insider", "2026-12-14", "2026-12-14T21:00:10Z", { newTrades: [[...trade.slice(0, 6), "2026-12-14T23:00:00Z"]] })).findings.length, 1);
  assert.deepEqual(readRow(row("big-calls-base", "2026-12-14", "2026-12-15T02:00:00Z", { occDay: "2026-12-14" })).unnamed, []);
  assert.equal(readRow(row("big-calls-base", "2026-12-14", "2026-12-14T21:30:00Z", { occDay: "2026-12-14" })).findings.length, 1);
});

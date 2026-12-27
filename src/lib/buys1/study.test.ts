// buys1: the pure study code does what its three register entries say. Each test fails when the rule it names is broken.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import * as B from "./study.ts";
import { indicatorRule, type Facts } from "../signals/asset-signal.ts";

const row = (o: Partial<B.Row> = {}): B.Row => ({ q: 0, close: 50, dv: 5e7, vol: 0.3, volBand: 1, c: [true, true, true, true, true], buy: true, strong: false, fromHigh: -0.02, lag: 1, sector: "Energy", net: { 20: 0.01 }, ...o });
const mk: B.Market = { above200: true, up63: true, vol20: false };
const all: B.Period = { from: "0000", to: "9999" };

test("the entries hold 47 cells: 37 buckets and 10 conditions, every id once", () => {
  const c = B.cellsOf();
  assert.equal(c.length, 47);
  assert.equal(c.filter((x) => x.group === "bucket").length, 37);
  assert.equal(new Set(c.map((x) => x.id)).size, 47);
});

test("the dollar-volume, price, volatility and distance buckets split the stocks once each", () => {
  for (const g of ["dv-", "price-", "vol-", "high-"]) {
    const cs = B.cellsOf().filter((c) => c.id.startsWith(g));
    for (const r of [row({ dv: 1e6, close: 2, volBand: 0, fromHigh: 0 }), row({ dv: 5e6, close: 5, fromHigh: -0.03 }), row({ dv: 1e9, close: 900, volBand: 2, fromHigh: -0.6 })]) assert.equal(cs.filter((c) => c.b(r)).length, 1, `${g} ${JSON.stringify(r)}`);
  }
});

test("the five conditions are the Signal card's own five", () => {
  const f = { trend: "up", rsi: 55, macdUp: true, rel3m: 0.1, jump: null, cross: null, macdCross: null } as unknown as Facts;
  assert.equal(indicatorRule(f, 300)?.reading, "buy");
  for (const bad of [{ trend: "mixed" }, { rsi: 75 }, { macdUp: false }, { rel3m: -0.1 }]) assert.notEqual(indicatorRule({ ...f, ...bad } as Facts, 300)?.reading, "buy");
  assert.equal(B.CONDITION_NAMES.length, 5);
});

test("a condition's ADDS side B is the names where only that condition fails", () => {
  const c = B.cellsOf().find((x) => x.id === "adds-2")!;
  assert.ok(c.b(row({ buy: false, c: [true, true, false, true, true] })));
  assert.ok(!c.b(row({ buy: false, c: [true, false, false, true, true] })));
  assert.ok(!c.b(row()));
});

test("a cell's gap is the date mean of A minus B, with thin dates and dates outside the period left out", () => {
  const cell = B.cellsOf()[0];
  const day = (d: string, up: number): B.DateRows => ({ day: d, m: 0, market: mk, rows: [...Array.from({ length: 5 }, () => row({ net: { 20: up } })), ...Array.from({ length: 5 }, () => row({ buy: false, net: { 20: 0 } }))] });
  const thin: B.DateRows = { day: "2020-05-04", m: 0, market: mk, rows: [row({ net: { 20: 9 } }), row({ buy: false })] };
  const s = B.cellStat([day("2020-05-01", 0.02), day("2020-05-02", 0.04), day("2020-05-03", 0.06), thin, day("2021-01-01", 9)], cell, 20, { from: "2020-01-01", to: "2020-12-31" });
  assert.equal(s.dates, 3);
  assert.equal(s.gap, 0.02);
  assert.equal(s.hit, 1);
  assert.equal(s.baseHit, 0.5);
});

const stat = (o: Partial<B.CellStat> = {}): B.CellStat => ({ dates: 100, names: 1000, gap: 0.01, t: 3, p: 0.001, net: 0.01, hit: 0.5, baseHit: 0.4, ...o });
test("a cell helps only when both periods, both later halves, the correction and SPY all agree", () => {
  const ok = stat();
  assert.equal(B.cellVerdict("bucket", ok, ok, ok, ok, 0.01), "helps");
  assert.equal(B.cellVerdict("bucket", stat({ t: 1.9 }), ok, ok, ok, 0.01), "no evidence");
  assert.equal(B.cellVerdict("bucket", ok, stat({ t: 1.9 }), ok, ok, 0.01), "no evidence");
  assert.equal(B.cellVerdict("bucket", ok, ok, ok, stat({ gap: -0.01 }), 0.01), "no evidence");
  assert.equal(B.cellVerdict("bucket", ok, ok, ok, ok, 0.06), "no evidence");
  assert.equal(B.cellVerdict("bucket", ok, stat({ net: -0.01 }), ok, ok, 0.01), "no evidence");
  assert.equal(B.cellVerdict("condition", ok, stat({ net: -0.01 }), ok, ok, 0.01), "helps");
  const bad = stat({ gap: -0.01, t: -3 });
  assert.equal(B.cellVerdict("bucket", bad, bad, bad, bad, 0.01), "hurts");
  assert.equal(B.cellVerdict("bucket", stat({ dates: 39 }), ok, ok, ok, 0.01), "too few");
});

test("sixteen stricter candidates; every one is a tradable BUY that is not a likely laggard", () => {
  assert.equal(B.CANDIDATES.length, 16);
  assert.equal(B.CANDIDATES[0].id, "BASE");
  assert.ok(B.meets(row(), mk, []));
  for (const bad of [{ buy: false }, { close: 4.99 }, { dv: 1.9e7 }, { lag: 0 as const }, { lag: null }]) assert.ok(!B.meets(row(bad), mk, []), JSON.stringify(bad));
  assert.ok(!B.meets(row(), mk, ["STRONG"]));
  assert.ok(!B.meets(row({ vol: 0.36 }), mk, ["CALM"]));
  assert.ok(!B.meets(row(), { ...mk, above200: false }, ["MARKET"]));
  assert.ok(!B.meets(row({ fromHigh: -0.06 }), mk, ["HIGH"]));
});

test("a date with no name is no call: counted, and in neither mean", () => {
  const d = (day: string, buy: boolean): B.DateRows => ({ day, m: 0, market: mk, rows: [row({ buy, net: { 20: 0.03 } }), row({ buy: false, net: { 20: 0.01 } })] });
  const s = B.strictStat([d("2020-05-01", true), d("2020-05-08", false), d("2020-05-15", true)], (r, m) => B.meets(r, m, []), 20, all);
  assert.equal(s.dates, 2);
  assert.equal(s.noCall, 1);
  assert.equal(s.spy.mean, 0.03);
  assert.equal(s.any.mean, 0.01);
});

test("the choice takes the highest smaller t and the simpler rule on a tie; a rule with few dates is not chosen", () => {
  const s = (a: number, b: number, dates = 100) => ({ dates, spy: { mean: 0, t: a, p: 0 }, any: { mean: 0, t: b, p: 0 } }) as unknown as B.StrictStat;
  const [base, one, two] = [B.CANDIDATES[0], B.CANDIDATES[1], B.CANDIDATES[2]];
  assert.equal(B.chooseStrict([{ c: base, s: s(5, 0.1) }, { c: one, s: s(1, 1.1) }])?.id, one.id);
  assert.equal(B.chooseStrict([{ c: one, s: s(1, 1) }, { c: base, s: s(1, 1) }])?.id, "BASE");
  assert.equal(B.chooseStrict([{ c: base, s: s(1, 1) }, { c: two, s: s(9, 9, 59) }])?.id, "BASE");
});

test("the adjusted p counts every other cell of the register", () => {
  const r = B.adjusted(Array.from({ length: 599 }, () => 1), [0.0001]);
  assert.equal(r.m, 600);
  assert.ok(Math.abs(r.adj[0] - 0.06) < 1e-9);
});

test("the placebo reads the same dates and names a rule's share of random draws", () => {
  const rows = Array.from({ length: 40 }, (_, i) => row({ buy: i < 5, net: { 20: i < 5 ? 0.5 : 0 } }));
  assert.equal(B.strictPlacebo([{ day: "2021-01-04", m: 0, market: mk, rows }], (r, m) => B.meets(r, m, []), 20, all, 200), 0);
});

test("the numbers are the register's", () => {
  const e = (JSON.parse(readFileSync(fileURLToPath(new URL("../../../research/register.json", import.meta.url)), "utf8")) as { entries: Array<{ id: string; [k: string]: unknown }> }).entries;
  const text = (id: string) => JSON.stringify(e.find((x) => x.id === id));
  for (const id of Object.values(B.IDS_B1)) assert.ok(text(id), id);
  assert.match(text(B.IDS_B1.why), /decision dates to 2019-12-31\. CONFIRMATION: 2020-04-01/);
  assert.match(text(B.IDS_B1.attack), /blocks of 8 dates .* 10,000 resamples \(seed 20261228\)/);
  assert.match(text(B.IDS_B1.strict), /35% a year or less.*within 5% of the 52-week high/);
  assert.deepEqual([B.B1.discoveryTo, B.B1.confirmFrom, B.B1.attack.bootBlock, B.B1.attack.boot, B.B1.calmVol, B.B1.nearHigh], ["2019-12-31", "2020-04-01", 8, 10000, 0.35, 0.05]);
});

test("the share of failed names that brings a gain to zero", () => {
  assert.ok(Math.abs((B.breakEvenShare(0.03) ?? 0) - 0.03 / 0.63) < 1e-12);
  assert.equal(B.breakEvenShare(-0.01), null);
});

// buys5: the filing-day test's pure parts do what its register entry says. Each test fails when the rule it names is broken.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import * as S from "./study.ts";
import type { BlockStat } from "../learn/buys2.ts";

test("the numbers are the entry's own", () => {
  const e = JSON.parse(readFileSync(fileURLToPath(new URL("../../../research/register.json", import.meta.url)), "utf8")).entries.find((x: { id: string }) => x.id === S.ID5);
  assert.match(e.event, /nearest to 364 days before, within 40 days/);
  assert.match(e.event, /-5 or lower.*\+5 or higher.*2020-03-01 to 2020-08-15/s);
  assert.match(e.universe, /\$5 or more.*\$20M or more/s);
  assert.match(e.statistic, /fewer than 10 events/);
  assert.match(e.passRule, /8 or more blocks.*under 5% of 200 placebo paths.*-0\.5 points or lower/s);
  assert.match(e.placebo, /seed 20261228/);
  const B = S.B5;
  assert.deepEqual([B.cut, B.matchDays, B.minClose, B.minDollarVol, B.minBlockEvents, B.minBlocks, B.paths, B.seed, B.avoidGap, B.cost], [5, 40, 5, 2e7, 10, 8, 200, 20261228, 0.005, 0.005]);
  assert.deepEqual([...B.horizons], [20, 60, 120]);
});

test("a filing is compared with the company's own filing nearest to a year before, and only with an earlier one", () => {
  const s = S.shiftsOf(["2022-05-05T16:30:00Z", "2022-08-04T16:30:00Z", "2023-04-28T08:00:00Z", "2023-08-10T17:00:00Z"]);
  assert.deepEqual(s.map((x) => [x.t.slice(0, 10), x.shift]), [["2023-04-28", -6], ["2023-08-10", 7]]);
  assert.deepEqual(s.map((x) => S.armOf(x.shift)), ["EARLY", "LATE"]);
  assert.deepEqual([S.armOf(-5), S.armOf(-4), S.armOf(4), S.armOf(5)], ["EARLY", null, null, "LATE"]);
  assert.deepEqual(S.shiftsOf(["2022-05-05T16:30:00Z", "2023-06-20T16:30:00Z"]), [], "more than 40 days off is no comparison");
});

test("filings under the pandemic's extra time are marked on either side of the comparison", () => {
  const s = S.shiftsOf(["2019-05-09T16:30:00Z", "2020-06-15T16:30:00Z", "2021-05-20T16:30:00Z", "2022-05-19T16:30:00Z"]);
  assert.deepEqual(s.map((x) => [x.t.slice(0, 4), x.pandemic]), [["2020", true], ["2021", true], ["2022", false]]);
});

test("entry is the first session that opens after the acceptance time", () => {
  const m = ["2023-04-27", "2023-04-28", "2023-05-01"];
  assert.equal(S.entryIndex(m, "2023-04-28T06:05:00Z"), 1, "before the open: that day");
  assert.equal(S.entryIndex(m, "2023-04-28T09:30:00Z"), 2, "at the open: the next session");
  assert.equal(S.entryIndex(m, "2023-04-28T16:30:00Z"), 2);
  assert.equal(S.entryIndex(m, "2023-04-29T10:00:00Z"), 2, "a Saturday: Monday");
});

test("events are pooled in blocks of the holding period and thin blocks are dropped", () => {
  const evs = [...Array.from({ length: 10 }, () => ({ m: 105, d: 0.02, g: 0.01 })), ...Array.from({ length: 9 }, () => ({ m: 125, d: 9, g: 9 })), ...Array.from({ length: 30 }, () => ({ m: 141, d: -0.02, g: 0 }))];
  const b = S.eventBlocks(evs, "d", 20, 100);
  assert.equal(b.length, 2);
  assert.ok(Math.abs(b[0] - 0.02) < 1e-12 && Math.abs(b[1] + 0.02) < 1e-12);
  assert.deepEqual(S.spaced([{ m: 80 }, { m: 10 }, { m: 69 }], 60).map((x) => x.m), [10, 80]);
});

test("the late side is turned round with its cost given back; the early side is left alone", () => {
  const [l] = S.sided("LATE", [{ m: 1, d: -0.025, g: -0.01 }]);
  assert.ok(Math.abs(l.d - 0.02) < 1e-12 && Math.abs(l.g - 0.01) < 1e-12);
  assert.deepEqual(S.sided("EARLY", [{ m: 1, d: -0.025, g: -0.01 }]), [{ m: 1, d: -0.025, g: -0.01 }]);
});

test("the thirds split a session's companies by dollar volume", () => {
  assert.deepEqual([...S.thirds([50, 10, 90, 20, 70, 30])], [1, 0, 2, 0, 2, 1]);
});

const st = (o: Partial<BlockStat> = {}): BlockStat => ({ blocks: 30, mean: 0.01, t: 4, p: 0.0001, firstHalf: 0.01, secondHalf: 0.01, ...o });
test("a pass needs every condition", () => {
  const ok: S.Judged = { arm: "LATE", confD: st(), confG: st(), discG: st(), placebo: 0 };
  assert.equal(S.verdict5(ok, 0.04).verdict, "passed");
  assert.equal(S.verdict5(ok, 0.06).verdict, "did not pass");
  assert.match(S.verdict5({ ...ok, confG: st({ mean: 0.004 }) }, 0.01).why, /less than one round trip/);
  assert.equal(S.verdict5({ ...ok, arm: "EARLY", confG: st({ mean: 0.004 }) }, 0.01).verdict, "passed", "the half-point bar is the late side's");
  for (const bad of [{ confD: st({ t: 1.9 }) }, { confG: st({ t: 1.9 }) }, { confG: st({ secondHalf: -0.001 }) }, { discG: st({ mean: -0.001 }) }, { placebo: 0.05 }, { placebo: null }]) assert.equal(S.verdict5({ ...ok, ...bad }, 0.01).verdict, "did not pass", JSON.stringify(bad));
  const few = { ...ok, confD: st({ blocks: 7 }) };
  assert.equal(S.verdict5(few, 0.01).verdict, "too few to tell");
  assert.equal(S.cellP5(few), 1);
});

test("the ledger's words turn the late side back: below zero means the late filers trailed", async () => {
  const [{ buys5Results: r }, w] = await Promise.all([import("./results.ts"), import("./words.ts")]);
  assert.ok(r);
  const c = r.cells.find((x: { arm: string; h: number }) => x.arm === "LATE" && x.h === 60), per = c.confirmation;
  assert.equal(Math.sign(per.d.mean), -Math.sign(per.netPerEvent), "stored block means of the late side are turned round");
  const out = w.filingDayLedger();
  assert.equal(out.verdict, r.verdict);
  assert.match(out.said, new RegExp(`later than a year before, 60 sessions: ${per.d.mean > 0 ? "-" : "\\+"}${Math.abs(per.d.mean * 100).toFixed(2)}% against SPY before costs`));
  assert.ok(!/NaN|undefined|Infinity/.test(out.said));
});

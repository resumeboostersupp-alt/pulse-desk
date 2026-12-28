// buys4: the pure study code does what its two register entries say. Each test fails when the rule it names is broken.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import * as S from "./study.ts";

const row = (o: Partial<S.Row4> = {}): S.Row4 => ({ q: 0, close: 50, dv: 5e7, vol: 0.3, volBand: 1, c: [true, true, true, true, true], buy: true, strong: false, fromHigh: -0.02, lag: 1, sector: "Energy", net: { 20: 0.01, 120: 0.01 }, chance120: 0.5, ...o });
const date = (k: number, rows: S.Row4[], market = { above200: true, up63: true, vol20: false }): S.Date4 => ({ day: `2021-${String(1 + Math.floor(k / 28)).padStart(2, "0")}-${String(1 + (k % 28)).padStart(2, "0")}`, m: 1000 + 5 * k, market, rows });
const all = { from: "0000", to: "9999" };
/** 100 stocks with chances 0.00 to 0.99; every tenth is a BUY unless told otherwise; the lowest lose. */
const field = (buy: (i: number) => boolean = (i) => i % 10 === 5) => Array.from({ length: 100 }, (_, i) => row({ q: i, buy: buy(i), chance120: i / 100, net: { 20: i / 1000, 120: i < 10 ? -0.5 : 0.1 } }));

test("the numbers are the entries' own", () => {
  const es = JSON.parse(readFileSync(fileURLToPath(new URL("../../../research/register.json", import.meta.url)), "utf8")).entries as Array<Record<string, string>>;
  const v = es.find((e) => e.id === S.IDS_B4.veto)!, n = es.find((e) => e.id === S.IDS_B4.noCall)!;
  assert.match(v.passRule, /8 or more blocks.*0\.25 points or more.*500 random removals.*seed 20261230/s);
  assert.match(n.passRule, /40 or more silent dates in 5 or more spells.*1,000 circular shifts.*seed 20261231/s);
  assert.deepEqual([S.B4.veto.minBlocks, S.B4.veto.minGain, S.B4.veto.paths, S.B4.veto.seed], [8, 0.0025, 500, 20261230]);
  assert.deepEqual([S.B4.noCall.confirmSilent, S.B4.noCall.confirmSpells, S.B4.noCall.shifts, S.B4.noCall.seed], [40, 5, 1000, 20261231]);
  assert.deepEqual((n.candidates as unknown as string[]).map((c) => c.split(":")[0]), [...S.NO_CALL_IDS]);
});

test("the cut is taken over every eligible stock, not over the BUYs, and needs 100 chances", () => {
  assert.equal(S.cutOf(date(0, field()), 0.1), 0.1);
  assert.equal(S.cutOf(date(0, field().slice(1)), 0.1), null);
  const [d] = S.vetoDates([date(0, field())], 0.1, 120, all);
  assert.deepEqual([d.pool, d.left, d.kept.length, d.out.length, d.any.length], [10, 1, 9, 1, 100]);
});

test("a BUY with no outcome is counted but enters no mean; a BUY with no chance is not in the pool", () => {
  const rows = field();
  rows[5].net = { 20: 0, 120: NaN };
  rows[15].chance120 = null;
  rows.push(row({ q: 100, buy: false, chance120: 0.999 }));
  const [d] = S.vetoDates([date(0, rows)], 0.1, 120, all);
  assert.deepEqual([d.pool, d.left, d.all.length, d.out.length], [9, 1, 8, 0]);
});

test("the gain is the kept BUYs' mean less every BUY's", () => {
  const ds = S.vetoDates(Array.from({ length: 48 }, (_, k) => date(k, field())), 0.1, 120, all);
  const s = S.vetoStat(ds, 120);
  assert.ok(Math.abs(s.gain.mean! - (0.1 - (0.9 - 0.5) / 10)) < 1e-12);
  assert.equal(s.gain.blocks, 2);
  assert.equal(s.share, 0.1);
  assert.ok(S.vetoPlacebo(ds, 120, 200)! < 0.02, "random removals must not reach the best removal");
});

test("the wider cut is chosen by t, ties to the smaller, and never L10", () => {
  assert.equal(S.chooseCut([{ q: 0.1, t: 9 }, { q: 0.2, t: 1 }, { q: 0.3, t: 1 }, { q: 0.5, t: 0.5 }]), 0.2);
  assert.equal(S.chooseCut([{ q: 0.1, t: 9 }, { q: 0.2, t: null }]), null);
});

test("a clear but tiny gain does not pass, and too few stretches cannot", () => {
  const s = (mean: number, blocks = 12) => ({ gain: { blocks, mean, t: 5, p: 0.0001, firstHalf: mean, secondHalf: mean } }) as unknown as S.VetoStat;
  assert.equal(S.vetoVerdict(s(0.003), 0, 0.01).verdict, "passed");
  assert.match(S.vetoVerdict(s(0.002), 0, 0.01).why, /under 0\.25 points/);
  assert.equal(S.vetoVerdict(s(0.003, 7), 0, 0.01).verdict, "too few to tell");
  assert.equal(S.vetoVerdict(s(0.003), 0.05, 0.01).verdict, "did not pass");
  assert.equal(S.vetoVerdict(s(0.003), 0, 0.06).verdict, "did not pass");
});

test("a day's silence uses nothing after its close", () => {
  const mk = (later: number) => Array.from({ length: 80 }, (_, k) => date(k, field().map((r) => ({ ...r, net: { 20: k >= 60 ? later : -0.01 * (r.buy ? 2 : 1), 120: 0 } }))));
  const a = S.dayFacts(mk(5), [20]), b = S.dayFacts(mk(-5), [20]);
  // outcomes that start at date 60 end after date 64's close: every answer up to there is the same
  for (let k = 0; k <= 64; k++) assert.deepEqual(a[k].silent, b[k].silent, `date ${k}`);
  assert.equal(a[20].silent.OWNSPY, true);
  assert.equal(a[20].silent.OWNANY, true);
  assert.equal(a[10].silent.OWNSPY, false, "fewer than 12 finished dates: it speaks");
});

test("market and breadth rules read the date's own facts", () => {
  const [f] = S.dayFacts([date(0, field().map((r, i) => ({ ...r, c: [i < 39, i < 49, true, true, true] as const })), { above200: false, up63: false, vol20: true })], [20]);
  assert.deepEqual([f.silent.SPY200, f.silent.SPY63, f.silent.WILD, f.silent.TREND, f.silent.BREADTH, f.silent.FEW], [true, true, true, true, true, false]);
  const [g] = S.dayFacts([date(0, field().map((r, i) => ({ ...r, c: [i < 40, i < 50, true, true, true] as const })))], [20]);
  assert.deepEqual([g.silent.SPY200, g.silent.TREND, g.silent.BREADTH], [false, false, false]);
});

test("few BUYs is judged against the 50 dates before, never the date itself", () => {
  const ds = Array.from({ length: 51 }, (_, k) => date(k, field((i) => i < (k === 50 ? 5 : 10 + (k % 10)))));
  const f = S.dayFacts(ds, [20]);
  assert.equal(f[50].silent.FEW, true);
  assert.ok(f.slice(0, 50).every((x) => !x.silent.FEW));
});

test("spoken minus silent, its spells, and a t that shrinks when the bad days come in one spell", () => {
  const v = Array.from({ length: 200 }, (_, i) => (i % 2 ? 0.01 : -0.01)), one = v.map((_, i) => i >= 80 && i < 120);
  const w = v.map((x, i) => x - (one[i] ? 0.02 : 0));
  const s = S.splitStat(w, one);
  assert.ok(Math.abs(s.D! - 0.02) < 1e-12);
  assert.deepEqual([s.spells, s.silent, s.share], [1, 40, 0.2]);
  assert.ok(s.t! > 2);
  const slow = v.map((_, i) => (Math.floor(i / 20) % 2 ? 0.02 : -0.02) - (one[i] ? 0.02 : 0));
  assert.ok(S.splitStat(slow, one).t! < S.splitStat(slow, one, 0).t!, "neighbouring dates that move together are not separate evidence");
});

test("a rule qualifies on share, spells and direction; the highest t wins", () => {
  const s = (o: object) => ({ share: 0.2, spells: 6, D: 0.01, t: 1, ...o }) as unknown as S.SplitStat;
  assert.ok(S.qualifies(s({})));
  for (const bad of [{ share: 0.04 }, { share: 0.51 }, { spells: 3 }, { D: -0.01 }, { t: null }]) assert.ok(!S.qualifies(s(bad)));
  assert.equal(S.chooseNoCall([{ id: "SPY200", s: s({}) }, { id: "WILD", s: s({ t: 3, share: 0.6 }) }, { id: "FEW", s: s({ t: 2 }) }]), "FEW");
  assert.equal(S.chooseNoCall([{ id: "SPY200", s: s({ D: -1 }) }]), null);
});

test("moving the silent pattern to other dates does not do as well when the pattern is real, and does when it is not", () => {
  const silent = Array.from({ length: 300 }, (_, i) => [20, 71, 137, 190, 263].some((a) => i >= a && i < a + 10));
  assert.ok(S.shiftPlacebo({ v: silent.map((x) => (x ? -0.02 : 0.01)), silent, days: [] })! <= 0.01);
  assert.ok(S.shiftPlacebo({ v: silent.map((_, i) => Math.sin(i * 7.3)), silent, days: [] })! > 0.05);
});

test("the no-call verdict needs enough silence, both halves, a loss on silent days and the whole register", () => {
  const s = (o: object = {}) => ({ silent: 60, spells: 8, D: 0.01, t: 3, quiet: { mean: -0.01, t: -2 }, ...o }) as unknown as S.SplitStat;
  const h = [s(), s()];
  assert.equal(S.noCallVerdict(s(), h, 0.01, 0.01).verdict, "passed");
  assert.equal(S.noCallVerdict(s({ silent: 39 }), h, 0.01, 0.01).verdict, "too few to tell");
  assert.equal(S.noCallVerdict(s({ spells: 4 }), h, 0.01, 0.01).verdict, "too few to tell");
  assert.match(S.noCallVerdict(s({ quiet: { mean: 0.001, t: 1 } }), h, 0.01, 0.01).why, /did not lose/);
  assert.match(S.noCallVerdict(s(), [s(), s({ D: -0.01 })], 0.01, 0.01).why, /both halves/);
  assert.equal(S.noCallVerdict(s(), [s(), s({ D: -0.01, silent: 7 })], 0.01, 0.01).verdict, "passed");
  assert.equal(S.noCallVerdict(s(), h, 0.06, 0.01).verdict, "did not pass");
  assert.equal(S.noCallVerdict(s(), h, 0.01, 0.06).verdict, "did not pass");
});

test("the stored results are the registered run's, and the ledger's words come from them", async () => {
  const { createHash } = await import("node:crypto");
  const { buys4Results: r } = await import("./results.ts");
  const { noCallLedger, vetoLedger } = await import("./words.ts");
  assert.ok(r && r.smoke === false);
  const es = JSON.parse(readFileSync(fileURLToPath(new URL("../../../research/register.json", import.meta.url)), "utf8")).entries as Array<{ id: string }>;
  for (const id of Object.values(S.IDS_B4)) assert.equal(r.entries[id], createHash("sha256").update(JSON.stringify(es.find((e) => e.id === id))).digest("hex"), `${id} was changed after its run`);
  for (const c of r.veto.cells) assert.equal(S.vetoVerdict(c.confirmation, c.placebo, c.bhAdjusted).verdict, c.verdict);
  assert.equal(S.noCallVerdict(r.noCall.confirmation, r.noCall.halves, r.noCall.placebo, r.noCall.bhAdjusted).verdict, r.noCall.verdict);
  assert.match(vetoLedger().said, /1,754 of 106,130 BUYs left out, 312 dates .* 13 separate stretches\): \+0\.19% a BUY over 120 sessions \(t 2\.1\)/);
  assert.match(noCallLedger().said, /no BUY when SPY is at or under its 200-day average.*332 dates.*silent on 64 of them in 10 spells.*a difference of \+0\.60% \(t 0\.8\)/);
});

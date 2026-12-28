// algo14: no pass without the whole-register step. Made-up cells; no network, no database.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BEFORE, finalWords, otherCells, ownPs, toneWords, TONE, wordOf } from "./whole-register.mjs";
import { resultOf, VARIANTS } from "./stance-variants-results.mjs";

/** Benjamini-Hochberg with `n` other ideas tried and none of them good. */
const among = (n) => (own) => {
  const ps = [...own, ...new Array(n).fill(1)], order = ps.map((p, i) => [p, i]).sort((a, b) => a[0] - b[0]), adj = [];
  let run = 1;
  for (let r = ps.length - 1; r >= 0; r--) adj[order[r][1]] = run = Math.min(run, (order[r][0] * ps.length) / (r + 1));
  return { m: ps.length, adjusted: adj.slice(0, own.length) };
};
const cell = (name, before, p) => ({ cell: name, units: 300, events: 200, meanCents: 2, t: 2.4, p, before, reasons: [], halves: { later: { meanCents: 1 } }, placebo: { reach: 2, draws: 200 } });

test("a cell that met its bar passes only when its p survives among every idea tried", () => {
  const met = [cell("K1h", BEFORE, 0.008), cell("P1h", "too few to tell", 0.9)];
  assert.deepEqual(ownPs(met), [0.008, 1]);
  assert.equal(finalWords(met, among(700)).cells[0].verdict, "did not pass", "t 2.4 among 700 ideas is luck");
  assert.equal(finalWords([cell("K1h", BEFORE, 0.00001), met[1]], among(700)).cells[0].verdict, "passed");
  assert.deepEqual(finalWords([cell("K1h", "void", 0.00001)], among(700)).cells[0].verdict, "void");
  assert.throws(() => wordOf({ cell: "K1h", before: BEFORE }, null), /no pass can be said/);
});

test("both forward stance records go through the same step, under their own ids", () => {
  for (const [kind, primary] of [["fast-forward", "K1h"], ["maker-forward", "KM"]]) {
    const answer = { registerId: VARIANTS[kind].id, scoredAt: "2027-06-30T08:31:00.000Z", scored: { units: 900, dropped: {}, cells: [cell(primary, BEFORE, 0.008)] } };
    const r = resultOf(kind, answer, among(700));
    assert.equal(r.verdict, "did not pass");
    assert.match(r.headline, /^Scored once on 2027-06-30 on new stories from 2026-12-24 on/);
    assert.throws(() => resultOf(kind, { ...answer, registerId: VARIANTS.fast.id }, among(1)), /not the kept/);
  }
  const register = JSON.parse(readFileSync(new URL("../research/register.json", import.meta.url), "utf8")).entries;
  for (const v of Object.values(VARIANTS)) assert.match(register.find((e) => e.id === v.id).passRule, /Benjamini-Hochberg at q = 0\.05 over the WHOLE register/);
});

test("the news-tone record: nothing before its day, then every class held to the step at the entry's 0.10", () => {
  const tally = (t) => ({ status: "judged", cells: [{ cell: "L5(equity)", shadow: false, sessions: 80, t, verdict: "MEETS THE BAR BEFORE THE CORRECTION" }, { cell: "L5(fx)", shadow: false, sessions: 9, t: null, verdict: "TOO FEW TO TELL" }, { cell: "H5(equity)", shadow: true, sessions: 80, t: 9, verdict: "reported" }] });
  assert.throws(() => toneWords({ status: "collecting", cells: [] }, among(1), () => 0), /not judged yet/);
  assert.deepEqual(toneWords(tally(2.5), among(700), () => 0.0062).map((w) => [w.cell, w.primary, w.verdict]), [["L5(equity)", true, "did not pass"], ["L5(fx)", false, "too few to tell"]]);
  assert.equal(toneWords(tally(4), among(700), () => 0.00003)[0].verdict, "passed");
  const e = JSON.parse(readFileSync(new URL("../research/register.json", import.meta.url), "utf8")).entries.find((x) => x.id === TONE.id);
  assert.match(e.passRule, /whole-register Benjamini-Hochberg family \(q = 0\.10\)/);
});

test("the family on the committed register: every idea tried counts, the entry's own cells do not", async () => {
  const id = VARIANTS["fast-forward"].id, others = await otherCells(id);
  assert.ok(others.length > 500, `${others.length}`);
  assert.ok(!others.some((c) => c.registerId === id));
  assert.ok(others.some((c) => c.registerId === VARIANTS.fast.id), "its own history was a try too");
});

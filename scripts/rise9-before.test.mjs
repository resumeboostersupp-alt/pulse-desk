// rise9: the program that asks what could be seen before a rise. The one thing that must never happen: a later price or a
// later paper changing what was "seen" at a close.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as F from "../src/lib/rise/before.ts";
import * as M from "../src/lib/rise/themes.ts";
import * as R from "../src/lib/rise/rises.ts";
import { COLS, columns, drawDays, madeUp, ready, reckon, signsAt, usable } from "./rise9-before.mjs";

const w = madeUp({ seed: 3, stocks: 160 }), rows = drawDays(w), n = rows.length / COLS, B = F.BEFORE;

test("no drawn day reads or answers from the closed years, nor from days an open forward record covers", () => {
  assert.ok(n > 5000, String(n));
  for (let r = 0; r < n; r++) {
    const a = rows[r * COLS + 1], from = w.days[a - B.past], to = w.days[a + B.past];
    assert.ok(!R.touchesHeldBack(from, to) && to <= "2026-12-01" && (w.days[a] > B.fitTo || to <= B.fitTo), `${from} ${to}`);
  }
});

test("what is seen at a close is the same when everything after it is different", () => {
  const cut = w.days.findIndex((d) => d >= "2022-03-01"), C = w.C.map((c, i) => c.map((x, t) => (t > cut ? x * (i % 2 ? 1.7 : 0.4) : x))), spy = w.spy.map((x, t) => (t > cut ? x * 3 : x));
  const D = w.D.map((d) => d.map((x, t) => (t > cut ? 1 : x))), later = (s) => [...s.filter((t) => t <= cut), cut + 1, cut + 1, cut + 1, cut + 2];
  const papers = w.papers.map((p) => ({ since: p.since, results: later(p.results), forms: later(p.forms), activist: later(p.activist), shares: [...p.shares.filter((q) => q[0] <= cut), [cut + 1, cut - 1, 9e7]] }));
  const moves = M.movesOf({ C, spy, may: (j, a) => C[j][a] >= 5, shut: (t) => t < 1 || R.touchesHeldBack(w.days[t - 1], w.days[t]), company: w.syms, industry: w.syms.map(() => null) });
  const v = ready({ ...w, C, P: C, D, spy, moves, papers }); let seen = 0, like = 0;
  for (let a = cut - 6; a <= cut; a++) for (let i = 0; i < w.C.length; i++) {
    if (!usable(w, i, a)) continue;
    assert.deepEqual(F.baseAt(v.C[i], v.P[i], v.D[i], a), F.baseAt(w.C[i], w.P[i], w.D[i], a)); assert.deepEqual(signsAt(v, i, a), signsAt(w, i, a), `${w.syms[i]} ${w.days[a]}`); seen++; if (signsAt(w, i, a)[0] >= 0) like++;
  }
  assert.ok(seen > 100 && like > 100, `${seen} ${like}`);
});

test("the reckoning runs through, and its base says about as many rises as there were", () => {
  const { res } = reckon(w, columns([rows]));
  assert.equal(res.days.fitted + res.days.examined, n);
  for (const h of B.horizons) for (const s of F.SIGNS) assert.ok(["points to a rise", "a bigger move, not a direction", "adds nothing we can measure", "too few to tell"].includes(res.signs[s.id].at[h].word));
  assert.ok(Math.abs(res.base[63].all.rises / res.base[63].said.rises - 1) < 0.4, JSON.stringify(res.base[63]));
});

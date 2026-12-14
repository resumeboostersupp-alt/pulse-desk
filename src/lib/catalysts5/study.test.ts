// Synthetic fixtures only: the scorer has never been run on stored data from this machine (it runs in GitHub Actions).
import test from "node:test";
import assert from "node:assert/strict";
import { bh, clusterZ, filingTypes, indexOnOrAfter, mulberry32, onsets, prepare, pUpper, readingAt, runStudy, RULE, type StudySymbol } from "./study.ts";

const DAYS = (() => {
  const out: string[] = [];
  let t = Date.parse("2022-01-03T00:00:00Z");
  while (out.length < 600) {
    const d = new Date(t);
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) out.push(d.toISOString().slice(0, 10));
    t += 86_400_000;
  }
  return out;
})();

test("filingTypes: 8-K items, offering papers, 13D vs 13G, amendments", () => {
  assert.deepEqual(filingTypes("8-K", "2.02,9.01"), ["earnings"]);
  assert.deepEqual(filingTypes("8-K", "1.01,3.02,8.01"), ["agreement", "unregistered-sale", "other-events"]);
  assert.deepEqual(filingTypes("8-K", "5.01"), ["acquisition-done"]);
  assert.deepEqual(filingTypes("8-K/A", "2.02"), []);
  assert.deepEqual(filingTypes("424B5", ""), ["offering"]);
  assert.deepEqual(filingTypes("S-3/A", ""), ["offering"]);
  assert.deepEqual(filingTypes("SC 13D/A", ""), ["activist"]);
  assert.deepEqual(filingTypes("SC 13G", ""), ["passive-stake"]);
  assert.deepEqual(filingTypes("4", ""), []);
  assert.deepEqual(filingTypes("10-Q", ""), []);
});

test("onsets: first trigger of a run, one per 20 sessions, under-$0.50 bases skipped", () => {
  const c = Array.from({ length: 120 }, () => 2);
  c[80] = 2.2; c[81] = 2.6; c[82] = 3.1; // +55% within 3 sessions from c[79]
  c[83] = 3.4; c[84] = 4; // same run
  for (let i = 85; i < 120; i++) c[i] = 3;
  const r = onsets(c, "e5");
  assert.deepEqual(r.at, [82]); // the day +50% over the lowest of the 5 closes before is reached (onset-day addendum)
  assert.deepEqual(r.base, [2]);
  assert.equal(onsets(c, "e1").at.length, 0);
  const cheap = Array.from({ length: 120 }, () => 0.3);
  cheap[90] = 0.6;
  assert.equal(onsets(cheap, "e5").at.length, 0);
});

test("onsets: a whole-number one-day jump that is gone two sessions later is dropped as a split artifact", () => {
  const c = Array.from({ length: 120 }, () => 5);
  c[90] = 50; // x10
  c[91] = 5.1; c[92] = 5.05;
  const r = onsets(c, "e1");
  assert.equal(r.at.length, 0);
  assert.equal(onsets(c, "e5").dropped, 1);
  assert.equal(r.dropped, 1);
});

test("statistics: pUpper, BH, clustered z", () => {
  assert.ok(Math.abs(pUpper(1.6449) - 0.05) < 1e-3);
  assert.ok(Math.abs(pUpper(0) - 0.5) < 1e-6);
  assert.deepEqual(bh([0.01, 0.04, 0.03]).map((x) => Math.round(x * 1000) / 1000), [0.03, 0.04, 0.04]);
  const m = new Map([["2024-01", { o: 3, e: 1 }], ["2024-02", { o: 2, e: 1 }], ["2024-03", { o: 0, e: 1 }]]);
  assert.ok(Math.abs(clusterZ(m) - 2 / Math.sqrt(4 + 1 + 1)) < 1e-9);
});

test("indexOnOrAfter", () => {
  assert.equal(indexOnOrAfter(["2024-01-02", "2024-01-03", "2024-01-05"], "2024-01-04"), 2);
  assert.equal(indexOnOrAfter(["2024-01-02"], "2024-02-01"), -1);
});

/** A world where 'agreement' filings come 2 sessions before a +60% run half the time and 'exec-change' means nothing. */
function world(seed = 7): StudySymbol[] {
  const rnd = mulberry32(seed);
  const out: StudySymbol[] = [];
  for (let k = 0; k < 160; k++) {
    const c: number[] = [];
    let px = 3 + rnd() * 20;
    for (let i = 0; i < DAYS.length; i++) {
      px *= Math.exp((rnd() - 0.5) * 0.03);
      c.push(px);
    }
    // background: about one unexplained +60% run per two symbols, so matched controls have a base rate
    if (rnd() < 0.5) {
      const at = 70 + Math.floor(rnd() * 500);
      for (let j = at; j < c.length; j++) c[j] *= 1.6;
    }
    const ev: StudySymbol["ev"] = [];
    for (let e = 0; e < 3; e++) {
      const i = 80 + Math.floor(rnd() * 440) + e * 3;
      ev.push([DAYS[i], "agreement"]);
      if (rnd() < 0.5) {
        const jump = 1.6;
        for (let j = i + 2; j < c.length; j++) c[j] *= jump;
      }
      const x = 80 + Math.floor(rnd() * 440);
      ev.push([DAYS[x], "exec-change"]);
    }
    out.push({ s: `S${k}`, src: "cd", ind: `I${k % 8}`, d: DAYS, c, v: null, ev });
  }
  return out;
}

test("runStudy: a planted precursor passes, a meaningless type does not, every type reported", () => {
  const r = runStudy({ symbols: world(), spy: null, fomc: [] });
  assert.equal(r.status, "scored");
  const agr = r.types.find((t) => t.type === "agreement")!;
  assert.ok(agr.n >= RULE.pass.n, `n ${agr.n}`);
  assert.ok((agr.lift ?? 0) > 5, `lift ${agr.lift}`);
  assert.equal(agr.verdict, "passed");
  assert.ok(agr.leadMedian != null && agr.leadMedian <= 3);
  const ex = r.types.find((t) => t.type === "exec-change")!;
  assert.notEqual(ex.verdict, "passed");
  assert.equal(r.types.length, 23);
  assert.equal(r.types.find((t) => t.type === "bankruptcy")!.verdict, "too few to tell");
  assert.equal(r.verdicts.precursors, "passed in part");
  // backward view: most planted onsets have an agreement in the 20 sessions before
  const back = r.backward.rows.find((x) => x.type === "agreement")!;
  assert.ok(back.onsetShare > 0.5 && (back.ratio ?? 0) > 3, JSON.stringify(back));
  assert.ok(r.backward.sample.length > 0 && r.backward.sample[0].before.some((b) => b.type === "agreement"));
});

test("readingAt: drift reads the 5 sessions before the event only", () => {
  const c = Array.from({ length: 100 }, () => 10);
  c[94] = 11.5; c[95] = 11.5; // a run-up ending at d-1 = 95 vs d-6 = 90
  const p = prepare({ s: "X", src: "cd", ind: null, d: DAYS.slice(0, 100), c, v: null, ev: [] });
  assert.equal(readingAt(p, 96, "drift", null, null, undefined), true);
  assert.equal(readingAt(p, 90, "drift", null, null, undefined), false);
  assert.equal(readingAt(p, 96, "volbuild", null, null, undefined), null);
  assert.equal(readingAt(p, 96, "shortfuel", null, null, [["2022-01-03", 7]]), true);
});

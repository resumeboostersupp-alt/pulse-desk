// Revenue-continuation estimate: the features, the lumpy / tiny-base rule (the owner's Alector case), point-in-time
// history from data-set lines, and the registered scoring on a made-up panel whose answer is known.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { FEATURES, K, L, LN10, bandOf, chain, classify, estimate, features, fitLogit, fitScaler, chanceOf, outcomeOf, paceOf, quantileSorted, type Q } from "./revgrowth.ts";
import { REGISTERED, auc, clusterOf, scorePanel, type Row } from "./revgrowth-score.ts";
import { addFact, addFiling, decisionsOf, headerOf, monthEndBack, newCompany, parseNum, parseSub, quartersAsOf, vintagesOf, type Company } from "./revgrowth-fsds.ts";
import { mulberry32 } from "./harness.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
type SnapRow = { symbol: string; quarters: Array<{ end: string; revenue: { lo: number; hi: number } | null }> };
function snapshotRow(symbol: string): SnapRow {
  const snap = JSON.parse(readFileSync(`${root}public/snapshots/under-10.json`, "utf8")) as unknown;
  let found: SnapRow | null = null;
  const walk = (o: unknown) => {
    if (found || !o || typeof o !== "object") return;
    if (Array.isArray(o)) return o.forEach(walk);
    const r = o as Record<string, unknown>;
    if (r.symbol === symbol && Array.isArray(r.quarters)) { found = r as unknown as SnapRow; return; }
    Object.values(r).forEach(walk);
  };
  walk(snap);
  assert.ok(found, `${symbol} is in the saved Under $10 copy`);
  return found!;
}
const qsOf = (r: SnapRow): Q[] => r.quarters.filter((q) => q.revenue).map((q) => ({ end: q.end, val: q.revenue!.lo }));

test("L clips at ten times either way and needs both figures above zero", () => {
  assert.equal(L(200, 100), Math.log(2));
  assert.equal(L(5000, 1), LN10);
  assert.equal(L(1, 5000), -LN10);
  assert.equal(L(0, 5), null);
  assert.equal(L(5, 0), null);
});

test("chain stops at a missing quarter, newest first", () => {
  const qs: Q[] = [
    { end: "2025-03-31", val: 1 }, { end: "2025-09-30", val: 3 }, { end: "2025-12-31", val: 4 }, { end: "2026-03-31", val: 5 },
  ];
  assert.deepEqual(chain(qs), [5, 4, 3]);
});

test("the owner's Alector card is lumpy revenue, not a trend, and gets no chance", () => {
  const alec = snapshotRow("ALEC");
  const R = chain(qsOf(alec));
  assert.equal(R[0], 162_866_000);
  assert.equal(classify(R), "lumpy"); // one quarter holds 94% of the year
  assert.equal(features(R), null);
  const e = estimate(qsOf(alec), null);
  assert.equal(e.cls, "lumpy");
  assert.equal(e.pGrow, null);
  assert.ok((e.growthNow as number) > 10);
});

test("tiny base, jump, too few and no revenue are each named", () => {
  assert.equal(classify([5e6, 4e6, 3e6, 2e6, 4e5]), "tiny-base"); // year-ago quarter under $1M
  assert.equal(classify([5e6, 4e6, 3e6, 9e5, 2e6]), "tiny-base"); // next quarter's comparison under $1M
  assert.equal(classify([40e6, 30e6, 25e6, 20e6, 3e6]), "jump"); // more than 10x, no single quarter over 60%
  assert.equal(classify([5e6, 4e6, 3e6, 2e6]), "too-few");
  assert.equal(classify([0, 4e6, 3e6, 2e6, 2e6]), "no-revenue");
});

test("AMPX and ASLE are ordinary growth rows with all twelve features", () => {
  for (const s of ["AMPX", "ASLE"]) {
    const R = chain(qsOf(snapshotRow(s)));
    assert.equal(classify(R), "ok", s);
    const x = features(R)!;
    assert.equal(x.length, K);
    assert.ok([...x].every(Number.isFinite), s);
  }
  const ampx = chain(qsOf(snapshotRow("AMPX")));
  const x = features(ampx)!;
  // 39.145M against the rounded-down 21M a year earlier: +86% at the low ends.
  assert.ok(Math.abs(Math.exp(x[FEATURES.indexOf("g0")]) - 1 - 0.864) < 0.001);
  // Growth fell from the quarter before (≈127% -> 86%) for the second quarter running: slowing.
  assert.equal(paceOf(ampx), "slowing");
  assert.equal(bandOf(0.864), 5);
  // The latest quarter is already above the quarter next quarter is compared with (39.1M vs 25.2M).
  assert.ok(x[FEATURES.indexOf("runrate")] > 0.4);
});

test("an outcome is graded by one rule: above the year-ago quarter, and half the pace kept", () => {
  const R = [182, 170, 160, 150, 100]; // +82% now
  assert.deepEqual(outcomeOf(R, 200, 150), { grew: 1, nextGrowth: 200 / 150 - 1, z: Math.log(200 / 150), keptPace: 0 }); // +33% < half of 82%
  assert.equal(outcomeOf(R, 230, 150)!.keptPace, 1); // +53%
  assert.equal(outcomeOf(R, 140, 150)!.grew, 0);
  assert.equal(outcomeOf([100, 1, 1, 1, 100], 90, 100)!.keptPace, null); // not growing 5%: the pace question is not asked
});

test("the logistic fit recovers a known relation and the quantile helper interpolates", () => {
  const rnd = mulberry32(7);
  const n = 4000;
  const X = new Float64Array(n * K);
  const y = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < K; j++) X[i * K + j] = rnd() * 2 - 1;
    const p = 1 / (1 + Math.exp(-(0.5 + 2 * X[i * K] - 1 * X[i * K + 4])));
    y[i] = rnd() < p ? 1 : 0;
  }
  const idx = Array.from({ length: n }, (_, i) => i);
  const s = fitScaler(X, idx);
  const w = fitLogit(X, y, idx, s);
  assert.ok(w[1] > 0.8 && w[5] < -0.3, `weights ${w[1]}, ${w[5]}`);
  const ps = new Float64Array(n);
  for (let i = 0; i < n; i++) ps[i] = chanceOf(w, X, i, s);
  assert.ok((auc(ps, y, idx) as number) > 0.75);
  assert.equal(quantileSorted([0, 10], 0.5), 5);
});

// ------------------------------------------------------------------ data-set lines -> point-in-time rows

const SUB = "adsh\tcik\tname\tsic\tafs\tform\tperiod\tfy\tfp\tfiled\taccepted";
const NUM = "adsh\ttag\tversion\tcoreg\tddate\tqtrs\tuom\tvalue\tfootnote";
const compact = (d: string) => d.replace(/-/g, "");

/** A made-up filer: quarterly revenue from 2012-03-31, filed 40 days after each quarter; fiscal year = calendar year. */
function madeUp(cik: string, revenue: number[], opts: { afs?: string; stopAfter?: number; restate?: { quarter: number; value: number; inFilingOf: number } } = {}): Company {
  const c = newCompany(cik, `Company ${cik}`);
  const sh = headerOf(SUB);
  const nh = headerOf(NUM);
  const endOf = (i: number) => monthEndBack("2012-03-31", -3 * i);
  const n = Math.min(revenue.length, opts.stopAfter ?? revenue.length);
  for (let i = 0; i < n; i++) {
    const end = endOf(i);
    const fq = (i % 4) + 1; // 1..4 within the calendar year
    const form = fq === 4 ? "10-K" : "10-Q";
    const adsh = `${cik}-${i}`;
    const accepted = new Date(Date.parse(`${end}T16:05:00Z`) + 40 * 86_400_000).toISOString().replace("T", " ").slice(0, 19) + ".0";
    const sub = parseSub(sh, [adsh, cik, c.name, "3674", opts.afs ?? "4-NON", form, compact(end), "", "", compact(end), accepted].join("\t"));
    assert.ok(sub);
    addFiling(c, sub!);
    const val = (k: number) => (opts.restate && k === opts.restate.quarter && i >= opts.restate.inFilingOf ? opts.restate.value : revenue[k]);
    const lines: string[] = [];
    const push = (e: string, q: number, v: number) => lines.push([adsh, "Revenues", "us-gaap/2020", "", compact(e), String(q), "USD", String(v), ""].join("\t"));
    const ytd = (k: number) => { let s = 0; for (let j = k - (k % 4); j <= k; j++) s += val(j); return s; };
    if (fq === 4) {
      push(end, 4, ytd(i)); // the year; the fourth quarter is never filed on its own
      if (i >= 4) push(endOf(i - 4), 4, ytd(i - 4));
    } else {
      push(end, 1, val(i));
      if (fq > 1) push(end, fq, ytd(i));
      if (i >= 4) { push(endOf(i - 4), 1, val(i - 4)); if (fq > 1) push(endOf(i - 4), fq, ytd(i - 4)); }
    }
    // A segment line and a company's own tag must be ignored.
    lines.push([adsh, "Revenues", "us-gaap/2020", "Sub Co", compact(end), "1", "USD", "999", ""].join("\t"));
    lines.push([adsh, "Revenues", `0000${cik}-12-000001`, "", compact(end), "1", "USD", "777", ""].join("\t"));
    for (const line of lines) {
      const f = parseNum(nh, line, (a) => c.filings.has(a));
      if (f) addFact(c, f);
    }
  }
  return c;
}

test("quarters come from three-month facts and year-to-date differences, as known at each acceptance", () => {
  const rev = Array.from({ length: 12 }, (_, i) => 10_000_000 + i * 1_000_000);
  const c = madeUp("1001", rev);
  const v = vintagesOf(c).get("revenue")!;
  const all = quartersAsOf(v, "2030-01-01T00:00:00Z");
  assert.deepEqual(all.map((q) => q.val), rev); // including the three fourth quarters (year less nine months)
  // Before the first 10-K is accepted, its fourth quarter is unknown.
  const early = quartersAsOf(v, "2013-01-15T00:00:00Z");
  assert.deepEqual(early.map((q) => q.end), ["2012-03-31", "2012-06-30", "2012-09-30"]);
});

test("a restatement is a new vintage: the earlier decision keeps what it saw", () => {
  const rev = Array.from({ length: 12 }, (_, i) => 10_000_000 + i * 1_000_000);
  // Quarter 4 (2013-03-31, 14M) is restated to 20M in the comparatives of the filing for quarter 8.
  const c = madeUp("1002", rev, { restate: { quarter: 4, value: 20_000_000, inFilingOf: 8 } });
  const v = vintagesOf(c).get("revenue")!;
  const seenThen = quartersAsOf(v, "2014-01-01T00:00:00Z").find((q) => q.end === "2013-03-31")!.val;
  const seenLater = quartersAsOf(v, "2014-06-01T00:00:00Z").find((q) => q.end === "2013-03-31")!.val;
  assert.equal(seenThen, 14_000_000);
  assert.equal(seenLater, 20_000_000);
  const rows = decisionsOf(c, "2015-06-01T00:00:00Z");
  // The decision at quarter 7 is graded with the year-ago quarter as known when quarter 8 was reported (restated).
  const d7 = rows.find((r) => r.t.startsWith("2014-02"))!; // quarter 7 ends 2013-12-31, accepted 40 days later
  assert.equal(d7.grew, 0); // 18M against the restated 20M
  assert.equal(d7.knownAt!.slice(0, 7), "2014-05");
});

test("decision rows carry features, labels, the year-on label, the small flag and attrition", () => {
  const rev = Array.from({ length: 20 }, (_, i) => Math.round(10_000_000 * 1.05 ** i));
  const rows = decisionsOf(madeUp("1003", rev), "2017-06-01T00:00:00Z");
  const ok = rows.filter((r) => r.cls === "ok");
  assert.ok(ok.length >= 14);
  assert.ok(ok.every((r) => r.small && r.x && r.x.length === K));
  const labelled = ok.filter((r) => r.grew != null);
  assert.ok(labelled.every((r) => r.grew === 1 && (r.knownAt as string) > r.t));
  assert.ok(ok.some((r) => r.yd === 1 && (r.knownAtD as string) > (r.knownAt as string)));
  // A large filer is not small; a company that stops filing is attrition, not a dropped row.
  const big = decisionsOf(madeUp("1004", rev, { afs: "1-LAF" }), "2017-06-01T00:00:00Z");
  assert.ok(big.every((r) => !r.small));
  const gone = decisionsOf(madeUp("1005", rev, { stopAfter: 10 }), "2017-06-01T00:00:00Z");
  const last = gone[gone.length - 1];
  assert.equal(last.grew, null);
  assert.equal(last.attrition, true);
});

// ------------------------------------------------------------------ the registered scoring on a made-up panel

function panel(seed: number, shuffle = false): Row[] {
  const rnd = mulberry32(seed);
  const gauss = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
  const rows: Row[] = [];
  for (let cno = 0; cno < 220; cno++) {
    const rev: number[] = [];
    let level = 5e6 * Math.exp(gauss());
    let g = 0.03 * gauss();
    for (let i = 0; i < 52; i++) {
      g = 0.75 * g + 0.02 * gauss() + 0.002; // persistent growth: the thing the model should find
      level *= Math.exp(g + 0.03 * gauss());
      rev.push(Math.round(level));
    }
    const all = decisionsOf(madeUp(String(5000 + cno), rev, { afs: cno % 2 ? "4-NON" : "1-LAF" }), "2025-06-01T00:00:00Z");
    rows.push(...all);
  }
  if (shuffle) {
    const ys = rows.map((r) => r.grew);
    for (let i = ys.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [ys[i], ys[j]] = [ys[j], ys[i]]; }
    rows.forEach((r, i) => { if (r.grew != null && ys[i] != null) r.grew = ys[i]; });
  }
  return rows;
}
const SMALL_OPTS = { ...REGISTERED, minTrain: 300, minRows: 1500, minClusters: 8, minCell: 60 };

test("on persistent made-up growth the model beats the base rate in both halves and is not fooled by shuffled labels", () => {
  const rows = panel(11);
  const s = scorePanel(rows, "2026-12-09T00:00:00Z", SMALL_OPTS);
  const a = s.entries.a.all;
  assert.ok(a.rows > 3000, `scored ${a.rows}`);
  assert.equal(a.versus.length, 3);
  const vsBase = a.versus[0];
  assert.ok((vsBase.early.t as number) > 2 && (vsBase.late.t as number) > 2, JSON.stringify(vsBase));
  assert.ok((a.auc as number) > 0.6);
  assert.ok((vsBase.holdout as number) > 0);
  assert.equal(s.entries.a.halves.holdout![0] > s.entries.a.halves.late![1], true); // the holdout follows the walk-forward span
  // No training row's label was known after its fold began: the first scored quarter is in 2015.
  assert.equal(s.entries.a.halves.early![0].slice(0, 4), "2015");
  assert.ok(s.entries.a.small.rows > 1000 && s.entries.a.small.rows < a.rows);
  // The range's 80% band holds roughly 80% on data it was not fitted on.
  const cov = s.entries.c.all.coverage!.pooled as number;
  assert.ok(cov > 0.72 && cov < 0.88, `coverage ${cov}`);
  // A model is fitted for the cards, and the base-rate table has rows.
  assert.ok(s.model && s.model.a.length === K + 1 && s.model.c);
  assert.ok(Object.values(s.baseRates).some((b) => b.n > 50 && b.grew != null));
  // Shuffled labels: nothing to find, so no pass and no gain over the base rate in at least one half.
  const z = scorePanel(panel(11, true), "2026-12-09T00:00:00Z", SMALL_OPTS).entries.a.all;
  assert.notEqual(z.verdict, "passed");
  assert.ok(!((z.versus[0].early.t ?? 0) > 2 && (z.versus[0].late.t ?? 0) > 2));
});

test("the registered minimums make a small panel 'too few to tell', never a pass", () => {
  const s = scorePanel(panel(3).slice(0, 4000), "2026-12-09T00:00:00Z");
  for (const k of ["a", "b", "c", "d"] as const) assert.equal(s.entries[k].all.verdict, "too few to tell");
  assert.equal(clusterOf("2019-08-14T10:00:00Z"), "2019Q3");
});

test("a card's estimate uses the fitted model and names its largest pushes", () => {
  const s = scorePanel(panel(11), "2026-12-09T00:00:00Z", SMALL_OPTS);
  const e = estimate(qsOf(snapshotRow("AMPX")), s.model);
  assert.equal(e.cls, "ok");
  assert.ok((e.pGrow as number) > 0 && (e.pGrow as number) < 1);
  assert.ok(e.next && e.next[0] < e.next[1] && e.next[1] < e.next[2]);
  assert.equal(e.pushes.length, K);
  assert.ok(Math.abs(e.pushes[0].push) >= Math.abs(e.pushes[1].push));
  // Without a model there is no chance, only the facts.
  const bare = estimate(qsOf(snapshotRow("AMPX")), null);
  assert.equal(bare.pGrow, null);
  assert.equal(bare.pace, "slowing");
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { DIR_RULE, LOGIT_ID, VOTE_ID, eventAt, featuresOf, fitLogit, liveInputs, place52At, predictLogit, rowLead, sdLog, shownCell, tallyOf, tallyWords, votesOf, type DirCell, type DirInputs, type DirModelResults } from "./explosive-direction.ts";
import { explosiveDirectionResults } from "./explosive-direction-results.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const register = (JSON.parse(readFileSync(`${root}research/register.json`, "utf8")) as { entries: Array<Record<string, string>> }).entries;

test("both entries are in the register and name the lines the code uses", () => {
  for (const id of [VOTE_ID, LOGIT_ID]) {
    const e = register.find((x) => x.id === id);
    assert.ok(e, id);
    const text = JSON.stringify(e);
    for (const s of ["2 x the mean of volume over t-30..t-1", "2 x the sample sd of the 20 daily log returns", "0.98", "at least 0.8 -> +1", "3 x dailySd", "previous 756 closes (at least 252)", "coins 0.30%, every futures class 0.10%", "2024-07-01", "at least 150 called events over at least 18", "Newey-West t (3 lags) at least 1.96", "seed 20261207", "at most 0.025", "at most 0.05"]) {
      assert.ok(text.includes(s), `${id} lacks "${s}"`);
    }
  }
  assert.equal(DIR_RULE.costCoin, 0.003);
  assert.equal(DIR_RULE.placeboP, 0.025);
  assert.ok(JSON.stringify(register.find((x) => x.id === LOGIT_ID)).includes("L2 penalty 10"));
  assert.equal(DIR_RULE.lambda, 10);
});

const days = (n: number, from = "2020-01-01") => Array.from({ length: n }, (_, i) => new Date(Date.parse(`${from}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10));

test("the event is the list's own rule", () => {
  const n = 300;
  const d = days(n);
  // Futures: a calm series with alternating 0.5% steps, then a 3% jump (well over 2 x the 20-day sd).
  const c = Array.from({ length: n }, (_, i) => 100 * (1 + (i % 2 ? 0.005 : 0)));
  c[n - 1] = c[n - 2] * 1.03;
  assert.equal(eventAt("commodity", c, null, d, n - 1), 1);
  assert.equal(eventAt("commodity", c, null, d, n - 2), 0);
  // Coins: volume doubling, either way of the move.
  const v = Array.from({ length: n }, () => 10);
  v[n - 1] = 25;
  const cd = c.slice();
  cd[n - 1] = cd[n - 2] * 0.99;
  assert.equal(eventAt("coin", cd, v, d, n - 1), -1);
  v[n - 1] = 15;
  assert.equal(eventAt("coin", cd, v, d, n - 1), 0);
  // Too few bars.
  assert.equal(eventAt("commodity", c.slice(0, 200), null, d.slice(0, 200), 199), 0);
  assert.ok(Math.abs(sdLog([1, 2, 4, 8], 3, 3)) < 1e-12);
  assert.equal(place52At([1, 2, 3], d.slice(0, 3), 2), null);
  const up = Array.from({ length: 366 }, (_, i) => 100 + i);
  assert.equal(place52At(up, days(366), 365), 1);
});

const base: DirInputs = { cls: "commodity", r1: 0.03, r63: 0.1, mom12: -0.2, place52: 0.9, sd250: 0.005, rvol: null, vixPct: 0.95 };

test("votes carry the registered signs", () => {
  const v = votesOf(base);
  assert.deepEqual(v, { trend3m: 1, year12: -1, place52: 1, stretch: -1, volume: null, fear: 1 });
  const t = tallyOf(v);
  assert.deepEqual(t, { up: 3, down: 2, flat: 0, notRead: 1, call: 1, margin: 1 });
  assert.equal(tallyWords(t), "3 point up, 2 down, 1 not read");
  // Volume does not apply to a commodity: with the class it is not "not read".
  assert.equal(tallyOf(v, "commodity").notRead, 0);
  assert.equal(tallyOf(v, "commodity").call, t.call);
  // No sign for fear in currencies and rates; place52 never for coins; volume only for coins.
  assert.equal(votesOf({ ...base, cls: "currency" }).fear, null);
  const coin = votesOf({ ...base, cls: "coin", rvol: true, r1: -0.04 });
  assert.equal(coin.place52, null);
  assert.equal(coin.volume, -1);
  assert.equal(votesOf({ ...base, cls: "coin", rvol: false }).volume, 0);
  assert.equal(votesOf({ ...base, sd250: 0.02 }).stretch, 0);
  assert.equal(votesOf({ ...base, vixPct: 0.05 }).fear, -1);
  assert.equal(votesOf({ ...base, vixPct: 0.5 }).fear, 0);
});

test("features are signed by the move; the page's inputs read the collector's reading", () => {
  const f = featuresOf({ ...base, r1: -0.03 });
  assert.equal(f[0], -0.1);
  assert.equal(f[6], -1);
  assert.equal(featuresOf({ ...base, cls: "coin" })[2], 0);
  const x = liveInputs("coin", 0.05, 0.9, { r63: 0.2, r20: null, r20Prev: null, r10: null, r10Prev: null, macdUp: null, rvol: true, obvDiv: null, cmfFlat: null, squeeze: null, higherLows: null, mom12: 0.5, anomaly: null, sd: 0.04 }, 0.3);
  assert.equal(x.place52, null);
  assert.equal(x.rvol, true);
  assert.equal(liveInputs("index", 0.01, 0.5, null, null).r63, null);
});

test("the logistic learns a planted sign and predicts it", () => {
  const X: number[][] = [];
  const y: number[] = [];
  let s = 1;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 800; i++) {
    const a = rnd() * 2 - 1;
    X.push([a, rnd()]);
    y.push(rnd() < 1 / (1 + Math.exp(-3 * a)) ? 1 : 0);
  }
  const f = fitLogit(X, y);
  assert.ok(f.beta[1] > 0.5, `beta ${f.beta[1]}`);
  assert.ok(predictLogit(f, [0.9, 0.5]) > 0.7);
  assert.ok(predictLogit(f, [-0.9, null]) < 0.3);
  // A constant feature is dropped.
  const g = fitLogit(X.map((r) => [r[0], 1]), y);
  assert.equal(g.beta[2], 0);
});

const cellOf = (o: Partial<DirCell>): DirCell => ({ cls: "coin", h: 5, events: 300, called: 250, months: 29, upShare: 0.5, model: { hit: 0.49, mean: -0.01 }, sameWay: { hit: 0.5, mean: 0 }, oppositeWay: { hit: 0.5, mean: 0 }, coinFlip: { hit: 0.5, mean: -0.003 }, monthlyMean: -0.01, nwT: -1, halves: [-0.01, 0.01], placeboP: 0.6, bhP: 0.9, verdict: "DID NOT PASS", failed: "x", ...o });
const results = (judge: DirCell[]): DirModelResults => ({ registerId: VOTE_ID, verdict: "did not pass", headline: "", development: [], judge });

test("the lead says Up or Down only for a passed cell, with its hit rate; otherwise Can't tell with the tally", () => {
  const t = tallyOf(votesOf({ ...base, mom12: 0.2 }));
  const failed = rowLead("commodity", t, true, results([cellOf({ cls: "commodity" })]));
  assert.equal(failed.word, "Can't tell");
  assert.equal(failed.trust, "no edge");
  assert.equal(failed.line, "Readings lean up 4 to 1, but that lean failed its test (right 49 in 100 over 5 sessions).");
  const passed = rowLead("commodity", t, true, results([cellOf({ cls: "commodity", verdict: "PASSED", model: { hit: 0.58, mean: 0.01 } })]));
  assert.equal(passed.word, "Up");
  assert.equal(passed.trust, "passed");
  assert.match(passed.line, /right 58 in 100 on held-out months over the next 5 sessions/);
  // Not after an unusual move: outside the test, never a call.
  assert.equal(rowLead("commodity", t, false, results([cellOf({ cls: "commodity", verdict: "PASSED" })])).word, "Can't tell");
  // A passed 10-day cell is shown when 5 did not pass.
  const cells = [cellOf({ cls: "coin" }), cellOf({ cls: "coin", h: 10, verdict: "PASSED" })];
  assert.equal(shownCell(cells, "coin")?.h, 10);
  assert.equal(shownCell(cells, "rates"), null);
});

test("the results file matches the entries and its verdicts follow its cells", () => {
  const r = explosiveDirectionResults;
  for (const m of [r.vote, r.logit]) {
    assert.equal(m.judge.length, 15);
    for (const c of m.judge) assert.ok(["PASSED", "DID NOT PASS", "TOO FEW"].includes(c.verdict));
    assert.equal(m.verdict, m.judge.some((c) => c.verdict === "PASSED") ? "passed in part" : "did not pass");
    for (const c of m.judge.filter((x) => x.verdict === "PASSED")) {
      assert.ok((c.nwT ?? 0) >= DIR_RULE.tMin && (c.placeboP ?? 1) <= DIR_RULE.placeboP && (c.model.hit ?? 0) > Math.max(0.5, c.sameWay.hit ?? 1, c.oppositeWay.hit ?? 1));
    }
  }
  assert.equal(r.vote.registerId, VOTE_ID);
  assert.equal(r.logit.registerId, LOGIT_ID);
});

test("the passed logistic cell leads a commodity row after an event, with its hit rate; never without the reading", () => {
  const { vote, logit } = explosiveDirectionResults;
  const passed = logit.judge.find((c) => c.cls === "commodity" && c.verdict === "PASSED");
  const x: DirInputs = { cls: "commodity", r1: 0.03, r63: 0.1, mom12: 0.2, place52: 0.6, sd250: 0.012, rvol: null, vixPct: 0.5 };
  const t = tallyOf(votesOf(x));
  const lead = rowLead("commodity", t, true, vote, logit, x);
  if (passed) {
    assert.ok(lead.word === "Up" || lead.word === "Down");
    assert.equal(lead.trust, "passed");
    assert.ok(lead.line.includes(LOGIT_ID) && lead.line.includes(`right ${Math.round((passed.model.hit ?? 0) * 100)} in 100`));
    const none = rowLead("commodity", t, true, vote, logit, { ...x, r63: null });
    assert.equal(none.word, "Can't tell");
    assert.match(none.line, /needs the 3-month trend and the usual swing, not read for it yet/);
    assert.equal(none.reason, "not-read");
  } else assert.equal(lead.word, "Can't tell");
  // Classes with no passed cell never lead with a direction.
  for (const cls of ["coin", "currency", "index", "rates"] as const) {
    if (logit.judge.some((c) => c.cls === cls && c.verdict === "PASSED") || vote.judge.some((c) => c.cls === cls && c.verdict === "PASSED")) continue;
    assert.equal(rowLead(cls, t, true, vote, logit, { ...x, cls }).word, "Can't tell");
  }
});

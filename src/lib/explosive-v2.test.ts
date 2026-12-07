// node --experimental-strip-types --test src/lib/explosive-v2.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import * as V from "./explosive-v2.ts";
import { buildV2Week, scoreWeek, v2BarReading, v2ForwardTally, type V2Bar } from "./explosive-v2-forward.ts";
import { cardsOf, stripOf } from "./explosive-v2.server.ts";
import { explosiveV2Results as R } from "./explosive-v2-results.ts";
import { ingredientTable, tableCounts } from "./explosive-ingredients-table.ts";
import { exploderScore } from "./exploder-score.ts";
import { LEDGER } from "./test-ledger.ts";

const register = JSON.parse(readFileSync(fileURLToPath(new URL("../../research/register.json", import.meta.url)), "utf8")) as { entries: Array<Record<string, string>> };
const entry = register.entries.find((e) => e.id === V.HISTORY_ID)!;

test("both entries are registered and mapped in the ledger", () => {
  assert.ok(entry);
  assert.ok(register.entries.find((e) => e.id === V.FORWARD_ID));
  assert.ok(LEDGER[V.HISTORY_ID]);
  assert.ok(LEDGER[V.FORWARD_ID]);
});

test("the coded lines are the register's lines", () => {
  const p = entry.procedure;
  assert.match(p, /10th percentile of its own last 250 daily values/);
  assert.equal(V.LINES.coiledPct, 0.1);
  assert.equal(V.LINES.bbHistory, 250);
  assert.match(p, /at least 1\.5x the mean of t-64\.\.t-5/);
  assert.equal(V.LINES.quietVolRatio, 1.5);
  assert.match(p, /below 3% AND \|close t \/ close t-20 - 1\| below 5%/);
  assert.match(p, /at least 95% of the highest close t-249\.\.t AND mean volume t-19\.\.t at most 0\.8x/);
  assert.match(p, /rose 20% or more in one session on t-2\.\.t while this stock's own largest one-session rise on t-2\.\.t is below 10%/);
  assert.match(p, /at least 2\.5/);
  assert.match(p, /SEARCH 2022-12-01 to 2024-05-31, CHECK 2024-06-01 to 2025-05-31, JUDGE 2025-06-01 on/);
  assert.deepEqual([...V.LINES.search], ["2022-12-01", "2024-05-31"]);
  assert.match(p, /t at least 2\.0, at least 100 flagged rows over at least 6 months/);
  assert.match(p, /t at least 1\.65, at least 50 flagged rows/);
  assert.match(entry.passRule, /calibration slope 0\.8 to 1\.25; at least 12 JUDGE months/);
  assert.match(entry.data, /at least 270 earlier bars/);
  assert.equal(V.LINES.minBars, 271);
});

test("Bollinger width and coiling", () => {
  const flat = Array.from({ length: 400 }, (_, i) => 100 + 10 * Math.sin(i / 3));
  for (let i = 380; i < 400; i++) flat[i] = 100 + 0.01 * (i % 2);
  const w = V.bbWidths(flat);
  assert.ok(Number.isNaN(w[18]));
  assert.ok(w[399] < w[300]);
  assert.equal(V.coiledAt(w, 399), true);
  assert.equal(V.coiledAt(w, 300), false);
  assert.equal(V.coiledAt(w, 200), null);
  // A break out of the coil: the close of i above every close of the 20 before.
  const c = [...flat, 101];
  const w2 = V.bbWidths(c);
  assert.equal(V.coilBreakAt(c, w2, 400), true);
  assert.equal(V.coilBreakAt(flat, w, 399), false);
});

test("quiet buying, quiet high and the peer jump", () => {
  const c = Array.from({ length: 300 }, () => 10);
  const v = Array.from({ length: 300 }, () => 1000);
  for (let i = 295; i < 300; i++) v[i] = 2000;
  assert.equal(V.quietBuyingAt(c, v, 299), true);
  c[299] = 10.5;
  assert.equal(V.quietBuyingAt(c, v, 299), false);
  const c2 = Array.from({ length: 300 }, (_, i) => 10 + i / 100);
  const v2 = Array.from({ length: 300 }, (_, i) => (i >= 280 ? 500 : 1000));
  assert.equal(V.quietHighAt(c2, v2, 299), true);
  assert.equal(V.quietHighAt(c2, v, 299), false);
  const got = V.peerJumps([
    { ind: "Biotech", rise3: 0.3 },
    { ind: "Biotech", rise3: 0.02 },
    { ind: "Biotech", rise3: 0.12 },
    { ind: "Banks", rise3: 0.5 },
    { ind: null, rise3: 0 },
  ]);
  assert.deepEqual(got, [false, true, false, null, null]);
});

test("stage: already ran, ignition, fuel, quiet", () => {
  const base = Array.from({ length: 100 }, () => 10);
  const vol = Array.from({ length: 100 }, () => 1000);
  assert.equal(V.stageAt(base, vol, 99, false, false).stage, "quiet");
  assert.equal(V.stageAt(base, vol, 99, false, true).stage, "fuel");
  assert.equal(V.stageAt(base, vol, 99, true, true).stage, "ignition");
  const ran = [...base.slice(0, 95), 10, 11, 12, 12.5, 13];
  const s = V.stageAt(ran, vol, 99, false, true);
  assert.equal(s.stage, "ran");
  assert.ok(Math.abs((s.ranBy ?? 0) - 0.3) < 1e-9);
  const brk = [...base.slice(0, 99), 10.4];
  const v3 = [...vol.slice(0, 99), 3000];
  assert.equal(V.stageAt(brk, v3, 99, false, false).stage, "ignition");
});

test("the multi-feature logistic fit recovers a known slope and predicts", () => {
  const rnd = V.mulberry32(7);
  const X: number[][] = [];
  const y: number[] = [];
  for (let i = 0; i < 20000; i++) {
    const a = rnd() * 4 - 2;
    const b = rnd() < 0.3 ? 1 : 0;
    X.push([a, b]);
    y.push(rnd() < V.sigmoid(-1 + 0.8 * a + 0.5 * b) ? 1 : 0);
  }
  const beta = V.fitLogit(X, y);
  assert.ok(Math.abs(beta[0] + 1) < 0.1, `b0 ${beta[0]}`);
  assert.ok(Math.abs(beta[1] - 0.8) < 0.1, `b1 ${beta[1]}`);
  assert.ok(Math.abs(beta[2] - 0.5) < 0.15, `b2 ${beta[2]}`);
  const p = V.predictLogit(beta, [0, 1]);
  assert.ok(p > 0.3 && p < 0.45);
});

test("verdict rules", () => {
  const ok = { n: 500, months: 12, mean: 0.01, t: 2.5 };
  assert.equal(V.ingredientVerdict(ok, { n: 80, months: 6, mean: 0.01, t: 1.7 }), "CONFIRMED");
  assert.equal(V.ingredientVerdict(ok, { n: 80, months: 6, mean: 0.01, t: 1.2 }), "NOT REPEATED");
  assert.equal(V.ingredientVerdict({ ...ok, t: 1.5 }, ok), "NOT CARRIED");
  assert.equal(V.ingredientVerdict({ ...ok, n: 50 }, ok), "TOO FEW");
  const j = { confirmed: 1, months: 15, gainV1: { mean: 1e-4, t: 3 }, gainBase: { mean: 1e-3 }, bhP: 0.01, halves: [1e-4, 1e-4] as [number, number], slope: 1, placeboPasses: false };
  assert.equal(V.targetVerdict(j), "PASSED");
  assert.equal(V.targetVerdict({ ...j, confirmed: 0 }), "NO NEW INGREDIENT");
  assert.equal(V.targetVerdict({ ...j, months: 10 }), "TOO FEW TO TELL");
  assert.equal(V.targetVerdict({ ...j, placeboPasses: true }), "VOID");
  assert.equal(V.targetVerdict({ ...j, halves: [1e-4, -1e-5] }), "NOT BETTER THAN V1");
  assert.equal(V.targetVerdict({ ...j, slope: 0.7 }), "NOT BETTER THAN V1");
  assert.equal(V.fileVerdict(["PASSED", "VOID", "PASSED"]), "passed in part");
  assert.deepEqual(V.bh([0.01, 0.04, null, 0.03]).map((x) => (x == null ? null : Math.round(x * 1e4) / 1e4)), [0.03, 0.04, null, 0.04]);
});

test("the results file is consistent with its own rules", () => {
  assert.equal(R.registerId, V.HISTORY_ID);
  for (const t of R.targets) {
    const confirmed = R.ingredients.filter((i) => i.perTarget.find((p) => p.target === t.target)?.verdict === "CONFIRMED").map((i) => i.id);
    assert.deepEqual(t.confirmed, confirmed);
    assert.deepEqual(t.uses, confirmed.filter((id) => V.BAR_ONLY.includes(id)));
    assert.equal(t.model.beta.length, 2 + t.uses.length);
    assert.equal(t.deciles.length, 10);
  }
  assert.equal(R.verdict, V.fileVerdict(R.targets.map((t) => t.verdict)));
});

test("bar readings, the week and its grading", () => {
  const days: string[] = [];
  const closes: number[] = [];
  const volumes: number[] = [];
  for (let i = 0; i < 320; i++) {
    days.push(new Date(Date.UTC(2025, 0, 1) + i * 86400000).toISOString().slice(0, 10));
    closes.push(20 + 3 * Math.sin(i / 4));
    volumes.push(1e6);
  }
  const bars = { days, closes, volumes };
  const r = v2BarReading(bars, days[319])!;
  assert.equal(r.length, 8);
  assert.equal(v2BarReading(bars, "2024-01-01"), null);
  const model: V.V2Model = { target: "EXPLODE60", uses: ["N1"], beta: [-3, 0.9, 0.2], fittedOn: "test" };
  const v1Model: V.V2Model = { target: "EXPLODE60", uses: [], beta: [-3, 0.9], fittedOn: "test" };
  const members = [{ symbol: "AAA", close: 5 }, { symbol: "BBB", close: 50 }, { symbol: "CCC", close: 12 }];
  const groupsHi = { 7: 5, 12: 1 } as const;
  const ranked = [
    { symbol: "AAA", close: 5, score: exploderScore(groupsHi), groups: groupsHi },
    { symbol: "CCC", close: 12, score: -5, groups: {} },
    { symbol: "BBB", close: 50, score: -6, groups: {} },
  ];
  const readings = new Map<string, V2Bar>([["AAA", [1, 0, 0, 0, 0.01, 0.05, 0]], ["BBB", [0, 0, 0, 0, 0.3, 0.4, 0]]]);
  const w = buildV2Week("2026-12-11", V.FORWARD_ID, members, ranked, readings, () => "Biotech", model, v1Model);
  assert.equal(w.same, false);
  assert.equal(w.covered, 2);
  assert.equal(w.flags[0], "1000-");
  assert.equal(w.stage, "qrq");
  assert.ok(w.v2[0] > w.v1Chance[0]);
  const s = scoreWeek(w, { g: "2027-03-12", s: "oos", e: "100", c: "000" }, 0.08)!;
  assert.equal(s.n, 2);
  assert.ok(s.v2 >= 0 && s.v1 >= 0);
  const cards = cardsOf(w);
  assert.equal(cards[0].symbol, "AAA");
  assert.equal(cards[0].flags.N1, true);
  const strip = stripOf([{ w, o: null }], new Map([["AAA", 8], ["BBB", 25]]), "2026-12-20");
  assert.equal(strip.find((x) => x.symbol === "AAA")?.outcome, "exploded");
  assert.equal(strip.find((x) => x.symbol === "BBB")?.outcome, "collapsed");
  const t = v2ForwardTally([w], [s], "2026-12-20");
  assert.equal(t.status, "collecting");
  const same = buildV2Week("2026-12-11", V.FORWARD_ID, members, ranked, readings, () => null, { ...v1Model }, v1Model);
  assert.equal(v2ForwardTally([same], [], "2026-12-20").status, "V2 EQUALS V1");
  assert.equal(v2ForwardTally([w], [], "2028-02-01").status, "TOO FEW TO TELL");
});

test("the ingredient table reads every tested ingredient with a verdict and n", () => {
  const rows = ingredientTable();
  assert.ok(rows.length >= 30 + 4 + 16 + 4 + 21);
  const c = tableCounts(rows);
  assert.equal(c.carried + c.failed + c.open, rows.length);
  assert.ok(rows.some((r) => r.name.startsWith("v1:") && r.state === "carried"));
  for (const r of rows) assert.ok(r.verdict && r.event && r.effect, r.name);
});

test("six-stage lifecycle rules, lead times and PR-AUC", async () => {
  const LC = await import("./explosive-lifecycle.ts");
  const flat = Array.from({ length: 300 }, () => 10);
  const vol = Array.from({ length: 300 }, () => 1000);
  const w = V.bbWidths(flat);
  assert.equal(LC.stage6At(flat, vol, 299, false, w).stage, 1);
  assert.equal(LC.stage6At(flat, vol, 299, true, w).stage, 4);
  const ran = [...flat.slice(0, 295), 10, 11, 12, 12.5, 13];
  assert.equal(LC.stage6At(ran, vol, 299, false, V.bbWidths(ran)).stage, 5);
  const ex = [...flat.slice(0, 290), 10, 12, 14, 16, 17, 18, 17, 16, 15.5, 15.6];
  assert.equal(LC.stage6At(ex, vol, 299, false, V.bbWidths(ex)).stage, 6);
  const acc = Array.from({ length: 300 }, (_, i) => 10 + (i % 2 ? 0.05 : 0));
  const av = acc.map((_, i) => (i % 2 ? 3000 : 1000));
  assert.equal(LC.stage6At(acc, av, 299, false, V.bbWidths(acc)).stage, 2);
  const lt = LC.leadTimes([10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 13, 13], [1, 2, 2, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
  assert.deepEqual(lt, [{ start: 11, lead: 1 }]);
  assert.equal(LC.averagePrecision([0.9, 0.8, 0.1], [1, 0, 1]), (1 + 2 / 3) / 2);
  assert.equal(LC.rankScore(1, 101), 100);
  assert.equal(LC.rankScore(101, 101), 0);
  const { RESEARCH_MAP } = await import("./explosive-research-map.ts");
  assert.ok(RESEARCH_MAP.length >= 20);
});

// The factor-tilt regression and its words (factor-tilt.ts), the backdrop lines' "–" paths (backdrop.ts), and that no
// picker ranking moves when tilts are worked out beside it.
//
//   node --experimental-strip-types --test src/lib/factor-tilt.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { TILT_FACTORS, UNTESTED_LINE, factorTilt, matchedReturns, ols, tiltChipText, tiltLeans, tiltRow, tiltTitle, tiltWords } from "./factor-tilt.ts";
import type { FactorRow } from "./outside/french-factors.ts";
import { assetBackdrop, currencyItems, futuresKind, liveItems, pairSides, spotFor, stripBackdrop, tiltItems } from "./backdrop.ts";
import { rankArm } from "./cheap-screen.ts";

/** A small deterministic generator (mulberry32), so the synthetic data is the same on every run. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Weekday dates from a start, `n` of them. */
function weekdays(start: string, n: number): string[] {
  const out: string[] = [];
  let t = Date.parse(`${start}T12:00:00Z`);
  while (out.length < n) {
    const d = new Date(t);
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) out.push(d.toISOString().slice(0, 10));
    t += 86400_000;
  }
  return out;
}

function factorDays(n: number, seed = 7, drop: Array<"RMW" | "CMA"> = []): FactorRow[] {
  const r = rng(seed);
  return weekdays("2025-01-02", n).map((d) => {
    const row: FactorRow = { d, "Mkt-RF": (r() - 0.5) * 0.03, SMB: (r() - 0.5) * 0.015, HML: (r() - 0.5) * 0.015, RMW: (r() - 0.5) * 0.01, CMA: (r() - 0.5) * 0.01, Mom: (r() - 0.5) * 0.02 };
    for (const k of drop) row[k] = null;
    return row;
  });
}

/** Closes whose daily returns are exactly alpha + sum(beta * factor): the first close on the first factor day, at 50. */
function closesFrom(factors: FactorRow[], beta: Record<string, number>, alpha = 0.0002): Array<[string, number]> {
  let c = 50;
  return factors.map((f, i) => {
    if (i > 0) c *= 1 + alpha + Object.entries(beta).reduce((a, [k, b]) => a + b * ((f[k as keyof FactorRow] as number | null) ?? 0), 0);
    return [f.d, c] as [string, number];
  });
}

const KNOWN = { "Mkt-RF": 1.3, SMB: 0.55, HML: -0.4, RMW: 0.2, CMA: -0.15, Mom: 0.35 };

test("ols: recovers an exact linear model and refuses dependent columns", () => {
  const X = [[1, 2, 3], [1, 0, 1], [1, 5, -2], [1, 1, 1], [1, -3, 4]];
  const b = [0.5, -1.25, 2];
  const y = X.map((r) => r.reduce((a, x, j) => a + x * b[j], 0));
  const got = ols(X, y)!;
  got.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-9));
  assert.equal(ols([[1, 2, 4], [1, 3, 6], [1, 4, 8], [1, 5, 10]], [1, 2, 3, 4]), null, "the third column is twice the second");
  assert.equal(ols([[1, 2]], [1]), null, "fewer rows than columns");
});

test("regression: known synthetic betas recovered within 1e-6, over the last 252 matched days", () => {
  const factors = factorDays(320);
  const closes = closesFrom(factors, KNOWN);
  const t = factorTilt(closes, factors)!;
  assert.ok(t, "a tilt is worked out");
  for (const id of TILT_FACTORS) assert.ok(Math.abs((t.beta[id] as number) - KNOWN[id]) < 1e-6, `${id}: ${t.beta[id]} vs ${KNOWN[id]}`);
  assert.ok(Math.abs(t.alpha - 0.0002) < 1e-6);
  assert.ok(t.r2 > 0.999999);
  assert.equal(t.n, 252);
  assert.equal(t.to, factors[factors.length - 1].d);
  assert.equal(t.from, factors[factors.length - 252].d);
  assert.deepEqual(t.factors, TILT_FACTORS);
});

test("regression: falls back to market, size, value and momentum when the five-factor columns are missing", () => {
  const factors = factorDays(300, 11, ["RMW", "CMA"]);
  const beta = { "Mkt-RF": 0.8, SMB: -0.3, HML: 0.6, Mom: -0.25 };
  const t = factorTilt(closesFrom(factors, beta), factors)!;
  assert.deepEqual(t.factors, ["Mkt-RF", "SMB", "HML", "Mom"]);
  for (const [k, v] of Object.entries(beta)) assert.ok(Math.abs((t.beta[k as keyof typeof t.beta] as number) - v) < 1e-6);
  assert.equal(t.beta.RMW, null);
  const row = tiltRow(t);
  assert.deepEqual([row.b[3], row.b[4]], [null, null]);
});

test("'–' paths: too few matched days, gaps, no factors, bad closes", () => {
  const factors = factorDays(300);
  const closes = closesFrom(factors, KNOWN);
  assert.equal(factorTilt(closes.slice(-110), factors), null, "fewer than 120 returns");
  assert.ok(factorTilt(closes.slice(-122), factors), "121 returns is enough");
  assert.equal(factorTilt(closes, null), null);
  assert.equal(factorTilt(closes, []), null);
  assert.equal(factorTilt([], factors), null);
  // Every other close missing: no two closes on consecutive factor days, so nothing matches.
  assert.equal(matchedReturns(closes.filter((_, i) => i % 2 === 0), factors).length, 0);
  // Closes after the factor files end are not used.
  const late: Array<[string, number]> = [...closes, ["2027-06-01", 999], ["2027-06-02", 1]];
  assert.equal(factorTilt(late, factors)!.to, factors[factors.length - 1].d);
  assert.equal(matchedReturns([["2025-01-02", 0], ["2025-01-03", 10], ["2025-01-06", Number.NaN]], factors).length, 0);
  // The backdrop line for no tilt says "–" and why, with the factor files' date.
  const none = tiltItems(null, "2026-10-31", null);
  assert.equal(none.length, 1);
  assert.equal(none[0].value, "–");
  assert.match(none[0].detail, /Fewer than 120/);
  assert.equal(none[0].asOf, "2026-10-31");
});

test("words, chip and hover: plain leans, every figure, the window and the untested line", () => {
  const factors = factorDays(320);
  const row = tiltRow(factorTilt(closesFrom(factors, KNOWN), factors)!);
  assert.equal(tiltWords(row), "Moves 1.3x the market; leans small-company, growth and high-momentum.");
  assert.deepEqual(tiltLeans(row).map((l) => l.id), ["SMB", "HML", "Mom"]);
  assert.equal(tiltChipText(row), "moves 1.3× the market · small company · growth");
  const title = tiltTitle(row, "2026-12-07");
  assert.match(title, /Market beta 1\.30, size \(small less big\) \+0\.55, value \(cheap less dear\) −0\.40, momentum \+0\.35, profitability \+0\.20, investment −0\.15\./);
  assert.match(title, /R² 1\.00/);
  assert.match(title, /252 trading days, 2025-\d\d-\d\d to 2026-\d\d-\d\d; worked out 2026-12-07/);
  assert.ok(title.endsWith(UNTESTED_LINE));
  assert.equal(tiltWords({ b: [0.1, 0, 0, null, null, 0] }), "Has barely moved with the market (0.10x); no strong lean on size, value, momentum, profitability or investment.");
  assert.match(tiltWords({ b: [-0.4, -0.5, 0, 0.3, 0.3, -0.3] }), /^Has moved against the market \(-0\.40x\); leans large-company, low-momentum \(recent losers\), high-profit and slow-investing\.$/);
  const lines = tiltItems(row, "2026-10-31", null);
  assert.deepEqual(lines.map((l) => l.label).slice(0, 2), ["Factor tilt, in plain words", "Market beta"]);
  assert.ok(lines.every((l) => l.source && l.url && l.asOf));
});

test("backdrop by kind: '–' lines when every store is missing, never an empty or thrown answer", () => {
  const empty = {};
  const strip = stripBackdrop(empty);
  assert.ok(strip.length >= 10);
  for (const b of strip) {
    assert.equal(b.value, "–", b.label);
    assert.ok(b.source && b.url, `${b.label} names a source and link`);
    assert.equal(b.asOf, null);
  }
  assert.deepEqual(pairSides("EURUSD"), ["EUR", "USD"]);
  assert.deepEqual(pairSides("USDJPY"), ["USD", "JPY"]);
  assert.deepEqual(pairSides("DXY"), ["USD"]);
  assert.deepEqual(pairSides("JPY=X", "JPY"), ["USD", "JPY"]);
  const fx = currencyItems(empty, "USDCHF");
  assert.ok(fx.some((b) => /IMF/.test(b.label) && b.value === "–" && /not read/.test(b.detail)));
  assert.ok(fx.some((b) => /CHF policy rate/.test(b.label)));
  assert.ok(currencyItems(empty, "NZDUSD").some((b) => /NZD economy/.test(b.label) && /no leading-indicator/.test(b.detail)));
  assert.deepEqual(["CL=F", "GC=F", "SIL=F", "ZN=F", "^TNX", "ES=F", "NKD=F", "ZC=F"].map(futuresKind), ["oil", "gold", "silver", "rates", "rates", "us-index", "japan-index", "other"]);
  assert.equal(spotFor("MGC=F"), "XAUUSD=X");
  assert.equal(spotFor("CL=F"), null);
  assert.equal(assetBackdrop("futures", "ZC=F", "ZC=F", empty).length, 0, "grains: nothing kept bears on them");
  assert.ok(assetBackdrop("crypto", "BTC", "BTC-USD", empty).every((b) => b.value === "–"));
  const eq = assetBackdrop("equity", "AAPL", "AAPL", empty, null, "why");
  assert.equal(eq[0].detail, "why");
});

test("live lines: Pyth price and time, Pyth against Coinbase only when both ticked close together, the metal basis", () => {
  const t0 = Date.parse("2026-12-07T15:00:00Z");
  const coin = liveItems({ kind: "crypto", symbol: "BTC", pythCarries: true, pyth: { price: 60060, asOf: t0, source: "pyth" }, venue: { price: 60000, asOf: t0 - 5000, source: "coinbase" }, spot: null, spotName: null, future: null });
  assert.equal(coin[0].value, "60,060");
  assert.equal(coin[0].asOf, new Date(t0).toISOString());
  assert.equal(coin[1].value, "+0.100%");
  const stale = liveItems({ kind: "crypto", symbol: "BTC", pythCarries: true, pyth: { price: 60060, asOf: t0, source: "pyth" }, venue: { price: 60000, asOf: t0 - 600_000, source: "coinbase" }, spot: null, spotName: null, future: null });
  assert.equal(stale[1].value, "–");
  assert.equal(liveItems({ kind: "crypto", symbol: "X", pythCarries: false, pyth: null, venue: null, spot: null, spotName: null, future: null }).length, 0, "not carried by Pyth: no Pyth line");
  const gold = liveItems({ kind: "futures", symbol: "GC=F", pythCarries: false, pyth: null, venue: null, spot: { price: 4000, asOf: t0, source: "pyth" }, spotName: "gold", future: 4020 });
  assert.equal(gold[0].value, "+20.00 (+0.50%)");
  assert.equal(liveItems({ kind: "futures", symbol: "GC=F", pythCarries: false, pyth: null, venue: null, spot: null, spotName: "gold", future: 4020 })[0].value, "–");
});

test("rankings unchanged: a picker's ranking is the same before and after tilts are worked out, and no ranking file reads them", () => {
  const rows = [
    { symbol: "AAA", volumeMultiple: 3.1, ret20: 0.12 },
    { symbol: "BBB", volumeMultiple: 5.4, ret20: -0.03 },
    { symbol: "CCC", volumeMultiple: 3.1, ret20: 0.4 },
    { symbol: "DDD", volumeMultiple: 1.2, ret20: 0.25 },
  ];
  const before = { A: rankArm("A", rows).map((r) => r.symbol), B: rankArm("B", rows).map((r) => r.symbol) };
  assert.deepEqual(before, { A: ["BBB", "AAA", "CCC", "DDD"], B: ["CCC", "DDD", "AAA", "BBB"] }, "the snapshot");
  const factors = factorDays(300);
  const tilts = Object.fromEntries(rows.map((r, i) => [r.symbol, factorTilt(closesFrom(factors, { ...KNOWN, "Mkt-RF": 0.5 + i }), factors)]));
  assert.ok(Object.values(tilts).every(Boolean));
  const after = { A: rankArm("A", rows).map((r) => r.symbol), B: rankArm("B", rows).map((r) => r.symbol) };
  assert.deepEqual(after, before);
  assert.deepEqual(rows.map((r) => Object.keys(r).sort()), rows.map(() => ["ret20", "symbol", "volumeMultiple"]), "rows are not touched");
  // Ranking and scoring code never imports the tilt or backdrop modules.
  for (const f of ["cheap-screen.ts", "cheap-forward.ts", "picks-engine.ts", "picks.server.ts", "explosive-board.ts", "explosive-rules.ts", "exploder-score.ts", "screens.ts", "signals.ts", "model-portfolio.ts", "breakout-rules.ts"]) {
    let text = "";
    try {
      text = readFileSync(new URL(`./${f}`, import.meta.url), "utf8");
    } catch {
      continue;
    }
    assert.ok(!/factor-tilt|backdrop/.test(text), `${f} must not read the tilts`);
  }
});

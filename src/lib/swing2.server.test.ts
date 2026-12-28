// Swing round 2's nightly step end to end on an in-memory database with every migration applied and fake Yahoo
// answers: it waits for the five-family step, ranks stored closes with the baseline, reads charts inside what is left
// of the shared cap, publishes the list, writes the record once, grades it from stored closes, and stops on a refusal.
// No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "./test-pglite.ts";
import { nextSession, previousSession } from "./nyse-calendar.ts";
import * as S from "./swing2.ts";
import { CONTEXT_SYMBOLS, mergeBars, prescreen, splitSuspect, tally2, type Day2, type Outcome2 } from "./swing2-live.ts";
import { armLine, badgeOf, engineChips, horizonNote, realizedFor, verdictWords } from "./swing2-words.ts";

aliasImports();
const { collectSwing2, gradeSwing2, readSwing2, DAY2_KIND, RUN_READS_KEY, STAGE2_KEY, VIEW2_KEY } = await import("./swing2.server.ts");

const D = "2026-12-09";
const MARKETS = [
  { s: "UPP", n: "Up Co", sec: "Technology", cap: 50_000 },
  { s: "FLT", n: "Flat Co", sec: "Finance", cap: 5_000 },
  { s: "DWN", n: "Down Co", sec: "Health Care", cap: 500 },
  { s: "PNY", n: "Penny Co", sec: "Energy", cap: 300 },
];

function sessionsTo(day: string, n: number): string[] {
  const out: string[] = [];
  let d = day;
  for (let i = 0; i < n; i++) {
    out.unshift(d);
    d = previousSession(d);
  }
  return out;
}
/** UPP climbs 0.2% a session, DWN falls, FLT wiggles, PNY is a $2 stock (never ranked). */
function closesFor(sym: string, n: number): number[] {
  return Array.from({ length: n }, (_, i) => {
    const w = i % 2 ? 0.3 : -0.3;
    if (sym === "UPP") return 60 * 1.002 ** i + w;
    if (sym === "DWN") return 90 * 0.999 ** i + w;
    if (sym === "PNY") return 2 + w * 0.1;
    return 50 + w;
  });
}
const chartJson = (days: string[], close: number[]) => ({
  chart: { result: [{ timestamp: days.map((d) => Date.parse(`${d}T14:30:00Z`) / 1000), indicators: { quote: [{ open: close.map((c, i) => (i ? close[i - 1] : c)), high: close.map((c) => c * 1.01), low: close.map((c) => c * 0.99), close, volume: close.map(() => 2e6) }] } }] },
});

async function seed(sql: Awaited<ReturnType<typeof migratedDb>>, days: string[]) {
  const values: string[] = [];
  for (const m of MARKETS) {
    const c = closesFor(m.s, days.length);
    for (const [i, day] of days.entries()) values.push(`('${m.s}', '${day}', ${c[i]}, 0, 0, 0, 0, false, false, false, false)`);
  }
  await sql.query(`insert into screen_days (symbol, day, close, ret1, ret5, ret20, z, surge, plunge, high63, low63) values ${values.join(",")}`);
}
const kv = (sql: Awaited<ReturnType<typeof migratedDb>>, key: string, value: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value`;

function fakeYahoo(days: string[], asked: string[], refuse = false) {
  return async (url: string) => {
    const sym = decodeURIComponent(url.split("/chart/")[1].split("?")[0]);
    assert.match(url, /range=6mo/);
    asked.push(sym);
    if (refuse) return new Response(null, { status: 429 });
    const tail = days.slice(-126);
    const isStock = MARKETS.some((m) => m.s === sym);
    const c = isStock ? closesFor(sym, days.length).slice(-126) : tail.map(() => (sym === "^VIX" ? 16 : sym === "^TNX" ? 4.2 : 100));
    return new Response(JSON.stringify(chartJson(tail, c)), { status: 200 });
  };
}

/** A small model by hand: the baseline and the trend engine lean on "above its 200-day average"; nothing else counts. */
function model(): S.FrozenModel {
  const one = (names: string[], pick: Record<string, number>): S.Logit => ({ names, mu: names.map(() => 0), sd: names.map(() => 1), beta: [-1.5, ...names.map((nm) => pick[nm] ?? 0)] });
  return {
    trainedThrough: "2026-10-29",
    rows: 1,
    baseline: one([...S.BASELINE], { c_sma200: 5 }),
    baselineIso: null,
    engines: S.ENGINES.map((e) => ({ id: e.id, names: S.featuresOf(e.id), logit: one(S.featuresOf(e.id), e.id === "trend" ? { c_sma200: 5 } : {}), gbt: null, use: "logit" as const })),
    stack: { names: [...S.ENGINES.map((e) => `engine:${e.id}`), ...S.STACK_CONTEXT], mu: [...S.ENGINES.map(() => 0), ...S.STACK_CONTEXT.map(() => 0)], sd: [...S.ENGINES.map(() => 1), ...S.STACK_CONTEXT.map(() => 1)], beta: [0, 1, 0, 0, 0, 0, ...S.STACK_CONTEXT.map(() => 0)] },
    iso: null,
    horizons: S.HORIZON_TARGETS.map((h) => ({ id: h.id, label: h.label, logit: one([...S.HORIZON_FEATURES], {}), iso: null, baseRate: 0.2 })),
    ret: { mu: S.HORIZON_FEATURES.map(() => 0), sd: S.HORIZON_FEATURES.map(() => 1), w: [0.01, ...S.HORIZON_FEATURES.map(() => 0)], q10: -1, q90: 1 },
    har: [0, 0, 0, 1],
  };
}

async function ready(days: string[]) {
  const sql = await migratedDb();
  await seed(sql, days);
  // The five-family step finished the session and kept SPY's closes.
  await kv(sql, "swing-today", { day: D, complete: true, candidates: [] });
  await kv(sql, "swing-spy", { days, closes: days.map((_, i) => 400 + i * 0.1) });
  return sql;
}

test("the list: baseline on stored closes, charts for the chosen and the context, the ensemble's rank, one record, graded from the store", async () => {
  const days = sessionsTo(D, 300);
  const sql = await ready(days);
  const asked: string[] = [];
  const note = await collectSwing2(sql, { now: new Date(`${D}T22:00:00Z`), fetch: fakeYahoo(days, asked), markets: MARKETS, model: model() });
  assert.match(note, /3 of 3 read stocks qualify \(3 ranked by the baseline\); record for 2026-12-09 written \(3 in the list, 3 read\)/);
  // The context symbols and the three stocks at $5 or more; never the $2 stock.
  assert.deepEqual([...asked].sort(), [...CONTEXT_SYMBOLS, "DWN", "FLT", "UPP"].sort());
  const { view } = await readSwing2(sql);
  assert.equal(view?.day, D);
  assert.equal(view?.complete, true);
  assert.equal(view?.eligible, 3);
  assert.deepEqual(view!.rows.map((r) => r.s), ["UPP", "FLT", "DWN"], "ranked by the ensemble: furthest above its 200-day average first");
  const up = view!.rows[0];
  assert.ok(up.top && up.rank === 1);
  assert.ok(Math.abs(up.stop - (up.close - 2 * up.atr)) < 1e-9 && Math.abs(up.target - (up.close + 3 * up.atr)) < 1e-9);
  assert.equal(up.reasons[0], "above its 200-day average");
  assert.equal(up.cap, 50_000);
  assert.equal(up.values.length, S.NF);
  assert.equal(up.barsTo, D);
  // Context was read: VIX 16 and a flat credit spread reach the readings; live-only gaps stay missing.
  assert.ok(Math.abs((up.values[S.FI.vix_ln] as number) - Math.log(16)) < 1e-4);
  assert.equal(up.values[S.FI.earn_react], null);
  assert.equal(up.values[S.FI.sv_ratio], null);
  assert.ok(up.horizons.hit5 > 0 && up.horizons.hit5 < 1);
  assert.ok(up.ret && up.ret.lo < up.ret.exp && up.ret.exp < up.ret.hi);
  assert.ok(view!.market?.breadth50 != null);
  const recs = await sql<{ n: number }>`select count(*)::int as n from estimates where kind = ${DAY2_KIND}`;
  assert.equal(recs[0].n, 1);
  assert.match(await collectSwing2(sql, { now: new Date(`${D}T22:30:00Z`), fetch: async () => { throw new Error("must not be asked"); }, markets: MARKETS, model: model() }), /done for/);

  // 25 more sessions: UPP keeps climbing to its target line; the others drift.
  let d = D;
  const later: string[] = [];
  const all = [...days];
  for (let i = 0; i < 25; i++) {
    d = nextSession(d);
    all.push(d);
    later.push(`('UPP', '${d}', ${up.close * 1.01 ** (i + 1)}, 0, 0, 0, 0, false, false, false, false)`, `('FLT', '${d}', 50, 0, 0, 0, 0, false, false, false, false)`, `('DWN', '${d}', ${view!.rows[2].close}, 0, 0, 0, 0, false, false, false, false)`);
  }
  await sql.query(`insert into screen_days (symbol, day, close, ret1, ret5, ret20, z, surge, plunge, high63, low63) values ${later.join(",")}`);
  await kv(sql, "swing-spy", { days: all, closes: all.map(() => 400) });
  assert.match(await gradeSwing2(sql, { now: new Date(`${d}T23:00:00Z`) }), /graded 1 session; 1 of 1 sessions graded/);
  const load = await readSwing2(sql);
  const u = load.track.find((t) => t.s === "UPP")!;
  assert.equal(u.status, "graded");
  assert.equal(u.how, "T");
  assert.equal(load.track.find((t) => t.s === "FLT")!.how, "W");
  assert.equal(load.tally?.gradedSessions, 1);
  assert.equal(load.tally?.verdict, "running");
});

test("it waits for the five-family step, and reads only what that step left of the 120-chart cap in the same run", async () => {
  const days = sessionsTo(D, 300);
  const sql = await migratedDb();
  await seed(sql, days);
  const none = async () => { throw new Error("must not be asked"); };
  assert.match(await collectSwing2(sql, { now: new Date(`${D}T22:00:00Z`), fetch: none, markets: MARKETS, model: model() }), /wait for the five-family step/);
  await kv(sql, "swing-today", { day: D, complete: true, candidates: [] });
  assert.match(await collectSwing2(sql, { now: new Date(`${D}T22:00:00Z`), fetch: none, markets: MARKETS, model: model() }), /wait for SPY's close/);
  await kv(sql, "swing-spy", { days, closes: days.map(() => 400) });
  // The five-family step read 118 charts five minutes ago: two are left for this run.
  await kv(sql, RUN_READS_KEY, { at: `${D}T21:55:00.000Z`, n: 118 });
  const asked: string[] = [];
  const note = await collectSwing2(sql, { now: new Date(`${D}T22:00:00Z`), fetch: fakeYahoo(days, asked), markets: MARKETS, model: model() });
  assert.equal(asked.length, 2);
  assert.match(note, /2 charts read, 16 to go/);
  const [used] = await sql<{ n: number }>`select (value->>'n')::int as n from kv where key = ${RUN_READS_KEY}`;
  assert.equal(used.n, 120);
  // A later run (the cap is per run) finishes the rest.
  const done = await collectSwing2(sql, { now: new Date(`${D}T23:00:00Z`), fetch: fakeYahoo(days, asked), markets: MARKETS, model: model() });
  assert.match(done, /read stocks qualify/);
  assert.equal(asked.length, 18);
  assert.equal(new Set(asked).size, 18, "no chart is read twice");
});

test("a Yahoo refusal stops the reads, keeps the stage and pauses the next run", async () => {
  const days = sessionsTo(D, 300);
  const sql = await ready(days);
  const note = await collectSwing2(sql, { now: new Date(`${D}T22:00:00Z`), fetch: fakeYahoo(days, [], true), markets: MARKETS, model: model() });
  assert.match(note, /reads stopped: query1\.finance\.yahoo\.com refused \(429\)/);
  const [st] = await sql<{ n: number }>`select count(*)::int as n from kv where key = ${STAGE2_KEY}`;
  assert.equal(st.n, 1);
  const [v] = await sql<{ n: number }>`select count(*)::int as n from kv where key = ${VIEW2_KEY}`;
  assert.equal(v.n, 0, "nothing is published from a refused read");
  const again = await collectSwing2(sql, { now: new Date(`${D}T22:30:00Z`), fetch: async () => { throw new Error("must not be asked"); }, markets: MARKETS, model: model() });
  assert.match(again, /reads paused/);
});

test("the forward tally: judged at 60 graded sessions by the registered rule", () => {
  const rec = (day: string, topNet: number, restNet: number, spy: number): { rec: Day2; out: Outcome2 } => ({
    rec: { day, version: 1, writtenAt: `${day}T22:00:00Z`, model: "m", rows: [["AAA", 1, 0.3, 10, 1, "Technology", 70, 0.2], ["BBB", 0, 0.1, 10, 1, "Finance", 40, 0.2]], notRead: 0 },
    out: { gradedAt: "x", missing: 0, trades: [["AAA", 1, day, day, topNet > 0.05 ? "T" : "W", topNet, spy], ["BBB", 0, day, day, "W", restNet, spy]] },
  });
  const days = sessionsTo("2026-12-09", 60);
  const few = tally2(days.slice(0, 10).map((d) => rec(d, 0.02, 0.0, 0.01)), "2027-01-15");
  assert.equal(few.verdict, "running");
  assert.equal(few.gradedSessions, 10);
  assert.ok(Math.abs((few.vsSpy.mean as number) - 0.01) < 1e-12);
  // 60 sessions, the list ahead of SPY on most days with some spread (so a t exists), and ahead of the other stocks.
  const good = tally2(days.map((d, i) => rec(d, 0.03 + (i % 3) * 0.004, 0.0, 0.01)), "2027-03-15");
  assert.equal(good.judged, true);
  assert.equal(good.verdict, "passed");
  const bad = tally2(days.map((d, i) => rec(d, -0.01 + (i % 3) * 0.004, 0.0, 0.01)), "2027-03-15");
  assert.equal(bad.verdict, "no edge");
  assert.ok(bad.longestLosing >= 1);
  // Ahead of SPY but not of the other stocks read: no edge.
  assert.equal(tally2(days.map((d, i) => rec(d, 0.03 + (i % 3) * 0.004, 0.05, 0.01)), "2027-03-15").verdict, "no edge");
  // The judging day arrives with too few sessions.
  assert.equal(tally2(days.slice(0, 10).map((d) => rec(d, 0.02, 0, 0.01)), "2027-12-31").verdict, "too few to tell");
});

test("words: a ranking that has not passed history AND forward never reads as a call", () => {
  assert.equal(badgeOf("passed", "passed").label, "Passed a test");
  assert.equal(badgeOf("passed", "running").label, "Held on history, forward record running");
  for (const h of ["no better than the universe", "no better than the simple model", "not calibrated"]) {
    // A ranking that was tested and failed is never called "untested", and never reads as passed whatever the forward says.
    assert.equal(badgeOf(h, "running").label, "No edge on history");
    assert.equal(badgeOf(h, "passed").label, "No edge on history");
    assert.equal(badgeOf(h, "running").tone, "down");
    assert.match(verdictWords(h).head, /^This ranking did not pass its test: not a call that these will rise\.$/);
    assert.match(verdictWords(h).tail, /not a list to buy/);
  }
  assert.match(verdictWords("no better than the universe", -0.006).tail, /did worse than the average stock, not better/);
  assert.match(verdictWords("no better than the universe", -0.006, -1.9).tail, /trailed the average stock, by too little to rule out chance/);
  assert.match(verdictWords("no better than the universe", 0.001).tail, /did no better than the average stock/);
  assert.match(verdictWords("passed").head, /not a call/);
  const part = { dates: 146, meanNet: 0.004, meanUniverse: 0.001, vsUniverse: { mean: 0.003, t: 1.2 }, vsBaseline: { mean: 0.001, t: 0.4 } };
  assert.equal(
    armLine({ full: part, halves: [{ ...part, vsUniverse: { mean: 0.004, t: 1.5 } }, { ...part, vsUniverse: { mean: 0.002, t: -0.3 } }], holdout: { ...part, vsUniverse: { mean: -0.001, t: -0.2 } }, pRandom: 0.2, hitRate: 0.2, stopRate: 0.3, worstFall: -0.2, longestLosingDates: 4 }),
    "On 146 past dates its list made +0.40% a trade after costs against +0.10% for the average stock (difference +0.30%, t 1.5 / −0.3 by half; last 12 months −0.10%).",
  );
  assert.deepEqual(engineChips([{ id: "trend", p: 0.3 }, { id: "momentum", p: 0.2 }], 0.2), ["trend"]);
  // An over-confident chance is shown with what stocks scored like it really did.
  const bins = [{ meanP: 0.13, rate: 0.28 }, { meanP: 0.3, rate: 0.28 }, { meanP: 0.58, rate: 0.3 }];
  assert.equal(realizedFor(0.6, bins), 0.3);
  assert.equal(realizedFor(0.2, bins), 0.28);
  assert.equal(realizedFor(0.05, bins), 0.28);
  assert.equal(realizedFor(0.5, []), null);
  assert.equal(horizonNote("passed"), "beat the base rate");
  assert.equal(horizonNote("no better than the base rate"), "no better than the base rate");
  assert.equal(horizonNote("passed", "volatility"), "beat the naive forecast");
  assert.equal(horizonNote("no better than the base rate", "return"), "no better than the average return");
  assert.equal(horizonNote("did not pass", "interval"), "did not hold its 80%");
});

test("stored closes are not split-adjusted: the chart rescales them, and a split-sized jump keeps a stock out", () => {
  const days = sessionsTo(D, 300);
  // A 2-for-1 split 50 sessions ago: the stored closes halve overnight; the chart (split-adjusted) covers the last 126.
  const stored = days.map((_, i) => (i < 250 ? 100 : 50) + (i % 2 ? 0.2 : -0.2));
  const adjusted = days.map((_, i) => 50 + (i % 2 ? 0.1 : -0.1));
  assert.equal(splitSuspect(stored), true);
  assert.equal(splitSuspect(adjusted), false);
  const tail = days.slice(-126);
  const chart = { days: tail, open: adjusted.slice(-126), high: adjusted.slice(-126).map((c) => c + 1), low: adjusted.slice(-126).map((c) => c - 1), close: adjusted.slice(-126), volume: tail.map(() => 2e6) };
  const merged = mergeBars({ d: days, c: stored }, chart);
  // Before the chart starts (index 174) the stored 100 becomes 50: scaled by chart close / stored close on the chart's first day.
  assert.ok(Math.abs(merged.scaled - adjusted[174] / stored[174]) < 1e-12);
  assert.ok(Math.abs(merged.close[100] - stored[100] * merged.scaled) < 1e-9);
  assert.ok(merged.close[100] > 49 && merged.close[100] < 51);
  assert.equal(merged.suspect, false, "the jump lies inside the chart's own days, where the chart's closes are used");
  assert.equal(merged.open[100], null);
  assert.equal(merged.close[299], adjusted[299]);
  // A split older than the chart cannot be repaired from it: the stock is left out.
  const old = days.map((_, i) => (i < 100 ? 100 : 50) + (i % 2 ? 0.2 : -0.2));
  assert.equal(mergeBars({ d: days, c: old }, chart).suspect, true);
  // With no chart at all the stored closes decide.
  assert.equal(mergeBars({ d: days, c: stored }, null).suspect, true);
  // The close-only prescreen never ranks a stock whose stored closes hold such a jump.
  const spy = new Map(days.map((d) => [d, 400]));
  const pre = prescreen(model(), new Map([["SPL", { d: days, c: stored }], ["OKK", { d: days, c: adjusted }]]), D, spy, () => null);
  assert.deepEqual(pre.ranked.map((r) => r.s), ["OKK"]);
  assert.equal(pre.suspect, 1);
});

test("models4: a run where no read stock qualifies says why in its note", async () => {
  const days = sessionsTo(D, 300);
  const sql = await ready(days);
  const asked: string[] = [];
  const full = fakeYahoo(days, asked);
  // The stocks' charts come back without the session itself (its volume is then unknown), the context's in full.
  const short = async (url: string) => {
    const sym = decodeURIComponent(url.split("/chart/")[1].split("?")[0]);
    if (!MARKETS.some((m) => m.s === sym)) return full(url);
    asked.push(sym);
    const tail = days.slice(-126, -1);
    return new Response(JSON.stringify(chartJson(tail, closesFor(sym, days.length).slice(-126, -1))), { status: 200 });
  };
  const note = await collectSwing2(sql, { now: new Date(`${D}T22:00:00Z`), fetch: short, markets: MARKETS, model: model() });
  assert.match(note, /0 of 3 read stocks qualify \(3 ranked by the baseline\); not qualifying: 3 under \$20M a day/);
  assert.doesNotMatch(note, /record for/);
});

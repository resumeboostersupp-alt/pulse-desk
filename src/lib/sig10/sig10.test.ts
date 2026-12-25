// sig10 (buy signals and indicators, round 10 of 40, 2026-12-25). No network: every outside read in this file is a
// stub handed to the code, and the file runs under scripts/no-real-fetch.mjs. Dates are fixed past or month-end
// moments injected as `now`, so the clock-ahead runner changes nothing.
import assert from "node:assert/strict";
import { test } from "node:test";
import { aliasImports, DB_STUB, migratedDb } from "../test-pglite.ts";

aliasImports({ "@/lib/db": DB_STUB });

const { finishedRangeStats, rangeStats } = await import("../desk-figures.ts");
const { factsOf } = await import("../signals/asset-signal.ts");

// ---------------------------------------------------------------- hand calculation (textbook, written from scratch)

type Bar = { t: number; c: number; h?: number; l?: number };
const mean = (xs: readonly number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;

/** Wilder's RSI(14), SMA-seeded EMA MACD(12, 26, 9) and Wilder's ATR(14), each worked out longhand on the closes. */
function hand(bars: readonly Bar[]) {
  const c = bars.map((b) => b.c);
  const h = bars.map((b) => b.h ?? b.c);
  const l = bars.map((b) => b.l ?? b.c);
  const n = c.length;
  const ch = c.slice(1).map((x, i) => x - c[i]);
  let ag = mean(ch.slice(0, 14).map((d) => Math.max(d, 0)));
  let al = mean(ch.slice(0, 14).map((d) => Math.max(-d, 0)));
  for (let i = 14; i < ch.length; i++) {
    ag = (ag * 13 + Math.max(ch[i], 0)) / 14;
    al = (al * 13 + Math.max(-ch[i], 0)) / 14;
  }
  const ema = (xs: readonly number[], k: number) => {
    const out: number[] = [];
    let e = mean(xs.slice(0, k));
    out[k - 1] = e;
    for (let i = k; i < xs.length; i++) out[i] = e = e + (2 / (k + 1)) * (xs[i] - e);
    return out;
  };
  const e12 = ema(c, 12);
  const e26 = ema(c, 26);
  const line: number[] = [];
  for (let i = 25; i < n; i++) line.push(e12[i] - e26[i]);
  const sig = ema(line, 9);
  const tr = c.map((_, i) => (i === 0 ? h[0] - l[0] : Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1]))));
  let atr = mean(tr.slice(0, 14));
  for (let i = 14; i < n; i++) atr = (atr * 13 + tr[i]) / 14;
  const sma = (k: number) => mean(c.slice(n - k));
  return { rsi: 100 - 100 / (1 + ag / al), macdUp: line[line.length - 1] > sig[sig.length - 1], atrPct: atr / c[n - 1], sma50: sma(50), sma200: sma(200), vs20: c[n - 1] / sma(20) - 1, vs50: c[n - 1] / sma(50) - 1, vs200: c[n - 1] / sma(200) - 1 };
}

/** 320 sessions of a made-up stock with highs and lows (weekdays from 2025-09-01, 14:30Z, as Yahoo stamps a session). */
function stock(): Bar[] {
  const out: Bar[] = [];
  let p = 50;
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let d = Date.parse("2025-09-01T14:30:00Z"); out.length < 320; d += 86_400_000) {
    const wd = new Date(d).getUTCDay();
    if (wd === 0 || wd === 6) continue;
    p = Math.max(5, p * (1 + (rnd() - 0.48) * 0.05));
    out.push({ t: d, c: p, h: p * (1 + rnd() * 0.03), l: p * (1 - rnd() * 0.03) });
  }
  return out;
}

test("the stock page's RSI, MACD, moving averages and ATR equal a hand calculation on the same closes", () => {
  const bars = stock();
  const want = hand(bars);
  const got = rangeStats(bars, null, 252)!;
  const facts = factsOf(bars.map((b) => ({ day: new Date(b.t).toISOString().slice(0, 10), close: b.c, volume: null })), "equity", [])!;
  const near = (a: number | null | undefined, b: number, what: string, tol = 1e-12) => assert.ok(a != null && Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${what}: ${a} vs ${b}`);
  near(got.vs20, want.vs20, "vs 20-day");
  near(got.vs50, want.vs50, "vs 50-day");
  near(got.vs200, want.vs200, "vs 200-day");
  near(got.atr, want.atrPct, "ATR tile");
  near(facts.rsi, want.rsi, "Signal card RSI");
  near(facts.sma50, want.sma50, "Signal card 50-day");
  near(facts.sma200, want.sma200, "Signal card 200-day");
  assert.equal(facts.macdUp, want.macdUp, "Signal card MACD side");
});

test("the Key figures leave the running session out: its part-day range no longer lowers the ATR tile", () => {
  const done = stock();
  const last = done[done.length - 1];
  // A session an hour old: the price moved a little, its range so far is a tenth of a usual day's.
  const t = last.t + (new Date(last.t).getUTCDay() === 5 ? 3 : 1) * 86_400_000;
  const running: Bar = { t, c: last.c * 1.002, h: last.c * 1.003, l: last.c * 0.999 };
  const now = t + 60 * 60_000; // 15:30Z, an hour after the open, the session not closed
  const bars = [...done, running];
  const live = running.c;
  const want = hand(done);
  const before = rangeStats(bars, live, 252)!; // main: the page passed the chart's bars as they came
  const after = finishedRangeStats(bars, "equity", live, now, 252)!;
  // Before: the part-day range entered the 14-day average as a whole day's.
  assert.ok(before.atr! < want.atrPct * 0.96, `before ${before.atr} should read low against ${want.atrPct}`);
  assert.ok(Math.abs(after.atr! - want.atrPct) < 1e-12, `after ${after.atr} vs hand ${want.atrPct}`);
  // The averages are of closes only; the distance is from the live price.
  const sma50 = mean(done.slice(-50).map((b) => b.c));
  assert.ok(Math.abs(after.vs50! - (live / sma50 - 1)) < 1e-12);
  assert.equal(after.day, new Date(last.t).toISOString().slice(0, 10), "measured to the last closed session");
  // No live print yet: measured from the running bar's own price, not the day before's close.
  assert.equal(finishedRangeStats(bars, "equity", null, now, 252)!.last, running.c);
  // After the close (21:30Z) the session is finished and kept.
  const closed = finishedRangeStats(bars, "equity", live, t + 7 * 3_600_000, 252)!;
  assert.equal(closed.day, new Date(t).toISOString().slice(0, 10));
  assert.ok(Math.abs(closed.atr! - hand(bars).atrPct) < 1e-12);
  // A currency pair keeps every bar (no session to finish).
  assert.equal(finishedRangeStats(bars, "fx", live, now, 260)!.day, new Date(t).toISOString().slice(0, 10));
});

// ---------------------------------------------------------------- the December month-end, rehearsed (model portfolio)

/** A Yahoo monthly spark answer for every symbol asked: 24 month-end closes to `through` (2025-01 on), made up. */
function sparkStub(through: string, calls: string[]) {
  return (async (input: string | URL | Request) => {
    const url = new URL(String(input));
    calls.push(url.host);
    assert.equal(url.host, "query1.finance.yahoo.com", "one host only");
    const symbols = (url.searchParams.get("symbols") ?? "").split(",").filter(Boolean);
    const months: string[] = [];
    for (let y = 2025, m = 1; `${y}-${String(m).padStart(2, "0")}` <= through; m === 12 ? ((y += 1), (m = 1)) : (m += 1)) months.push(`${y}-${String(m).padStart(2, "0")}`);
    const result = symbols.map((s, k) => {
      const code = [...s].reduce((a, ch) => a + ch.charCodeAt(0), 0) + k;
      return { symbol: s, response: [{ timestamp: months.map((m) => Date.parse(`${m}-01T05:00:00Z`) / 1000), indicators: { quote: [{ close: months.map((_, i) => 20 + (code % 50) + i * ((code % 7) - 3) * 0.3 + (i % 3)) }] } }] };
    });
    return new Response(JSON.stringify({ spark: { result } }), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
}

test("December's month-end on 1 January: the model portfolio writes its row on time, November's late row is scored and shown, not counted", { timeout: 120_000 }, async () => {
  const sql = await migratedDb();
  (globalThis as { __testSql__?: unknown }).__testSql__ = sql;
  const mp = await import("../model-portfolio.server.ts");
  const { universe } = await import("../universe-data.ts");
  // The live store before the month flips (read 2026-12-25): November's holdings, its forward row written late
  // (2026-12-02 19:33Z), and the plays ranking re-ranked for December at the month flip.
  const held = universe.markets.slice(0, 20).map((m) => ({ symbol: m.s, name: m.n, sector: m.sec, bought: "2026-11", rank: 1, monthsHeld: 1, weight: 0.05, close: 30 }));
  const state = { asOf: "2026-11", at: "2026-12-02T19:33:21.460Z", ranked: 2400, topFifth: 480, topTenth: 240, first: true, turnover: 1, cost: 0.001, holdings: held, sells: [], buys: [], skipped: [] };
  await sql`insert into kv (key, value, at) values ('model-portfolio', ${JSON.stringify(state)}::jsonb, now())`;
  await sql`insert into kv (key, value, at) values ('plays', ${JSON.stringify({ asOf: "2026-12", stocks: 2400, lists: {}, left: [] })}::jsonb, now())`;
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail, made_at) values ('model-portfolio', 'holdings', '2026-11', '2027-01-11T00:00:00Z', null, ${JSON.stringify({ asOf: "2026-11", from: "2026-12-02", weights: held.map((h) => [h.symbol, h.weight]), cost: 0.001, turnover: 1, ranked: 2400 })}::jsonb, '2026-12-02T19:33:21.460Z')`;

  const calls: string[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = sparkStub("2026-12", calls);
  try {
    const now = new Date("2027-01-01T00:08:00Z"); // the first collector run of the window (opens 00:00Z)
    // Before the month flips nothing is read or written.
    assert.match(await mp.stepModelPortfolio(sql, new Date("2026-12-31T23:38:00Z")), /waits: the ranking is for 2026-12, not the month just ended/);
    assert.equal(calls.length, 0);
    const note = await mp.stepModelPortfolio(sql, now);
    assert.match(note, /^model portfolio 2026-12: \d+ sold, \d+ bought of \d+ ranked$/, note);
    assert.ok(calls.length > 100 && calls.length <= Math.ceil(universe.markets.length / 20), `${calls.length} requests`);
    const rows = await sql<{ slot: string }>`select slot from estimates where kind = 'model-portfolio' order by slot`;
    assert.deepEqual(rows.map((r) => r.slot), ["2026-11", "2026-12"]);
    // made_at is the database's clock (now()), not the injected one: set it to the run's moment, as on the day.
    await sql`update estimates set made_at = ${now.toISOString()}::timestamptz where kind = 'model-portfolio' and slot = '2026-12'`;
    const { onTime } = await import("../sig6/on-time.ts");
    assert.equal(onTime("2026-12", now.toISOString()).onTime, true, "December's row is fixed before 2027-01-04 13:30Z");
    // A second run that hour does nothing.
    assert.equal(await mp.stepModelPortfolio(sql, new Date("2027-01-01T00:38:00Z")), "model portfolio done for 2026-12");

    // Grading: November's row (held through December) is scored from the step's stored month; December's waits.
    assert.equal(await mp.gradeModelPortfolio(sql), "model portfolio graded 1");
    const [nov] = await sql<{ hit: boolean | null; outcome: { from: string; to: string; months: number; port: number; yard: number } }>`select hit, outcome from estimates where kind = 'model-portfolio' and slot = '2026-11'`;
    assert.deepEqual([nov.outcome.from, nov.outcome.to, nov.outcome.months], ["2026-11", "2026-12", 1]);
    assert.equal(nov.hit, nov.outcome.port > nov.outcome.yard);
    assert.equal(await mp.gradeModelPortfolio(sql), "model portfolio graded 0", "graded once");

    // The page: November is shown scored but not counted; the tally has no counted month and December pending.
    const board = await mp.loadModelPortfolio(now);
    assert.equal(board.asOf, "2026-12");
    assert.equal(board.forwardMonths.length, 1);
    assert.equal(board.forwardMonths[0].counted, false);
    assert.equal(board.forwardMonths[0].to, "2026-12", "the row held through December is shown as December's return");
    assert.equal(board.forward.graded, 0);
    assert.equal(board.forward.pending, 1);
    assert.deepEqual(board.late.map((x) => x.slot), ["2026-11"]);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("a month-end the feed answers with too few stocks is skipped, retried after six hours, and still inside the window", { timeout: 120_000 }, async () => {
  const sql = await migratedDb();
  (globalThis as { __testSql__?: unknown }).__testSql__ = sql;
  const mp = await import("../model-portfolio.server.ts");
  await sql`insert into kv (key, value, at) values ('plays', ${JSON.stringify({ asOf: "2026-12" })}::jsonb, now())`;
  const realFetch = globalThis.fetch;
  // The feed has not yet put December's month in (its newest month is November).
  globalThis.fetch = sparkStub("2026-11", []);
  try {
    assert.match(await mp.stepModelPortfolio(sql, new Date("2027-01-01T00:08:00Z")), /skipped: \d+ stocks loaded, newest month 2026-11/);
    assert.equal(await mp.stepModelPortfolio(sql, new Date("2027-01-01T03:08:00Z")), "model portfolio retries later");
    globalThis.fetch = sparkStub("2026-12", []);
    assert.match(await mp.stepModelPortfolio(sql, new Date("2027-01-01T06:38:00Z")), /^model portfolio 2026-12: /);
    const [{ n }] = await sql<{ n: number }>`select count(*)::int as n from estimates where kind = 'model-portfolio' and slot = '2026-12'`;
    assert.equal(n, 1);
  } finally {
    globalThis.fetch = realFetch;
  }
});

// ---------------------------------------------------------------- swing round 2: a missed session names its cause

test("swing round 2: when the read charts end before the session, the note says no stock qualified for want of that day's volume", { timeout: 120_000 }, async () => {
  const { previousSession } = await import("../nyse-calendar.ts");
  const S = await import("../swing2.ts");
  const { collectSwing2, whyNotNote } = await import("../swing2.server.ts");
  const D = "2026-12-16";
  const days: string[] = [];
  for (let d = D, i = 0; i < 300; i++, d = previousSession(d)) days.unshift(d);
  const MARKETS = [
    { s: "UPP", n: "Up Co", sec: "Technology", ind: "", cap: 50_000 },
    { s: "FLT", n: "Flat Co", sec: "Finance", ind: "", cap: 5_000 },
  ];
  const closesFor = (sym: string, n: number) => Array.from({ length: n }, (_, i) => (sym === "UPP" ? 60 * 1.002 ** i : 50) + (i % 2 ? 0.3 : -0.3));
  const sql = await migratedDb();
  const values: string[] = [];
  for (const m of MARKETS) closesFor(m.s, days.length).forEach((c, i) => values.push(`('${m.s}', '${days[i]}', ${c}, 0, 0, 0, 0, false, false, false, false)`));
  await sql.query(`insert into screen_days (symbol, day, close, ret1, ret5, ret20, z, surge, plunge, high63, low63) values ${values.join(",")}`);
  const kv = (key: string, value: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value`;
  await kv("swing-today", { day: D, complete: true, candidates: [] });
  await kv("swing-spy", { days, closes: days.map((_, i) => 400 + i * 0.1) });
  const one = (names: string[], pick: Record<string, number>) => ({ names, mu: names.map(() => 0), sd: names.map(() => 1), beta: [-1.5, ...names.map((nm) => pick[nm] ?? 0)] });
  const model = {
    trainedThrough: "2026-10-29", rows: 1, baseline: one([...S.BASELINE], { c_sma200: 5 }), baselineIso: null,
    engines: S.ENGINES.map((e) => ({ id: e.id, names: S.featuresOf(e.id), logit: one(S.featuresOf(e.id), {}), gbt: null, use: "logit" as const })),
    stack: { names: [...S.ENGINES.map((e) => `engine:${e.id}`), ...S.STACK_CONTEXT], mu: [...S.ENGINES.map(() => 0), ...S.STACK_CONTEXT.map(() => 0)], sd: [...S.ENGINES.map(() => 1), ...S.STACK_CONTEXT.map(() => 1)], beta: [0, 1, 0, 0, 0, 0, ...S.STACK_CONTEXT.map(() => 0)] },
    iso: null, horizons: S.HORIZON_TARGETS.map((h) => ({ id: h.id, label: h.label, logit: one([...S.HORIZON_FEATURES], {}), iso: null, baseRate: 0.2 })),
    ret: { mu: S.HORIZON_FEATURES.map(() => 0), sd: S.HORIZON_FEATURES.map(() => 1), w: [0.01, ...S.HORIZON_FEATURES.map(() => 0)], q10: -1, q90: 1 }, har: [0, 0, 0, 1],
  } as unknown as import("../swing2.ts").FrozenModel;
  // Every chart ends one session early: the session's own bar (and so its volume) is not in the answer yet.
  const early = days.slice(-127, -1);
  const fetcher = async (url: string) => {
    const sym = decodeURIComponent(url.split("/chart/")[1].split("?")[0]);
    const c = MARKETS.some((m) => m.s === sym) ? closesFor(sym, days.length).slice(-127, -1) : early.map(() => (sym === "^VIX" ? 16 : sym === "^TNX" ? 4.2 : 100));
    const body = { chart: { result: [{ timestamp: early.map((d) => Date.parse(`${d}T14:30:00Z`) / 1000), indicators: { quote: [{ open: c, high: c.map((x) => x * 1.01), low: c.map((x) => x * 0.99), close: c, volume: c.map(() => 2e6) }] } }] } };
    return new Response(JSON.stringify(body), { status: 200 });
  };
  const note = await collectSwing2(sql, { now: new Date(`${D}T22:00:00Z`), fetch: fetcher, markets: MARKETS, model });
  // Before (main): "swing candidates 2026-12-16: 0 of 2 read stocks qualify (2 ranked by the baseline)" and nothing else.
  assert.match(note, /^swing candidates 2026-12-16: 0 of 2 read stocks qualify \(2 ranked by the baseline\); not qualifying: 2 under \$20M a day; 2 charts without a bar for 2026-12-16/);
  const [{ n }] = await sql<{ n: number }>`select count(*)::int as n from estimates where kind = 'swing2-top20-day'`;
  assert.equal(n, 0, "no record for a session with no qualifying stock (unchanged)");
  assert.equal(whyNotNote(new Map(), 0, D), "", "nothing added when every read stock qualified");
});

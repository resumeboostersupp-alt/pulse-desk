// The long store of daily closes against an in-memory database with every migration applied: the scan's bars into
// closes_daily (first fill, an ordinary night, a fill cut short, a split since), the union the swing steps read, and
// the swing ranking going from nothing to a list once a year of closes is stored. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "./test-pglite.ts";
import { previousSession } from "./nyse-calendar.ts";
import * as S from "./swing2.ts";
import { CONTEXT_SYMBOLS } from "./swing2-live.ts";

aliasImports();
const { storeCloses, loadUnion, readStats, countStats } = await import("./closes-daily.server.ts");
const { collectSwing2, readSwing2 } = await import("./swing2.server.ts");

type Db = Awaited<ReturnType<typeof migratedDb>>;
const D = "2026-12-09";
function sessionsTo(day: string, n: number): string[] {
  const out: string[] = [];
  let d = day;
  for (let i = 0; i < n; i++) {
    out.unshift(d);
    d = previousSession(d);
  }
  return out;
}
const MARKETS = [
  { s: "UPP", n: "Up Co", sec: "Technology", cap: 50_000 },
  { s: "FLT", n: "Flat Co", sec: "Finance", cap: 5_000 },
  { s: "NEW", n: "New Listing", sec: "Energy", cap: 900 },
];
/** UPP climbs, FLT wiggles; NEW listed 100 sessions ago. */
function closesFor(sym: string, n: number): number[] {
  return Array.from({ length: n }, (_, i) => (sym === "UPP" ? 60 * 1.002 ** i : 50) + (i % 2 ? 0.3 : -0.3));
}
/** The scan's bars as recentBars returns them: two years for the old listings, 100 sessions for the new one. */
function bars(days: string[], change: (sym: string, closes: number[]) => number[] = (_, c) => c) {
  const out = new Map<string, { days: string[]; closes: number[]; day: string }>();
  for (const m of MARKETS) {
    const n = m.s === "NEW" ? 100 : days.length;
    out.set(m.s, { days: days.slice(-n), closes: change(m.s, closesFor(m.s, days.length).slice(-n)), day: days[days.length - 1] });
  }
  return out;
}
async function seedScan(sql: Db, days: string[], all: string[], closes: (sym: string) => number[] = (s) => closesFor(s, all.length)) {
  const values: string[] = [];
  for (const m of MARKETS) {
    const c = closes(m.s);
    for (const day of days) {
      const i = all.indexOf(day);
      if (m.s === "NEW" && i < all.length - 100) continue;
      values.push(`('${m.s}', '${day}', ${c[i]}, 0, 0, 0, 0, false, false, false, false)`);
    }
  }
  await sql.query(`insert into screen_days (symbol, day, close, ret1, ret5, ret20, z, surge, plunge, high63, low63) values ${values.join(",")}`);
}

test("first fill, then an ordinary night: every chart row once, raw close and factor 1, only the new session added", async () => {
  const sql = await migratedDb();
  const days = sessionsTo(D, 500);
  const before = days.slice(0, -1);
  const note = await storeCloses(sql, bars(before), before[before.length - 1], { universe: 3 });
  assert.match(note, /daily closes: 1098 rows written, 2 stocks with 252\+ sessions$/);
  const [all] = await sql<{ n: number; f: number; vol: number; src: string }>`select count(*)::int as n, count(*) filter (where adj_factor = 1)::int as f, count(volume)::int as vol, min(source) as src from closes_daily`;
  assert.deepEqual([all.n, all.f, all.vol, all.src], [499 + 499 + 100, 1098, 0, "yahoo-spark"]);
  // The next night: one more session a stock; nothing stored is rewritten.
  const [keep] = await sql<{ close: number; read_at: string }>`select close, read_at::text as read_at from closes_daily where symbol = 'UPP' and day = ${before[10]}::date`;
  const night = await storeCloses(sql, bars(days, (s, c) => (s === "UPP" ? c.map((x, i) => (i === c.length - 490 ? x * 1.0001 : x)) : c)), D, { universe: 3, now: new Date(`${D}T22:00:00Z`) });
  assert.match(night, /daily closes: 3 rows written, 2 stocks with 252\+ sessions$/);
  const [same] = await sql<{ close: number; read_at: string }>`select close, read_at::text as read_at from closes_daily where symbol = 'UPP' and day = ${before[10]}::date`;
  assert.deepEqual(same, keep, "a stored row is never rewritten by a later read");
  assert.equal((await sql<{ n: number }>`select count(*)::int as n from closes_daily`)[0].n, 1101);
  // A bar read before the session finished is replaced by the close on a later read of the same night.
  await storeCloses(sql, bars(days, (s, c) => (s === "FLT" ? [...c.slice(0, -1), 77] : c)), D, { universe: 3 });
  assert.equal(Number((await sql<{ close: number }>`select close from closes_daily where symbol = 'FLT' and day = ${D}::date`)[0].close), 77);
  const stats = await readStats(sql);
  assert.deepEqual([stats?.ready, stats?.stocks, stats?.day, stats?.universe], [2, 3, D, 3]);
  assert.deepEqual(await countStats(sql, D), { rows: stats!.rows, stocks: 3, ready: 2 });
});

test("a fill cut short: nothing is lost, the note says it waits, and the next scan finishes it", async () => {
  const sql = await migratedDb();
  const days = sessionsTo(D, 500);
  const cut = await storeCloses(sql, bars(days), D, { until: Date.now() - 1, universe: 3 });
  assert.match(cut, /daily closes: 0 rows written, 0 stocks with 252\+ sessions, older history for 3 stocks waits for the next scan/);
  // The first pass alone (the newest 300 sessions a stock) is what a ranking needs.
  await sql.query(
    `insert into closes_daily (symbol, day, close, source) select 'UPP', d::date, c, 'yahoo-spark' from unnest($1::text[], $2::float8[]) as t(d, c)`,
    [days.slice(-300), closesFor("UPP", 500).slice(-300)],
  );
  assert.equal((await countStats(sql, D)).ready, 1);
  const done = await storeCloses(sql, bars(days), D, { universe: 3 });
  assert.match(done, /daily closes: 801 rows written, 2 stocks with 252\+ sessions$/, "UPP's 200 older rows and its newest (always re-sent), FLT's 500, NEW's 100");
  const spans = await sql<{ symbol: string; n: number }>`select symbol, count(*)::int as n from closes_daily group by symbol order by symbol`;
  assert.deepEqual(spans.map((r) => [r.symbol, r.n]), [["FLT", 500], ["NEW", 100], ["UPP", 500]]);
});

test("the split case: a 3-for-1 since the rows were stored multiplies their factor; the raw closes stay", async () => {
  const sql = await migratedDb();
  const days = sessionsTo(D, 400);
  const before = days.slice(0, -1);
  await storeCloses(sql, bars(before), before[before.length - 1], { universe: 3 });
  // Tonight's chart shows every UPP close at a third (Yahoo restates history on the split day).
  const note = await storeCloses(sql, bars(days, (s, c) => (s === "UPP" ? c.map((x) => x / 3) : c)), D, { universe: 3 });
  assert.match(note, /1 put on a new share basis/);
  const rows = await sql<{ day: string; close: number; adj_factor: number }>`select day::text as day, close, adj_factor from closes_daily where symbol = 'UPP' order by day`;
  const raw = closesFor("UPP", 400);
  assert.ok(rows.slice(0, -1).every((r, i) => Math.abs(Number(r.close) - raw[i]) < 1e-9 && Math.abs(Number(r.adj_factor) - 1 / 3) < 1e-12), "raw close kept, factor a third");
  assert.ok(Math.abs(Number(rows[rows.length - 1].close) - raw[399] / 3) < 1e-9 && Number(rows[rows.length - 1].adj_factor) === 1, "the new session is on the new basis");
  assert.equal((await sql<{ n: number }>`select count(*)::int as n from closes_daily where symbol = 'FLT' and adj_factor <> 1`)[0].n, 0);
  // The reader's series has no split-sized jump: scan rows stored before the split are put on today's shares.
  await seedScan(sql, days.slice(-20, -1), days);
  await sql.query(`insert into screen_days (symbol, day, close, ret1, ret5, ret20, z, surge, plunge, high63, low63) values ('UPP', '${D}', ${raw[399] / 3}, 0, 0, 0, 0, false, false, false, false), ('FLT', '${D}', ${closesFor("FLT", 400)[399]}, 0, 0, 0, 0, false, false, false, false)`);
  const u = await loadUnion(sql, D);
  const upp = u.series.get("UPP")!;
  assert.equal(upp.d[upp.d.length - 1], D);
  let worst = 0;
  for (let i = 1; i < upp.c.length; i++) worst = Math.max(worst, Math.abs(upp.c[i] / upp.c[i - 1] - 1));
  assert.ok(worst < 0.05, `largest one-session move ${worst}`);
  assert.equal(u.report.rebasedStocks, 1);
  assert.equal(u.report.rebasedDays, 19);
  assert.equal(u.report.disagreeDays, 0);
  assert.match(u.report.examples[0], /^UPP: 19 scan days on an older share basis \(x0\.3333\)/);
});

test("the union read: the scan's closes alone when the long store is empty, and they agree where both have the day", async () => {
  const sql = await migratedDb();
  const days = sessionsTo(D, 320);
  await seedScan(sql, days.slice(-25), days);
  const alone = await loadUnion(sql, D);
  assert.equal(alone.series.get("UPP")!.d.length, 25);
  assert.equal(alone.report.fromLong, 0);
  await storeCloses(sql, bars(days), D, { universe: 3 });
  const both = await loadUnion(sql, D);
  // 430 calendar days back from the session is about 296 sessions.
  assert.ok(both.series.get("UPP")!.d.length >= 290 && both.series.get("UPP")!.d.length <= 300);
  assert.equal(both.series.get("NEW")!.d.length, 100);
  assert.deepEqual([both.report.overlap, both.report.agree, both.report.disagreeDays, both.report.rebasedDays], [75, 75, 0, 0]);
});

/** The frozen model's shape by hand: the baseline and the trend engine lean on "above its 200-day average". */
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

test("the swing ranking: nothing to rank on 25 stored scan days, a list once the long store holds a year", async () => {
  const days = sessionsTo(D, 500);
  const kv = (sql: Db, key: string, value: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value`;
  const yahoo = async (url: string) => {
    const sym = decodeURIComponent(url.split("/chart/")[1].split("?")[0]);
    const tail = days.slice(-126);
    const c = MARKETS.some((m) => m.s === sym) ? closesFor(sym, days.length).slice(-126) : tail.map(() => (sym === "^VIX" ? 16 : sym === "^TNX" ? 4.2 : 100));
    return new Response(JSON.stringify({ chart: { result: [{ timestamp: tail.map((d) => Date.parse(`${d}T14:30:00Z`) / 1000), indicators: { quote: [{ open: c, high: c.map((x) => x * 1.01), low: c.map((x) => x * 0.99), close: c, volume: c.map(() => 2e6) }] } }] } }), { status: 200 });
  };
  const ready = async () => {
    const sql = await migratedDb();
    await seedScan(sql, days.slice(-25), days);
    await kv(sql, "swing-today", { day: D, complete: true, candidates: [] });
    await kv(sql, "swing-spy", { days, closes: days.map((_, i) => 400 + i * 0.1) });
    return sql;
  };
  // As it was live on 2026-12-08: the scan's rows alone.
  const empty = await ready();
  const was = await collectSwing2(empty, { now: new Date(`${D}T22:00:00Z`), fetch: yahoo, markets: MARKETS, model: model() });
  assert.match(was, /0 of 0 read stocks qualify \(0 ranked by the baseline\); 0 of 3 scanned stocks have 252\+ stored sessions/);
  // With the scan's two-year chart kept.
  const sql = await ready();
  await storeCloses(sql, bars(days), D, { universe: 3 });
  const note = await collectSwing2(sql, { now: new Date(`${D}T22:00:00Z`), fetch: yahoo, markets: MARKETS, model: model() });
  assert.match(note, /2 of 2 read stocks qualify \(2 ranked by the baseline\); record for 2026-12-09 written \(2 in the list, 2 read\); 2 of 3 scanned stocks have 252\+ stored sessions$/);
  const { view } = await readSwing2(sql);
  assert.deepEqual(view!.rows.map((r) => r.s), ["UPP", "FLT"], "the new listing has 100 sessions and is not ranked");
  assert.equal(view!.eligible, 2);
  const [kept] = await sql<{ value: { ranked: number; overlap: number; disagreeDays: number } }>`select value from kv where key = 'closes-daily-union'`;
  const v = typeof kept.value === "string" ? JSON.parse(kept.value) : kept.value;
  assert.deepEqual([v.ranked, v.overlap, v.disagreeDays], [2, 75, 0]);
  void CONTEXT_SYMBOLS;
});


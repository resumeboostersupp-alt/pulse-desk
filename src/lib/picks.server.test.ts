// The live picks engine's month-end step, its pretend accounts, its stops and its grader, run
// against an in-memory Postgres (PGLite, the engine the app falls back to) and a fake price feed
// that answers from made-up prices. No network: every request the code makes is answered here.
//
//   node --experimental-strip-types --test src/lib/picks.server.test.ts
import { closeAfter } from "./test-pglite.ts";
import test from "node:test";
import assert from "node:assert/strict";
import type { Sql } from "./db.ts";
import { AVOID_KIND, BUY_KIND, LIST_KIND, gradePicks, loadPicks, monthsEnding, stepPicks, writeDeadline, type Fetcher, type PicksState, type UniverseRow } from "./picks.server.ts";
import { addStats, drift, monthRows, PICKS_RULE, rowStats, scoreMonth, sectorName, solveRidge, stepList, stopLevel, typicalMove } from "./picks-engine.ts";
import { picksEngineResults } from "./picks-engine-results.ts";
import type { PaperAccount } from "./paper-account.ts";

const HOST = "https://query1.finance.yahoo.com/";

async function memoryDb(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec(`
    create table estimates (
      id bigserial primary key, kind text not null, subject text not null, slot text not null,
      made_at timestamptz not null default now(), due_at timestamptz not null, quoted double precision,
      detail jsonb not null, graded_at timestamptz, hit boolean, outcome jsonb, unique (kind, subject, slot));
    create table kv (key text primary key, value jsonb not null, at timestamptz not null default now());`);
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return sql;
}

// ------------------------------------------------------------------ made-up market

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SECTORS = ["Technology", "Finance", "Health Care", "Industrials", "Consumer Discretionary", "Energy", "Utilities", "Real Estate"];

function makeUniverse(): UniverseRow[] {
  const seen = new Map<string, string>();
  for (const e of [...picksEngineResults.lastLists.buy, ...picksEngineResults.lastLists.avoid]) seen.set(e.symbol, e.sector);
  const out: UniverseRow[] = [...seen].map(([s, sec]) => ({ s, n: `${s} Inc.`, sec }));
  for (let k = 0; out.length < 300; k++) out.push({ s: `Z${String(k).padStart(3, "0")}`, n: `Filler ${k}`, sec: SECTORS[k % SECTORS.length] });
  return out;
}

const SESSIONS: string[] = [];
for (let t = Date.parse("2021-06-01T00:00:00Z"); t <= Date.parse("2027-04-30T00:00:00Z"); t += 86400000) {
  const d = new Date(t);
  if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) SESSIONS.push(d.toISOString().slice(0, 10));
}

type Market = { universe: UniverseRow[]; closes: Map<string, number[]>; shocks: Map<string, { from: string; to: string; factor: number }> };

function makeMarket(): Market {
  const universe = makeUniverse();
  const rand = mulberry32(20261202);
  const normal = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
  const closes = new Map<string, number[]>();
  for (const m of universe) {
    let p = 10 + rand() * 140;
    const driftDay = (rand() - 0.5) * 0.002;
    const sd = 0.01 + rand() * 0.02;
    closes.set(m.s, SESSIONS.map(() => (p *= Math.exp(driftDay + sd * normal()))));
  }
  return { universe, closes, shocks: new Map() };
}

function closeAt(mk: Market, s: string, k: number): number {
  const c = mk.closes.get(s)![k];
  const sh = mk.shocks.get(s);
  return sh && SESSIONS[k] >= sh.from && SESSIONS[k] <= sh.to ? c * sh.factor : c;
}

/** A session's close exists once 21:00 UTC of its day has passed. */
const existsAt = (day: string, now: Date) => Date.parse(`${day}T21:00:00Z`) <= now.getTime();

/** Month-end closes as the spark feed gives them at `now`: the last existing session of each month (the current month's partial bar included). */
function monthEnds(mk: Market, s: string, now: Date): Map<string, number> {
  const out = new Map<string, number>();
  SESSIONS.forEach((day, k) => {
    if (existsAt(day, now)) out.set(day.slice(0, 7), closeAt(mk, s, k));
  });
  return out;
}

type Feed = { fetch: Fetcher; urls: string[]; setNow: (d: Date) => void };

function feed(mk: Market, start: Date, refuseAt: number | null = null): Feed {
  let now = start;
  const urls: string[] = [];
  const fetcher: Fetcher = async (url) => {
    urls.push(url);
    if (refuseAt != null && urls.length >= refuseAt) return new Response("slow down", { status: 429, headers: { "content-type": "text/plain" } });
    const u = new URL(url);
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    if (u.pathname === "/v7/finance/spark") {
      assert.equal(u.searchParams.get("range"), "5y");
      const months = monthsEnding(now.toISOString().slice(0, 7), 60);
      const result = (u.searchParams.get("symbols") ?? "").split(",").map((s) => {
        const ends = monthEnds(mk, s, now);
        const have = months.filter((m) => ends.has(m));
        return { symbol: s, response: [{ timestamp: have.map((m) => Date.parse(`${m}-01T05:00:00Z`) / 1000), indicators: { quote: [{ close: have.map((m) => ends.get(m)!) }] } }] };
      });
      return json({ spark: { result } });
    }
    const symbol = decodeURIComponent(u.pathname.split("/").pop()!);
    if (!mk.closes.has(symbol)) return new Response(JSON.stringify({ chart: { result: null } }), { status: 404, headers: { "content-type": "application/json" } });
    const days = u.searchParams.get("range") === "3mo" ? 92 : 366;
    const from = new Date(now.getTime() - days * 86400000).toISOString().slice(0, 10);
    const idx = SESSIONS.map((d, k) => [d, k] as const).filter(([d]) => d >= from && existsAt(d, now));
    return json({ chart: { result: [{ timestamp: idx.map(([d]) => Date.parse(`${d}T14:30:00Z`) / 1000), indicators: { quote: [{ close: idx.map(([, k]) => closeAt(mk, symbol, k)) }] } }] } });
  };
  return { fetch: fetcher, urls, setNow: (d) => (now = d) };
}

async function runUntil(sql: Sql, f: Feed, mk: Market, now: Date, pattern: RegExp, budgetMs = 1): Promise<string[]> {
  f.setNow(now);
  const notes: string[] = [];
  for (let k = 0; k < 400; k++) {
    const note = await stepPicks(sql, now, { budgetMs, fetch: f.fetch, pauseMs: 0, universe: mk.universe, minStocks: 100 });
    notes.push(note);
    if (pattern.test(note)) return notes;
  }
  throw new Error(`never matched ${pattern}:\n${notes.slice(-5).join("\n")}`);
}

const kv = async <T,>(sql: Sql, key: string): Promise<T | null> => {
  const [row] = await sql<{ value: T }>`select value from kv where key = ${key}`;
  return row ? row.value : null;
};
const count = async (sql: Sql, kind: string, slot?: string) =>
  slot ? (await sql<{ n: number }>`select count(*)::int as n from estimates where kind = ${kind} and slot = ${slot}`)[0].n : (await sql<{ n: number }>`select count(*)::int as n from estimates where kind = ${kind}`)[0].n;

/** The month-end closes a step reading at `now` sees, aligned to the 60 months ending `month`. */
function panel(mk: Market, month: string, now: Date) {
  const calendar = monthsEnding(month, 60);
  const stocks = [...mk.universe]
    .sort((a, b) => (a.s < b.s ? -1 : 1))
    .map((m) => {
      const ends = monthEnds(mk, m.s, now);
      return { symbol: m.s, sector: sectorName(m.sec), closes: calendar.map((c) => ends.get(c) ?? null) };
    });
  return { calendar, stocks };
}

const close6 = (a: number, b: number, msg?: string) => assert.ok(Math.abs(a - b) < 1e-6 * Math.max(1, Math.abs(b)), `${msg ?? ""} ${a} vs ${b}`);

// ------------------------------------------------------------------ tests

test("the month step writes once, before the next month opens; the accounts, the stops and the grading follow the rule", { timeout: 300_000 }, async () => {
  const sql = await memoryDb();
  const mk = makeMarket();
  const now1 = new Date("2027-01-01T03:00:00Z");
  const f = feed(mk, now1);
  // An options day the site already stored: the notes come from it, nothing is fetched for them.
  const v = Object.fromEntries(mk.universe.map((m, k) => [m.s, [100 + k, 50]]));
  await sql`insert into estimates (kind, subject, slot, due_at, detail, graded_at) values ('options-day', 'occ', '2026-12-31', now(), ${JSON.stringify({ day: "2026-12-31", v })}::jsonb, now())`;

  // History already holds 2026-11: nothing is written for it.
  assert.match(await stepPicks(sql, new Date("2026-12-02T12:00:00Z"), { fetch: f.fetch, universe: mk.universe }), /history already holds 2026-11; the first live month-end is 2026-12/);
  assert.equal(f.urls.length, 0);

  // 1. The 2026-12 month-end, spread over several runs.
  const notes1 = await runUntil(sql, f, mk, now1, /written/);
  assert.ok(notes1.length > 2, notes1.join("\n"));
  assert.ok(f.urls.every((u) => u.startsWith(HOST)), "one host only");
  assert.equal(await count(sql, BUY_KIND, "2026-12"), PICKS_RULE.slots);
  assert.equal(await count(sql, AVOID_KIND, "2026-12"), PICKS_RULE.slots);
  assert.equal(await count(sql, LIST_KIND, "2026-12"), 2);
  assert.ok(now1.getTime() < Date.parse(writeDeadline("2026-12")));
  const state1 = (await kv<PicksState>(sql, "picks-state"))!;
  assert.equal(state1.asOf, "2026-12");
  assert.equal((await sql`select key from kv where key like 'picks-monthly:%'`).length, 0, "scratch reads deleted");

  // The lists are the engine's own, computed here directly from the same prices.
  const { calendar, stocks } = panel(mk, "2026-12", now1);
  const closes = stocks.map((s) => s.closes);
  const sectors = stocks.map((s) => s.sector);
  const rows = monthRows(closes, sectors, calendar.indexOf("2026-11"))!;
  const stats = addStats(picksEngineResults.stats, rowStats(rows.z, rows.y, rows.n, 9, "2026-11"));
  const fit = solveRidge(stats)!;
  const scored = scoreMonth(stocks, 59, fit);
  const series = new Map(stocks.map((s) => [s.symbol, s.closes]));
  const pi = calendar.indexOf("2026-11");
  const ret = (s: string) => {
    const c = series.get(s);
    return c && c[pi] != null && c[59] != null ? (c[59] as number) / (c[pi] as number) - 1 : null;
  };
  const eq = (xs: Array<{ symbol: string; sector: string; bought: string }>) => xs.map((x) => ({ symbol: x.symbol, sector: x.sector, bought: x.bought, weight: 1 / xs.length }));
  const buy1 = stepList(drift(eq(picksEngineResults.lastLists.buy), ret).holdings, scored, "2026-12", "buy");
  const avoid1 = stepList(drift(eq(picksEngineResults.lastLists.avoid), ret).holdings, scored, "2026-12", "avoid");
  assert.deepEqual(state1.buy.map((b) => b.symbol), buy1.holdings.map((h) => h.symbol));
  assert.deepEqual(state1.avoid.map((b) => b.symbol), avoid1.holdings.map((h) => h.symbol));
  assert.equal(state1.fit.through, "2026-11");
  state1.buy.forEach((b, k) => close6(b.weight, buy1.holdings[k].weight, b.symbol));

  // Each BUY row: close, score, the nine readings, stop and size; notes only from stored data.
  const buyRows = await sql<{ subject: string; quoted: number; detail: { stop: number | null; entry: number; move: number | null; readings: unknown[]; notes: Array<{ kind: string }>; sizeDollars: number; riskDollars: number } }>`select subject, quoted, detail from estimates where kind = ${BUY_KIND} and slot = '2026-12'`;
  for (const r of buyRows) {
    const s = scored.find((x) => x.symbol === r.subject)!;
    assert.equal(r.quoted, s.price);
    assert.equal(r.detail.readings.length, 9);
    const daily = mk.closes.get(r.subject)!.map((_, k) => closeAt(mk, r.subject, k)).filter((_, k) => SESSIONS[k] <= "2026-12-31" && SESSIONS[k] >= "2026-01-01");
    const move = typicalMove(daily);
    close6(r.detail.move!, move!, r.subject);
    close6(r.detail.stop!, stopLevel(s.price!, move)!, r.subject);
    assert.deepEqual(r.detail.notes.map((n) => n.kind), ["options"]);
  }
  const sizes = buyRows.reduce((a, r) => a + r.detail.sizeDollars, 0);
  const risks = buyRows.reduce((a, r) => a + r.detail.riskDollars, 0);
  const plain1 = (await kv<PaperAccount>(sql, "picks-paper-plain"))!;
  const stops1 = (await kv<PaperAccount>(sql, "picks-paper-stops"))!;
  close6(plain1.balance, 100_000 * (1 - PICKS_RULE.cost), "first fill pays 0.10%");
  close6(stops1.balance, plain1.balance);
  assert.equal(plain1.yard, 100_000);
  close6(sizes, plain1.balance, "equal sizes add up to the account");
  close6(risks, plain1.balance, "risk sizes add up to the account");

  // 2. A repeat run changes nothing.
  const before = await sql`select kind, subject, slot, detail::text from estimates order by id`;
  const atBefore = (await sql<{ at: string }>`select at::text as at from kv where key = 'picks-state'`)[0].at;
  assert.match(await stepPicks(sql, now1, { fetch: f.fetch, pauseMs: 0, universe: mk.universe, minStocks: 100 }), /done for 2026-12/);
  assert.deepEqual(await sql`select kind, subject, slot, detail::text from estimates order by id`, before);
  assert.equal((await sql<{ at: string }>`select at::text as at from kv where key = 'picks-state'`)[0].at, atBefore);
  assert.match(await gradePicks(sql, now1), /graded 0/);

  // 3. A stop: one held stock with a stop dips far below it in mid-January, then recovers.
  const victim = state1.buy.find((b) => b.stop != null)!;
  const vk = SESSIONS.indexOf("2027-01-12");
  mk.shocks.set(victim.symbol, { from: "2027-01-12", to: "2027-01-14", factor: 0.5 });
  const stopClose = closeAt(mk, victim.symbol, vk);
  assert.ok(stopClose <= victim.stop!, "the dip is below the stop");
  // The evening check during the month sees it (for the page).
  const mid = new Date("2027-01-14T22:00:00Z");
  f.setNow(mid);
  assert.match(await stepPicks(sql, mid, { fetch: f.fetch, pauseMs: 0, universe: mk.universe, minStocks: 100 }), /1 hit since the 2026-12 month-end/);
  const liveStops = (await kv<{ hits: Record<string, { day: string }> }>(sql, "picks-stops-live"))!;
  assert.deepEqual(Object.keys(liveStops.hits), [victim.symbol]);
  assert.equal(liveStops.hits[victim.symbol].day, "2027-01-12");
  assert.match(await stepPicks(sql, mid, { fetch: f.fetch, pauseMs: 0, universe: mk.universe, minStocks: 100 }), /stops checked today/);

  // 4. The 2027-01 month-end.
  const now2 = new Date("2027-02-01T03:00:00Z");
  await runUntil(sql, f, mk, now2, /written/, 5);
  const state2 = (await kv<PicksState>(sql, "picks-state"))!;
  assert.equal(state2.asOf, "2027-01");
  // Every stop hit in January, found here directly on the daily closes (made-up prices stop out on their own too).
  const janK = SESSIONS.map((d, k) => [d, k] as const).filter(([d]) => d.startsWith("2027-01"));
  const hits = new Map<string, { day: string; close: number }>();
  for (const b of state1.buy) {
    if (b.stop == null) continue;
    const at = janK.find(([, k]) => closeAt(mk, b.symbol, k) <= b.stop!);
    if (at) hits.set(b.symbol, { day: at[0], close: closeAt(mk, b.symbol, at[1]) });
  }
  assert.equal(hits.get(victim.symbol)?.day, "2027-01-12");
  assert.deepEqual(new Map(state2.stopsHit.map((h) => [h.symbol, h.day])), new Map([...hits].map(([s, h]) => [s, h.day])));

  // The month's returns, from the prices the step read.
  const p2 = panel(mk, "2027-01", now2);
  const s2 = new Map(p2.stocks.map((s) => [s.symbol, s.closes]));
  const r2 = (s: string) => {
    const c = s2.get(s)!;
    return c[58] != null && c[59] != null ? (c[59] as number) / (c[58] as number) - 1 : null;
  };
  const all = p2.stocks.map((s) => r2(s.symbol)).filter((x): x is number => x != null);
  const yard = all.reduce((a, b) => a + b, 0) / all.length;

  // The account without stops: last month's weights moved by the month, then this month-end's cost.
  const [list2] = await sql<{ detail: { cost: number } }>`select detail from estimates where kind = ${LIST_KIND} and subject = 'buy' and slot = '2027-01'`;
  const gross = state1.buy.reduce((a, b) => a + b.weight * (r2(b.symbol) ?? 0), 0) / state1.buy.reduce((a, b) => a + b.weight, 0);
  const plain2 = (await kv<PaperAccount>(sql, "picks-paper-plain"))!;
  close6(plain2.balance, plain1.balance * (1 + gross) * (1 - list2.detail.cost), "account without stops");
  close6(plain2.yard, 100_000 * (1 + yard), "same money in every stock");

  // The account with stops: the stopped stock's money left at its stop-day close and sat in cash.
  const decK = SESSIONS.indexOf("2026-12-31");
  const total1 = stops1.positions.reduce((a, x) => a + x.dollars, 0);
  const value = new Map(stops1.positions.map((x) => [x.symbol, (x.dollars / total1) * (hits.has(x.symbol) ? hits.get(x.symbol)!.close / closeAt(mk, x.symbol, decK) : 1 + (r2(x.symbol) ?? 0))]));
  const grown = [...value.values()].reduce((a, b) => a + b, 0);
  let turnover = [...hits.keys()].reduce((a, s) => a + value.get(s)! / grown, 0);
  const n2 = state2.buy.length;
  const syms = new Set([...value.keys(), ...state2.buy.map((b) => b.symbol)]);
  for (const s of syms) {
    const after = hits.has(s) ? 0 : (value.get(s) ?? 0) / grown;
    const target = state2.buy.some((b) => b.symbol === s) ? 1 / n2 : 0;
    turnover += Math.abs(target - after);
  }
  const stops2 = (await kv<PaperAccount>(sql, "picks-paper-stops"))!;
  close6(stops2.balance, stops1.balance * grown * (1 - PICKS_RULE.cost * turnover), "account with stops");
  assert.ok(stops2.trades.some((t) => t.side === "sell" && t.symbol === victim.symbol && /Stopped out/.test(t.reason)));
  assert.ok(stops2.balance !== plain2.balance);
  const still = state2.buy.find((b) => b.symbol === victim.symbol);
  if (still) {
    assert.equal(still.entryMonth, "2027-01", "a stopped stock still listed gets a new entry");
    assert.ok(stops2.trades.some((t) => t.side === "buy" && t.symbol === victim.symbol && /Bought back/.test(t.reason)));
  }

  // 5. Grading: each pick against the average stock; AVOID as registered.
  const g = await gradePicks(sql, now2);
  assert.match(g, /picks graded 42/, g);
  const [gl] = await sql<{ hit: boolean; outcome: { port: number; yard: number; gap: number } }>`select hit, outcome from estimates where kind = ${LIST_KIND} and subject = 'buy' and slot = '2026-12'`;
  const [l1] = await sql<{ detail: { cost: number } }>`select detail from estimates where kind = ${LIST_KIND} and subject = 'buy' and slot = '2026-12'`;
  close6(gl.outcome.yard, yard);
  close6(gl.outcome.port, gross - l1.detail.cost, "BUY month after cost");
  assert.equal(gl.hit, gl.outcome.port > yard);
  const avoidGross = state1.avoid.reduce((a, b) => a + b.weight * (r2(b.symbol) ?? 0), 0) / state1.avoid.reduce((a, b) => a + b.weight, 0);
  const [ga] = await sql<{ hit: boolean; outcome: { port: number; gap: number } }>`select hit, outcome from estimates where kind = ${LIST_KIND} and subject = 'avoid' and slot = '2026-12'`;
  close6(ga.outcome.port, avoidGross, "AVOID month, no cost");
  close6(ga.outcome.gap, yard - avoidGross, "AVOID gap is the average minus the list");
  assert.equal(ga.hit, avoidGross < yard);
  const picks = await sql<{ kind: string; subject: string; hit: boolean; outcome: { ret: number; stop: unknown } }>`select kind, subject, hit, outcome from estimates where kind in (${BUY_KIND}, ${AVOID_KIND}) and slot = '2026-12'`;
  for (const p of picks) {
    close6(p.outcome.ret, r2(p.subject)!);
    assert.equal(p.hit, p.kind === BUY_KIND ? p.outcome.ret > yard : p.outcome.ret < yard, p.subject);
    if (p.kind === BUY_KIND) assert.equal(p.outcome.stop != null, hits.has(p.subject));
  }
  // A repeat grade changes nothing.
  const gradedBefore = await sql`select id, hit, outcome::text from estimates order by id`;
  assert.match(await gradePicks(sql, now2), /graded 0/);
  assert.deepEqual(await sql`select id, hit, outcome::text from estimates order by id`, gradedBefore);
  const board = await loadPicks(now2, sql);
  assert.equal(board.tally?.buy.status, "too few");
  assert.equal(board.record.months, 1);
  assert.equal(board.record.stockMonths, 20);
  assert.equal(board.record.stoppedOut, hits.size);

  // 6. A repeat month-end run writes nothing new.
  const after = await sql`select kind, subject, slot from estimates order by id`;
  assert.match(await stepPicks(sql, now2, { fetch: f.fetch, pauseMs: 0, universe: mk.universe, minStocks: 100 }), /done for 2027-01/);
  assert.deepEqual(await sql`select kind, subject, slot from estimates order by id`, after);
});

test("a month-end is never written once the next month's first session has opened", { timeout: 120_000 }, async () => {
  const mk = makeMarket();
  // No run before the open: the month is skipped and nothing is read or written.
  const late = new Date("2027-01-04T15:00:00Z");
  const sql = await memoryDb();
  const f = feed(mk, late);
  assert.match(await stepPicks(sql, late, { fetch: f.fetch, pauseMs: 0, universe: mk.universe, minStocks: 100 }), /skipped 2026-12: no collector run reached/);
  assert.equal(f.urls.length, 0);
  assert.equal((await sql`select 1 from estimates`).length, 0);
  assert.deepEqual((await kv<Array<{ month: string }>>(sql, "picks-skipped"))!.map((s) => s.month), ["2026-12"]);

  // A read started in time but not finished by the open: skipped, scratch deleted, no rows.
  const sql2 = await memoryDb();
  const early = new Date("2027-01-01T03:00:00Z");
  const f2 = feed(mk, early);
  const first = await stepPicks(sql2, early, { budgetMs: 1, fetch: f2.fetch, pauseMs: 0, universe: mk.universe, minStocks: 100 });
  assert.match(first, /requests to go/);
  // sig5 amendment 2026-12-24-sig5-picks-first-session-deadline: 2027-01-01 is a holiday, so the deadline is the first
  // session's 13:30 UTC, 2027-01-04 (before: 2027-01-01T13:30Z, the first weekday).
  const open = new Date("2027-01-04T13:30:00Z");
  f2.setNow(open);
  const reads = f2.urls.length;
  assert.match(await stepPicks(sql2, open, { fetch: f2.fetch, pauseMs: 0, universe: mk.universe, minStocks: 100 }), /skipped 2026-12: it was not complete/);
  assert.equal(f2.urls.length, reads, "nothing read after the open");
  assert.equal((await sql2`select 1 from estimates`).length, 0);
  assert.equal((await sql2`select key from kv where key like 'picks-monthly:%'`).length, 0);
  assert.match(await stepPicks(sql2, new Date("2027-01-05T03:00:00Z"), { fetch: f2.fetch, pauseMs: 0, universe: mk.universe, minStocks: 100 }), /skipped for 2026-12/);
  assert.equal((await sql2`select 1 from estimates`).length, 0);
});

test("a 429 pauses every read for a day and no other host is tried", { timeout: 120_000 }, async () => {
  const mk = makeMarket();
  const sql = await memoryDb();
  const now = new Date("2027-01-01T03:00:00Z");
  const f = feed(mk, now, 4);
  let note = "";
  for (let k = 0; k < 20 && !/paused/.test(note); k++) note = await stepPicks(sql, now, { budgetMs: 50, fetch: f.fetch, pauseMs: 0, universe: mk.universe, minStocks: 100 });
  assert.match(note, /refused \(429\); reads paused for a day/);
  assert.equal(f.urls.length, 4, "no request after the refusal");
  assert.ok(f.urls.every((u) => u.startsWith(HOST)));
  const later = new Date("2027-01-01T05:00:00Z");
  assert.match(await stepPicks(sql, later, { fetch: f.fetch, pauseMs: 0, universe: mk.universe, minStocks: 100 }), /paused for a day/);
  assert.equal(f.urls.length, 4);
  assert.equal((await sql`select 1 from estimates`).length, 0);
});

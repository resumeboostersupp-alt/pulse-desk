// Collector step "signals today" (signals1, 2026-12-14; rules in src/lib/signals/asset-signal.ts): every scanned stock's
// Signal reading, from the store only. No outside host is asked.
//
// Reads: every scanned stock's stored closes over the last 430 days (the union of screen_days and closes_daily the Swing
// ranking reads, closes-daily.server.ts loadUnion); SPY's closes from the first store that reaches back 91 days (spyBench); the last 21
// stored daily volumes from marketstack_eod for the stocks near their 52-week high (the only rule part that reads
// volume); Today's board (kv "board-today") for the tested rules that fired; kv "signals1-assets" for coins and futures
// (written by the breakout collector from charts it already reads).
// Writes, once per stored session: kv "signals1-today" (the Today strip's and the list columns' one read) and the
// forward record of register 2026-12-14-signals1-indicator-rule-forward (estimates kind "signals1-day", subject
// "stocks", slot = the session; on conflict nothing is rewritten). Not graded here: the grader is its own job.
import type { Sql } from "../db.ts";
import { toMs } from "../marketstack.ts";
import { COMPOSITE_ID, RULE, INDICATOR_RULE_NAME, cardReading, verdictOf, verdictRank, type VerdictCode, factsOf, recordPasses, indicatorRule, returnOver, type DayBar, type Reading, type SignalLite } from "./asset-signal.ts";
import { BOARD_MARKET_RULES, boardRuleRecord } from "./records.ts";
import { withPastWords } from "../sig22/shown.ts";

export const TODAY_KEY = "signals1-today";
export const ASSETS_KEY = "signals1-assets";
export const DAY_KIND = "signals1-day";
/** The forward record's first session. */
export const RECORD_FROM = "2026-12-15";
/** signals1 amendment: a session is recorded only when the rule read at least this share of the stocks with a close on it. */
export const RECORD_MIN_SHARE = 0.5;
export const recordReady = (read: number, candidates: number) => candidates > 0 && read >= RECORD_MIN_SHARE * candidates;
/** The view's version: a view stored by an older one is worked out again for the same session (2: SPY from spyBench). */
export const VIEW_V = 3; // 3: tabs8-c, SPY read once when no store reaches back (the 2026-12-18 view of v2 read 20 stocks)
/** How many of the strongest of each reading the view keeps in full (with names and the rule's words). */
const TOP = 60;

type Market = { s: string; n: string };
type Opts = { now?: Date; markets?: readonly Market[]; force?: boolean; /** Tests: SPY's long read (default: the scan's own source). */ readBench?: BenchReader; /** Run with the finished view just before it is stored; what it does is its own (ledger.server.ts). A failure is ignored. */ beforeView?: (view: TodayView) => Promise<unknown> };

/** Coins and futures, as the breakout collector stores them; notRead (tabs9): coin id -> why the rule could not read it. */
export type AssetsStore = { day: string; at: string; rows: SignalLite[]; notRead?: Record<string, string> };

/** tabs9: the board's other coins, read by the "signals coins" step (coins.server.ts) from their own exchange's daily closes. */
export const COINS_KEY = "signals1-coins";
/** tabs11: the 34 world stock indexes, read by the "signals world" step (world-indexes.server.ts); the coins' shape. */
export const WORLD_KEY = "signals1-world";
export type CoinsStore = {
  /** The last finished UTC day the readings are for. */
  day: string;
  at: string;
  rows: SignalLite[];
  /** Coin id -> why the rule could not read it, in words. */
  notRead: Record<string, string>;
  /** Coin id -> the UTC day it was last read for (a coin is read once per day). */
  readFor: Record<string, string>;
};

/** The coins' readings merged after the stored coins and futures (a coin the breakout collector read keeps that reading). */
export function mergeCoins(assets: AssetsStore | null, coins: CoinsStore | null): AssetsStore | null {
  if (!coins) return assets;
  const have = new Set((assets?.rows ?? []).map((r) => r.s));
  const rows = [...(assets?.rows ?? []), ...coins.rows.filter((r) => !have.has(r.s))];
  // tabs11: the earlier store's own not-read reasons are kept (the readings chain: coins, then world indexes).
  const notRead = { ...(assets?.notRead ?? {}), ...Object.fromEntries(Object.entries(coins.notRead ?? {}).filter(([id]) => !have.has(id))) };
  return { day: assets?.day ?? coins.day, at: assets?.at ?? coins.at, rows, notRead };
}

export type TodayView = {
  /** VIEW_V when written; absent in views stored before it (read as 1). */
  v?: number;
  day: string;
  at: string;
  source: string;
  scanned: number;
  read: number;
  counts: Record<Reading, number>;
  /** Board rules (tested) that fired today and how many stocks each named. */
  boardAt: string | null;
  /** e2e3: the tested board rules' firings this view read (boardFiredKey); absent in views stored before it. */
  boardFired?: string;
  /** Every read stock: [reading, rank score, verdict code] by symbol (the list columns sort on it; the code is stage 3's
   * BUY / NOT A BUY, see VerdictCode; absent in views stored before stage 3). */
  all: Record<string, [Reading, number, VerdictCode?]>;
  /** The strongest of each reading, in full. */
  top: SignalLite[];
  /** Coins and futures (from ASSETS_KEY), when stored. */
  assets: AssetsStore | null;
};

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const round = (x: number, k = 4) => Math.round(x * 10 ** k) / 10 ** k;

async function volumesFor(sql: Sql, symbols: readonly string[], day: string): Promise<Map<string, Map<string, number>>> {
  const out = new Map<string, Map<string, number>>();
  if (!symbols.length) return out;
  const back = new Map(symbols.map((s) => [toMs(s), s]));
  try {
    const rows = await sql<{ symbol: string; d: string[]; v: number[] }>`
      select symbol, array_agg(day::text order by day) as d, array_agg(volume order by day) as v from (
        select symbol, day, volume, row_number() over (partition by symbol order by day desc) as k
        from marketstack_eod where symbol = any(${[...back.keys()]}::text[]) and day <= ${day}::date and day > ${day}::date - 45 and volume is not null
      ) x where k <= 21 group by symbol`;
    for (const r of rows) {
      const s = back.get(r.symbol);
      if (s) out.set(s, new Map((r.d ?? []).map((d, i) => [String(d).slice(0, 10), Number(r.v[i])])));
    }
  } catch {
    /* the Marketstack store is not there: no volume */
  }
  return out;
}

const barsOf = (s: { d: string[]; c: number[] }, vol?: Map<string, number>): DayBar[] => s.d.map((d, i) => ({ day: d, close: s.c[i], volume: vol?.get(d) ?? null }));

/**
 * SPY's closes for the 3-month strength part of the rule: the first store whose closes reach back the rule's 91 days
 * from `day`. tabs8 (2026-12-19): SPY is not a universe stock, so the union held only a few weeks of it (or none) and
 * the old fallback ran only when it held none; the strength part was then missing for every stock and the rule read
 * none of them (18 of 2,478 read on 2026-12-18, each a board rule's firing). In order: the union, the long store
 * (closes_daily, which the scan now keeps SPY in), Marketstack's daily store, the breakout reader's stored SPY chart.
 */
/** Reads SPY's two years from the scan's own source (one request), or nothing. Injected in tests. */
export type BenchReader = () => Promise<{ closes: number[]; days: string[]; day: string } | null>;
const scanSourceSpy: BenchReader = async () => {
  const { recentBars, BENCH_SYMBOL } = await import("../ledger.server.ts");
  return (await recentBars([BENCH_SYMBOL], Date.now() + 20_000, undefined, "2y")).get(BENCH_SYMBOL) ?? null;
};

export async function spyBench(sql: Sql, fromUnion: readonly DayBar[], day: string, readLong: BenchReader = scanSourceSpy): Promise<DayBar[]> {
  const reaches = (bars: readonly DayBar[]) => bars.length > 0 && returnOver(bars, day, RULE.strengthDays) != null;
  if (reaches(fromUnion)) return [...fromUnion];
  const from = new Date(Date.parse(`${day}T00:00:00Z`) - 430 * 86_400_000).toISOString().slice(0, 10);
  const tries: Array<() => Promise<DayBar[]>> = [
    async () => {
      const { closeSeries } = await import("../close-series.server.ts");
      return (await closeSeries(sql, "SPY", from, day)).map((p) => ({ day: p.day, close: p.close }));
    },
    async () =>
      (await sql<{ day: string; c: number }>`select day::text as day, coalesce(adj_close, close) as c from marketstack_eod where symbol = 'SPY' and day <= ${day}::date and day > ${from}::date order by day`).map((r) => ({ day: String(r.day).slice(0, 10), close: Number(r.c) })),
    async () => {
      const [row] = await sql<{ value: unknown }>`select value from kv where key = 'bb-assets'`;
      const tail = row ? asJson<{ spy?: { d: string[]; c: number[] } | null }>(row.value).spy : null;
      return tail ? tail.d.map((d, i) => ({ day: String(d).slice(0, 10), close: Number(tail.c[i]) })).filter((b) => b.day <= day) : [];
    },
  ];
  for (const t of tries) {
    const bars = await t().catch(() => [] as DayBar[]);
    if (reaches(bars)) return bars;
  }
  // tabs8-c (2026-12-20): after the deploy of stage B no store held SPY's 91 days (the 00:31Z run read 20 of 2,478;
  // bb-squeeze's spyFrom was null too), and the scan that keeps SPY in closes_daily runs only after Monday's close.
  // So the step reads SPY's two years once from the scan's own source (the same client and host, one request) and
  // keeps them in closes_daily as the scan would; from then on the store answers and this read is not made again.
  const long = await readLong().catch(() => null);
  if (long && long.closes.length) {
    const bars = long.days.map((d, i) => ({ day: d, close: long.closes[i] })).filter((b) => b.day <= day);
    if (reaches(bars)) {
      const { storeCloses } = await import("../closes-daily.server.ts");
      await storeCloses(sql, new Map([["SPY", long]]), day).catch(() => "");
      return bars;
    }
  }
  return [...fromUnion];
}

/**
 * e2e3 (e2e2's ranked item 1): which tested board rule named which stocks, as one string. "signals today" runs before
 * "board" in the stocks lane, so it reads the previous run's board; it re-read only when the board's UTC date changed,
 * and firings the board added later the same day never reached the strip. It now re-reads whenever this changes (the
 * run after the board's), which leaves the session's forward records alone: they are written once (on conflict nothing).
 */
export function boardFiredKey(board: { signals?: Array<{ id: string; firings?: Array<{ symbol: string }> }> } | null | undefined): string {
  const parts: string[] = [];
  for (const sig of board?.signals ?? []) {
    if (!BOARD_MARKET_RULES.includes(sig.id)) continue;
    for (const f of sig.firings ?? []) parts.push(`${sig.id}:${f.symbol}`);
  }
  return [...new Set(parts)].sort().join(",");
}

export async function collectSignalsToday(sql: Sql, opts: Opts = {}): Promise<string> {
  const now = opts.now ?? new Date();
  const [meta] = await sql<{ day: string | null }>`select max(day)::text as day from screen_days`;
  const day = meta?.day ? String(meta.day).slice(0, 10) : null;
  if (!day) return "signals today: no scan stored yet";
  const [prev] = await sql<{ value: unknown }>`select value from kv where key = ${TODAY_KEY}`;
  const had = prev ? asJson<TodayView>(prev.value) : null;
  // Today's board is read first: a board written on a later date than the one this view read is read again (at most
  // once a day), so a stock the board names later in the day still leads the strip.
  const { readBoardLite } = await import("./strip.server.ts");
  const board = await readBoardLite(sql).catch(() => null);
  const boardDate = (x: string | null | undefined) => (x ? x.slice(0, 10) : null);
  // signals1 (amendment 2026-12-21-signals1-empty-session-not-recorded): done only once the session's forward record
  // row is in too, so a session the rule could not read (no SPY: 2026-12-15..18 were written empty) is tried again.
  const recordIn = async () => day < RECORD_FROM || Number((await sql<{ n: number }>`select count(*)::int as n from estimates where kind = ${DAY_KIND} and subject = 'stocks' and slot = ${day}`)[0]?.n ?? 0) > 0;
  const fired = boardFiredKey(board);
  const sameBoard = had?.boardFired != null ? had.boardFired === fired : boardDate(had?.boardAt) === boardDate(board?.at);
  if (had?.day === day && (had.v ?? 1) >= VIEW_V && sameBoard && !opts.force && (await recordIn())) return `signals today done for ${day}`;
  const markets = opts.markets ?? (await import("../universe-data.ts")).universe.markets;
  const [have] = await sql<{ n: number }>`select count(*)::int as n from screen_days where day = ${day}::date`;
  if (Number(have?.n ?? 0) < markets.length * 0.6) return `signals today waits for the scan of ${day} (${have?.n ?? 0} of ${markets.length} stored)`;
  const { loadUnion } = await import("../closes-daily.server.ts");
  const union = await loadUnion(sql, day);
  const spy = await spyBench(sql, union.series.get("SPY") ? barsOf(union.series.get("SPY")!) : [], day, opts.readBench);
  // Tested board rules that fired today (each a buy-side list), by symbol.
  const firedBy = new Map<string, string[]>();
  for (const sig of board?.signals ?? []) {
    if (!BOARD_MARKET_RULES.includes(sig.id)) continue;
    for (const f of sig.firings ?? []) firedBy.set(f.symbol, [...(firedBy.get(f.symbol) ?? []), sig.id]);
  }
  // learn1: active tested rules from the research pipeline (only rules whose forward record passed; none until then).
  const learned = await (await import("./tested-rules.server.ts")).testedRulesFiring(sql).catch(() => new Map<string, import("./asset-signal.ts").FiringRule[]>());
  const names = new Map(markets.map((m) => [m.s, m.n]));
  // First pass on closes alone; then the stocks near their high get their stored volume and are read again.
  const first = new Map<string, ReturnType<typeof factsOf>>();
  for (const [s, ser] of union.series) {
    if (!names.has(s) && s !== "SPY") continue;
    if (!ser.d.length || ser.d[ser.d.length - 1] < day) continue; // no close on the session: not read today
    first.set(s, factsOf(barsOf(ser), "equity", spy));
  }
  const near = [...first].filter(([, f]) => f && f.fromHigh != null && f.fromHigh >= -RULE.nearHigh).map(([s]) => s);
  const vols = await volumesFor(sql, near, day);
  const all: TodayView["all"] = {};
  const full: SignalLite[] = [];
  const counts: Record<Reading, number> = { buy: 0, watch: 0, none: 0, sell: 0 };
  const buys = { strong: 0, weak: 0 };
  for (const [s, f0] of first) {
    const ser = union.series.get(s)!;
    const f = vols.has(s) ? factsOf(barsOf(ser, vols.get(s)), "equity", spy) : f0;
    if (!f) continue;
    const rule = indicatorRule(f, ser.d.length);
    const firing = [...(firedBy.get(s) ?? []).map((id) => ({ id, ...boardRuleRecord(id)! })).filter((x) => x.record), ...(learned.get(s) ?? [])];
    if (!rule && !firing.length) continue;
    const card = cardReading(rule, firing);
    // Ranking inside a reading: a buy named by a board rule whose test passed first (more rules, higher), then the indicator rule's
    // buys by 3-month strength against SPY (capped below the board's); other readings by their own score.
    const passing = firing.filter((f) => recordPasses(f.record)).length;
    const score = card.reading === "buy" && passing ? 0.9 + Math.min(0.09, passing / 100) : card.reading === "buy" ? Math.min(0.89, rule?.score ?? 0) : card.reading === "watch" && !rule ? firing.length : rule?.score ?? 0;
    counts[card.reading]++;
    const v = verdictOf(card, rule, f);
    if (v.buy) buys[v.strength === "strong" ? "strong" : "weak"]++;
    all[s] = [card.reading, round(verdictRank(v.code, card.reading, score) ?? 0), v.code];
    full.push({ s, n: names.get(s) ?? s, r: card.reading, score: round(score), why: card.sentence, rule: card.ruleName, tested: recordPasses(card.record), note: `${card.ruleName === INDICATOR_RULE_NAME ? "Indicator rule" : card.ruleName} · ${v.honesty}`, close: f.close, day, v: v.code, reason: v.reason });
  }
  const strongest = (r: Reading) => full.filter((x) => x.r === r).sort((a, b) => (all[b.s]?.[1] ?? 0) - (all[a.s]?.[1] ?? 0) || a.s.localeCompare(b.s)).slice(0, TOP);
  const [assetsRow] = await sql<{ value: unknown }>`select value from kv where key = ${ASSETS_KEY}`;
  const view: TodayView = {
    v: VIEW_V,
    day,
    at: now.toISOString(),
    source: "the site's stored daily closes",
    scanned: union.series.size,
    read: full.length,
    counts,
    boardAt: board?.at ?? null,
    boardFired: fired,
    all,
    top: [...strongest("buy"), ...strongest("sell"), ...strongest("watch")],
    assets: assetsRow ? asJson<AssetsStore>(assetsRow.value) : null,
  };
  if (opts.beforeView) await opts.beforeView(view).catch(() => null);
  await sql`insert into kv (key, value, at) values (${TODAY_KEY}, ${JSON.stringify(view)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  // The forward record (register 2026-12-14-signals1-indicator-rule-forward): the indicator rule's own reading for every
  // stock it read, written once; the board rules have their own records.
  let recorded = "";
  if (day >= RECORD_FROM) {
    const rows: Array<[string, Reading, number, number]> = [];
    for (const [s, ser] of union.series) {
      if (!first.has(s)) continue;
      const f = vols.has(s) ? factsOf(barsOf(ser, vols.get(s)), "equity", spy) : first.get(s);
      const rule = f ? indicatorRule(f, ser.d.length) : null;
      if (f && rule) rows.push([s, rule.reading, round(rule.score), f.close]);
    }
    const due = new Date(Date.parse(`${day}T21:00:00Z`) + 35 * 86_400_000).toISOString();
    if (!recordReady(rows.length, first.size)) return `signals today ${day}: ${full.length} of ${union.series.size} stocks read; forward record waits: the rule read ${rows.length} of ${first.size} stocks with a close on the session (under half), so the session is tried again on the next run`;
    const got = await sql<{ id: number }>`insert into estimates (kind, subject, slot, due_at, quoted, detail)
      values (${DAY_KIND}, ${"stocks"}, ${day}, ${due}::timestamptz, ${rows.length}::float8, ${JSON.stringify({ registerId: COMPOSITE_ID, day, rule: "asset-signal.ts indicatorRule", rows })}::jsonb)
      on conflict (kind, subject, slot) do nothing returning id`;
    recorded = got.length ? `; forward record written (${rows.length} stocks)` : "; forward record already written";
    // ratings4 part c (register 2026-12-22-ratings4-buy-challengers-forward): the session's BUYs with what the two
    // challengers read at formation (short or disputed closes, the newest likely-laggard list). Written once; store only.
    recorded += await (async () => {
      const { CHALLENGER_ID, CHALLENGER_KIND, challengerRows } = await import("../ratings4/challengers.ts");
      const [lag] = await sql<{ value: unknown }>`select value from kv where key = 'learn2-laggards'`;
      const lv = lag ? asJson<{ day?: string; symbols?: string[] }>(lag.value) : null;
      const buys = full.filter((x) => x.v === 1 || x.v === 2).map((x) => ({ s: x.s, code: Number(x.v), close: x.close }));
      const crows = challengerRows(buys, (s) => union.series.get(s)?.d.length ?? 0, union.apart, lv?.day ? { day: lv.day, symbols: lv.symbols ?? [] } : null, day);
      const put = await sql<{ id: number }>`insert into estimates (kind, subject, slot, due_at, graded_at, quoted, detail)
        values (${CHALLENGER_KIND}, ${"stocks"}, ${day}, ${due}::timestamptz, now(), ${crows.length}::float8, ${JSON.stringify({ registerId: CHALLENGER_ID, day, rows: crows })}::jsonb)
        on conflict (kind, subject, slot) do nothing returning id`;
      return put.length ? `; challengers' formation written (${crows.length} BUYs)` : "";
    })().catch((e: unknown) => `; challengers' formation not written (${e instanceof Error ? e.message.slice(0, 80) : "failed"})`);
  }
  return `signals today ${day}: ${full.length} of ${union.series.size} stocks read (${counts.buy} buy, ${counts.watch} watch, ${counts.none} no signal, ${counts.sell} sell; BUY ${buys.strong} strong, ${buys.weak} weak); ${vols.size} with stored volume near their high; ${firedBy.size} named by a tested board rule${recorded}`;
}

/** The page's one read. */
export async function readSignalsToday(sql: Sql): Promise<TodayView | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${TODAY_KEY}`;
  if (!row) return null;
  const view = asJson<TodayView>(row.value);
  // Coins and futures move on their own clock: the newest stored copy is read, not the one kept with the stocks.
  const kept = await sql<{ key: string; value: unknown }>`select key, value from kv where key = any(${[ASSETS_KEY, COINS_KEY, WORLD_KEY]}::text[])`;
  const a = kept.find((r) => r.key === ASSETS_KEY);
  const c = kept.find((r) => r.key === COINS_KEY);
  const w = kept.find((r) => r.key === WORLD_KEY);
  const assets = mergeCoins(mergeCoins(a ? asJson<AssetsStore>(a.value) : view.assets, c ? asJson<CoinsStore>(c.value) : null), w ? asJson<CoinsStore>(w.value) : null);
  // sig22: rows stored before the rule's own tests on these markets still say "not tested yet"; replaced as they are read.
  return { ...view, assets: assets && { ...assets, rows: assets.rows.map(withPastWords) } };
}

// Collector step "signals today" (signals1, 2026-12-14; rules in src/lib/signals/asset-signal.ts): every scanned stock's
// Signal reading, from the store only. No outside host is asked.
//
// Reads: every scanned stock's stored closes over the last 430 days (the union of screen_days and closes_daily the Swing
// ranking reads, closes-daily.server.ts loadUnion); SPY's closes from the same union (else closes_daily); the last 21
// stored daily volumes from marketstack_eod for the stocks near their 52-week high (the only rule part that reads
// volume); Today's board (kv "board-today") for the tested rules that fired; kv "signals1-assets" for coins and futures
// (written by the breakout collector from charts it already reads).
// Writes, once per stored session: kv "signals1-today" (the Today strip's and the list columns' one read) and the
// forward record of register 2026-12-14-signals1-indicator-rule-forward (estimates kind "signals1-day", subject
// "stocks", slot = the session; on conflict nothing is rewritten). Not graded here: the grader is its own job.
import type { Sql } from "../db.ts";
import { toMs } from "../marketstack.ts";
import { COMPOSITE_ID, RULE, INDICATOR_RULE_NAME, cardReading, verdictOf, verdictRank, type VerdictCode, factsOf, recordPasses, indicatorRule, type DayBar, type Reading, type SignalLite } from "./asset-signal.ts";
import { BOARD_MARKET_RULES, boardRuleRecord } from "./records.ts";

export const TODAY_KEY = "signals1-today";
export const ASSETS_KEY = "signals1-assets";
export const DAY_KIND = "signals1-day";
/** How many of the strongest of each reading the view keeps in full (with names and the rule's words). */
const TOP = 60;

type Market = { s: string; n: string };
type Opts = { now?: Date; markets?: readonly Market[]; force?: boolean };

/** Coins and futures, as the breakout collector stores them. */
export type AssetsStore = { day: string; at: string; rows: SignalLite[] };

export type TodayView = {
  day: string;
  at: string;
  source: string;
  scanned: number;
  read: number;
  counts: Record<Reading, number>;
  /** Board rules (tested) that fired today and how many stocks each named. */
  boardAt: string | null;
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
  if (had?.day === day && boardDate(had.boardAt) === boardDate(board?.at) && !opts.force) return `signals today done for ${day}`;
  const markets = opts.markets ?? (await import("../universe-data.ts")).universe.markets;
  const [have] = await sql<{ n: number }>`select count(*)::int as n from screen_days where day = ${day}::date`;
  if (Number(have?.n ?? 0) < markets.length * 0.6) return `signals today waits for the scan of ${day} (${have?.n ?? 0} of ${markets.length} stored)`;
  const { loadUnion } = await import("../closes-daily.server.ts");
  const union = await loadUnion(sql, day);
  let spy: DayBar[] = union.series.get("SPY") ? barsOf(union.series.get("SPY")!) : [];
  if (!spy.length) {
    const { closeSeries } = await import("../close-series.server.ts");
    const from = new Date(Date.parse(`${day}T00:00:00Z`) - 430 * 86_400_000).toISOString().slice(0, 10);
    spy = (await closeSeries(sql, "SPY", from, day).catch(() => [])).map((p) => ({ day: p.day, close: p.close }));
  }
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
    day,
    at: now.toISOString(),
    source: "the site's stored daily closes",
    scanned: union.series.size,
    read: full.length,
    counts,
    boardAt: board?.at ?? null,
    all,
    top: [...strongest("buy"), ...strongest("sell"), ...strongest("watch")],
    assets: assetsRow ? asJson<AssetsStore>(assetsRow.value) : null,
  };
  await sql`insert into kv (key, value, at) values (${TODAY_KEY}, ${JSON.stringify(view)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  // The forward record (register 2026-12-14-signals1-indicator-rule-forward): the indicator rule's own reading for every
  // stock it read, written once; the board rules have their own records.
  let recorded = "";
  if (day >= "2026-12-15") {
    const rows: Array<[string, Reading, number, number]> = [];
    for (const [s, ser] of union.series) {
      if (!first.has(s)) continue;
      const f = vols.has(s) ? factsOf(barsOf(ser, vols.get(s)), "equity", spy) : first.get(s);
      const rule = f ? indicatorRule(f, ser.d.length) : null;
      if (f && rule) rows.push([s, rule.reading, round(rule.score), f.close]);
    }
    const due = new Date(Date.parse(`${day}T21:00:00Z`) + 35 * 86_400_000).toISOString();
    const got = await sql<{ id: number }>`insert into estimates (kind, subject, slot, due_at, quoted, detail)
      values (${DAY_KIND}, ${"stocks"}, ${day}, ${due}::timestamptz, ${rows.length}::float8, ${JSON.stringify({ registerId: COMPOSITE_ID, day, rule: "asset-signal.ts indicatorRule", rows })}::jsonb)
      on conflict (kind, subject, slot) do nothing returning id`;
    recorded = got.length ? `; forward record written (${rows.length} stocks)` : "; forward record already written";
  }
  return `signals today ${day}: ${full.length} of ${union.series.size} stocks read (${counts.buy} buy, ${counts.watch} watch, ${counts.none} no signal, ${counts.sell} sell; BUY ${buys.strong} strong, ${buys.weak} weak); ${vols.size} with stored volume near their high; ${firedBy.size} named by a tested board rule${recorded}`;
}

/** The page's one read. */
export async function readSignalsToday(sql: Sql): Promise<TodayView | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${TODAY_KEY}`;
  if (!row) return null;
  const view = asJson<TodayView>(row.value);
  // Coins and futures move on their own clock: the newest stored copy is read, not the one kept with the stocks.
  const [a] = await sql<{ value: unknown }>`select value from kv where key = ${ASSETS_KEY}`;
  return { ...view, assets: a ? asJson<AssetsStore>(a.value) : view.assets };
}

// The catalyst size rows and the forward record (pure parts in catalyst-size.ts). NO NEW HOST: everything here is read
// from the site's own store.
//
//   collector step "catalyst size", once per closed session S:
//     reads   kv "catalysts-next" (each stock's next earnings date, written by the "catalysts" step), kv "options-chains"
//             (the options collector's stored chain summaries: one monthly expiry's straddle and spot per watched
//             stock), the stored closes (screen_days; Under $10 base rows, estimates kind 'cheap-base'), the generated
//             per-stock report history (catalyst-size-data.ts) and this file's own forward record;
//     writes  kv "catalyst-size" { day, at, c, rows: symbol -> SizeRow } for every stock with a report in the next 45
//             days, and appends the forward rows of register 2026-12-07-catalyst-size-forward: every stock whose
//             stored next report is the session after S, written once, after S's close, before the report window.
//   collector step "grade catalyst size", any time: fills MOVE for rows whose session after the report has closed.
import type { Sql } from "./db.ts";
import { keepVerdict } from "./algo12/kept.server.ts";
import type { Lite } from "./catalysts.ts";
import { SIZE_FORWARD_ID, SIZE_RULE, forwardTally, reportMove, sizeScore, typicalOf, volOf, type ForwardRow, type ForwardTally, type SizeRow } from "./catalyst-size.ts";
import { addDays, lastClosedSession, newYorkNow, nextSession } from "./nyse-calendar.ts";

export const SIZE_KEY = "catalyst-size";
export const SIZE_FORWARD_KEY = "catalyst-size-forward";
const NEXT_KEY = "catalysts-next";
const CHAINS_KEY = "options-chains";
/** An options summary older than this is not used for an implied move. */
const CHAIN_MAX_AGE_MS = 3 * 86400_000;
/** The newest close used for V may be at most this many calendar days before S. */
const CLOSE_MAX_LAG_DAYS = 5;

export type SizeStore = { day: string; at: string; c: number | null; asOf: string; rows: Record<string, SizeRow> };
type ForwardStore = { rows: ForwardRow[]; days: string[] };
type ChainSummaryLite = { at?: string; move?: { expiry?: string; straddle?: number; spot?: number } | null };

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
async function kvGet<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return row ? asJson<T>(row.value) : null;
}
async function kvSet(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

/** Stored closes per symbol, oldest first, from `from` to `to` (screen_days first, the Under $10 base rows for the rest). */
export async function storedCloses(sql: Sql, symbols: readonly string[], from: string, to: string): Promise<Map<string, Array<[string, number]>>> {
  const out = new Map<string, Map<string, number>>();
  if (!symbols.length) return new Map();
  const put = (s: string, d: string, c: number) => {
    if (!(c > 0) || !Number.isFinite(c)) return;
    const m = out.get(s) ?? new Map<string, number>();
    if (!m.has(d)) m.set(d, c);
    out.set(s, m);
  };
  const a = await sql<{ symbol: string; day: string; close: number }>`select symbol, day::text as day, close from screen_days where symbol = any(${symbols as string[]}::text[]) and day >= ${from}::date and day <= ${to}::date`;
  for (const r of a) put(r.symbol, r.day, Number(r.close));
  const want = new Set(symbols);
  const b = await sql<{ slot: string; detail: unknown }>`select slot, detail from estimates where kind = 'cheap-base' and subject = 'group' and slot >= ${from} and slot <= ${to}`;
  for (const r of b) for (const [s, c] of asJson<{ members?: Array<[string, number]> }>(r.detail).members ?? []) if (want.has(s)) put(s, r.slot, Number(c));
  return new Map([...out].map(([s, m]) => [s, [...m].sort((x, y) => (x[0] < y[0] ? -1 : 1))]));
}

/** A stock's past report moves: the generated history, then this record's own graded rows after it. */
export function movesFor(symbol: string, history: Record<string, [string, number[]]>, forward: readonly ForwardRow[]): number[] {
  const h = history[symbol];
  const base = h ? h[1].map((bp) => bp / 10000) : [];
  const after = forward.filter((r) => r.symbol === symbol && typeof r.move === "number" && (!h || r.date > h[0])).sort((a, b) => (a.date < b.date ? -1 : 1)).map((r) => r.move as number);
  return [...base, ...after];
}

/** The implied move for a report: the stored straddle / spot as a log move, when its expiry is on or after the session after the report. */
export function impliedFor(sum: ChainSummaryLite | null | undefined, reportDay: string, now: number): { move: number; expiry: string } | null {
  const m = sum?.move;
  if (!m || !m.expiry || !(m.straddle! > 0) || !(m.spot! > 0)) return null;
  if (!sum?.at || now - Date.parse(sum.at) > CHAIN_MAX_AGE_MS) return null;
  if (m.expiry < nextSession(reportDay)) return null;
  return { move: Math.log(1 + m.straddle! / m.spot!), expiry: m.expiry };
}

export type SizeDeps = { history?: { asOf: string; c: number | null; moves: Record<string, [string, number[]]> } };

async function historyData(deps: SizeDeps) {
  return deps.history ?? (await import("./catalyst-size-data.ts")).catalystSizeHistory;
}

export async function collectCatalystSize(sql: Sql, now = Date.now(), deps: SizeDeps = {}): Promise<string> {
  const S = lastClosedSession(now);
  const old = await kvGet<SizeStore>(sql, SIZE_KEY);
  const fwd = (await kvGet<ForwardStore>(sql, SIZE_FORWARD_KEY)) ?? { rows: [], days: [] };
  const forwardDone = fwd.days.includes(S);
  if (old?.day === S && forwardDone) return `catalyst size: ${S} already built (${Object.keys(old.rows).length} stocks; forward ${fwd.rows.length} rows)`;
  const next = await kvGet<{ recs?: Record<string, Lite> }>(sql, NEXT_KEY);
  const recs = next?.recs ?? {};
  const upcoming = Object.entries(recs).filter(([, l]) => l.e && l.e[0] > S).map(([s, l]) => [s, l.e!] as const);
  if (!upcoming.length) return "catalyst size: no stored earnings dates yet";
  const history = await historyData(deps);
  const chains = (await kvGet<Record<string, ChainSummaryLite>>(sql, CHAINS_KEY)) ?? {};
  const closes = await storedCloses(sql, upcoming.map(([s]) => s), addDays(S, -45), S);
  const rows: Record<string, SizeRow> = {};
  const c = history.c;
  for (const [s, e] of upcoming) {
    const cl = closes.get(s) ?? [];
    const fresh = cl.length && cl[cl.length - 1][0] >= addDays(S, -CLOSE_MAX_LAG_DAYS);
    const vol = fresh ? volOf(cl.map((x) => x[1])) : null;
    const { m8, m } = typicalOf(movesFor(s, history.moves, fwd.rows));
    const imp = impliedFor(chains[s], e[0], now);
    const score = sizeScore(m8, m, vol, c ?? 0);
    rows[s] = [m8, m, vol, imp?.move ?? null, imp?.expiry ?? null, score, cl.length ? cl[cl.length - 1][1] : null, vol != null ? cl[cl.length - 1][0] : null];
  }
  await kvSet(sql, SIZE_KEY, { day: S, at: new Date(now).toISOString(), c, asOf: history.asOf, rows } satisfies SizeStore);
  // The forward record: reports on the session after S, written once for S.
  let wrote = 0;
  const reportDay = nextSession(S);
  // algo12: written before the report window opens, or not at all (a report before the open can come from 04:00).
  const ny = newYorkNow(now), inTime = ny.day < reportDay || (ny.day === reportDay && ny.minute < 4 * 60);
  if (!forwardDone && inTime && reportDay >= SIZE_RULE.forwardFirst) {
    const add: ForwardRow[] = [];
    for (const [s, e] of upcoming) {
      if (e[0] !== reportDay || fwd.rows.some((r) => r.symbol === s && r.date === e[0])) continue;
      const r = rows[s];
      add.push({ written: S, symbol: s, date: e[0], confirmed: e[2] === 1, m8: r[0], m: r[1], vol: r[2], implied: r[3], score: r[5] });
    }
    wrote = add.length;
    await kvSet(sql, SIZE_FORWARD_KEY, { rows: [...fwd.rows, ...add], days: [...fwd.days, S] } satisfies ForwardStore);
  }
  const sized = Object.values(rows).filter((r) => r[5] != null).length;
  return `catalyst size: ${Object.keys(rows).length} stocks with a report ahead, ${sized} sized; forward: ${forwardDone ? "already written" : !inTime ? "not written, the report window has opened" : `wrote ${wrote} rows for ${reportDay}`}`;
}

export async function gradeCatalystSize(sql: Sql, now = Date.now()): Promise<string> {
  const store = await kvGet<ForwardStore>(sql, SIZE_FORWARD_KEY);
  if (!store?.rows.length) return "grade catalyst size: nothing written yet";
  const closed = lastClosedSession(now);
  const due = store.rows.filter((r) => r.move === undefined && !r.noPrice && nextSession(r.date) <= closed);
  if (!due.length) return `grade catalyst size: nothing due (${store.rows.length} rows)`;
  const from = due.reduce((a, r) => (r.written < a ? r.written : a), closed);
  const px = await storedCloses(sql, [...new Set(due.map((r) => r.symbol))], from, closed);
  let graded = 0;
  for (const r of due) {
    const list = new Map(px.get(r.symbol) ?? []);
    const after = nextSession(r.date);
    const mv = reportMove(list.get(r.written) ?? NaN, list.get(after) ?? NaN);
    if (mv != null) {
      r.move = mv;
      graded++;
    } else if (closed >= addDays(after, 5)) r.noPrice = true;
    else continue;
    r.gradedAt = new Date(now).toISOString();
  }
  await kvSet(sql, SIZE_FORWARD_KEY, store);
  return `grade catalyst size: graded ${graded} of ${due.length} due (the rest wait for a stored close)`;
}

/** The size rows for the list pages (one kv row). */
export async function loadSizeStore(sql: Sql): Promise<SizeStore | null> {
  return kvGet<SizeStore>(sql, SIZE_KEY);
}

export async function loadSizeTally(sql: Sql, now = Date.now()): Promise<ForwardTally | null> {
  const store = await kvGet<ForwardStore>(sql, SIZE_FORWARD_KEY);
  return store ? keepVerdict(sql, SIZE_FORWARD_ID, forwardTally(store.rows, newYorkNow(now).day), (x) => x.status !== "running") : null;
}

// The after-hours monitor's collector steps and loader (pure parts in after-hours.ts).
//
// STEP "after hours" (every collector pass; reads only from the close to 20:00, at the first pass after 20:00 when the
// evening snapshot is not stored yet, and from 04:00 to the open, New York time):
//  - query1.finance.yahoo.com: Yahoo's spark feed (v7/finance/spark, range 1d, interval 5m, includePrePost=true), 20
//    symbols a request, 0.5 s apart, priority stocks first (board, Explosive, Under $10, then the 500 largest), within
//    the step's budget; one more request for the overnight backdrop (index futures, coins, Asia and Europe indexes,
//    SPY and QQQ; range 2d), and one for the day-change lines' previous close (range 1d, the board's base). Refusals: a 403, 418, 429, 451 or a web page writes kv "after-hours-yahoo-refusal" and
//    stops this step's Yahoo reads for 24 hours; the other Yahoo readers' records (the Explosive board's and the
//    forward records') are honoured the same way. No retry, no other client or host.
//  - data.alpaca.markets: the IEX feed's hourly bars (volume and trade counts) for the symbols with a reading, 100 a
//    request, the reader the pre-market scan uses; a refusal ends the IEX part of the pass. Without keys: none.
//  - from the store: the usual daily move (screen_days, as the pre-market scan reads it), earnings after the close or
//    before the open (kv "catalysts-next"), trading halts seen since the close (estimates kind "halt"), the Explosive
//    board's rows (kv "explosive-board") and the Under $10 context's symbols (kv "cheap-context").
// Writes kv "after-hours-scan" (the page's view, replaced each read), kv "after-hours-alerts" (the after-hours mover
// alert kind, which board.server.ts merges into the day's alerts) and, at the fixed times, one estimates row per
// snapshot (kind "after-hours-snap", subject "all", slot "<session predicted>T<time>"). A snapshot row is filled in by
// the passes of its time slot (symbols already in it are never changed); only the 09:25 row is rewritten, and only
// before 09:30. Rows older than 400 days are deleted.
//
// STEP "grade after hours": after a session closes, its 20:00 and 09:25 rows are graded with Yahoo's chart feed
// (v8/finance/chart, range 5d, interval 1d), one stock a request, 1 s apart, within the step's budget (kv
// "after-hours-grade-stage" keeps the place), then kv "after-hours-forward-tally" is worked out again
// (2026-12-07-after-hours-forward).
//
// IMPORTS: relative ".ts" paths and a type-only database import, so after-hours.server.test.ts runs this file under
// plain Node against PGlite.
import type { Sql } from "./db.ts";
import { keepVerdict } from "./algo12/kept.server.ts";
import { ALPACA_HOST, AlpacaRefused, alpacaKeys, type AlpacaKeys } from "./outside/alpaca.ts";
import { closeMinuteOf, hasClosed, newYorkNow } from "./nyse-calendar.ts";
import { easternToUtc } from "./outside/release-calendar.ts";
import { roundTrip, tierOf } from "./explosive-rules.ts";
import {
  ALERTS_KEY,
  armStats,
  BACKDROP,
  backdropOf,
  clockAt,
  FORWARD_ID,
  impliedOpen,
  moverEvents,
  mulberry32,
  placebo,
  readExtended,
  RETENTION_DAYS,
  rowOf,
  SEED,
  slotKey,
  SNAP_KIND,
  sparkResults,
  TALLY_KEY,
  usualOf,
  verdicts,
  VIEW_KEY,
  AH_VERSION,
  type AhRow,
  type ArmVerdict,
  type Backdrop,
  type ExtReading,
  type Iex,
  type Reason,
  type SlotId,
  type StockDay,
} from "./after-hours.ts";

export const REFUSAL_KEY = "after-hours-yahoo-refusal";
export const IEX_USUAL_KEY = "after-hours-iex-usual";
export const GRADE_STAGE_KEY = "after-hours-grade-stage";
const OTHER_YAHOO_REFUSALS = ["explosive-board-yahoo-refusal", "cheap-refusal", "explosive-forward-refusal", "breakout-forward-refusal", "exploder-forward-refusal"];
const YAHOO = "query1.finance.yahoo.com";
const HEADERS = { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" };
const REFUSED = new Set([403, 418, 429, 451]);
const DAY_MS = 86_400_000;
const SPARK_GAP_MS = 500;
const CHART_GAP_MS = 1000;
/** Graded stocks a session: all members up to this many, then a seeded sample; plus this many others for the mean. */
export const MAX_MEMBERS = 200;
export const SAMPLE_OTHERS = 60;
export const JUDGE_SESSIONS = 120;
export const JUDGE_BY = "2027-12-31";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
async function kvGet<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return row ? asJson<T>(row.value) : null;
}
async function kvSet(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class Refused extends Error {
  status: number;
  constructor(status: number) {
    super(`${YAHOO} refused (${status})`);
    this.status = status;
  }
}

async function yahooJson(url: string, fetchImpl: typeof fetch): Promise<unknown | null> {
  const res = await fetchImpl(url, { headers: HEADERS, signal: AbortSignal.timeout(12_000) });
  const type = res.headers.get("content-type") ?? "";
  if (REFUSED.has(res.status) || /text\/html/i.test(type)) {
    await res.body?.cancel().catch(() => undefined);
    throw new Refused(res.status);
  }
  if (res.status !== 200) {
    await res.body?.cancel().catch(() => undefined);
    return null;
  }
  return res.json();
}

export async function yahooStopped(sql: Sql, nowMs: number): Promise<string | null> {
  const rows = await sql<{ key: string; value: unknown }>`select key, value from kv where key = any(${[REFUSAL_KEY, ...OTHER_YAHOO_REFUSALS]}::text[])`;
  for (const r of rows) {
    const v = asJson<{ at?: string; status?: number }>(r.value);
    if (v?.at && nowMs - Date.parse(v.at) < DAY_MS) return `${YAHOO} refused ${r.key === REFUSAL_KEY ? "this step" : "another reader"} (${v.status ?? "?"}) within the last day`;
  }
  return null;
}

// ------------------------------------------------------------------ the stocks

type Lite = { e?: [string, "b" | "a" | "-", 0 | 1] };

/** The stocks read, in priority order: today's board's, the Explosive board's, the Under $10 context's, the 500 largest. */
export async function scanSymbols(sql: Sql): Promise<{ symbols: string[]; lists: Record<string, string[]> }> {
  const plain = (s: string) => /^[A-Z]{1,5}(-[A-Z])?$/.test(s);
  const { universe } = await import("./universe-data.ts");
  const largest = [...universe.markets].sort((a, b) => b.cap - a.cap).slice(0, 500).map((m) => m.s);
  const board = await kvGet<{ rows?: Array<{ s?: string }> }>(sql, "explosive-board");
  const explosive = (board?.rows ?? []).map((r) => String(r.s ?? "").toUpperCase()).filter(plain);
  const ctx = await kvGet<{ symbols?: Record<string, unknown> }>(sql, "cheap-context");
  const under10 = Object.keys(ctx?.symbols ?? {}).map((s) => s.toUpperCase()).filter(plain);
  const today = await kvGet<{ signals?: Array<{ firings?: Array<{ symbol?: string; kind?: string }> }> }>(sql, "board-today");
  const onBoard = [...new Set((today?.signals ?? []).flatMap((x) => (x.firings ?? []).filter((f) => f.kind === "stock").map((f) => String(f.symbol ?? "").toUpperCase())))];
  const lists = { board: onBoard.filter(plain), explosive, under10, largest: largest.filter(plain) };
  const seen = new Set<string>();
  const symbols: string[] = [];
  for (const l of [lists.board, lists.explosive, lists.under10, lists.largest]) for (const s of l) if (!seen.has(s)) { seen.add(s); symbols.push(s); }
  return { symbols, lists };
}

/** Each symbol's usual daily move from the stored sessions (the pre-market scan's reading of screen_days). */
async function usualMoves(sql: Sql, symbols: readonly string[]): Promise<Map<string, number>> {
  if (!symbols.length) return new Map();
  const rows = await sql<{ symbol: string; usual: number | null }>`
    select symbol, (array_agg(abs(ln(1 + ret1) / z) order by day desc) filter (where z is not null and z <> 0 and ret1 <> 0 and ret1 > -1))[1] as usual
    from screen_days where day > current_date - 10 and symbol = any(${symbols as string[]}::text[]) group by symbol`;
  return new Map(rows.filter((r) => r.usual != null && Number(r.usual) > 0).map((r) => [r.symbol, Number(r.usual)]));
}

async function reasons(sql: Sql, p: string, d: string, sinceMs: number): Promise<Map<string, Reason>> {
  const out = new Map<string, Reason>();
  const next = await kvGet<{ recs?: Record<string, Lite> }>(sql, "catalysts-next");
  for (const [s, l] of Object.entries(next?.recs ?? {})) {
    const e = l?.e;
    if (!e) continue;
    if (e[0] === p && e[1] === "a") out.set(s.toUpperCase(), "earnings after close");
    else if (e[0] === d && e[1] === "b") out.set(s.toUpperCase(), "earnings before open");
  }
  const halts = await sql<{ subject: string }>`select subject from estimates where kind = 'halt' and made_at >= ${new Date(sinceMs).toISOString()}::timestamptz`;
  for (const h of halts) out.set(h.subject.toUpperCase(), "halted");
  return out;
}

// ------------------------------------------------------------------ IEX volume

type IexBar = { t?: unknown; v?: unknown; n?: unknown };

/** Sum of IEX volume and trades per symbol over hourly bars starting at or after `fromMs`. */
export function sumIex(json: unknown, fromMs: number): Map<string, Iex> {
  const out = new Map<string, Iex>();
  const bars = (json as { bars?: Record<string, IexBar[]> } | null)?.bars;
  if (!bars || typeof bars !== "object") return out;
  for (const [s, list] of Object.entries(bars)) {
    if (!Array.isArray(list)) continue;
    const acc = out.get(s) ?? { v: 0, n: 0 };
    for (const b of list) {
      const t = typeof b.t === "string" ? Date.parse(b.t) : NaN;
      if (!(t >= fromMs)) continue;
      if (typeof b.v === "number" && b.v >= 0) acc.v += b.v;
      if (typeof b.n === "number" && b.n >= 0) acc.n += b.n;
    }
    out.set(s, acc);
  }
  return out;
}

async function readIex(symbols: readonly string[], fromMs: number, keys: AlpacaKeys, fetchImpl: typeof fetch, until: number): Promise<{ by: Map<string, Iex>; note: string | null }> {
  const by = new Map<string, Iex>();
  for (let i = 0; i < symbols.length && Date.now() < until; i += 100) {
    const batch = symbols.slice(i, i + 100);
    let token: string | null = null;
    let pages = 0;
    do {
      const q = new URLSearchParams({ symbols: batch.join(","), timeframe: "1Hour", start: new Date(fromMs).toISOString(), feed: "iex", limit: "10000" });
      if (token) q.set("page_token", token);
      const res = await fetchImpl(`https://${ALPACA_HOST}/v2/stocks/bars?${q}`, { headers: { Accept: "application/json", "APCA-API-KEY-ID": keys.id, "APCA-API-SECRET-KEY": keys.secret }, signal: AbortSignal.timeout(10_000) });
      if (res.status === 401 || res.status === 403 || res.status === 429) {
        await res.body?.cancel().catch(() => undefined);
        return { by, note: new AlpacaRefused(res.status).message };
      }
      if (res.status !== 200) {
        await res.body?.cancel().catch(() => undefined);
        break;
      }
      const json = (await res.json()) as { next_page_token?: unknown };
      for (const [s, x] of sumIex(json, fromMs)) {
        const a = by.get(s) ?? { v: 0, n: 0 };
        by.set(s, { v: a.v + x.v, n: a.n + x.n });
      }
      token = typeof json.next_page_token === "string" && json.next_page_token ? json.next_page_token : null;
      pages++;
    } while (token && pages < 3);
  }
  return { by, note: null };
}

// ------------------------------------------------------------------ the view

export type AfterHoursView = {
  version: string;
  at: string;
  p: string;
  d: string;
  phase: string;
  slot: SlotId | null;
  asked: number;
  read: number;
  /** Stocks with an extended trade since p's close. */
  rows: AhRow[];
  /** Each row's list membership, for the tabs' filters. */
  lists: Record<string, string[]>;
  backdrop: Backdrop[];
  implied: { SPY: { close: number | null; futures: string; ref: number | null; last: number | null; price: number | null; move: number | null }; QQQ: { close: number | null; futures: string; ref: number | null; last: number | null; price: number | null; move: number | null } };
  iex: { connected: boolean; read: number; note: string | null };
  yahooNote: string | null;
  snapshots: string[];
};

type SnapDetail = { version: string; at: string; p: string; d: string; slot: SlotId; rows: Record<string, [number, number | null, number | null, number | null, 0 | 1]> };

export async function collectAfterHours(sql: Sql, opts: { now?: Date; fetchImpl?: typeof fetch; budgetMs?: number; gapMs?: number } = {}): Promise<string> {
  const now = opts.now ?? new Date();
  const nowMs = now.getTime();
  const fetchImpl = opts.fetchImpl ?? fetch;
  const until = Date.now() + Math.max(0, opts.budgetMs ?? 30_000);
  const gap = opts.gapMs ?? SPARK_GAP_MS;
  const c = clockAt(nowMs);
  const extended = c.phase === "after" || c.phase === "pre";
  let slotDue = false;
  if (c.slot) {
    const [have] = await sql<{ n: number }>`select count(*)::int as n from estimates where kind = ${SNAP_KIND} and subject = 'all' and slot = ${slotKey(c.d, c.slot)}`;
    slotDue = c.slot === "0925" || !have?.n;
  }
  if (!extended && !slotDue) return `after hours: nothing to read (${c.phase}${c.slot ? `, ${c.slot} snapshot stored` : ""})`;
  const stop = await yahooStopped(sql, nowMs);
  if (stop) return `after hours: ${stop}`;

  const { symbols, lists } = await scanSymbols(sql);
  const readings = new Map<string, ExtReading>();
  let asked = 0;
  let yahooNote: string | null = null;
  let backdrop: Backdrop[] = BACKDROP.map((b) => ({ id: b.id, label: b.label, ref: null, last: null, lastAt: null, move: null, basis: b.basis }));
  let spy: ExtReading | null = null;
  let qqq: ExtReading | null = null;
  const futures = new Map<string, Backdrop>();
  try {
    // The backdrop first: one request.
    const ids = [...BACKDROP.map((b) => b.id), "SPY", "QQQ"];
    const bj = await yahooJson(`https://${YAHOO}/v7/finance/spark?symbols=${ids.map(encodeURIComponent).join(",")}&range=2d&interval=5m&includePrePost=true`, fetchImpl);
    const br = sparkResults(bj);
    // pipeline4: the day-change lines' previous close from a one-session read (the board's base, after-hours.ts
    // backdropOf): the two-day bars' last close before the session was not the official close (issue #5). One request.
    const dayIds = BACKDROP.filter((b) => b.basis === "day change").map((b) => b.id);
    await sleep(gap);
    const dr = sparkResults(await yahooJson(`https://${YAHOO}/v7/finance/spark?symbols=${dayIds.map(encodeURIComponent).join(",")}&range=1d&interval=1d`, fetchImpl));
    backdrop = BACKDROP.map((b) => backdropOf(b.id, b.label, b.basis, br.get(b.id) ?? null, c.p, nowMs, dr.get(b.id) ?? null));
    for (const b of backdrop) futures.set(b.id, b);
    spy = readExtended("SPY", br.get("SPY") ?? null, c.p, c.d, nowMs);
    qqq = readExtended("QQQ", br.get("QQQ") ?? null, c.p, c.d, nowMs);
    for (let i = 0; i < symbols.length && Date.now() < until; i += 20) {
      await sleep(gap);
      const batch = symbols.slice(i, i + 20);
      const json = await yahooJson(`https://${YAHOO}/v7/finance/spark?symbols=${batch.map((s) => encodeURIComponent(s)).join(",")}&range=1d&interval=5m&includePrePost=true`, fetchImpl);
      asked += batch.length;
      const res = sparkResults(json);
      for (const s of batch) {
        const x = readExtended(s, res.get(s) ?? null, c.p, c.d, nowMs);
        if (x) readings.set(s, x);
      }
    }
  } catch (e) {
    if (e instanceof Refused) {
      await kvSet(sql, REFUSAL_KEY, { status: e.status, at: now.toISOString() });
      yahooNote = `${YAHOO} refused (${e.status}); not asked again for 24 hours`;
    } else yahooNote = `${YAHOO}: ${e instanceof Error ? e.message : "read failed"}`;
  }
  if (!asked && !readings.size) {
    if (yahooNote) return `after hours: nothing read; ${yahooNote}`;
  }

  const withTrade = [...readings.values()].filter((x) => x.post != null || x.pre != null).map((x) => x.symbol);
  const usual = await usualMoves(sql, [...readings.keys()]);
  const why = await reasons(sql, c.p, c.d, easternToUtc(c.p, Math.floor((closeMinuteOf(c.p) ?? 960) / 60), (closeMinuteOf(c.p) ?? 960) % 60));
  // IEX: the post-market (16:00-17:00 on IEX) or, from 04:00, the pre-market (from 08:00 on IEX).
  const leg: "post" | "pre" = c.day === c.d && c.minute >= 4 * 60 ? "pre" : "post";
  const fromMs = leg === "pre" ? easternToUtc(c.d, 4, 0) : easternToUtc(c.p, Math.floor((closeMinuteOf(c.p) ?? 960) / 60), (closeMinuteOf(c.p) ?? 960) % 60);
  const keys = alpacaKeys();
  let iex = new Map<string, Iex>();
  let iexNote: string | null = keys ? null : "Alpaca is not connected";
  if (keys && withTrade.length && Date.now() < until + 10_000) {
    try {
      const r = await readIex(withTrade, fromMs, keys, fetchImpl, until + 10_000);
      iex = r.by;
      iexNote = r.note;
    } catch (e) {
      iexNote = e instanceof Error ? e.message : "IEX read failed";
    }
  }
  const usualIex = (await kvGet<Record<string, { post?: number[]; pre?: number[] }>>(sql, IEX_USUAL_KEY)) ?? {};
  const rows: AhRow[] = [];
  for (const x of readings.values()) {
    const r = rowOf(x, usual.get(x.symbol) ?? null, iex.get(x.symbol) ?? null, usualOf(usualIex[x.symbol]?.[leg] ?? []), why.get(x.symbol) ?? null);
    if (r) rows.push(r);
  }
  rows.sort((a, b) => Math.abs(b.mult ?? 0) - Math.abs(a.mult ?? 0) || (a.s < b.s ? -1 : 1));

  const member: Record<string, string[]> = {};
  for (const [name, l] of Object.entries(lists)) for (const s of l) if (readings.has(s)) (member[s] ??= []).push(name);
  const imp = (fund: ExtReading | null, fut: string) => {
    const f = futures.get(fut);
    const io = impliedOpen(fund?.ref ?? null, f?.ref ?? null, f?.last ?? null);
    return { close: fund?.ref ?? null, futures: fut, ref: f?.ref ?? null, last: f?.last ?? null, price: io?.price ?? null, move: io?.move ?? null };
  };
  const prev = await kvGet<AfterHoursView>(sql, VIEW_KEY);
  // A pass cut short keeps the earlier readings of the same evening or morning for the stocks it did not reach.
  if (prev && prev.p === c.p && prev.d === c.d) {
    const got = new Set(rows.map((r) => r.s));
    for (const r of prev.rows) if (!got.has(r.s) && !readings.has(r.s)) rows.push(r);
  }
  const snapshots: string[] = prev && prev.d === c.d ? [...prev.snapshots] : [];

  // The fixed-time snapshot.
  let snapNote = "";
  if (c.slot && slotDue && readings.size) {
    const key = slotKey(c.d, c.slot);
    const entry: SnapDetail["rows"] = {};
    for (const x of readings.values()) entry[x.symbol] = [x.ref, x.post, x.pre, usual.get(x.symbol) ?? null, why.get(x.symbol)?.startsWith("earnings") ? 1 : 0];
    const due = new Date(easternToUtc(c.d, 17, 0)).toISOString();
    const [old] = await sql<{ detail: unknown }>`select detail from estimates where kind = ${SNAP_KIND} and subject = 'all' and slot = ${key}`;
    const before = c.slot === "0925" && c.minute < 9 * 60 + 30;
    const kept = old ? asJson<SnapDetail>(old.detail).rows : {};
    const merged = before ? { ...kept, ...entry } : { ...entry, ...kept };
    const detail: SnapDetail = { version: AH_VERSION, at: now.toISOString(), p: c.p, d: c.d, slot: c.slot, rows: merged };
    if (!old) await sql`insert into estimates (kind, subject, slot, due_at, detail) values (${SNAP_KIND}, 'all', ${key}, ${due}::timestamptz, ${JSON.stringify(detail)}::jsonb) on conflict (kind, subject, slot) do nothing`;
    else await sql`update estimates set detail = ${JSON.stringify({ ...detail, at: before ? detail.at : asJson<SnapDetail>(old.detail).at })}::jsonb where kind = ${SNAP_KIND} and subject = 'all' and slot = ${key} and graded_at is null`;
    if (!snapshots.includes(c.slot)) snapshots.push(c.slot);
    snapNote = `; ${c.slot} snapshot ${Object.keys(merged).length} stocks`;
    // The usual IEX volume: one value a stock a day, at the evening and the morning snapshot.
    if ((c.slot === "2000" || c.slot === "0925") && iex.size) {
      const k = c.slot === "2000" ? "post" : "pre";
      for (const [s, v] of iex) {
        const e = (usualIex[s] ??= {});
        e[k] = [...(e[k] ?? []), v.v].slice(-20);
      }
      await kvSet(sql, IEX_USUAL_KEY, usualIex);
    }
    await sql`delete from estimates where kind = ${SNAP_KIND} and made_at < now() - make_interval(days => ${RETENTION_DAYS})`;
  }

  const view: AfterHoursView = {
    version: AH_VERSION,
    at: now.toISOString(),
    p: c.p,
    d: c.d,
    phase: c.phase,
    slot: c.slot,
    asked,
    read: readings.size,
    rows,
    lists: member,
    backdrop,
    implied: { SPY: imp(spy, "ES=F"), QQQ: imp(qqq, "NQ=F") },
    iex: { connected: keys != null, read: iex.size, note: iexNote },
    yahooNote,
    snapshots,
  };
  await kvSet(sql, VIEW_KEY, view);
  const events = moverEvents(c.d, rows);
  await kvSet(sql, ALERTS_KEY, { at: now.toISOString(), day: c.d, events });
  return `after hours ${c.phase} for ${c.d}: ${readings.size} of ${asked} read, ${rows.length} with an extended trade, ${events.length} movers${snapNote}${iexNote ? `; IEX: ${iexNote}` : `; IEX ${iex.size}`}${yahooNote ? `; ${yahooNote}` : ""}`;
}

// ------------------------------------------------------------------ the forward record's grader

type Stage = { d: string; want: string[]; cursor: number; bars: Record<string, [number, number, number] | null> };

/** Yahoo's daily chart (range 5d) to session d's official open and close and the mean dollar volume before d. */
export function dailyOf(json: unknown, d: string): [number, number, number] | null {
  const r = (json as { chart?: { result?: Array<{ timestamp?: number[]; indicators?: { quote?: Array<{ open?: Array<number | null>; close?: Array<number | null>; volume?: Array<number | null> }> } }> } } | null)?.chart?.result?.[0];
  if (!r || !Array.isArray(r.timestamp)) return null;
  const q = r.indicators?.quote?.[0] ?? {};
  let od: number | null = null;
  let cd: number | null = null;
  let dv = 0;
  let k = 0;
  for (let i = 0; i < r.timestamp.length; i++) {
    const day = newYorkNow(r.timestamp[i] * 1000).day;
    const o = q.open?.[i];
    const cl = q.close?.[i];
    const v = q.volume?.[i];
    if (day === d) {
      od = typeof o === "number" ? o : null;
      cd = typeof cl === "number" ? cl : null;
    } else if (day < d && typeof cl === "number" && typeof v === "number") { dv += cl * v; k++; }
  }
  return od != null && cd != null && od > 0 && cd > 0 ? [od, cd, k ? dv / k : NaN] : null;
}

/** The graded set for session d: members (|m| at least 1 on either reading), capped by a seeded sample, plus others. */
export function gradeSet(d: string, eve: SnapDetail["rows"] | null, morn: SnapDetail["rows"] | null): string[] {
  const all = new Set([...Object.keys(eve ?? {}), ...Object.keys(morn ?? {})]);
  const big = (row: SnapDetail["rows"][string] | undefined, which: 1 | 2) => {
    if (!row) return false;
    const [ref, post, pre, u] = row;
    const px = which === 1 ? post : pre;
    return px != null && u != null && u > 0 && ref > 0 && Math.abs(Math.log(px / ref) / u) >= 1;
  };
  const members = [...all].filter((s) => big(eve?.[s], 1) || big(morn?.[s], 2)).sort();
  const others = [...all].filter((s) => !members.includes(s)).sort();
  const dayNo = Math.round(Date.parse(`${d}T00:00:00Z`) / DAY_MS);
  const rnd = mulberry32(SEED + dayNo);
  const pick = (xs: string[], n: number) => {
    const a = [...xs];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a.slice(0, n).sort();
  };
  return [...(members.length > MAX_MEMBERS ? pick(members, MAX_MEMBERS) : members), ...pick(others, SAMPLE_OTHERS)];
}

export type ForwardTally = {
  registerId: string;
  at: string;
  status: "filling in" | "judged";
  sessions: number;
  stockDays: number;
  firstSession: string | null;
  lastSession: string | null;
  arms: Array<{ id: string; label: string; members: number; months: number; e: number | null; t: number | null; verdict: ArmVerdict }>;
  notes: string[];
};

export const UNGRADED_SLOT_WHY = "kept for the page only: the register (2026-12-07-after-hours-forward) grades the 20:00 and 09:25 snapshots";

export async function gradeAfterHours(sql: Sql, opts: { now?: Date; fetchImpl?: typeof fetch; budgetMs?: number; gapMs?: number } = {}): Promise<string> {
  const now = opts.now ?? new Date();
  const fetchImpl = opts.fetchImpl ?? fetch;
  const until = Date.now() + Math.max(0, opts.budgetMs ?? 15_000);
  const gap = opts.gapMs ?? CHART_GAP_MS;
  // dataaudit10 D3: the 18:00, 04:00 and 08:00 snapshots are kept for the page and never graded (the register grades
  // the 20:00 and 09:25 ones), yet they carried a due time, so the Track record listed them as overdue "for no stored
  // reason". Once due they are closed with that reason (hit stays null; the tally reads only the graded slots).
  await sql`update estimates set graded_at = now(), outcome = ${JSON.stringify({ notGraded: UNGRADED_SLOT_WHY })}::jsonb where kind = ${SNAP_KIND} and subject = 'all' and graded_at is null and due_at < ${now.toISOString()}::timestamptz and not (slot like '%T2000' or slot like '%T0925')`;
  const open = await sql<{ slot: string; detail: unknown }>`select slot, detail from estimates where kind = ${SNAP_KIND} and subject = 'all' and graded_at is null and (slot like '%T2000' or slot like '%T0925') order by slot`;
  const days = [...new Set(open.map((r) => r.slot.slice(0, 10)))].filter((d) => hasClosed(d, now.getTime(), 30)).sort();
  if (!days.length) return "grade after hours: nothing due";
  const d = days[0];
  const eve = open.find((r) => r.slot === `${d}T2000`);
  const morn = open.find((r) => r.slot === `${d}T0925`);
  const eveRows = eve ? asJson<SnapDetail>(eve.detail).rows : null;
  const mornRows = morn ? asJson<SnapDetail>(morn.detail).rows : null;
  let stage = await kvGet<Stage>(sql, GRADE_STAGE_KEY);
  if (!stage || stage.d !== d) stage = { d, want: gradeSet(d, eveRows, mornRows), cursor: 0, bars: {} };
  const stop = await yahooStopped(sql, now.getTime());
  let note = "";
  if (stop) note = `; ${stop}`;
  else {
    try {
      while (stage.cursor < stage.want.length && Date.now() < until) {
        const s = stage.want[stage.cursor];
        if (stage.cursor) await sleep(gap);
        const json = await yahooJson(`https://${YAHOO}/v8/finance/chart/${encodeURIComponent(s)}?range=5d&interval=1d`, fetchImpl);
        stage.bars[s] = dailyOf(json, d);
        stage.cursor++;
      }
    } catch (e) {
      if (e instanceof Refused) {
        await kvSet(sql, REFUSAL_KEY, { status: e.status, at: now.toISOString() });
        note = `; ${YAHOO} refused (${e.status})`;
      } else note = `; ${e instanceof Error ? e.message : "read failed"}`;
    }
  }
  await kvSet(sql, GRADE_STAGE_KEY, stage);
  if (stage.cursor < stage.want.length) return `grade after hours ${d}: ${stage.cursor} of ${stage.want.length} read${note}`;

  // Every stock read: the session's stock-days, written on both rows.
  const out: StockDay[] = [];
  let leftOut = 0;
  for (const s of stage.want) {
    const b = stage.bars[s];
    const e = eveRows?.[s];
    const m = mornRows?.[s];
    const ref = e?.[0] ?? m?.[0];
    const u = e?.[3] ?? m?.[3];
    if (!b || ref == null || !(ref >= 1) || u == null || !(u > 0)) {
      leftOut++;
      continue;
    }
    const [od, cd, dv] = b;
    if (Math.abs(od / ref - 1) >= 0.5) {
      leftOut++;
      continue;
    }
    const tier = Number.isFinite(dv) ? tierOf(dv) : null;
    out.push({ s, d, ah: e?.[1] != null ? Math.log(e[1] / ref) : null, ext: m?.[2] != null ? Math.log(m[2] / ref) : null, u, gap: Math.log(od / ref), session: Math.log(cd / od), cost: roundTrip(tier ?? 3, u, Number.isFinite(dv) ? dv : 1e6), earnings: (e?.[4] ?? m?.[4] ?? 0) === 1 });
  }
  const outcome = { version: AH_VERSION, gradedAt: now.toISOString(), want: stage.want.length, leftOut, rows: out };
  await sql`update estimates set graded_at = now(), outcome = ${JSON.stringify(outcome)}::jsonb where kind = ${SNAP_KIND} and subject = 'all' and slot = any(${[`${d}T2000`, `${d}T0925`]}::text[]) and graded_at is null`;
  await sql`delete from kv where key = ${GRADE_STAGE_KEY}`;
  const tally = await tallyForward(sql, now);
  return `grade after hours ${d}: ${out.length} stock-days, ${leftOut} left out; record ${tally.sessions} sessions (${tally.status})${note}`;
}

/** The forward record's arms over every graded session (one stock-day list per session, from the evening row when both exist). */
export async function tallyForward(sql: Sql, now: Date = new Date()): Promise<ForwardTally> {
  const graded = await sql<{ slot: string; outcome: unknown }>`select slot, outcome from estimates where kind = ${SNAP_KIND} and subject = 'all' and graded_at is not null and slot like '%T0925' order by slot`;
  const eveOnly = await sql<{ slot: string; outcome: unknown }>`select slot, outcome from estimates where kind = ${SNAP_KIND} and subject = 'all' and graded_at is not null and slot like '%T2000' order by slot`;
  const byDay = new Map<string, StockDay[]>();
  for (const r of [...graded, ...eveOnly]) {
    const d = r.slot.slice(0, 10);
    if (byDay.has(d)) continue;
    const o = asJson<{ rows?: StockDay[] }>(r.outcome);
    byDay.set(d, o?.rows ?? []);
  }
  const rows = [...byDay.values()].flat();
  // algo12: a session whose grading held no stock is no graded session.
  const sessions = [...byDay.values()].filter((d) => d.length).length;
  const judged = sessions >= JUDGE_SESSIONS || now.toISOString().slice(0, 10) >= JUDGE_BY;
  const v = verdicts(armStats(rows), judged ? placebo(rows) : armStats(rows).map(() => 0));
  const ds = [...byDay.keys()].sort();
  const tally: ForwardTally = {
    registerId: FORWARD_ID,
    at: now.toISOString(),
    status: judged ? "judged" : "filling in",
    sessions,
    stockDays: rows.length,
    firstSession: ds[0] ?? null,
    lastSession: ds[ds.length - 1] ?? null,
    arms: v.map((a) => ({ id: a.id, label: a.label, members: a.members, months: a.months, e: a.e, t: a.t, verdict: judged ? a.verdict : "too few to tell" })),
    notes: judged ? [] : [`Judged at ${JUDGE_SESSIONS} graded sessions or on ${JUDGE_BY}; until then the record is filling in and no arm is read.`],
  };
  // algo12: judged once; the first judged record stands.
  const stands = await keepVerdict(sql, FORWARD_ID, tally, (x) => x.status === "judged");
  await kvSet(sql, TALLY_KEY, stands);
  return stands;
}

// ------------------------------------------------------------------ loaders (one row each)

export async function loadAfterHours(sql: Sql): Promise<{ view: AfterHoursView | null; tally: ForwardTally | null }> {
  const rows = await sql<{ key: string; value: unknown }>`select key, value from kv where key = any(${[VIEW_KEY, TALLY_KEY]}::text[])`;
  const get = <T,>(k: string): T | null => {
    const r = rows.find((x) => x.key === k);
    return r ? asJson<T>(r.value) : null;
  };
  return { view: get<AfterHoursView>(VIEW_KEY), tally: get<ForwardTally>(TALLY_KEY) };
}

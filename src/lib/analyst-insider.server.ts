// Analysts' forecast changes and insiders' trades: the collector step, the loader and notesFor (pure parts in
// src/lib/analyst-insider.ts).
//
// WHICH STOCKS. The stocks the site lists now: the options page's fixed board names (CBOE_BOARD, funds left out),
// the top 8 of today's unusual-options stocks (kv "options-board"), the 6 newest flagged cheap stocks (estimates
// kinds cheap-a / cheap-b) - the same three sources as the options page's watch list - plus the model portfolio's
// holdings (kv "model-portfolio"), at most MAX_WATCH names. About 25 to 45 names on a normal day.
//
// HOW MUCH A RUN. At most STOCKS_PER_RUN (6) stocks a run, two requests each, one request at a time with GAP_MS
// (1 second) between them, and nothing new started once RUN_BUDGET_MS (20 seconds) is near. Six stocks is twelve
// requests and about 12 to 18 seconds, inside the budget. The collector runs at most every 14 minutes, and only
// that often while someone has a page open (the page nudges /api/tick); otherwise it runs on the two daily Vercel
// crons and when the half-hourly health check finds the site unhealthy. A busy day reads a 45-name watch set in
// about 8 runs; a quiet day may read only some of it, so not every stock has a copy every day. The oldest-read
// stocks go first, so a run that stops early is picked up by the next one.
//
// STORAGE. One estimates row per stock per New York day: kind "analyst-insider", subject = symbol, slot = the day,
// due_at = made_at = the time this site first read it, quoted = the fiscal-year forecast now (or null), detail =
// the Snapshot, graded_at set on insert so no grader takes it. Inserts do nothing on a conflict, so the first
// read of the day stands and is never overwritten. Each insider trade is stored once, in the snapshot of the day it
// was first seen. Rows older than KEEP_DAYS (400) are deleted. About 1 to 2 KB a row: 45 stocks x 400 days is
// about 18,000 rows and 25 MB at most.
// kv "analyst-insider-tries": symbol -> { at, none? }, so a failed read waits RETRY_MS (6 hours) and a stock Nasdaq
// has no record of at all waits NONE_RETRY_MS (7 days).
//
// ONE READER FOR THE HOST. api.nasdaq.com is also read by cheap-growth.server.ts (company figures, collector) and
// outside/earnings-calendar.ts (earnings dates, on demand). This file sends the same User-Agent the connections
// list names for this host, waits a second between requests, and runs as its own collector step after "cheap
// growth", so the two collector readers never ask at once. A 403, a 429 or a web page is a refusal: the run
// stops at once, the refusal is written to kv "analyst-insider-refusal" AND to the api.nasdaq.com entry of kv
// "cheap-growth-refusal", so the other collector reader stops too, and neither asks again until a person clears
// both entries. A refusal already recorded by cheap-growth stops this file as well. No retry, no other client,
// header set or host.
//
// This module imports only relative files and types at load time, so its test can run it with an in-memory
// database and a fake fetch; the loader imports "@/lib/db" lazily.
import type { Sql } from "@/lib/db";
import { gatedHost } from "./ingest/refused-hosts.ts";
import { GATE_HEADER } from "./net-meter.ts";
import {
  addDays,
  buildSnapshot,
  KEEP_DAYS,
  monthEarlierOf,
  noteFor,
  nyDay,
  OWN_MONTH_MAX_DAYS,
  parseInsider,
  parseMomentum,
  readingFor,
  SNAPSHOT_KIND,
  tupleKey,
  type Reading,
  type Snapshot,
} from "./analyst-insider.ts";

export const NASDAQ_HOST = "api.nasdaq.com";
/** The User-Agent the connections list (src/lib/connections.ts) and outside/earnings-calendar.ts send to this host. */
const HEADERS = { "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)", Accept: "application/json" };
export const STOCKS_PER_RUN = 6;
export const GAP_MS = 1000;
export const RUN_BUDGET_MS = 20_000;
const REQUEST_MS = 8000;
const RETRY_MS = 6 * 3600_000;
const NONE_RETRY_MS = 7 * 86400_000;
const MAX_WATCH = 110;
export const REFUSAL_KEY = "analyst-insider-refusal";
/** cheap-growth.server.ts's refusal record: { host: { status, at } }. */
export const SHARED_REFUSAL_KEY = "cheap-growth-refusal";
export const TRIES_KEY = "analyst-insider-tries";
/** Funds have no analyst forecasts or insiders; never asked. */
const FUNDS = new Set(["SPY", "QQQ", "IWM", "DIA", "VOO", "VTI", "TLT", "GLD", "SLV", "XLF", "XLE", "XLK", "SMH", "ARKK", "HYG", "EEM", "EFA"]);

type Fetcher = typeof fetch;
type Tries = Record<string, { at: string; none?: boolean }>;
type RefusalRecord = { host: string; status: number; at: string };

export class NasdaqRefused extends Error {
  readonly status: number;
  /** The answer was made by this site's own refused-host gate: no request left the server, so it is not a new refusal. */
  readonly gated: boolean;
  constructor(status: number, gated = false) {
    super(gated ? `${NASDAQ_HOST} is on this site's refused list, nothing was asked` : `${NASDAQ_HOST} refused (${status})`);
    this.status = status;
    this.gated = gated;
  }
}

/**
 * The refusal a page should state: the EARLIEST of the records, and never later than the day the refused-host list
 * gives. Each run that met the site's own gate wrote today's date over the record, so the Stocks page said Nasdaq
 * turned the site away "on Dec 12" when it was Dec 8 (dataaudit W9).
 */
export function refusalInForce(records: Array<RefusalRecord | null | undefined>, since: string | null | undefined): RefusalRecord | null {
  const real = records.filter((r): r is RefusalRecord => !!r && typeof r.at === "string" && r.at.length >= 10).sort((a, b) => a.at.localeCompare(b.at));
  const first = real[0] ?? null;
  if (!first) return null;
  return since && /^\d{4}-\d{2}-\d{2}$/.test(since) && since < first.at.slice(0, 10) ? { ...first, at: `${since}T00:00:00.000Z` } : first;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

async function readKv<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return row ? asJson<T>(row.value) : null;
}

async function writeKv(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

/** The refusal in force for api.nasdaq.com, from this file's record or cheap-growth's. */
export async function nasdaqRefusal(sql: Sql): Promise<RefusalRecord | null> {
  const own = await readKv<RefusalRecord>(sql, REFUSAL_KEY);
  const shared = (await readKv<Record<string, { status: number; at: string }>>(sql, SHARED_REFUSAL_KEY)) ?? {};
  const s = shared[NASDAQ_HOST];
  return refusalInForce([own && own.host === NASDAQ_HOST ? own : null, s ? { host: NASDAQ_HOST, status: s.status, at: s.at } : null], gatedHost(NASDAQ_HOST)?.since);
}

async function noteRefusal(sql: Sql, status: number, now: Date): Promise<void> {
  const at = now.toISOString();
  await writeKv(sql, REFUSAL_KEY, { host: NASDAQ_HOST, status, at });
  const shared = (await readKv<Record<string, { status: number; at: string }>>(sql, SHARED_REFUSAL_KEY)) ?? {};
  if (!shared[NASDAQ_HOST]) await writeKv(sql, SHARED_REFUSAL_KEY, { ...shared, [NASDAQ_HOST]: { status, at } });
}

/** One GET. A 403, a 429 or a web page throws NasdaqRefused; any other failure returns null. */
async function getJson(url: string, fetchImpl: Fetcher, ms: number): Promise<unknown | null> {
  let res: Response;
  try {
    res = await fetchImpl(url, { headers: HEADERS, signal: AbortSignal.timeout(ms) });
  } catch {
    return null;
  }
  const type = res.headers.get("content-type") ?? "";
  if (res.status === 403 || res.status === 429 || /text\/html/i.test(type)) {
    await res.body?.cancel().catch(() => undefined);
    throw new NasdaqRefused(res.status, res.headers.get(GATE_HEADER) != null);
  }
  if (res.status !== 200) {
    await res.body?.cancel().catch(() => undefined);
    return null;
  }
  let text: string;
  try {
    text = await res.text();
  } catch {
    return null;
  }
  // A challenge page served without an HTML content type.
  if (/^\s*<(!doctype|html)/i.test(text)) throw new NasdaqRefused(res.status);
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

/** The cheap list writes a share class with a dash (BRK-B); Nasdaq's pages use a dot. */
const nasdaqSymbol = (s: string) => s.replace(/-/g, ".");
const SYMBOL = /^[A-Z]{1,5}([.-][A-Z])?$/;

// ------------------------------------------------------------------ the watch set

/** The stocks the site lists now (see the header), funds left out, at most MAX_WATCH. */
export async function watchSet(sql: Sql): Promise<string[]> {
  let board: string[] = [];
  try {
    board = (await import("@/lib/options-activity.server")).CBOE_BOARD;
  } catch {
    board = [];
  }
  const unusual = ((await readKv<{ unusual?: Array<{ symbol: string; stock?: boolean }> }>(sql, "options-board").catch(() => null))?.unusual ?? [])
    .filter((r) => r.stock)
    .slice(0, 8)
    .map((r) => r.symbol);
  let cheap: string[] = [];
  try {
    const rows = await sql<{ subject: string }>`select subject from estimates where kind in ('cheap-a', 'cheap-b') and slot = (select max(slot) from estimates where kind in ('cheap-a', 'cheap-b')) order by subject limit 6`;
    cheap = rows.map((r) => r.subject);
  } catch {
    cheap = [];
  }
  const held = ((await readKv<{ holdings?: Array<{ symbol?: string }> }>(sql, "model-portfolio").catch(() => null))?.holdings ?? []).map((h) => String(h.symbol ?? ""));
  // The Picks page's lists: the live ones once a month-end has been written, the lists the history ended on until then.
  let picks: string[] = [];
  try {
    const state = await readKv<{ buy?: Array<{ symbol?: string }>; avoid?: Array<{ symbol?: string }> }>(sql, "picks-state");
    picks = [...(state?.buy ?? []), ...(state?.avoid ?? [])].map((p) => String(p.symbol ?? ""));
    if (!picks.length) {
      const last = (await import("@/lib/picks-engine-results")).picksEngineResults.lastLists;
      picks = [...last.buy, ...last.avoid].map((p) => p.symbol);
    }
  } catch {
    picks = [];
  }
  return [...new Set([...board, ...unusual, ...cheap, ...held, ...picks].map((s) => s.trim().toUpperCase()))].filter((s) => SYMBOL.test(s) && !FUNDS.has(s)).slice(0, MAX_WATCH);
}

/** The stocks due a read: no snapshot today and not tried too recently, longest-waiting first. */
export function dueSymbols(symbols: string[], haveToday: Set<string>, lastSnapshot: Map<string, string>, tries: Tries, nowMs: number): string[] {
  return symbols
    .filter((s) => !haveToday.has(s))
    .filter((s) => {
      const t = tries[s];
      if (!t) return true;
      const age = nowMs - Date.parse(t.at);
      return !(age >= 0 && age < (t.none ? NONE_RETRY_MS : RETRY_MS));
    })
    .sort((a, b) => (lastSnapshot.get(a) ?? "").localeCompare(lastSnapshot.get(b) ?? "") || a.localeCompare(b));
}

// ------------------------------------------------------------------ the collector

/**
 * One collector pass: reads up to STOCKS_PER_RUN due stocks inside RUN_BUDGET_MS and stores one snapshot per stock
 * per day. Returns a one-line note. `opts.symbols` replaces the watch set (tests); `opts.gapMs` the pause.
 */
export async function collectAnalystInsider(sql: Sql, now: Date = new Date(), fetchImpl: Fetcher = fetch, opts: { symbols?: string[]; gapMs?: number } = {}): Promise<string> {
  const started = Date.now();
  const refusal = await nasdaqRefusal(sql);
  if (refusal) return `analyst-insider: ${NASDAQ_HOST} refused (${refusal.status}) on ${refusal.at.slice(0, 10)}, not asked again until a person clears it`;
  const day = nyDay(now.getTime());
  const symbols = (opts.symbols ?? (await watchSet(sql))).map((s) => s.toUpperCase()).filter((s) => SYMBOL.test(s) && !FUNDS.has(s));
  if (!symbols.length) return "analyst-insider: no stocks to watch";

  // Retention first, so it happens even on runs with nothing due.
  await sql`delete from estimates where kind = ${SNAPSHOT_KIND} and slot < ${addDays(day, -KEEP_DAYS)}`;

  const last = await sql<{ subject: string; slot: string }>`select subject, max(slot) as slot from estimates where kind = ${SNAPSHOT_KIND} and subject = any(${symbols}::text[]) group by subject`;
  const lastSnapshot = new Map(last.map((r) => [r.subject, r.slot]));
  const haveToday = new Set(last.filter((r) => r.slot === day).map((r) => r.subject));
  const tries = (await readKv<Tries>(sql, TRIES_KEY)) ?? {};
  const due = dueSymbols(symbols, haveToday, lastSnapshot, tries, now.getTime()).slice(0, STOCKS_PER_RUN);
  if (!due.length) return `analyst-insider: nothing due, ${haveToday.size} of ${symbols.length} stocks read for ${day}`;

  const gap = opts.gapMs ?? GAP_MS;
  const deadline = started + RUN_BUDGET_MS;
  let stored = 0;
  let none = 0;
  let failed = 0;
  let asked = 0;
  let stopped = "";
  let first = true;
  // Ask one request at a time, with a pause before every request after the first.
  const ask = async (url: string): Promise<unknown | null | "late"> => {
    if (!first) await sleep(gap);
    first = false;
    const left = deadline - Date.now();
    if (left < 2000) return "late";
    asked++;
    return getJson(url, fetchImpl, Math.min(REQUEST_MS, left - 500));
  };

  for (const symbol of due) {
    if (deadline - Date.now() < 2 * (REQUEST_MS / 2 + gap)) break;
    const base = `https://${NASDAQ_HOST}/api`;
    const sym = encodeURIComponent(nasdaqSymbol(symbol));
    const seenAt = new Date().toISOString();
    let momentumJson: unknown;
    let insiderJson: unknown;
    try {
      momentumJson = await ask(`${base}/analyst/${sym}/estimate-momentum`);
      if (momentumJson === "late") break;
      insiderJson = momentumJson == null ? null : await ask(`${base}/company/${sym}/insider-trades`);
      if (insiderJson === "late") break;
    } catch (error) {
      if (error instanceof NasdaqRefused) {
        // The site's own gate answered: nothing was asked, so no new refusal (and no new date) is written.
        if (!error.gated) await noteRefusal(sql, error.status, now);
        stopped = `, stopped: ${error.message}; not asked again until a person clears it`;
        break;
      }
      throw error;
    }
    const momentum = momentumJson == null ? ({ status: "unreadable" } as const) : parseMomentum(momentumJson);
    const insider = insiderJson == null ? ({ status: "unreadable" } as const) : parseInsider(insiderJson);
    const prior = await sql<{ t: unknown }>`select detail->'newTrades' as t from estimates where kind = ${SNAPSHOT_KIND} and subject = ${symbol}`;
    const seenBefore = new Set<string>();
    for (const r of prior) for (const t of asJson<Snapshot["newTrades"] | null>(r.t) ?? []) seenBefore.add(tupleKey(t));
    const snap = buildSnapshot({ symbol, day, firstSeen: seenAt, momentum, insider, seenBefore });
    if (!snap) {
      failed++;
      tries[symbol] = { at: now.toISOString() };
      continue;
    }
    if (snap.momentumStatus === "none" && snap.insiderStatus === "none") {
      none++;
      tries[symbol] = { at: now.toISOString(), none: true };
      continue;
    }
    const quoted = snap.momentum?.year.now ?? null;
    // A row already written for this day (another run got there first) stands; this read is dropped.
    const wrote = await sql<{ id: number }>`insert into estimates (kind, subject, slot, made_at, due_at, quoted, detail, graded_at) values (${SNAPSHOT_KIND}, ${symbol}, ${day}, ${seenAt}::timestamptz, ${seenAt}::timestamptz, ${quoted}::float8, ${JSON.stringify(snap)}::jsonb, now()) on conflict (kind, subject, slot) do nothing returning id`;
    delete tries[symbol];
    if (wrote.length) stored++;
  }
  // Tries older than the longest wait are dropped.
  const kept = Object.fromEntries(Object.entries(tries).filter(([, t]) => now.getTime() - Date.parse(t.at) < NONE_RETRY_MS));
  await writeKv(sql, TRIES_KEY, kept);
  const left = Math.max(0, symbols.length - haveToday.size - stored - none);
  return `analyst-insider: ${asked} requests, ${stored} stored for ${day}${none ? `, ${none} with no Nasdaq record` : ""}${failed ? `, ${failed} unreadable (tried again in 6 hours)` : ""}, ${left} still to read${stopped}`;
}

// ------------------------------------------------------------------ the loader

/** The newest stored copy's own figures, carried to the page as stored. Display only. */
export type StoredDetail = {
  /** Both forecast periods (quarter and year) with the week-ago and month-ago figures. */
  forecasts: Snapshot["momentum"];
  insider: Snapshot["insider"];
  /** How many trades Nasdaq's page listed in the newest copy. */
  tradesListed: number;
  /** Listed trades from every stored copy of this stock, newest trade first, at most TRADES_SHOWN of them. */
  trades: Snapshot["newTrades"];
  /** How many listed trades are stored for this stock in all. */
  tradesStored: number;
};
export const TRADES_SHOWN = 30;

export type AnalystInsiderRow = Reading & { name: string | null; note: string; stored: StoredDetail | null };

export type AnalystInsiderBoard = {
  /** Stocks with a snapshot in the last 7 days, newest read first within each name order. */
  rows: AnalystInsiderRow[];
  watched: number;
  /** How many of the watched stocks have a row (rows may also hold stocks no longer watched). */
  watchedWithCopy: number;
  newestDay: string | null;
  refusal: RefusalRecord | null;
};

/** Each symbol's newest snapshot and the one about a month before it, or nothing for a symbol never read. */
async function readings(sql: Sql, only: string[] | null, today: string, snaps?: Map<string, Snapshot>): Promise<Map<string, Reading>> {
  const since = addDays(today, -7);
  const latest = only
    ? await sql<{ subject: string; detail: unknown }>`select distinct on (subject) subject, detail from estimates where kind = ${SNAPSHOT_KIND} and slot >= ${since} and subject = any(${only}::text[]) order by subject, slot desc`
    : await sql<{ subject: string; detail: unknown }>`select distinct on (subject) subject, detail from estimates where kind = ${SNAPSHOT_KIND} and slot >= ${since} order by subject, slot desc`;
  if (!latest.length) return new Map();
  const subjects = latest.map((r) => r.subject);
  const older = await sql<{ subject: string; detail: unknown }>`select subject, detail from estimates where kind = ${SNAPSHOT_KIND} and subject = any(${subjects}::text[]) and slot >= ${addDays(today, -(OWN_MONTH_MAX_DAYS + 7))} and slot <= ${addDays(today, -20)}`;
  const bySymbol = new Map<string, Snapshot[]>();
  for (const r of older) {
    const s = asJson<Snapshot>(r.detail);
    // Only a copy with forecasts can be compared, so one without does not hide an older one that has them.
    if (!s?.momentum) continue;
    bySymbol.set(r.subject, [...(bySymbol.get(r.subject) ?? []), s]);
  }
  const out = new Map<string, Reading>();
  for (const r of latest) {
    const snap = asJson<Snapshot>(r.detail);
    snaps?.set(r.subject, snap);
    out.set(r.subject, readingFor(snap, monthEarlierOf(bySymbol.get(r.subject) ?? [], snap.day)));
  }
  return out;
}

let namesMemo: Promise<Map<string, string>> | null = null;
function stockNames(): Promise<Map<string, string>> {
  namesMemo ??= import("./cheap-universe-data.ts")
    .then(({ cheapUniverse }) => new Map(cheapUniverse.markets.map((m) => [m.s.toUpperCase(), m.n] as [string, string])))
    .catch(() => new Map<string, string>());
  return namesMemo;
}

export async function loadAnalystInsiderFrom(sql: Sql, now: Date = new Date()): Promise<AnalystInsiderBoard> {
  const today = nyDay(now.getTime());
  const snaps = new Map<string, Snapshot>();
  const [read, watched, refusal, names] = await Promise.all([readings(sql, null, today, snaps), watchSet(sql).catch(() => [] as string[]), nasdaqRefusal(sql), stockNames()]);
  // Every listed trade this site has stored for the stocks shown: each copy holds only the trades no earlier copy listed.
  const trades = new Map<string, Snapshot["newTrades"]>();
  if (snaps.size) {
    const stored = await sql<{ subject: string; t: unknown }>`select subject, detail->'newTrades' as t from estimates where kind = ${SNAPSHOT_KIND} and subject = any(${[...snaps.keys()]}::text[])`;
    for (const r of stored) {
      const list = asJson<Snapshot["newTrades"] | null>(r.t) ?? [];
      if (list.length) trades.set(r.subject, [...(trades.get(r.subject) ?? []), ...list]);
    }
  }
  const storedFor = (symbol: string): StoredDetail | null => {
    const snap = snaps.get(symbol);
    if (!snap) return null;
    const all = [...(trades.get(symbol) ?? [])].sort((a, b) => (a[2] < b[2] ? 1 : a[2] > b[2] ? -1 : 0));
    return { forecasts: snap.momentum ?? null, insider: snap.insider ?? null, tradesListed: snap.tradesListed ?? 0, trades: all.slice(0, TRADES_SHOWN), tradesStored: all.length };
  };
  const rows = [...read.values()]
    .map((r) => ({ ...r, name: names.get(r.symbol) ?? null, note: noteFor(r), stored: storedFor(r.symbol) }))
    .sort((a, b) => a.symbol.localeCompare(b.symbol));
  const newestDay = rows.reduce<string | null>((m, r) => (m == null || r.day > m ? r.day : m), null);
  const watchedSet = new Set(watched);
  return { rows, watched: watched.length, watchedWithCopy: rows.filter((r) => watchedSet.has(r.symbol)).length, newestDay, refusal };
}

export async function loadAnalystInsider(): Promise<AnalystInsiderBoard> {
  const { getSql } = await import("@/lib/db");
  return loadAnalystInsiderFrom(await getSql());
}

/**
 * For other pages (a pick card): a plain-words note per symbol from its newest snapshot of the last 7 days, or null
 * when this site has none. Never reads Nasdaq; reads only what the collector stored.
 */
export async function notesFor(symbols: string[], sqlIn?: Sql, now: Date = new Date()): Promise<Record<string, string | null>> {
  const clean = [...new Set(symbols.map((s) => String(s ?? "").trim().toUpperCase()).filter((s) => SYMBOL.test(s)))].slice(0, 200);
  const out: Record<string, string | null> = Object.fromEntries(clean.map((s) => [s, null]));
  if (!clean.length) return out;
  const sql = sqlIn ?? (await (await import("@/lib/db")).getSql());
  const read = await readings(sql, clean, nyDay(now.getTime()));
  for (const [s, r] of read) out[s] = noteFor(r);
  return out;
}

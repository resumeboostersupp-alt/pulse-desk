// The day's listing, server side (movers round, 2026-12-08): dayListing() is the ONE function the Explosive board
// calls for a session's listing, in place of the api.nasdaq.com screener read that host no longer answers. The
// arithmetic and the field-by-field sources are in day-listing.ts.
//
// WHO IS READ.
//  - Nothing new for the listing itself. The nightly scan and the wider scan already ask Yahoo's spark feed for every
//    listed common stock and ADR after each close (query1.finance.yahoo.com/v7/finance/spark, 20 symbols a request);
//    noteDayQuotes() keeps each answer's close, previous close and session volume in kv "day-quotes" (one row, the
//    newest session only). Budget: 0 extra requests.
//  - query1.finance.yahoo.com, the gap read: symbols on the site's two stock lists that neither scan reads (funds,
//    preferreds and notes on the $100M list; about 110 on 2026-12-08), 20 a request, one request at a time, at most
//    GAP_MAX symbols (15 requests) a session, only while no Yahoo refusal is on record.
//  - data.alpaca.markets, the cross-check (owner's keys through outside/alpaca.ts alpacaKeys; nothing is read without
//    them): IEX snapshots for the listing's rows, IEX_BATCH symbols a request, IEX_PARALLEL at a time, at most
//    IEX_MAX_REQUESTS a session, once per session, against the plan's 200 a minute. A 401, 403 or 429 pauses it (kv
//    "day-listing-alpaca-pause", and the shared "options-alpaca-pause" other Alpaca readers honour): an hour after a
//    429, six hours after a 401 or 403. The check never holds the listing back and no rule reads it.
// api.nasdaq.com is never asked here, by any route.
import type { Sql } from "./db.ts";
import type { ListingRow, UniverseMarket } from "./explosive-board.ts";
import {
  DAY_QUOTES_KEY,
  GAP_BATCH,
  GAP_MAX,
  IEX_BATCH,
  IEX_MAX_REQUESTS,
  IEX_PARALLEL,
  alpacaSymbol,
  buildDayListing,
  iexCheck,
  listingSymbol,
  parseDailySnapshots,
  readiness,
  sparkDayQuotes,
  storedQuotes,
  type DayQuote,
  type DayQuotes,
  type IexCheck,
  type IexDay,
  type ListingName,
} from "./day-listing.ts";

import { settleRows } from "./prev-close.server.ts";

export const IEX_CHECK_KEY = "day-listing-check";
export const ALPACA_PAUSE_KEY = "day-listing-alpaca-pause";
const SHARED_ALPACA_PAUSE_KEY = "options-alpaca-pause";
const WIDE_KEY = "screen-wide";
export const GAP_KEY = "day-listing-gap";
const YAHOO = "query1.finance.yahoo.com";
const YAHOO_HEADERS = { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" };
const REFUSED = new Set([403, 418, 429, 451]);
/** The listing stops waiting for the scans at this time (UTC) on the calendar day after D. */
const DEADLINE_UTC = "T04:00:00.000Z";

export type Fetcher = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<Response>;

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
async function kvGet<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return row ? asJson<T>(row.value) : null;
}
async function kvSet(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}
const nextDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86400_000).toISOString().slice(0, 10);

/**
 * Keeps quotes for session `day` (the scans call this with what their spark answers held). Rows of the same session
 * are merged; a row of an older session is replaced whole, so the store never mixes two sessions.
 */
export async function noteDayQuotes(sql: Sql, day: string, read: ReadonlyMap<string, DayQuote>, at: string = new Date().toISOString()): Promise<number> {
  if (!read.size) return 0;
  // A quote whose answer had no close for the session before is settled from the stored closes first (pipeline9).
  const rows = await settleRows<[string, DayQuote]>(sql, [...read], { symbol: (r) => r[0], note: (r) => r[1][3], put: ([s, q], prev, note) => [s, [q[0], prev, q[2], note]] });
  // One statement, so two collector lanes writing at once cannot lose each other's rows. Rows read without a volume
  // (the header had moved on) go under what is kept, rows with one go over it: a kept volume is never erased.
  const strong: Record<string, DayQuote> = {};
  const weak: Record<string, DayQuote> = {};
  for (const [s, q] of rows) (q[2] == null ? weak : strong)[s] = q;
  const whole = JSON.stringify({ day, at, rows: { ...weak, ...strong } });
  await sql`insert into kv (key, value, at) values (${DAY_QUOTES_KEY}, ${whole}::jsonb, now())
    on conflict (key) do update set at = excluded.at, value = case
      when kv.value->>'day' = ${day}::text
      then jsonb_build_object('day', ${day}::text, 'at', ${at}::text, 'rows', (${JSON.stringify(weak)}::jsonb || coalesce(kv.value->'rows', '{}'::jsonb)) || ${JSON.stringify(strong)}::jsonb)
      else excluded.value end`;
  return rows.length;
}

/** Called by a scan with one parsed spark answer: collects session `day`'s quotes into `sink`. Never throws. */
export function collectQuotes(sink: Map<string, DayQuote>, json: unknown, day: string): void {
  try {
    for (const [s, q] of sparkDayQuotes(json, day)) sink.set(s, q);
  } catch {
    /* the scan's own rows are not held back by the listing's copy */
  }
}

export type DayListingDeps = {
  fetch?: Fetcher;
  pauseMs?: number;
  /** The site's stock lists (default: the two built-in lists). */
  markets?: ReadonlyArray<UniverseMarket>;
  /** The listing master's rows (default: the stored daily read or the built-in copy). */
  directory?: ReadonlyArray<readonly [string, string, string, string, 0 | 1]>;
  /** Symbols the nightly scan reads (default: the $1B+ list). */
  mainScan?: ReadonlySet<string>;
  /** A Yahoo refusal on record (the board passes its own check); the gap read is skipped then. */
  yahooStop?: string | null;
  /** Rows a whole listing needs at least (tests lower it). */
  minRows?: number;
};

export type DayListing = {
  ok: boolean;
  /** False while the listing only waits for the scans: nothing failed, it is asked again next pass. */
  ready: boolean;
  /** True once nothing more will be added (the wider scan finished or paused, or the deadline passed). */
  whole: boolean;
  note: string | null;
  rows: Map<string, ListingRow> | null;
  source: string;
  counts: { quotes: number; rows: number; listHave: number; listWant: number; withVolume: number; gapRead: number };
};

async function siteMarkets(): Promise<UniverseMarket[]> {
  const [{ cheapUniverse }, { universe }, { universeOf }] = await Promise.all([import("./cheap-universe-data.ts"), import("./universe-data.ts"), import("./explosive-board.ts")]);
  return [...universeOf([cheapUniverse.markets, universe.markets]).values()];
}

/**
 * Session `day`'s listing, in the shape the Nasdaq screener row had, from what the scans kept. Waits (ready: false)
 * until the wider scan has paged through the listing master, or the deadline passes; then it is used only when at
 * least 90% of the site's two lists have a close and a volume for the session.
 */
export async function dayListing(sql: Sql, day: string, now: Date, deps: DayListingDeps = {}): Promise<DayListing> {
  const fetcher: Fetcher = deps.fetch ?? ((url, init) => fetch(url, init));
  const markets = deps.markets ?? (await siteMarkets());
  const byList = new Map(markets.map((m) => [listingSymbol(m.s), { ...m, s: listingSymbol(m.s) }]));
  const dirRows = deps.directory ?? (await (await import("./symbol-master.server.ts")).readDirectory(sql)).rows;
  const names = new Map<string, ListingName>();
  for (const r of dirRows) names.set(listingSymbol(r[0]), { name: r[1], kind: r[3], etf: r[4] === 1 });
  let quotes: DayQuotes = storedQuotes(await kvGet<DayQuotes>(sql, DAY_QUOTES_KEY), day) ?? { day, rows: {} };

  const wide = await kvGet<{ day?: string; done?: boolean; pausedDay?: string; pausedWhy?: string }>(sql, WIDE_KEY);
  const wideDone = wide?.day === day && wide.done === true;
  const widePaused = wide?.pausedDay && wide.pausedDay >= day ? (wide.pausedWhy ?? "Yahoo refused") : null;
  const pastDeadline = now.getTime() >= Date.parse(`${nextDay(day)}${DEADLINE_UTC}`);

  // The gap read: list symbols neither scan asks for. Once per session (kv "day-listing-gap"), and only when the
  // scans have kept at least half the lists (so it is not asked before the scans have run at all).
  let gapRead = 0;
  const haveLists = [...byList.keys()].filter((s) => quotes.rows[s]).length;
  const gapDone = (await kvGet<{ day?: string }>(sql, GAP_KEY))?.day === day;
  if (!gapDone && (haveLists >= byList.size / 2 || wideDone || pastDeadline || widePaused)) {
    const main = deps.mainScan ?? new Set((await import("./universe-data.ts")).universe.markets.map((m) => listingSymbol(m.s)));
    const gap = [...byList.keys()].filter((s) => !quotes.rows[s] && !main.has(s) && !(names.get(s) && (names.get(s)!.kind === "s" || names.get(s)!.kind === "a"))).slice(0, GAP_MAX);
    if (gap.length && !deps.yahooStop) {
      await kvSet(sql, GAP_KEY, { day, at: now.toISOString(), asked: gap.length });
      const got = new Map<string, DayQuote>();
      for (let i = 0; i < gap.length; i += GAP_BATCH) {
        try {
          const res = await fetcher(`https://${YAHOO}/v7/finance/spark?symbols=${gap.slice(i, i + GAP_BATCH).map(encodeURIComponent).join(",")}&range=1mo&interval=1d`, { headers: YAHOO_HEADERS, signal: AbortSignal.timeout(15_000) });
          const type = res.headers.get("content-type") ?? "";
          if (REFUSED.has(res.status) || /text\/html/i.test(type)) {
            await res.body?.cancel().catch(() => undefined);
            break;
          }
          if (res.ok) collectQuotes(got, await res.json(), day);
          else await res.body?.cancel().catch(() => undefined);
        } catch {
          /* one batch can fail; the coverage line below decides */
        }
        if (deps.pauseMs !== 0) await new Promise((r) => setTimeout(r, deps.pauseMs ?? 500));
      }
      // Every asked symbol gets a row in the store only when it answered; the rest stay out and are counted as not read.
      gapRead = got.size;
      if (got.size) {
        await noteDayQuotes(sql, day, got, now.toISOString());
        quotes = storedQuotes(await kvGet<DayQuotes>(sql, DAY_QUOTES_KEY), day) ?? quotes;
      }
    }
  }

  const rows = buildDayListing(quotes, names, byList);
  let listHave = 0;
  let withVolume = 0;
  for (const s of byList.keys()) if (rows.get(s)?.vol != null) listHave++;
  for (const r of rows.values()) if (r.vol != null) withVolume++;
  const counts = { quotes: Object.keys(quotes.rows).length, rows: rows.size, listHave, listWant: byList.size, withVolume, gapRead };
  const rd = readiness({ have: listHave, want: byList.size, wideDone, widePaused, pastDeadline });
  const source = `listing master (${names.size.toLocaleString("en-US")} US listings, Nasdaq Trader) + the nightly Yahoo scans' regular-session close and all-exchange volume`;
  if (!rd.ready) return { ok: false, ready: false, whole: false, note: rd.note, rows: null, source, counts };
  if (!rd.ok || rows.size < (deps.minRows ?? 3000)) return { ok: false, ready: true, whole: rd.whole, note: rd.ok ? `the listing has only ${rows.size.toLocaleString("en-US")} rows` : rd.note, rows: null, source, counts };
  return { ok: true, ready: true, whole: rd.whole, note: rd.note, rows, source, counts };
}

// ------------------------------------------------------------------ the Alpaca (IEX) cross-check

export type IexDeps = { fetch?: typeof fetch; keys?: { id: string; secret: string } | null; until?: number };

/**
 * Once per session: Alpaca's IEX snapshots for the listing's rows against the listing (day-listing.ts iexCheck),
 * stored in kv "day-listing-check". Returns the stored check when it is already this session's. Never throws.
 */
export async function checkAgainstIex(sql: Sql, listing: ReadonlyMap<string, ListingRow>, day: string, now: Date, deps: IexDeps = {}): Promise<IexCheck | null> {
  try {
    const kept = await kvGet<IexCheck>(sql, IEX_CHECK_KEY);
    if (kept?.day === day) return kept;
    const { ALPACA_HOST, alpacaKeys } = await import("./outside/alpaca.ts");
    const keys = deps.keys === undefined ? alpacaKeys() : deps.keys;
    const at = now.toISOString();
    const done = async (iex: Map<string, IexDay>, asked: number, note: string | null) => {
      const check = iexCheck(listing, iex, day, at, asked, 1e6, note);
      await kvSet(sql, IEX_CHECK_KEY, check);
      return check;
    };
    if (!keys) return await done(new Map(), 0, "Alpaca's keys are not set on this server");
    for (const k of [ALPACA_PAUSE_KEY, SHARED_ALPACA_PAUSE_KEY]) {
      const p = await kvGet<{ until?: string; status?: number }>(sql, k);
      // A pause is not stored as the session's check: the next pass asks again once it lifts.
      if (p?.until && Date.parse(p.until) > now.getTime()) return iexCheck(listing, new Map(), day, at, 0, 1e6, `Alpaca paused until ${p.until.slice(11, 16)} UTC after a ${p.status ?? "refusal"}`);
    }
    const symbols = [...listing.keys()].map(alpacaSymbol).filter((s): s is string => s != null).slice(0, IEX_BATCH * IEX_MAX_REQUESTS);
    const f = deps.fetch ?? fetch;
    const iex = new Map<string, IexDay>();
    let asked = 0;
    let refused: number | null = null;
    const batches: string[][] = [];
    for (let i = 0; i < symbols.length; i += IEX_BATCH) batches.push(symbols.slice(i, i + IEX_BATCH));
    for (let i = 0; i < batches.length && refused == null; i += IEX_PARALLEL) {
      if (deps.until != null && Date.now() + 8_000 > deps.until) break;
      await Promise.all(
        batches.slice(i, i + IEX_PARALLEL).map(async (b) => {
          try {
            const res = await f(`https://${ALPACA_HOST}/v2/stocks/snapshots?symbols=${b.map(encodeURIComponent).join(",")}&feed=iex`, { headers: { Accept: "application/json", "APCA-API-KEY-ID": keys.id, "APCA-API-SECRET-KEY": keys.secret }, signal: AbortSignal.timeout(8_000) });
            if (res.status === 401 || res.status === 403 || res.status === 429) {
              await res.body?.cancel().catch(() => undefined);
              refused = res.status;
              return;
            }
            if (res.status !== 200) {
              await res.body?.cancel().catch(() => undefined);
              return;
            }
            for (const [s, x] of parseDailySnapshots(await res.json())) iex.set(s, x);
            asked += b.length;
          } catch {
            /* one batch can fail */
          }
        }),
      );
    }
    if (refused != null) {
      const ms = refused === 429 ? 3600_000 : 6 * 3600_000;
      const pause = { status: refused, at, until: new Date(now.getTime() + ms).toISOString() };
      await kvSet(sql, ALPACA_PAUSE_KEY, pause);
      await kvSet(sql, SHARED_ALPACA_PAUSE_KEY, pause);
      return await done(iex, asked, `Alpaca answered ${refused}; paused until ${pause.until.slice(11, 16)} UTC`);
    }
    return await done(iex, asked, asked < symbols.length ? `${asked.toLocaleString("en-US")} of ${symbols.length.toLocaleString("en-US")} asked before the step's time ran out` : null);
  } catch {
    return null;
  }
}

/** The newest stored cross-check, for health and the board. */
export async function readIexCheck(sql: Sql): Promise<IexCheck | null> {
  return kvGet<IexCheck>(sql, IEX_CHECK_KEY).catch(() => null);
}

/** What each session's listing costs in outside requests, in words (shown on health beside the request tally). */
export const LISTING_BUDGET = {
  yahooScans: "0 extra: the listing keeps what the nightly scan (about 125 spark requests) and the wider scan (about 160, 20 a collector run) already receive",
  yahooGap: `at most ${Math.ceil(GAP_MAX / GAP_BATCH)} spark requests a session for list stocks neither scan reads (3 on 2026-12-08)`,
  alpaca: `at most ${IEX_MAX_REQUESTS} snapshot requests a session (${IEX_BATCH} symbols each, ${IEX_PARALLEL} at a time; about 56 for 5,500 stocks), once, against the plan's 200 a minute; cross-check only`,
  nasdaq: "0: api.nasdaq.com is never asked",
} as const;

/** The health page's block: how far the session's quotes and listing have got, the IEX cross-check, and the budgets. Detail only. */
export async function listingBlock(sql: Sql): Promise<{ quotes: { day: string | null; stocks: number; withVolume: number; at: string | null }; listing: { day: string | null; readAt: string | null; stocks: number; source: string | null }; iexCheck: IexCheck | null; budget: typeof LISTING_BUDGET }> {
  const [q, l, c] = await Promise.all([kvGet<DayQuotes>(sql, DAY_QUOTES_KEY).catch(() => null), kvGet<{ day?: string; readAt?: string; source?: string; rows?: Record<string, unknown> }>(sql, "explosive-board-listing").catch(() => null), readIexCheck(sql)]);
  const rows = Object.values(q?.rows ?? {});
  return {
    quotes: { day: q?.day ?? null, stocks: rows.length, withVolume: rows.filter((r) => Array.isArray(r) && r[2] != null).length, at: q?.at ?? null },
    listing: { day: l?.day ?? null, readAt: l?.readAt ?? null, stocks: Object.keys(l?.rows ?? {}).length, source: l?.source ?? "Nasdaq's stock screener (stored before 2026-12-08)" },
    iexCheck: c,
    budget: LISTING_BUDGET,
  };
}

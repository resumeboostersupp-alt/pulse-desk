// The Futures and Currencies tabs' extra sections: one batch per tab, from sources the site already reads.
//   prices:      Yahoo Finance daily closes (query1.finance.yahoo.com, the host the price board reads), a year of
//                them, five-minute memory per server.
//   positioning: the CFTC Commitments of Traders (publicreporting.cftc.gov, outside/cftc.ts), a day's memory.
//   yields:      the US Treasury's par yield curve (home.treasury.gov, outside/treasury-yields.ts), an hour's memory.
//   VIX:         Yahoo Finance daily closes of ^VIX (the price board's host), an hour's memory. (Until 2026-12-07 this
//                read Cboe's history file on cdn.cboe.com, a host the owner has since put on the refused list.)
//   rates:       the Bank of Canada, ECB and Bank of England (outside/central-banks.ts), and since 2026-12-07 the
//                Fed's target range from the New York Fed (it was FRED, now refused) and the Swiss, Norwegian, Swedish
//                and Australian policy rates from each bank's own service (macro-markets.server.ts, kept in kv), a day's memory.
// Which markets are shown is whatever the price board lists (market.functions.ts); the page hands over the board's
// own rows, so this file keeps no copy of that list. Never throws: a part that fails is absent and the page says so.
// Display only, except that the Explosive tab's assets list reads its direction readings and event rule from these rows
// (explosive-assets.ts) and the commodity direction record writes from them (explosive-direction-forward.server.ts).
//
// This module imports only relative files at load time, so its test runs it with fake readers and no network.
import { CFTC_LEGACY_DATASET, CFTC_PAGE, marketFor, parseCotRows } from "./outside/cftc.ts";
import { cleanBars } from "./price-quality.ts";
import { fetchYieldYear, mergeRows, nyDay } from "./outside/treasury-yields.ts";
import { BANK_NAME, fetchBank, lastChange, type BankData } from "./outside/central-banks.ts";
import { BIS_SOURCE, bisRates, cftcKey, changesFrom, overtaken, joinLastRoll, cotLine, futuresGroup, parseCboeCloses, rateGap, sourceCheckOf, yieldCards, type Changes, type SourceCheck, type Close, type CotLine, type PolicyRate, type RateGap, type YieldCard } from "./tab-extras.ts";
import { lastMeeting, realizedVol } from "./macro-markets.ts";
import { histReadings, type HistReadings } from "./explosive-history.ts";
import { applyKeptJoins, type RollLog } from "./e2e6/roll-log.ts";
import type { RollJoin } from "./tab-extras.ts";

export type BoardItem = { id: string; symbol: string; name: string; feed: string };
export type ExtraRow = BoardItem & {
  changes: Changes;
  group: string;
  cot: CotLine | null;
  gap?: RateGap | null;
  /** Annualised realized volatility of the last 20 and 60 daily changes (macro-markets.ts realizedVol), or null. */
  vol20?: number | null;
  vol60?: number | null;
  /** The Explosive tab's direction readings from the same closes (explosive-history.ts), so a market off the breakout
   *  collector's list is still read (2026-12-07). */
  hist?: HistReadings | null;
  /** Currencies: when the last close is today's unfinished UTC day, the same figures without it (the last FULL day);
   *  otherwise null. Thin pairs' early quotes can sit several percent from the history (USDBSD=X read 1.0000 at 03:51
   *  UTC on 2026-12-08 against a 0.965 close: a +3.6% "move" of a currency fixed to the dollar), so the Explosive tab
   *  tests an unusual move on full days only. */
  closed?: Changes | null;
  /** The same 20-day realized volatility on the full days (with `closed`). */
  closedVol20?: number | null;
  /** dataaudit7 B3: the 60-day figure on the full days too, so the two figures in one cell share a basis. */
  closedVol60?: number | null;
  /** dataaudit6 G13 (E5b): the 20 daily changes BEFORE the newest one (`vol20Before`), and before the last full day's
   *  (`closedVol20Before`), so "times its usual daily move" does not measure a day against a spread that holds it.
   *  Display only: `vol20` (a scored input of the explosive forward records) is unchanged. */
  vol20Before?: number | null;
  closedVol20Before?: number | null;
  /** Currencies: the stored answer to "does the source have any daily history for this market" (infra-a), or null. */
  source?: SourceCheck | null;
  /** e2e9 (2026-12-26-e2e9-futures-tab-kept-rolls-direction): futures only, the earlier contract rolls laid on these closes
   *  from the Commodities tab's kept log (e2e6/roll-log.ts). Absent when none was. */
  rollsJoined?: RollJoin[];
  /** e2e9: with `rollsJoined`, the two figures the commodity direction records read for an event, as they were before
   *  (the kept rolls not laid), so each record row can keep the event without them. */
  withoutKept?: { vol20: number | null; place52: number | null };
};
type Part<T> = { value: T; at: string } | null;
export type Section = {
  rows: ExtraRow[];
  /** When the price history was read. */
  pricesAt: string | null;
  cotAt: string | null;
  /** Rows whose history did not come back. */
  missing: string[];
  sources: { prices: string; cot: string; cotUrl: string };
};
export type FuturesExtra = Section & {
  yields: Part<YieldCard[]>;
  vix: Part<{ changes: Changes; date: string }>;
};
export type FxExtra = Section & {
  rates: Part<Partial<Record<string, PolicyRate>>>;
  /** Parts still being read when the answer went out (tabs7): "rates". The page asks again shortly; the read goes on. */
  late?: string[];
};

export type Deps = {
  /** A year of daily closes for one Yahoo symbol, or null. */
  closes?: (feed: string) => Promise<Close[] | null>;
  /** CFTC weeks for one contract code, oldest first. */
  cot?: (code: string, now: number) => Promise<ReturnType<typeof parseCotRows>>;
  yields?: (now: number) => Promise<Array<{ date: string; values: Record<string, number> }>>;
  /** For tests: a Cboe-style CSV of VIX closes. Without it the VIX is read from Yahoo (^VIX) like any other close. */
  vixCsv?: () => Promise<string | null>;
  bank?: (bank: "boc" | "ecb" | "boe", now: number) => Promise<BankData | null>;
  fed?: () => Promise<{ date: string; lo: number; hi: number } | null>;
  /** Policy rates beyond the three banks and the Fed (CHF, NOK, SEK, AUD, from macro-markets.server.ts; JPY and NZD from the kept BIS table). */
  moreRates?: (now: number) => Promise<Partial<Record<string, PolicyRate>>>;
  now?: () => number;
  /** Many Yahoo symbols' year of closes in batched reads (the default when `closes` is not given). */
  closesMany?: (feeds: string[]) => Promise<Map<string, Close[]>>;
  /** src21-c: when `closesMany` hands out a shared copy, the time that copy was really read, by symbol. */
  closesAt?: (feed: string) => number | undefined;
  /** Currencies: what the source said when asked for each market's history (checkFxSources), by Yahoo symbol. */
  sourceChecks?: () => Promise<Record<string, SourceCheck>>;
  /** Many CFTC contract codes' weeks in one read (the default when `cot` is not given). */
  cotMany?: (codes: string[], now: number) => Promise<Map<string, ReturnType<typeof parseCotRows>>>;
  /** Futures: the contract rolls the Commodities tab has kept (kv commod-roll-log:v1), by Yahoo symbol. Default: that kv row, read
   *  only when the readers are the real ones (tests handing in closes read none unless they hand this in too). */
  rollLog?: () => Promise<RollLog | null>;
  /** Futures: the board's prints (price and day change against the exchange's previous close), to join a roll at the newest bar. */
  board?: () => Promise<ReadonlyArray<{ id: string; feed?: string; price: number; change: number }>>;
  /** For tests: how long the answer waits for a slow side part (the central-bank rates) before going without it. */
  waitMs?: number;
  /** The last built policy-rate set kept in kv (tabs24), or null. Default: kv key FX_RATES_KEY. */
  keptRates?: () => Promise<KeptRates | null>;
  /** Keeps a freshly built policy-rate set in kv (tabs24). */
  keepRates?: (v: KeptRates) => Promise<void>;
};

/** A built policy-rate set and when it was read (ms). */
export type KeptRates = { value: Partial<Record<string, PolicyRate>>; at: number };
/** tabs24: the kv key of the last built set of central-bank policy rates. */
export const FX_RATES_KEY = "fx-policy-rates";
/** How old a kept set may be and still stand in for a late read (rates change only at meetings; each card shows its own date). */
export const KEPT_RATES_MAX_MS = 7 * 24 * 60 * 60_000;

/**
 * tabs24: which rates the answer carries. The fresh read when it came in time; else the kept copy from kv when it is
 * under KEPT_RATES_MAX_MS old (a cold server's first answer used to carry none: live check 50734319098, fx/context,
 * "no USD or AED rate read" on every row, all nine banks "not read"); else none.
 */
export function pickRates(fresh: KeptRates | null | "late", kept: KeptRates | null, now: number): KeptRates | null {
  if (fresh && fresh !== "late" && fresh.value && Object.keys(fresh.value).length) return fresh;
  if (kept && kept.value && Object.keys(kept.value).length && now - kept.at >= 0 && now - kept.at <= KEPT_RATES_MAX_MS) return kept;
  return null;
}

/**
 * How long Currencies in context waits for the central-bank rates before answering without them (tabs7, live check
 * 49312574573: a cold server reads eight banks, the ECB with a 25 s timeout, and the whole panel sat on "Reading…" past
 * the live check's 15 s). The read is kept going in the memory, so the page's next ask, shortly after, has them.
 */
export const RATES_WAIT_MS = 4_000;

/**
 * tabs25: with a kept set read in the last 12 hours the answer does not sit out the full wait: a policy rate changes at a
 * meeting, the kept set names each rate's own date, and the page asks again in 20 s for the fresh one. A cold server took
 * 4.3 s to answer Currencies in context for rates it already had (fx/context wide settled at 6.9 s, live check
 * 50757580229). An older set waits as before, so a read still finishes at least twice a day.
 */
export const KEPT_RATES_WAIT_MS = 500;
export const KEPT_RATES_RECENT_MS = 12 * 60 * 60_000;
export const ratesWait = (kept: KeptRates | null, now: number): number =>
  kept && now - kept.at <= KEPT_RATES_RECENT_MS && pickRates(null, kept, now) ? KEPT_RATES_WAIT_MS : RATES_WAIT_MS;

/** The value of `p` if it settles within `ms`, else the marker "late" (`p` keeps running). */
export async function within<T>(p: Promise<T>, ms: number): Promise<T | "late"> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<"late">((resolve) => {
    timer = setTimeout(() => resolve("late"), ms);
  });
  return Promise.race([p, late]).finally(() => clearTimeout(timer));
}

const MIN = 60_000;
const PRICE_MS = 5 * MIN;
const DAY_MS = 24 * 60 * MIN;
const HOUR_MS = 60 * MIN;
const YAHOO_UA = "Mozilla/5.0 (compatible; PulseDesk/1.0)";

// ------------------------------------------------------------------ memory

const kept = new Map<string, { at: number; ttl: number; p: Promise<unknown> }>();
/** One shared read per key while it is fresh. A failed or empty read is kept a minute only, so it is asked again soon. */
function memo<T>(key: string, ttl: number, now: number, work: () => Promise<T>, readAt?: () => number | undefined): Promise<{ value: T; at: number }> {
  const k = kept.get(key);
  if (k && now - k.at < k.ttl) return k.p as Promise<{ value: T; at: number }>;
  const p = work().then((value) => ({ value, at: readAt?.() ?? now }));
  kept.set(key, { at: now, ttl, p });
  p.then(
    (r) => {
      // A shared copy keeps its own read time, so it is never kept here past the age it may reach.
      if (r.at < now) kept.set(key, { at: r.at, ttl, p });
      if (r.value == null || (Array.isArray(r.value) && r.value.length === 0)) kept.set(key, { at: now, ttl: Math.min(ttl, MIN), p });
    },
    () => kept.delete(key),
  );
  return p;
}
/** For tests. */
export function forgetTabExtras(): void {
  kept.clear();
}

// ------------------------------------------------------------------ the real readers

/** A Yahoo chart answer's daily closes. */
export function yahooCloses(raw: unknown): Close[] | null {
  const result = (raw as { chart?: { result?: Array<{ timestamp?: unknown; indicators?: { quote?: Array<{ close?: unknown }> } }> } })?.chart?.result?.[0];
  const t = Array.isArray(result?.timestamp) ? (result.timestamp as unknown[]) : [];
  const c = Array.isArray(result?.indicators?.quote?.[0]?.close) ? (result.indicators.quote[0].close as unknown[]) : [];
  const out: Close[] = [];
  for (let i = 0; i < t.length; i++) {
    const ts = Number(t[i]);
    const close = c[i];
    if (Number.isFinite(ts) && typeof close === "number" && Number.isFinite(close) && close > 0) out.push({ t: ts * 1000, c: close });
  }
  // The shared bad-print filter (src/lib/price-quality.ts): repeated or out-of-order rows and one-day spikes out.
  const clean = cleanBars(out).bars;
  return clean.length >= 2 ? clean : null;
}

const realCloses = async (feed: string): Promise<Close[] | null> => {
  try {
    const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(feed)}?interval=1d&range=2y`, {
      headers: { Accept: "application/json", "User-Agent": YAHOO_UA },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    return yahooCloses(await res.json());
  } catch {
    return null;
  }
};


// ------------------------------------------------------------------ batched readers (tabs upgrade 2026-12-07)
// The Futures and Currencies sections used to ask Yahoo once per market four at a time, after which the CFTC was asked
// once per contract three at a time (5.2 s and 8.0 s for 60 markets, measured 2026-12-07; the sweep saw 5.8 s and 8.1 s).
// Now the year of closes is asked eight markets at a time (as the Patterns scan already does on the same host) while the
// CFTC is asked ONCE for every contract on the page. Yahoo's batched spark answer was tried and refused for this: it
// rounds closes to four decimals (an IDR or JPY pair reads 0.0001), so each market keeps its own chart answer.

const CHART_AT_ONCE = 8;

export const realClosesMany = async (feeds: string[]): Promise<Map<string, Close[]>> => {
  const out = new Map<string, Close[]>();
  await pool(feeds, CHART_AT_ONCE, async (feed) => {
    const closes = await realCloses(feed);
    if (closes) out.set(feed, closes);
  });
  return out;
};

/** One CFTC request for every contract code on the page (the legacy report, about a year of weeks each). */
export function cotManyUrl(codes: readonly string[], now: number, years = 1): string {
  const clean = [...new Set(codes.map((c) => c.replace(/[^A-Za-z0-9]/g, "")).filter(Boolean))];
  const from = new Date(now - (years * 365.25 + 21) * 86400000).toISOString().slice(0, 10);
  const params = new URLSearchParams({
    $select: [
      "cftc_contract_market_code", "report_date_as_yyyy_mm_dd", "market_and_exchange_names", "open_interest_all",
      "noncomm_positions_long_all", "noncomm_positions_short_all", "comm_positions_long_all", "comm_positions_short_all",
    ].join(","),
    $where: `cftc_contract_market_code in(${clean.map((c) => `'${c}'`).join(",")}) AND report_date_as_yyyy_mm_dd>='${from}'`,
    $order: "report_date_as_yyyy_mm_dd DESC",
    $limit: String(clean.length * (Math.ceil(years * 53) + 10)),
  });
  return `https://publicreporting.cftc.gov/resource/${CFTC_LEGACY_DATASET}.json?${params.toString()}`;
}

/** The CFTC rows of many contracts split by contract code, each to weeks oldest first. */
export function cotRowsByCode(rows: unknown): Map<string, ReturnType<typeof parseCotRows>> {
  const groups = new Map<string, unknown[]>();
  if (Array.isArray(rows)) {
    for (const r of rows) {
      const code = (r as { cftc_contract_market_code?: unknown } | null)?.cftc_contract_market_code;
      if (typeof code !== "string" || !code) continue;
      const list = groups.get(code) ?? [];
      list.push(r);
      groups.set(code, list);
    }
  }
  return new Map([...groups].map(([code, list]) => [code, parseCotRows(list)]));
}

const realCotMany = async (codes: string[], now: number): Promise<Map<string, ReturnType<typeof parseCotRows>>> => {
  if (!codes.length) return new Map();
  try {
    const res = await fetch(cotManyUrl(codes, now), { headers: { "User-Agent": "PulseDesk/1.0", Accept: "application/json" }, signal: AbortSignal.timeout(10_000) });
    if (res.status !== 200) {
      await res.body?.cancel().catch(() => undefined);
      return new Map();
    }
    return cotRowsByCode(await res.json());
  } catch {
    return new Map();
  }
};

const realYields = async (now: number) => {
  const year = Number(nyDay(now).slice(0, 4));
  const [prev, cur] = await Promise.all([fetchYieldYear(year - 1), fetchYieldYear(year)]);
  return mergeRows(prev, cur) as Array<{ date: string; values: Record<string, number> }>;
};


const realBank = (bank: "boc" | "ecb" | "boe", now: number) => fetchBank({ bank, ecbRate: "dfr" }, now);

// The fed funds target range as the New York Fed publishes it with the effective rate (kept in kv by macro-markets.server.ts).
const realFed = async (): Promise<{ date: string; lo: number; hi: number } | null> => {
  try {
    const { RATE_SPECS, loadPolicyRate } = await import("./macro-markets.server.ts");
    const v = await loadPolicyRate(RATE_SPECS.find((s) => s.ccy === "USD")!);
    const d = v.data;
    return d && d.lo != null && d.hi != null ? { date: d.date, lo: d.lo, hi: d.hi } : null;
  } catch {
    return null;
  }
};

const realMoreRates = async (): Promise<Partial<Record<string, PolicyRate>>> => {
  const out: Partial<Record<string, PolicyRate>> = {};
  try {
    const { loadPolicyRates } = await import("./macro-markets.server.ts");
    for (const v of await loadPolicyRates()) {
      const d = v.data;
      if (!d || d.ccy === "USD") continue;
      out[d.ccy] = { ccy: d.ccy, bank: d.bank, rate: d.rate, label: d.label, date: d.date, source: d.bank, url: d.page };
    }
  } catch {
    /* none */
  }
  // tabs27: JPY and NZD from the BIS table the collector keeps (kv only, no request here).
  try {
    const { loadMarketWide } = await import("./market-wide.server.ts");
    Object.assign(out, bisRates((await loadMarketWide()).rates));
  } catch {
    /* those two stay unread */
  }
  return out;
};

// ------------------------------------------------------------------ shared pieces

const clean = (items: unknown, kind: "futures" | "fx"): BoardItem[] => {
  if (!Array.isArray(items)) return [];
  const out: BoardItem[] = [];
  const seen = new Set<string>();
  for (const x of items.slice(0, 80)) {
    const r = x as Partial<BoardItem>;
    const feed = String(r?.feed ?? "").toUpperCase();
    // Only the board's own symbol shapes: a future ends "=F", a currency pair "=X".
    if (!(kind === "futures" ? /^[A-Z0-9]{1,6}=F$/ : /^[A-Z]{3,6}=X$/).test(feed) || seen.has(feed)) continue;
    seen.add(feed);
    out.push({ id: String(r.id ?? feed).slice(0, 20), symbol: String(r.symbol ?? feed).slice(0, 20), name: String(r.name ?? "").slice(0, 60), feed });
  }
  return out;
};

async function pool<T, R>(list: T[], width: number, work: (x: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(list.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(width, list.length) }, async () => {
    while (next < list.length) {
      const i = next++;
      out[i] = await work(list[i]);
    }
  }));
  return out;
}

/**
 * Fills the memory for every key not fresh in it with ONE batched read, then answers each key from the memory. A key
 * the batch did not return is kept as null for a minute, as a failed single read was.
 */
async function memoMany<T>(prefix: string, keys: string[], ttl: number, now: number, work: (missing: string[]) => Promise<Map<string, T>>, readAt?: (key: string) => number | undefined): Promise<Array<{ value: T | null; at: number }>> {
  const missing = keys.filter((k) => {
    const hit = kept.get(prefix + k);
    return !(hit && now - hit.at < hit.ttl);
  });
  if (missing.length) {
    const batch = work(missing).catch(() => new Map<string, T>());
    for (const k of missing) memo(prefix + k, ttl, now, async () => (await batch).get(k) ?? null, readAt && (() => readAt(k)));
  }
  return Promise.all(keys.map((k) => (kept.get(prefix + k)!.p as Promise<{ value: T | null; at: number }>).catch(() => ({ value: null, at: now }))));
}

/** How long Futures in context waits for the board's prints before going on without them (the page's rule then holds). */
const BOARD_WAIT_MS = 3000;

/** The futures board the page itself shows, shared for a minute (market.functions wideBoard, fast lane: no database). */
const realBoard = async (): Promise<ReadonlyArray<{ id: string; feed?: string; price: number; change: number }>> => {
  const { wideBoard } = await import("./market.functions.ts");
  // e2e14: a row whose settlement is not known yet carries Yahoo's move since the last trade, about 0%. Read as the day's
  // change it made joinLastRoll see a roll where there was none.
  return (await wideBoard("futures", { fast: true })).filter((q) => !q.sinceLastTrade);
};

async function boardPrints(deps: Pick<Deps, "board" | "closes" | "closesMany">): Promise<Map<string, { price: number; change: number }>> {
  const out = new Map<string, { price: number; change: number }>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), BOARD_WAIT_MS);
  });
  // Readers handed in (tests) without a board: no outside board read either.
  const read = deps.board ?? (deps.closes || deps.closesMany ? async () => [] : realBoard);
  const rows = await Promise.race([read().catch(() => null), late]).finally(() => clearTimeout(timer));
  for (const q of rows ?? []) if (q && Number.isFinite(q.price) && q.price > 0 && Number.isFinite(q.change)) out.set(q.feed ?? q.id, { price: q.price, change: q.change });
  return out;
}

/** e2e9: the kept roll log, read from kv (never written here: the Commodities price read keeps it). */
const realRollLog = async (): Promise<RollLog | null> => {
  if (typeof process === "undefined" || !process.env?.DATABASE_URL) return null;
  return (await import("./e2e6/roll-log.server.ts")).readRollLog();
};

async function keptRollLog(deps: Pick<Deps, "rollLog" | "closes" | "closesMany">, now: number): Promise<RollLog | null> {
  const read = deps.rollLog ?? (deps.closes || deps.closesMany ? async () => null : realRollLog);
  return memo("roll-log", PRICE_MS, now, read).then((r) => r.value, () => null);
}

async function section(items: BoardItem[], kind: "futures" | "fx", deps: Pick<Deps, "closes" | "cot" | "closesMany" | "closesAt" | "cotMany" | "board" | "rollLog">, now: number): Promise<Section> {
  const markets = items.map((item) => marketFor(cftcKey(item.feed, kind)));
  const codes = [...new Set(markets.filter((m) => m != null).map((m) => m!.code))];
  const cotByCode = new Map<string, { weeks: ReturnType<typeof parseCotRows>; at: number }>();
  const one = deps.closes;
  const oneCot = deps.cot;
  // Prices and positioning are read at the same time (they used to wait on one another); futures also take the board's
  // prints, to join a contract roll at the newest bar (commodities3).
  const [histories, , prints, rollLog] = await Promise.all([
    one
      ? pool(items, 4, (item) => memo(`closes:${item.feed}`, PRICE_MS, now, () => one(item.feed)).catch(() => ({ value: null, at: now })))
      : memoMany<Close[]>("closes:", items.map((i) => i.feed), PRICE_MS, now, deps.closesMany ?? realClosesMany, deps.closesAt),
    oneCot
      ? pool(codes, 3, async (code) => {
          const r = await memo(`cot:${code}`, DAY_MS, now, () => oneCot(code, now)).catch(() => ({ value: [], at: now }));
          cotByCode.set(code, { weeks: r.value ?? [], at: r.at });
        })
      : memoMany<ReturnType<typeof parseCotRows>>("cot:", codes, DAY_MS, now, (missing) => (deps.cotMany ?? realCotMany)(missing, now)).then((list) =>
          list.forEach((r, i) => cotByCode.set(codes[i], { weeks: r.value ?? [], at: r.at })),
        ),
    kind === "futures" && items.length ? boardPrints(deps) : Promise.resolve(new Map<string, { price: number; change: number }>()),
    kind === "futures" && items.length ? keptRollLog(deps, now) : Promise.resolve(null),
  ]);
  const rows: ExtraRow[] = items.map((item, i) => {
    const m = markets[i];
    const cot = m ? cotByCode.get(m.code) : undefined;
    const line = m && cot ? cotLine(m.plain, cot.weeks) : null;
    // A report more than five weeks old means the market stopped reporting or its code changed: say nothing.
    const fresh = line && now - Date.parse(`${line.reportDate}T00:00:00Z`) <= 35 * 86400_000 ? line : null;
    // e2e9 (2026-12-26-e2e9-futures-tab-kept-rolls-direction): the rolls the Commodities tab has kept are laid on first, as
    // that tab does (e2e6), so from the session after a roll the week, month, year, 52-week and volatility figures read one
    // contract. A roll at the newest bar: the older contract's closes joined onto the new one (tab-extras joinLastRoll).
    const raw = histories[i]?.value ?? [];
    const print = prints.get(item.feed) ?? prints.get(item.id);
    const logged = kind === "futures" ? applyKeptJoins(raw, rollLog?.[item.feed]) : { bars: raw, laid: [] as RollJoin[] };
    const roll = kind === "futures" ? joinLastRoll(logged.bars, print) : null;
    const closes = roll?.join ? roll.bars : logged.laid.length ? logged.bars : raw;
    // The two event inputs as they were without the kept rolls, only where one was laid (the records keep both readings).
    const before = logged.laid.length ? (() => {
      const r0 = joinLastRoll(raw, print);
      const c0 = r0.join ? r0.bars : raw;
      return { vol20: realizedVol(c0, 20, kind), place52: changesFrom(c0).place52 };
    })() : null;
    const sorted = [...closes].sort((a, b) => a.t - b.t);
    const lastDay = sorted.length ? new Date(sorted[sorted.length - 1].t).toISOString().slice(0, 10) : null;
    const hist = sorted.length ? histReadings(sorted.map((b) => b.c), null, "yahoo", lastDay) : null;
    const n = sorted.length;
    // A daily bar that opened less than a day ago is unfinished. By elapsed time, not by the UTC date: in British
    // summer time Yahoo stamps a currency's day at 23:00 UTC the evening before, so a date match would miss it.
    const partial = kind === "fx" && n >= 3 && now - sorted[n - 1].t >= 0 && now - sorted[n - 1].t < 86400_000;
    const full = partial ? sorted.slice(0, -1) : null;
    return {
      ...item,
      changes: roll?.join ? { ...changesFrom(closes), rollJoin: roll.join } : changesFrom(closes),
      group: kind === "futures" ? futuresGroup(item.feed) : "Currencies",
      cot: fresh,
      vol20: realizedVol(closes, 20, kind),
      vol60: realizedVol(closes, 60, kind),
      hist: full ? histReadings(full.map((b) => b.c), null, "yahoo", new Date(full[full.length - 1].t).toISOString().slice(0, 10)) : hist,
      closed: full ? changesFrom(full) : null,
      closedVol20: full ? realizedVol(full, 20, kind) : null,
      closedVol60: full ? realizedVol(full, 60, kind) : null,
      vol20Before: realizedVol(sorted.slice(0, -1), 20, kind),
      closedVol20Before: full ? realizedVol(full.slice(0, -1), 20, kind) : null,
      ...(before ? { rollsJoined: logged.laid, withoutKept: before } : {}),
    };
  });
  const readAts = histories.filter((h) => h?.value).map((h) => h.at);
  const cotAts = [...cotByCode.values()].filter((c) => c.weeks.length).map((c) => c.at);
  return {
    rows,
    pricesAt: readAts.length ? new Date(Math.min(...readAts)).toISOString() : null,
    cotAt: cotAts.length ? new Date(Math.min(...cotAts)).toISOString() : null,
    missing: rows.filter((r) => r.changes.price == null).map((r) => r.symbol),
    sources: { prices: "Yahoo Finance daily closes", cot: "CFTC Commitments of Traders (legacy report, large speculators)", cotUrl: CFTC_PAGE },
  };
}

const iso = (ms: number) => new Date(ms).toISOString();

// ------------------------------------------------------------------ the two batches

export async function loadFuturesExtra(input: { items: unknown }, deps: Deps = {}): Promise<FuturesExtra> {
  const now = (deps.now ?? Date.now)();
  const items = clean(input?.items, "futures");
  const [base, yields, vix] = await Promise.all([
    section(items, "futures", deps, now),
    memo("yields", HOUR_MS, now, () => (deps.yields ?? realYields)(now)).catch(() => null),
    memo("vix", HOUR_MS, now, async (): Promise<Close[]> => (deps.vixCsv ? parseCboeCloses((await deps.vixCsv()) ?? "") : ((await (deps.closes ?? realCloses)("^VIX")) ?? []))).catch(() => null),
  ]);
  const cards = yields?.value ? yieldCards(yields.value) : [];
  // A curve more than ten days old (the Treasury stopped publishing, or the file moved) says nothing about now.
  const yieldsFresh = cards.length && now - Date.parse(`${cards[0].date}T00:00:00Z`) <= 10 * 86400_000;
  const vixCloses = vix?.value ?? [];
  const vixChanges = changesFrom(vixCloses);
  const vixFresh = vixChanges.lastAt != null && now - vixChanges.lastAt <= 6 * 86400_000;
  return {
    ...base,
    yields: yieldsFresh && yields ? { value: cards, at: iso(yields.at) } : null,
    vix: vixFresh && vix ? { value: { changes: vixChanges, date: new Date(vixChanges.lastAt!).toISOString().slice(0, 10) }, at: iso(vix.at) } : null,
  };
}

export async function loadFxExtra(input: { items: unknown }, deps: Deps = {}): Promise<FxExtra> {
  const now = (deps.now ?? Date.now)();
  const items = clean(input?.items, "fx");
  const bank = deps.bank ?? realBank;
  const keep = deps.keepRates ?? realKeepRates;
  const keptRead = (deps.keptRates ?? realKeptRates)().catch(() => null);
  const freshRates = memo("rates", DAY_MS, now, async () => {
      const [boc, ecb, boe, fed, more] = await Promise.all([bank("boc", now).catch(() => null), bank("ecb", now).catch(() => null), bank("boe", now).catch(() => null), (deps.fed ?? realFed)().catch(() => null), (deps.moreRates ?? realMoreRates)(now).catch(() => ({}) as Partial<Record<string, PolicyRate>>)]);
      const out: Partial<Record<string, PolicyRate>> = {};
      const today = Date.parse(`${nyDay(now)}T00:00:00Z`);
      const put = (ccy: "CAD" | "EUR" | "GBP", key: "boc" | "ecb" | "boe", data: BankData | null, label: string, url: string) => {
        const last = data?.policy?.[data.policy.length - 1];
        // A series that stopped updating more than ten days ago says nothing about the rate today (the BIS table behind
        // Canada's is updated about weekly, so it is given three weeks, and past ten days no gap is worked out from it).
        if (!last || !Number.isFinite(last.value) || (today - Date.parse(`${last.date}T00:00:00Z`)) / 86400_000 > (key === "boc" ? 21 : 10)) return;
        out[ccy] = { ccy, bank: BANK_NAME[key], rate: last.value, label, date: last.date, source: key === "boc" ? BIS_SOURCE : BANK_NAME[key], url, since: lastChange(data!.policy)?.date ?? null };
      };
      put("CAD", "boc", boc, "target for the overnight rate", "https://data.bis.org/topics/CBPOL");
      put("EUR", "ecb", ecb, "deposit facility rate", "https://data.ecb.europa.eu/");
      put("GBP", "boe", boe, "Bank Rate", "https://www.bankofengland.co.uk/boeapps/database/");
      if (fed && (today - Date.parse(`${fed.date}T00:00:00Z`)) / 86400_000 <= 10) {
        // The Fed sets a range; its middle stands for the rate in the gap.
        out.USD = { ccy: "USD", bank: "Federal Reserve", rate: (fed.lo + fed.hi) / 2, label: `target range ${fed.lo.toFixed(2)}% to ${fed.hi.toFixed(2)}% (middle used)`, date: fed.date, source: "New York Fed (published with the effective fed funds rate)", url: "https://www.newyorkfed.org/markets/reference-rates/effr" };
      }
      // The other banks' rates are shown whatever their date; the Currencies tab flags one older than the bank's last
      // announcement (macro-markets.ts carryTable) instead of hiding it, because these rates change only at meetings.
      for (const [ccy, r] of Object.entries(more ?? {})) if (r && out[ccy] == null) out[ccy] = r;
      if (!Object.keys(out).length) return null;
      // tabs24: kept in kv, so the next cold server answers with these at once instead of none.
      if (keep) await keep({ value: out, at: now }).catch(() => undefined);
      return out;
    }).catch(() => null);
  const [base, ratesOrLate, kept] = await Promise.all([
    section(items, "fx", deps, now),
    keptRead.then((k) => within(freshRates, deps.waitMs ?? ratesWait(k, now))),
    keptRead,
  ]);
  const rates = pickRates(ratesOrLate === "late" ? "late" : ratesOrLate?.value ? { value: ratesOrLate.value, at: ratesOrLate.at } : null, kept, now);
  const value = rates?.value ?? {};
  // tabs27: a BIS rate dated before the bank's last announcement is shown on its card, but no gap is worked out from it.
  const current = Object.fromEntries(Object.entries(value).filter(([ccy, r]) => !overtaken(r, lastMeeting(ccy, now)) && !(ccy === "CAD" && r && now - Date.parse(`${r.date}T00:00:00Z`) > 11 * 86400_000)));
  // Only a row with no closes needs to know why; the stored checks are read once for those.
  const checks = base.rows.some((r) => r.changes.closes === 0) ? await (deps.sourceChecks ?? realSourceChecks)().catch(() => ({}) as Record<string, SourceCheck>) : {};
  return {
    ...base,
    rows: base.rows.map((r) => ({ ...r, gap: rateGap(r.feed, current), source: checks[r.feed] ?? null })),
    rates: rates?.value ? { value: rates.value, at: iso(rates.at) } : null,
    late: ratesOrLate === "late" ? ["rates"] : [],
  };
}

// ------------------------------------------------------------------ does the source have history? (infra-a, 2026-12-14)
// Seven currencies showed no stored daily closes (tabs3: AMD, AOA, AZN, BAM, CNH, CNHJPY, ERN). Whether Yahoo has any
// history for them is asked from the deployed server only (/api/jobs?infra=fx-check): one chart request each, one at a
// time with a gap, the same host and request shape as the Currencies tab's read. A 403, 418, 429 or 451 stops the
// check there (no retry, no other client). The answers are kept in kv and the rows say "no daily history at the
// source" where Yahoo had none.
export const FX_SOURCE_CHECK: readonly string[] = ["USDAMD=X", "USDAOA=X", "USDAZN=X", "USDBAM=X", "USDCNH=X", "CNHJPY=X", "USDERN=X"];
export const FX_SOURCE_KEY = "fx-source-check";
type KvSql = (strings: TemplateStringsArray, ...values: unknown[]) => Promise<Array<Record<string, unknown>>>;
export async function checkFxSources(
  sql: KvSql,
  deps: { fetch?: (url: string, init?: RequestInit) => Promise<Response>; now?: () => number; gapMs?: number; feeds?: readonly string[] } = {},
): Promise<{ at: string; checks: Record<string, SourceCheck>; stopped: string | null }> {
  const now = deps.now ?? Date.now;
  const get = deps.fetch ?? ((url: string, init?: RequestInit) => fetch(url, init));
  const gap = deps.gapMs ?? 600;
  const at = new Date(now()).toISOString();
  const checks: Record<string, SourceCheck> = {};
  let stopped: string | null = null;
  for (const [i, feed] of (deps.feeds ?? FX_SOURCE_CHECK).entries()) {
    if (i > 0 && gap > 0) await new Promise((r) => setTimeout(r, gap));
    let status: number | null = null;
    let json: unknown = null;
    try {
      const res = await get(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(feed)}?interval=1d&range=2y`, { headers: { Accept: "application/json", "User-Agent": YAHOO_UA }, signal: AbortSignal.timeout(10_000) });
      status = res.status;
      json = res.status === 200 || res.status === 404 ? await res.json().catch(() => null) : null;
    } catch {
      status = null;
    }
    checks[feed] = sourceCheckOf(feed, status, json, at);
    if (checks[feed].refused) {
      stopped = `query1.finance.yahoo.com answered ${status}; the check stopped there`;
      break;
    }
  }
  const kept = await readFxSourceChecks(sql);
  const value = { at, checks: { ...kept, ...checks }, stopped };
  await sql`insert into kv (key, value, at) values (${FX_SOURCE_KEY}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return { at, checks, stopped };
}
export async function readFxSourceChecks(sql: KvSql): Promise<Record<string, SourceCheck>> {
  try {
    const [row] = await sql`select value from kv where key = ${FX_SOURCE_KEY}`;
    const v = row?.value == null ? null : ((typeof row.value === "string" ? JSON.parse(row.value) : row.value) as { checks?: Record<string, SourceCheck> });
    return v?.checks ?? {};
  } catch {
    return {};
  }
}
async function realKeptRates(): Promise<KeptRates | null> {
  if (typeof process === "undefined" || !process.env?.DATABASE_URL) return null;
  const { getSql } = await import("./db.ts");
  const sql = (await getSql()) as unknown as KvSql;
  const [row] = await sql`select value from kv where key = ${FX_RATES_KEY}`;
  const v = row?.value == null ? null : ((typeof row.value === "string" ? JSON.parse(row.value) : row.value) as { value?: KeptRates["value"]; at?: number });
  return v?.value && typeof v.at === "number" ? { value: v.value, at: v.at } : null;
}
async function realKeepRates(v: KeptRates): Promise<void> {
  if (typeof process === "undefined" || !process.env?.DATABASE_URL) return;
  const { getSql } = await import("./db.ts");
  const sql = (await getSql()) as unknown as KvSql;
  await sql`insert into kv (key, value, at) values (${FX_RATES_KEY}, ${JSON.stringify(v)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}
async function realSourceChecks(): Promise<Record<string, SourceCheck>> {
  if (typeof process === "undefined" || !process.env?.DATABASE_URL) return {};
  const { getSql } = await import("./db.ts");
  const r = await memo("fx-source-check", 10 * 60_000, Date.now(), async () => readFxSourceChecks((await getSql()) as unknown as KvSql));
  return r.value ?? {};
}

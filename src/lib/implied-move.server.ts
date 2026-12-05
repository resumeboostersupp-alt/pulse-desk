// "What the options market expects" for one stock's page: for the nearest expiries, the at-the-money straddle and
// the move it leaves room for, the balance of puts against calls, the strikes holding the most contracts, and
// whether the next earnings report falls before each expiry. Display only: nothing here feeds a prediction, a pick
// or a ranking, and no test on this site has checked any of it.
//
// NO NEW HOST AND NO NEW CLIENT. What the site already had, and how this file uses it:
//   data.alpaca.markets  the chain reader in src/lib/outside/alpaca.ts (fetchChain: expiries within 45 days, strikes
//                        within 25% of the price, quotes 15 minutes late, NO open interest). Called here for the one
//                        stock a person opened, at most once an hour per stock, only when the two Alpaca keys are
//                        set, and never while the collector's pause (kv "options-alpaca-pause") is running. A
//                        refusal met here is written to that same pause key with the collector's own lengths (an
//                        hour after a 429, six hours after a 401 or 403), so both stop together.
//   cdn.cboe.com         read only by the collector in src/lib/options-activity.server.ts, whose fetch is private to
//                        that file and which never asks Cboe again after a refusal (kv "options-refusals"). This
//                        file does not ask Cboe. It shows the collector's stored summary (kv "options-chains", up
//                        to 60 watched stocks, one monthly expiry each) when there is no fresh chain.
//   marketdata.theocc.com  not asked here. The stored daily record (estimates rows of kind "options-day") gives
//                        the day's call and put contracts for any stock.
//   earnings date        read from kv "earnings-outlook:<SYM>" only (written by src/lib/earnings-outlook.server.ts
//                        when its card loads); no request is made for it here.
// This file writes two things: its own hourly cache (kv "implied-move:<SYM>") and, on a refusal, the Alpaca pause.
//
// Open interest: Alpaca's free feed carries none, so with an Alpaca chain the open-interest ratio shows "–" and
// the busiest strikes are ranked by the day's volume instead, and the card says so. A chain summary the collector
// stored from Cboe may carry open interest on its largest contracts; that is shown as stored.
import type { Chain, ChainContract, ChainSummary, TopContract } from "./options-activity.ts";
import { isMarketOpen } from "./nyse-calendar.ts";
import { sessionKeepMs } from "./feed-freshness.ts";
import { AlpacaRefused, alpacaKeys, fetchChain, type AlpacaKeys } from "./outside/alpaca.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

/** Key names owned by src/lib/options-activity.server.ts (not imported: that file opens the database on import). */
const ALPACA_PAUSE_KEY = "options-alpaca-pause";
const CHAINS_KEY = "options-chains";
const REFUSALS_KEY = "options-refusals";
const DAY_KIND = "options-day";
const CBOE_HOST = "cdn.cboe.com";
/** The collector's own pause lengths (alpacaPauseMs in options-activity.server.ts). */
const alpacaPauseMs = (status: number) => (status === 429 ? 3600_000 : 6 * 3600_000);
/** A stored chain is reused 10 minutes while the stock session is open and an hour outside it (feed audit 2026-12-05;
 * it was an hour at all times, so a chain from the open could be priced against the afternoon's stock price). */
const KEEP_OPEN_MS = 10 * 60_000;
const KEEP_SHUT_MS = 3600_000;
const SYMBOL = /^[A-Z]{1,5}$/;

export type StrikeCount = { strike: number; calls: number; puts: number; total: number };
export type ExpiryRow = {
  expiry: string;
  /** Calendar days from today to the expiry. */
  days: number;
  /** The at-the-money strike and its straddle (call mid plus put mid); null when neither side has a two-sided quote there. */
  strike: number | null;
  straddle: number | null;
  /** The straddle as a share of the share price, and in dollars a share. */
  move: number | null;
  dollars: number | null;
  callVolume: number | null;
  putVolume: number | null;
  /** Puts divided by calls. */
  putCallVolume: number | null;
  callOi: number | null;
  putOi: number | null;
  putCallOi: number | null;
  /** The strikes holding the most open interest; empty when the source carries none. */
  topOi: StrikeCount[];
  /** The strikes with the most contracts traded today. */
  topVolume: StrikeCount[];
  /** Whether the next earnings report is due on or before this expiry. Null when no date is known. */
  earningsBefore: boolean | null;
};

export type ImpliedMoveView = {
  symbol: string;
  /** "live": a chain read in the last hour. "stored": only what the collector had stored. "none": nothing for this stock. */
  status: "live" | "stored" | "none";
  source: "alpaca" | "cboe" | null;
  /** The share price the moves are measured against, and where it came from. */
  price: number | null;
  priceFrom: "page" | "chain" | null;
  rows: ExpiryRow[];
  /** Only part of the chain was read, so volumes are low. */
  partial: boolean;
  /** The stored largest contracts by volume (from the collector's summary), when that is all there is. */
  largest: TopContract[];
  /** The whole day's contracts for this stock from the stored OCC record. */
  day: { day: string; calls: number; puts: number; putCall: number | null } | null;
  earnings: NextReport | null;
  notes: string[];
  /** When the chain source will be tried again, if it is paused. */
  retryAt: string | null;
  readAt: string | null;
};

export type NextReport = { date: string; timing: string | null };
/**
 * Whether the report comes out while the options are still alive: any day before the expiry, or the expiry day
 * itself unless the report is due after the market closes (stock options stop trading at that close). Null when no date is known.
 */
export const reportBefore = (e: NextReport | null, expiry: string): boolean | null => (!e ? null : e.date < expiry || (e.date === expiry && e.timing !== "after the market closes"));

const ratio = (a: number | null, b: number | null): number | null => (a != null && b != null && b > 0 && Number.isFinite(a / b) ? a / b : null);
const mid = (c: ChainContract | undefined): number | null => (c && c.bid != null && c.ask != null && c.ask > 0 && c.ask >= c.bid ? (c.bid + c.ask) / 2 : null);

function topStrikes(at: ChainContract[], pick: (c: ChainContract) => number | null, n: number): StrikeCount[] {
  const by = new Map<number, StrikeCount>();
  for (const c of at) {
    const v = pick(c);
    if (v == null || !(v > 0)) continue;
    const cell = by.get(c.strike) ?? { strike: c.strike, calls: 0, puts: 0, total: 0 };
    if (c.type === "C") cell.calls += v;
    else cell.puts += v;
    cell.total += v;
    by.set(c.strike, cell);
  }
  return [...by.values()].sort((a, b) => b.total - a.total || a.strike - b.strike).slice(0, n);
}

/**
 * One row for each of the nearest `n` expiries on or after `today`. The at-the-money strike is the one nearest
 * `price` (of the three nearest) where both the call and the put have a two-sided quote. Pure.
 */
export function expiryRows(chain: Chain, price: number, today: string, earnings: NextReport | null, n = 3): ExpiryRow[] {
  if (!(price > 0) || !Number.isFinite(price)) return [];
  const expiries = [...new Set(chain.contracts.map((c) => c.expiry))].filter((e) => /^\d{4}-\d{2}-\d{2}$/.test(e) && e >= today).sort().slice(0, n);
  const hasOi = (rows: ChainContract[]) => rows.some((c) => c.openInterest != null);
  return expiries.map((expiry) => {
    const at = chain.contracts.filter((c) => c.expiry === expiry);
    const strikes = [...new Set(at.map((c) => c.strike))].sort((a, b) => Math.abs(a - price) - Math.abs(b - price) || a - b);
    let strike: number | null = null;
    let straddle: number | null = null;
    for (const s of strikes.slice(0, 3)) {
      const call = mid(at.find((c) => c.strike === s && c.type === "C"));
      const put = mid(at.find((c) => c.strike === s && c.type === "P"));
      if (call == null || put == null || !(call + put > 0)) continue;
      strike = s;
      straddle = call + put;
      break;
    }
    const sum = (type: "C" | "P", pick: (c: ChainContract) => number | null) => at.filter((c) => c.type === type).reduce((a, c) => a + (pick(c) ?? 0), 0);
    const oi = hasOi(at);
    const callVolume = sum("C", (c) => c.volume);
    const putVolume = sum("P", (c) => c.volume);
    const callOi = oi ? sum("C", (c) => c.openInterest) : null;
    const putOi = oi ? sum("P", (c) => c.openInterest) : null;
    return {
      expiry,
      days: Math.round((Date.parse(`${expiry}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400_000),
      strike, straddle,
      move: straddle != null ? straddle / price : null,
      dollars: straddle,
      callVolume, putVolume, putCallVolume: ratio(putVolume, callVolume),
      callOi, putOi, putCallOi: ratio(putOi, callOi),
      topOi: oi ? topStrikes(at, (c) => c.openInterest, 3) : [],
      topVolume: topStrikes(at, (c) => c.volume, 3),
      earningsBefore: reportBefore(earnings, expiry),
    };
  });
}

/** The one row the collector's stored summary can give: its monthly expiry's straddle, measured against the price it was read at. Pure. */
export function storedRow(summary: ChainSummary, today: string, earnings: NextReport | null): ExpiryRow | null {
  const m = summary.move;
  if (!m || !(m.straddle > 0) || !(m.spot > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(m.expiry) || m.expiry < today) return null;
  return {
    expiry: m.expiry, days: Math.round((Date.parse(`${m.expiry}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400_000),
    strike: m.strike, straddle: m.straddle, move: m.straddle / m.spot, dollars: m.straddle,
    callVolume: null, putVolume: null, putCallVolume: null, callOi: null, putOi: null, putCallOi: null, topOi: [], topVolume: [],
    earningsBefore: reportBefore(earnings, m.expiry),
  };
}

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
async function readKv<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return row ? asJson<T>(row.value) : null;
}
async function writeKv(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

export type ImpliedMoveDeps = {
  sql?: Sql | null;
  /** The two Alpaca keys; null means not connected. Left out, the server's environment is read. */
  keys?: AlpacaKeys | null;
  /** The existing chain reader; tests pass a fake. */
  chain?: (symbol: string, keys: AlpacaKeys, today: string) => Promise<{ chain: Chain; truncated: boolean } | null>;
};

type Kept = { at: number; chain: Chain | null; truncated: boolean };
type AlpacaPause = { status: number; at: string; until: string };

/** The card's data for one stock. Never throws. Without the site's store nothing is asked, since no pause could be read. */
export async function loadImpliedMove(symbolIn: string, priceIn: number | null, now: Date = new Date(), deps: ImpliedMoveDeps = {}): Promise<ImpliedMoveView> {
  const symbol = String(symbolIn ?? "").trim().toUpperCase();
  const pagePrice = typeof priceIn === "number" && Number.isFinite(priceIn) && priceIn > 0 ? priceIn : null;
  const view: ImpliedMoveView = { symbol, status: "none", source: null, price: pagePrice, priceFrom: pagePrice != null ? "page" : null, rows: [], partial: false, largest: [], day: null, earnings: null, notes: [], retryAt: null, readAt: null };
  if (!SYMBOL.test(symbol)) return { ...view, notes: ["Not shown: options are listed here for plain stock and fund symbols only."] };
  let sql: Sql | null = deps.sql ?? null;
  if (deps.sql === undefined) {
    try {
      sql = await (await import("@/lib/db")).getSql();
    } catch {
      sql = null;
    }
  }
  if (!sql) return { ...view, notes: ["Not read: the site's store did not answer, so nothing was asked."] };
  const t = now.getTime();
  const today = now.toISOString().slice(0, 10);

  // The next earnings date, from the earnings card's stored read only.
  const outlook = await readKv<{ next?: { date?: unknown; timing?: unknown } | null }>(sql, `earnings-outlook:${symbol}`).catch(() => null);
  const eDate = typeof outlook?.next?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(outlook.next.date) && outlook.next.date >= today ? outlook.next.date : null;
  view.earnings = eDate ? { date: eDate, timing: typeof outlook?.next?.timing === "string" ? outlook.next.timing : null } : null;

  // The whole day's contracts from the stored OCC record.
  try {
    const [row] = await sql<{ slot: string; v: unknown }>`select slot, detail->'v'->(${symbol}::text) as v from estimates where kind = ${DAY_KIND} and subject = 'occ' order by slot desc limit 1`;
    const v = row?.v == null ? null : asJson<unknown>(row.v);
    if (row && Array.isArray(v) && typeof v[0] === "number" && typeof v[1] === "number" && Number.isFinite(v[0]) && Number.isFinite(v[1]) && v[0] + v[1] > 0) view.day = { day: row.slot, calls: v[0], puts: v[1], putCall: ratio(v[1], v[0]) };
  } catch {
    view.day = null;
  }

  // The chain: this file's hourly copy, else one read through the existing Alpaca reader.
  const cacheKey = `implied-move:${symbol}`;
  let kept = await readKv<Kept>(sql, cacheKey).catch(() => null);
  if (kept && !(t - kept.at < sessionKeepMs(t, KEEP_OPEN_MS, KEEP_SHUT_MS))) kept = null;
  if (!kept) {
    const keys = deps.keys !== undefined ? deps.keys : alpacaKeys();
    const pause = await readKv<AlpacaPause>(sql, ALPACA_PAUSE_KEY).catch(() => null);
    const until = pause?.until ? Date.parse(pause.until) : NaN;
    if (!keys) view.notes.push("No live option chain: the site's chain source (Alpaca) is not connected on this server.");
    else if (Number.isFinite(until) && until > t) {
      view.retryAt = new Date(until).toISOString();
      view.notes.push(`The option-chain source turned a request down${pause?.status ? ` (${pause.status})` : ""}, so the site is not asking it for now.`);
    } else {
      try {
        const got = await (deps.chain ?? ((s, k, d) => fetchChain(s, k, d, fetch, 8000)))(symbol, keys, today);
        // Only the nearest three expiries are kept, so the stored copy stays small.
        const near = got ? [...new Set(got.chain.contracts.map((c) => c.expiry))].filter((e) => e >= today).sort().slice(0, 3) : [];
        kept = { at: t, chain: got ? { ...got.chain, contracts: got.chain.contracts.filter((c) => near.includes(c.expiry)) } : null, truncated: got?.truncated ?? false };
        await writeKv(sql, cacheKey, kept).catch(() => undefined);
      } catch (error) {
        if (error instanceof AlpacaRefused) {
          const pauseNow: AlpacaPause = { status: error.status, at: now.toISOString(), until: new Date(t + alpacaPauseMs(error.status)).toISOString() };
          await writeKv(sql, ALPACA_PAUSE_KEY, pauseNow).catch(() => undefined);
          view.retryAt = pauseNow.until;
          view.notes.push(`The option-chain source turned the request down just now (${error.status}), so the site is not asking it for now.`);
        } else view.notes.push("The option-chain source did not answer just now.");
      }
    }
  }

  if (kept?.chain && kept.chain.contracts.length) {
    const price = pagePrice ?? (kept.chain.spot > 0 ? kept.chain.spot : null);
    const rows = price != null ? expiryRows(kept.chain, price, today, view.earnings) : [];
    if (rows.length) {
      const stamped = !!kept.chain.asOf && Number.isFinite(Date.parse(kept.chain.asOf));
      const asOf = stamped ? (kept.chain.asOf as string) : new Date(kept.at).toISOString();
      if (!stamped) view.notes.push("The chain source gave no quote time; the time shown is when the site read it.");
      const age = t - Date.parse(asOf);
      if (isMarketOpen(t) && age > 20 * 60_000) view.notes.push(`These option prices are ${Math.round(age / 60_000)} minutes old while the market is open; the stock price beside them is newer.`);
      if (!rows.some((r) => r.topOi.length)) view.notes.push("This chain source carries no open interest, so the open-interest ratio is blank and the busiest strikes are ranked by today's volume.");
      if (kept.truncated) view.notes.push("Only part of the chain was read, so the volumes are low.");
      return { ...view, status: "live", source: "alpaca", price, priceFrom: pagePrice != null ? "page" : "chain", rows, partial: kept.truncated, readAt: asOf };
    }
  } else if (kept) view.notes.push("The chain source lists no options for this stock in the next 45 days, or has no price for it.");

  // Nothing fresh: what the collector has stored for this stock.
  const stored = (await readKv<Record<string, ChainSummary>>(sql, CHAINS_KEY).catch(() => null))?.[symbol] ?? null;
  const refusals = await readKv<Record<string, { status?: number; at?: string }>>(sql, REFUSALS_KEY).catch(() => null);
  const cboe = refusals?.[CBOE_HOST];
  if (cboe?.at && Number.isFinite(Date.parse(cboe.at))) view.notes.push(`The site's other chain source (Cboe) refused a request on ${cboe.at.slice(0, 10)} and is not asked again until that is cleared by hand.`);
  if (stored && Number.isFinite(Date.parse(stored.at))) {
    const row = storedRow(stored, today, view.earnings);
    const total = stored.calls + stored.puts;
    if (row && !stored.partial && total > 0) {
      // The summary's call and put counts cover the whole chain read, not this expiry alone; shown under the whole-day line instead.
      view.day ??= { day: stored.at.slice(0, 10), calls: stored.calls, puts: stored.puts, putCall: ratio(stored.puts, stored.calls) };
    }
    view.notes.push("Shown from the site's stored chain summary, which keeps one monthly expiry and the largest contracts, not the whole chain.");
    return { ...view, status: row || stored.largest?.length ? "stored" : view.day ? "stored" : "none", source: stored.source ?? "cboe", price: stored.move?.spot ?? pagePrice, priceFrom: stored.move ? "chain" : view.priceFrom, rows: row ? [row] : [], partial: stored.partial === true, largest: Array.isArray(stored.largest) ? stored.largest.slice(0, 5) : [], readAt: stored.at };
  }
  if (view.day) return { ...view, status: "stored", notes: [...view.notes, "No option chain is stored for this stock, so there is no straddle to show: only the day's call and put contracts from the clearing house's daily record."] };
  return { ...view, notes: [...view.notes, "Nothing is stored about this stock's options."] };
}

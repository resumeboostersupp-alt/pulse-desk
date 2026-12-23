// Server side of the option chain view. Reads Alpaca's indicative option feed with the server's keys (never sent to the
// browser), keeps each answer in kv so every viewer shares one read, and refreshes it at most every 15 seconds while
// the market is open (5 minutes otherwise). Two reads:
//   overview  every expiry in the next 120 days, strikes within 6% of the price: the expiry list, the IV term
//             structure and each expiry's straddle move. Kept 60 s in market hours.
//   expiry    one expiry, strikes within 20%: the full ladder with greeks, refreshed every 15 s while someone views
//             it, plus the previous day's open interest from the contracts list (kept 6 hours; it changes once a day).
// A 401/403/429 from the data host pauses every Alpaca chain read (the same "options-alpaca-pause" the collector
// honours); a refusal from the contracts host pauses only open interest. No other host is tried.

import { getSql, type Sql } from "@/lib/db";
import { isMarketOpen } from "@/lib/nyse-calendar";
import { AlpacaRefused, alpacaKeys, fetchStockSnapshots } from "@/lib/outside/alpaca";
import { ALPACA_TRADING_HOST, fetchChainPages, fetchOpenInterest, OPTIONS_FEED_LABEL, withOpenInterest, type LiveContract } from "@/lib/outside/alpaca-options";
import { expiriesOf, termStructure, type TermPoint } from "@/lib/options-chain";
import { plainUnavailable } from "./plain-unavailable.ts";

const PAUSE_KEY = "options-alpaca-pause";
const OI_PAUSE_KEY = "options-alpaca-oi-pause";
export const LIVE_TTL_OPEN_MS = 15_000;
export const OVERVIEW_TTL_OPEN_MS = 60_000;
export const TTL_CLOSED_MS = 5 * 60_000;
export const OI_TTL_MS = 6 * 3600_000;
export const OVERVIEW_DAYS = 120;
export const OVERVIEW_BAND = 0.06;
export const EXPIRY_BAND = 0.2;

type Pause = { status: number; at: string; until: string };
const pauseMs = (status: number) => (status === 429 ? 3600_000 : 6 * 3600_000);

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

async function readKv<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return row ? asJson<T>(row.value) : null;
}

async function writeKv(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

export type ChainView = {
  symbol: string;
  spot: number;
  /** Time of the underlying's last IEX trade, ms. */
  spotAt: number | null;
  spotSource: string;
  feed: string;
  expiries: Array<{ expiry: string; dte: number }>;
  term: TermPoint[];
  expiry: string | null;
  /** The selected expiry's contracts, with open interest where read. */
  contracts: LiveContract[];
  truncated: boolean;
  /** When the server read Alpaca for the selected expiry, ms. */
  readAt: number;
  overviewAt: number;
  openInterest: { readAt: number | null; date: string | null; note: string | null };
  /** How long the server keeps a read before asking Alpaca again, ms. */
  refreshMs: number;
  /** Whether the market was open at the read, and the New York date: the table says why a column is blank. */
  marketOpen?: boolean;
  today?: string;
};

export type ChainLoad = { view: ChainView; unavailable: null } | { view: null; unavailable: string };

type Overview = { symbol: string; spot: number; spotAt: number | null; at: number; term: TermPoint[]; expiries: Array<{ expiry: string; dte: number }> };
type ExpiryRead = { at: number; contracts: LiveContract[]; truncated: boolean };
type OiRead = { at: number; oi: Array<[string, { oi: number; date: string | null }]> };

const nyDate = (ms: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(ms));

async function activePause(sql: Sql, key: string, now: number): Promise<Pause | null> {
  const p = await readKv<Pause>(sql, key);
  return p && Date.parse(p.until) > now ? p : null;
}

async function notePause(sql: Sql, key: string, status: number, now: number) {
  await writeKv(sql, key, { status, at: new Date(now).toISOString(), until: new Date(now + pauseMs(status)).toISOString() } satisfies Pause);
}

/** Symbols the chain view accepts: plain tickers, optionally with a class suffix. */
export function cleanSymbol(raw: unknown): string | null {
  const s = String(raw ?? "").trim().toUpperCase();
  return /^[A-Z]{1,5}(\.[A-Z])?$/.test(s) ? s : null;
}

export async function loadChainView(rawSymbol: string, rawExpiry: string | null, now = Date.now(), fetchImpl: typeof fetch = fetch, sqlIn?: Sql): Promise<ChainLoad> {
  const symbol = cleanSymbol(rawSymbol);
  if (!symbol) return { view: null, unavailable: "Not a stock symbol." };
  const keys = alpacaKeys();
  if (!keys) return { view: null, unavailable: "Alpaca's keys are not set on this server, so no option chain is read." };
  const sql = sqlIn ?? (await getSql());
  const open = isMarketOpen(now);
  const liveTtl = open ? LIVE_TTL_OPEN_MS : TTL_CLOSED_MS;
  const overviewTtl = open ? OVERVIEW_TTL_OPEN_MS : TTL_CLOSED_MS;
  const today = nyDate(now);
  const pause = await activePause(sql, PAUSE_KEY, now);

  // Overview: spot, expiries and the term structure.
  const ovKey = `options-live:${symbol}:overview`;
  let overview = await readKv<Overview>(sql, ovKey);
  if (!overview || now - overview.at > overviewTtl) {
    if (pause) {
      if (!overview) return { view: null, unavailable: `Alpaca paused until ${pause.until.slice(11, 16)} UTC after a ${pause.status}; no stored chain for ${symbol}.` };
    } else {
      try {
        const [q] = await fetchStockSnapshots([symbol], keys, fetchImpl);
        if (!q) {
          if (!overview) return { view: null, unavailable: `Alpaca has no IEX price for ${symbol}, so its chain is not read.` };
        } else {
          const until = new Date(Date.parse(`${today}T00:00:00Z`) + OVERVIEW_DAYS * 86400_000).toISOString().slice(0, 10);
          const got = await fetchChainPages({ symbol, spot: q.price, from: today, until, band: OVERVIEW_BAND }, keys, 4, fetchImpl);
          overview = { symbol, spot: q.price, spotAt: q.asOf, at: now, term: termStructure(got.contracts, q.price, today), expiries: expiriesOf(got.contracts, today).map(({ expiry, dte }) => ({ expiry, dte })) };
          await writeKv(sql, ovKey, overview);
        }
      } catch (error) {
        if (error instanceof AlpacaRefused) await notePause(sql, PAUSE_KEY, error.status, now);
        if (!overview) return { view: null, unavailable: plainUnavailable(error, "Alpaca did not answer.", "options-chain.server.ts") };
      }
    }
  }
  if (!overview.expiries.length) return { view: null, unavailable: `Alpaca listed no option expiries for ${symbol} in the next ${OVERVIEW_DAYS} days.` };

  const expiry = rawExpiry && overview.expiries.some((e) => e.expiry === rawExpiry) ? rawExpiry : overview.expiries[0].expiry;
  const exKey = `options-live:${symbol}:${expiry}`;
  let read = await readKv<ExpiryRead>(sql, exKey);
  if ((!read || now - read.at > liveTtl) && !(await activePause(sql, PAUSE_KEY, now))) {
    try {
      const got = await fetchChainPages({ symbol, spot: overview.spot, expiry, band: EXPIRY_BAND }, keys, 3, fetchImpl);
      read = { at: now, contracts: got.contracts, truncated: got.truncated };
      await writeKv(sql, exKey, read);
    } catch (error) {
      if (error instanceof AlpacaRefused) await notePause(sql, PAUSE_KEY, error.status, now);
    }
  }
  if (!read) return { view: null, unavailable: `No chain for ${symbol} ${expiry} could be read.` };

  // Open interest: the previous day's, from the contracts list, kept six hours.
  const oiKey = `options-oi:${symbol}:${expiry}`;
  let oi = await readKv<OiRead>(sql, oiKey);
  let oiNote: string | null = null;
  const oiPause = await activePause(sql, OI_PAUSE_KEY, now);
  if (!oi || now - oi.at > OI_TTL_MS) {
    if (oiPause) oiNote = `Open interest paused until ${oiPause.until.slice(11, 16)} UTC after a ${oiPause.status} from ${ALPACA_TRADING_HOST}.`;
    else {
      try {
        const map = await fetchOpenInterest(symbol, expiry, overview.spot, EXPIRY_BAND, keys, fetchImpl);
        oi = { at: now, oi: [...map] };
        await writeKv(sql, oiKey, oi);
      } catch (error) {
        if (error instanceof AlpacaRefused) {
          await notePause(sql, OI_PAUSE_KEY, error.status, now);
          oiNote = `${ALPACA_TRADING_HOST} refused the open-interest list (${error.status}); paused.`;
        } else oiNote = "The open-interest list did not answer.";
      }
    }
  }
  const oiMap = new Map(oi?.oi ?? []);
  const contracts = withOpenInterest(read.contracts, oiMap);
  const oiDate = oi?.oi.find(([, v]) => v.date)?.[1].date ?? null;

  // Old cached chains are cleared now and then so kv does not grow with every symbol ever viewed.
  if (Math.random() < 0.05) await sql`delete from kv where (key like 'options-live:%' or key like 'options-oi:%') and at < now() - interval '2 days'`;

  return {
    unavailable: null,
    view: {
      symbol,
      spot: overview.spot,
      spotAt: overview.spotAt,
      spotSource: "Alpaca IEX last trade (IEX only, a few percent of volume)",
      feed: OPTIONS_FEED_LABEL,
      expiries: overview.expiries,
      term: overview.term,
      expiry,
      contracts,
      truncated: read.truncated,
      readAt: read.at,
      overviewAt: overview.at,
      openInterest: { readAt: oi?.at ?? null, date: oiDate, note: oiNote ?? (oiMap.size ? null : "No open interest listed for this expiry.") },
      refreshMs: liveTtl,
      marketOpen: open,
      today,
    },
  };
}

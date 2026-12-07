// Politicians' trades: the whole 2022-2026 House record the history tests were scored on, shipped with the site so
// the tab reads every stored trade (buys AND sales, every asset), not only the reports the daily collector has read
// since it started. Built by scripts/congress-history-build.mjs from the House reports kept under
// data/cache/congress/ (read once, by scripts/congress-history-fetch.mjs) and parsed by the site's own parser; prices
// at the trade date and at the first close after the disclosure come from the same cached daily closes the tests used.
// Nothing here is a live price: the page's "now" prices are always live. THE LAW block in congress-trades.ts applies.
//
// Pure: the compact shape and its reader. The data itself is congress-history-data.ts (generated, server only).
import { amountBounds, type AssetType, type Owner, type TxType } from "./congress-trades.ts";
import type { Who } from "./congress-who.ts";

/** [docId, year, filer as written, stateDst, filingDate, bioguide or null, "t" text | "s" scanned | "u" unreadable] */
export type HistoryFiling = [string, number, string, string, string, string | null, "t" | "s" | "u"];

/**
 * [filing index, n, owner, asset index, ticker, code, assetType, tx, txDate, amount index, description index,
 *  who, why index, pxTrade, spyTrade, pxDisclosed, pxDisclosedDay, spyDisclosed]
 */
export type HistoryRow = [number, number, string, number, string | null, string | null, string, string, string | null, number, number, string, number, number | null, number | null, number | null, string | null, number | null];

export type HistoryData = {
  builtAt: string;
  /** The first and last disclosure dates in the record. */
  from: string;
  to: string;
  /** The newest daily close the stored prices could use. */
  pricesTo: string;
  counts: { reports: number; text: number; scanned: number; unreadable: number; rows: number };
  filings: HistoryFiling[];
  /** bioguide -> [name, party letter] for every matched filer (former members too). */
  members: Record<string, [string, string]>;
  /** Strings used by many rows, stored once. */
  assets: string[];
  amounts: string[];
  texts: string[];
  rows: HistoryRow[];
  /** Committee seats per Congress (mid-Congress lists): congress -> bioguide -> [code, title][]; with the list's day. */
  seats: Record<string, Record<string, Array<[string, string | null]>>>;
  seatDays: Record<string, string>;
  /** Committee and subcommittee names by thomas id (the project's current file plus past ones). */
  committeeNames: Record<string, string>;
};

const OWNER_OF: Record<string, Owner> = { s: "self", p: "spouse", j: "joint", d: "dependent" };
const TYPE_OF: Record<string, AssetType> = { s: "stock", o: "option", f: "fund", b: "bond", c: "crypto", x: "other" };
const TX_OF: Record<string, TxType> = { b: "buy", s: "sell", p: "partial sale", e: "exchange" };
const WHO_OF: Record<string, Who> = { o: "own", s: "spouse", j: "joint", c: "child", m: "managed" };
export const OWNER_CHAR: Record<Owner, string> = { self: "s", spouse: "p", joint: "j", dependent: "d" };
export const TYPE_CHAR: Record<AssetType, string> = { stock: "s", option: "o", fund: "f", bond: "b", crypto: "c", other: "x" };
export const TX_CHAR: Record<TxType, string> = { buy: "b", sell: "s", "partial sale": "p", exchange: "e" };
export const WHO_CHAR: Record<Who, string> = { own: "o", spouse: "s", joint: "j", child: "c", managed: "m" };

/** One stored history row in the database row's shape (column names as congress_trades), plus who-chose. */
export type HistoryRecord = {
  doc_id: string;
  n: number;
  year: number;
  bioguide: string | null;
  filer: string;
  state_dst: string;
  filing_date: string;
  owner: Owner;
  asset: string;
  ticker: string | null;
  ticker_from: string | null;
  code: string | null;
  asset_type: AssetType;
  tx: TxType;
  tx_date: string | null;
  amount: string;
  amount_lo: number | null;
  amount_hi: number | null;
  description: string | null;
  who: Who;
  why: string | null;
  px_trade: number | null;
  spy_trade: number | null;
  px_disclosed: number | null;
  px_disclosed_day: string | null;
  spy_disclosed: number | null;
};

/** Every history row, decoded. */
export function historyRecords(d: HistoryData): HistoryRecord[] {
  return d.rows.map((r) => {
    const f = d.filings[r[0]];
    const amount = d.amounts[r[9]] ?? "";
    const b = amountBounds(amount);
    return {
      doc_id: f[0],
      n: r[1],
      year: f[1],
      bioguide: f[5],
      filer: f[2],
      state_dst: f[3],
      filing_date: f[4],
      owner: OWNER_OF[r[2]] ?? "self",
      asset: d.assets[r[3]] ?? "",
      ticker: r[4],
      ticker_from: r[4] ? "report" : null,
      code: r[5],
      asset_type: TYPE_OF[r[6]] ?? "other",
      tx: TX_OF[r[7]] ?? "exchange",
      tx_date: r[8],
      amount,
      amount_lo: b.lo,
      amount_hi: b.hi,
      description: r[10] >= 0 ? d.texts[r[10]] ?? null : null,
      who: WHO_OF[r[11]] ?? "own",
      why: r[12] >= 0 ? d.texts[r[12]] ?? null : null,
      px_trade: r[13],
      spy_trade: r[14],
      px_disclosed: r[15],
      px_disclosed_day: r[16],
      spy_disclosed: r[17],
    };
  });
}

/** The Congress list that stood for a trade date in the shipped record (mid-Congress lists), or null. */
export function historySeats(d: HistoryData, bioguide: string, congress: number): { day: string; seats: Array<[string, string | null]> } | null {
  const c = d.seats[String(congress)];
  if (!c) return null;
  return { day: d.seatDays[String(congress)] ?? "", seats: c[bioguide] ?? [] };
}

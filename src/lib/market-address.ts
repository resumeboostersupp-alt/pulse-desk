// The market an address asks for (dataaudit W15, 2026-12-12): "/?tab=markets&s=ECVT" once drew SPY's page. Whatever
// leaves the page without an open market, the fallback now reads the address again before it reaches for SPY, and the
// address is never rewritten without the market it asked for. Pure: the caller passes the search string and the path.

import { ADDED_FX, INDEX_AND_YIELD_IDS } from "./market-lists.ts";

export type AskedMarket = { id: string; symbol: string; name: string; kind: "equity" | "crypto" | "fx" | "futures"; price: number; change: number };

const ID = /^[A-Za-z0-9.^=_-]{1,24}$/;

/** The market named by ?s= (with ?k=, ?sym=, ?n=) or by a /s/SYMBOL path; null when the address names none. */
export function askedMarket(search: string, pathname = ""): AskedMarket | null {
  const params = new URLSearchParams(search);
  const fromPath = /^\/s\/([^/]+)\/?$/.exec(pathname)?.[1];
  let id = params.get("s") ?? (fromPath ? decodeURIComponent(fromPath) : null);
  if (!id) return null;
  id = id.trim();
  if (!ID.test(id)) return null;
  const k = params.get("k");
  return { id, symbol: params.get("sym") ?? id, name: params.get("n") ?? id, kind: askedKind(id, k), price: 0, change: 0 };
}

/**
 * The kind an address opens: its ?k=, else the symbol's shape. tabs28: "?k=equity" on an index or a Treasury yield is
 * not taken: the page opened as the board's kind, then again as a stock, and asked for 60 company reads
 * (earnings, filings, options) that no index has.
 */
export function askedKind(id: string, k: string | null): AskedMarket["kind"] {
  const own = kindOfSymbol(id);
  const index = own === "futures" && !id.toUpperCase().endsWith("=F");
  if (k === "equity" && index) return own;
  return k === "crypto" || k === "fx" || k === "futures" || k === "equity" ? k : own;
}

/**
 * The Yahoo symbol a currency's history is read under (tabs3 A3): "EURUSD" and "EURUSD=X" both read "EURUSD=X". The
 * daily chart appended "=X" to whatever id it was given, so an address naming the pair Yahoo's way (/s/EURUSD=X, which
 * kindOfSymbol reads as a currency) asked for "EURUSD=X=X" and showed no chart and no figures ("Upstream 404").
 * `added` is the added pairs' own Yahoo symbols (market-lists ADDED_FX), by id.
 */
export function yahooFxSymbol(id: string, added: ReadonlyMap<string, string>): string {
  const up = id.trim().toUpperCase();
  const base = up.endsWith("=X") ? up.slice(0, -2) : up;
  return added.get(base) ?? added.get(id) ?? `${base}=X`;
}

/** The board's currency-pair ids (no "=X": "EURUSD", "DXY"): the seven majors and every added pair. */
const FX_BOARD_IDS: ReadonlySet<string> = new Set(["EURUSD", "USDJPY", "GBPUSD", "AUDUSD", "USDCHF", "USDCAD", "NZDUSD", ...ADDED_FX.map((x) => x.id.toUpperCase())]);
const INDEX_IDS: ReadonlySet<string> = new Set([...INDEX_AND_YIELD_IDS].map((x) => x.toUpperCase()));

/**
 * A market's kind from its symbol, for an address that does not say (debugall B2): Yahoo's "=F" is a future, "=X" a
 * currency pair, "-USD" a coin. A "^" index, a world index or a Treasury yield is filed with the futures, as the
 * site's own market list files them (market.functions.ts): no company, no earnings (dataaudit2 W2: ^GSPC opened as a
 * stock, with the stock lead, short interest and a stock range written for it). A board currency id ("EURUSD",
 * "DXY") is a currency pair. Anything else opens as a stock page.
 */
export function kindOfSymbol(id: string): AskedMarket["kind"] {
  const s = id.toUpperCase();
  if (s.endsWith("=F")) return "futures";
  if (s.endsWith("=X")) return "fx";
  if (s.endsWith("-USD")) return "crypto";
  if (s.startsWith("^") || INDEX_IDS.has(s)) return "futures";
  if (FX_BOARD_IDS.has(s)) return "fx";
  return "equity";
}

/**
 * The address of a market's page: always the long form with its kind (debugall B1). A /s/^GSPC path answered 307 to
 * itself forever (the router re-encodes "^"), so the site never builds a /s/ link.
 */
export function marketHref(id: string, kind: AskedMarket["kind"] = kindOfSymbol(id)): string {
  return `/?tab=markets&s=${encodeURIComponent(id)}&k=${kind}`;
}

/**
 * tabs10: a US stock's row in the Screener's "Every stock" view (searched by its symbol, any close date), where its
 * BUY / NOT A BUY is the same reading every list shows.
 */
export function screenerHref(symbol: string): string {
  return `/?tab=screener&v=every&q=${encodeURIComponent(symbol.toUpperCase())}&fresh=any`;
}

/** Where a typed short address (/s/SYMBOL) sends the reader: the long address, or the home page for an empty one. */
export function shortAddressTarget(raw: string): string {
  let sym = raw;
  try {
    sym = decodeURIComponent(raw);
  } catch {
    /* a lone % stays as typed */
  }
  sym = sym.trim().toUpperCase().replace(/[^A-Z0-9.^=-]/g, "").slice(0, 20);
  return sym ? marketHref(sym) : "/";
}

/** True when the open market is the one the address asks for, or the address asks for none. */
export function matchesAddress(openId: string | null | undefined, search: string, pathname = ""): boolean {
  const asked = askedMarket(search, pathname);
  return !asked || asked.id === openId;
}

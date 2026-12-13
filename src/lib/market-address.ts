// The market an address asks for (dataaudit W15, 2026-12-12): "/?tab=markets&s=ECVT" once drew SPY's page. Whatever
// leaves the page without an open market, the fallback now reads the address again before it reaches for SPY, and the
// address is never rewritten without the market it asked for. Pure: the caller passes the search string and the path.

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
  return { id, symbol: params.get("sym") ?? id, name: params.get("n") ?? id, kind: k === "crypto" || k === "fx" || k === "futures" || k === "equity" ? k : kindOfSymbol(id), price: 0, change: 0 };
}

/**
 * A market's kind from its symbol's own shape, for an address that does not say (debugall B2): Yahoo's "=F" is a
 * future, "=X" a currency pair, "-USD" a coin; anything else (stocks, funds, "^" indexes) opens as a stock page.
 */
export function kindOfSymbol(id: string): AskedMarket["kind"] {
  const s = id.toUpperCase();
  if (s.endsWith("=F")) return "futures";
  if (s.endsWith("=X")) return "fx";
  if (s.endsWith("-USD")) return "crypto";
  return "equity";
}

/**
 * The address of a market's page: always the long form with its kind (debugall B1). A /s/^GSPC path answered 307 to
 * itself forever (the router re-encodes "^"), so the site never builds a /s/ link.
 */
export function marketHref(id: string, kind: AskedMarket["kind"] = kindOfSymbol(id)): string {
  return `/?tab=markets&s=${encodeURIComponent(id)}&k=${kind}`;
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

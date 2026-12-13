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
  return { id, symbol: params.get("sym") ?? id, name: params.get("n") ?? id, kind: k === "crypto" || k === "fx" || k === "futures" ? k : "equity", price: 0, change: 0 };
}

/** True when the open market is the one the address asks for, or the address asks for none. */
export function matchesAddress(openId: string | null | undefined, search: string, pathname = ""): boolean {
  const asked = askedMarket(search, pathname);
  return !asked || asked.id === openId;
}

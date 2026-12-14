// uiux7 stage B (tabs1-review section 2: "The side list of names ... starts with Hong Kong numbers (0002.HK), not with
// what a reader follows"): the market page's side list opens on the names the reader watches, then US listings, then
// the rest of the world, each part in the board's own order. Nothing is dropped and the filter box still searches all.
// Pure; tested in side-list-order.test.ts.

export type SideQuote = { id: string; symbol: string; kind: "equity" | "crypto" | "fx" | "futures" };

/** A US listing on the board: no exchange suffix (".HK", ".L", ".T") and not an index ("^GSPC"). A class-share dash
 * (BRK-B) is still US. */
export const isUsListing = (symbol: string): boolean => !symbol.startsWith("^") && !/\.[A-Z]{1,4}$/.test(symbol);

/** The side list's groups in order: Watched (any kind, the reader's own order), then Stocks (US first, then the
 * world), Futures, Crypto, FX. A watched name shows once, in Watched. Empty groups are kept so the caller can skip them. */
export function sideListGroups<Q extends SideQuote>(shown: readonly Q[], watchedIds: readonly string[]): Array<[string, Q[]]> {
  const byId = new Map(shown.map((q) => [q.id, q] as const));
  const watched = watchedIds.map((id) => byId.get(id)).filter((q): q is Q => q != null);
  const seen = new Set(watched.map((q) => q.id));
  const rest = shown.filter((q) => !seen.has(q.id));
  const stocks = rest.filter((q) => q.kind === "equity");
  return [
    ["Watched", watched],
    ["Stocks", [...stocks.filter((q) => isUsListing(q.symbol)), ...stocks.filter((q) => !isUsListing(q.symbol))]],
    ["Futures", rest.filter((q) => q.kind === "futures")],
    ["Crypto", rest.filter((q) => q.kind === "crypto")],
    ["FX", rest.filter((q) => q.kind === "fx")],
  ];
}

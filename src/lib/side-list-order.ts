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

/** How many rows each side-list group shows before its "Show all" button (tabs9). */
export const SIDE_GROUP_STEP = 40;

/**
 * tabs9: the side list drew every market on the board (2,485 buttons on every market page, about 7,300 words, each
 * row watched for the price stream). Each group now shows its first `cap` rows, plus the open market wherever it sits,
 * and says how many it holds; a group the reader opened, or any filter typed, shows every row. Pure.
 */
export function capSideGroups<Q extends SideQuote>(groups: ReadonlyArray<[string, Q[]]>, cap: number, opts: { keepId?: string | null; open?: ReadonlySet<string>; all?: boolean } = {}): Array<{ label: string; rows: Q[]; total: number }> {
  return groups.map(([label, rows]) => {
    if (opts.all || opts.open?.has(label) || rows.length <= cap) return { label, rows: [...rows], total: rows.length };
    const head = rows.slice(0, cap);
    const kept = opts.keepId && !head.some((q) => q.id === opts.keepId) ? rows.find((q) => q.id === opts.keepId) : undefined;
    return { label, rows: kept ? [...head, kept] : head, total: rows.length };
  });
}

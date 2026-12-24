// audit17: the pure half of the collector's batched Kalshi read for the outside record (bet-detail.server.ts
// readKalshiBatch, outside-ledger.server.ts markOutside). No imports, so a test reads it without the site's
// aliases.
/** Tickers in one batched request: the settlement graders' size, well inside a reply's 100 and the URL limit. */
export const DETAIL_TICKERS_PER_ASK = 60;
/** A batched read: the markets answered by ticker, the tickers in a batch the exchange answered, and the requests sent. */
export type KalshiBatch = { byId: Map<string, Record<string, unknown>>; answered: Set<string>; refused: boolean; requests: number };

/** The listed outcomes readDetail asks the exchange about for each key (the same rows: by price, at most 60 a question). */
export const DETAIL_TICKERS_SQL = `select k.key, b.id from unnest($2::text[], $3::text[], $4::boolean[]) as k(key, id, field)
  cross join lateral (select id from bets where venue = $1 and ((k.field and event_id = k.id) or (not k.field and id = k.id)) order by price desc nulls last limit 60) b`;

/** The batches a ticker list is asked in, in order, none over `per` and none empty; repeats dropped. */
export function tickerBatches(tickers: readonly string[], per = DETAIL_TICKERS_PER_ASK): string[][] {
  const all = [...new Set(tickers.filter(Boolean))];
  const out: string[][] = [];
  for (let i = 0; i < all.length; i += per) out.push(all.slice(i, i + per));
  return out;
}

/** The reply readDetail would have had for these outcomes, from a batch, or null when the batch did not answer them all. */
export function fromBatch(pre: KalshiBatch | undefined, ids: readonly string[]): { status: number; body: { markets: Array<Record<string, unknown>> } } | null {
  if (!pre || pre.refused || !ids.length || !ids.every((id) => pre.answered.has(id))) return null;
  return { status: 200, body: { markets: ids.map((id) => pre.byId.get(id)).filter((m): m is Record<string, unknown> => m != null) } };
}


/** audit17: the documents already read this run whose series' stored fee is missing or older than `stale`. Pure. */
export function seriesFeesDue(kept: Readonly<Record<string, { at: string }>>, docs: ReadonlyMap<string, unknown> | undefined, stale: number): Array<[string, unknown]> {
  return [...(docs ?? new Map<string, unknown>())].filter(([series, body]) => series && body && !(kept[series] && Date.parse(kept[series].at) > stale));
}

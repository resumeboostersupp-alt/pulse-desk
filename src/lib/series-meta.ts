// The listing facts in Yahoo's daily chart answer, read alongside the bars (market.functions.ts loadSeries). Pure.

/** The listing facts in Yahoo's chart answer: exchange, currency, instrument type and the full-day volume, as given. */
export type SeriesMeta = { exchange: string | null; currency: string | null; type: string | null; volume: number | null; dayHigh: number | null; dayLow: number | null; at: number | null };

/** The listing facts from a Yahoo chart answer's meta block; null when it has none. Pure. */
export function seriesMetaOf(raw: unknown): SeriesMeta | null {
  const m = (raw as { chart?: { result?: Array<{ meta?: Record<string, unknown> }> } })?.chart?.result?.[0]?.meta;
  if (!m || typeof m !== "object") return null;
  const str = (x: unknown) => (typeof x === "string" && x.trim() ? x.trim().slice(0, 40) : null);
  const pos = (x: unknown) => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? x : null);
  const time = pos(m.regularMarketTime);
  return { exchange: str(m.fullExchangeName) ?? str(m.exchangeName), currency: str(m.currency), type: str(m.instrumentType), volume: pos(m.regularMarketVolume), dayHigh: pos(m.regularMarketDayHigh), dayLow: pos(m.regularMarketDayLow), at: time ? time * 1000 : null };
}

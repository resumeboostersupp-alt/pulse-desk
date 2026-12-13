// One reader for a stock's daily closes, with the basis named (datafound stage B, defect D4). Today three bases are
// mixed: raw screen_days rows, closes_daily times its factor, and Yahoo's dividend-adjusted closes in the backtests.
// This reader does not move any consumer (each owner switches with its own change); it says, point by point, which store
// a close came from and on which basis it is.
//
// Proposed system of record (owner decision B1): closes_daily, with its adj_factor. A screen_days day closes_daily does
// not hold is filled from the view screen_days_adj (screen_days times every price_adjustments factor after the day).
//
// Bases:
//   "split"  closes on the newest share basis: closes_daily.close * adj_factor; screen_days_adj.close_adj for a gap.
//   "raw"    the close as first read (closes_daily.close; screen_days.close for a gap). NOT unadjusted: Yahoo's chart
//            is already split-adjusted as of the night it was read; "raw" means "as the site first stored it".
//   "total"  not offered yet: dividends need a basis check against Marketstack's figures first (stage C). Asking for it
//            throws, so nobody reads a total return that was never checked.
type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

export type Basis = "split" | "raw" | "total";
export type ClosePoint = { day: string; close: number; store: "closes_daily" | "screen_days" };

const dayOf = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));

/** Merges two day-sorted series: the first wins on a shared day. Pure; exported for the test. */
export function mergeCloses(primary: readonly ClosePoint[], fill: readonly ClosePoint[]): ClosePoint[] {
  const have = new Set(primary.map((p) => p.day));
  return [...primary, ...fill.filter((p) => !have.has(p.day))].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
}

/** A symbol's closes (the scan's spelling, BRK-B) from `from` to `to`, oldest first. */
export async function closeSeries(sql: Sql, symbol: string, from: string, to: string, basis: Basis = "split"): Promise<ClosePoint[]> {
  if (basis === "total") throw new Error("total-return closes are not offered yet: the dividend basis is unchecked (datafound stage C)");
  type Row = { day: unknown; close: number };
  const long =
    basis === "split"
      ? await sql<Row>`select day, close * adj_factor as close from closes_daily where symbol = ${symbol} and day between ${from}::date and ${to}::date order by day`.catch(() => [] as Row[])
      : await sql<Row>`select day, close from closes_daily where symbol = ${symbol} and day between ${from}::date and ${to}::date order by day`.catch(() => [] as Row[]);
  const scan =
    basis === "split"
      ? await sql<Row>`select day, close_adj as close from screen_days_adj where symbol = ${symbol} and day between ${from}::date and ${to}::date order by day`
      : await sql<Row>`select day, close from screen_days where symbol = ${symbol} and day between ${from}::date and ${to}::date order by day`;
  const p = long.map((r): ClosePoint => ({ day: dayOf(r.day), close: Number(r.close), store: "closes_daily" }));
  const f = scan.map((r): ClosePoint => ({ day: dayOf(r.day), close: Number(r.close), store: "screen_days" }));
  return mergeCloses(p, f).filter((x) => Number.isFinite(x.close) && x.close > 0);
}

/**
 * Every scan symbol's split-basis closes in one read (the feature writer's input): closes_daily times its factor for
 * the window, filled from screen_days_adj. Two aggregated queries, one row per symbol each.
 */
export async function closesForAll(sql: Sql, from: string, to: string): Promise<Map<string, ClosePoint[]>> {
  type Agg = { symbol: string; d: unknown[]; c: number[] };
  const long = await sql<Agg>`select symbol, array_agg(day order by day) as d, array_agg(close * adj_factor order by day) as c from closes_daily where day between ${from}::date and ${to}::date group by symbol`.catch(() => [] as Agg[]);
  const scan = await sql<Agg>`select symbol, array_agg(day order by day) as d, array_agg(close_adj order by day) as c from screen_days_adj where day between ${from}::date and ${to}::date group by symbol`.catch(() => [] as Agg[]);
  const toPts = (a: Agg, store: ClosePoint["store"]) => (a.d ?? []).map((d, i): ClosePoint => ({ day: dayOf(d), close: Number(a.c[i]), store }));
  const out = new Map<string, ClosePoint[]>();
  const scanBy = new Map(scan.map((a) => [a.symbol, toPts(a, "screen_days")]));
  for (const a of long) {
    out.set(a.symbol, mergeCloses(toPts(a, "closes_daily"), scanBy.get(a.symbol) ?? []).filter((x) => Number.isFinite(x.close) && x.close > 0));
    scanBy.delete(a.symbol);
  }
  for (const [s, pts] of scanBy) out.set(s, pts.filter((x) => Number.isFinite(x.close) && x.close > 0));
  return out;
}

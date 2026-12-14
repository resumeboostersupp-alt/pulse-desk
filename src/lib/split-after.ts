// Splits after a price was read (dataaudit5 D6, from dataaudit3 E2 / dataaudit4 M12). A close stored once (a House
// trade's price on its trade date, read from Yahoo's split-adjusted series) is on the share basis of the day it was
// read. A split after that day puts today's price on another basis: "since the trade" on a 2-for-1 would read -50%.
// The stored close is divided by the product of the split factors that took effect after the read and by today.
// Pure: tested in dataaudit5.test.ts.

export type SplitEvent = { day: string; factor: number };

/** The product of split factors (new shares per old: 2 for a 2-for-1, 0.1 for a 1-for-10) with readDay < day <= today. */
export function splitFactorAfter(splits: readonly SplitEvent[] | null | undefined, readDay: string | null, today: string): number {
  if (!splits?.length || !readDay) return 1;
  let f = 1;
  // dataaudit6 G1: two stores can date the same split a day or two apart (Marketstack's ex-date, a Yahoo timestamp):
  // the same factor within SAME_SPLIT_DAYS of one already seen is that split again, not a second one.
  const seen: SplitEvent[] = [];
  const dayMs = (d: string) => Date.parse(`${d}T00:00:00Z`);
  const ok = splits.filter((s) => s && typeof s.day === "string" && Number.isFinite(s.factor) && s.factor > 0 && s.factor !== 1).slice().sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
  for (const s of ok) {
    // The earliest dating of a split stands (Marketstack's is the ex-date); a later twin is skipped.
    if (seen.some((x) => Math.abs(x.factor - s.factor) < 1e-9 && Math.abs(dayMs(x.day) - dayMs(s.day)) <= SAME_SPLIT_DAYS * 86_400_000)) continue;
    seen.push(s);
    if (s.day > readDay && s.day <= today) f *= s.factor;
  }
  return f;
}

/** Days within which the same factor from two stores is one split. */
export const SAME_SPLIT_DAYS = 5;

/**
 * The New York day a stored price was read (dataaudit6 G2): the column's own read time (px_trade_at, migration 0122)
 * when stored, else the row's last pricing (priced_at, which moves when a later column is filled).
 */
export function tradeReadDay(columnAt: string | Date | null | undefined, pricedAt: string | Date | null | undefined): string | null {
  const at = columnAt ?? pricedAt;
  if (at == null) return null;
  const ms = new Date(at).getTime();
  if (!Number.isFinite(ms)) return null;
  const parts: Record<string, string> = {};
  for (const p of NY.formatToParts(new Date(ms))) parts[p.type] = p.value;
  return `${parts.year}-${parts.month}-${parts.day}`;
}

const NY = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" });

/** A stored close on today's share basis; null stays null. */
export const onTodaysBasis = (close: number | null, factor: number): number | null => (close == null || !(factor > 0) ? close : close / factor);

/**
 * dataaudit7 A4 (dataaudit6 left open): the day a row's stored close is on the share basis of. A database row: its
 * column's own read time, else priced_at (G2). A row of the shipped 2022-2026 record carries no read time; its closes
 * come from daily series that end on the record's pricesTo day, so that day is their basis, and a split after it is
 * applied like any other.
 */
export function rowReadDay(source: "store" | "record", columnAt: string | Date | null | undefined, pricedAt: string | Date | null | undefined, recordPricesTo: string | null | undefined): string | null {
  if (source === "record") return recordPricesTo && /^\d{4}-\d{2}-\d{2}/.test(recordPricesTo) ? recordPricesTo.slice(0, 10) : null;
  return tradeReadDay(columnAt, pricedAt);
}

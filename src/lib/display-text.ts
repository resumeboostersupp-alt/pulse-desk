// Small pure text helpers for figures that were printed raw (dataaudit, 2026-12-12). No imports, so any module
// (server or page) can use them.

const MINUS = "−";
const ok = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

/**
 * A stored close for a sentence: two decimals from 20, up to four under it, never the raw float
 * ("close 92.38999938964844" was printed on Stocks › Signals; dataaudit W11).
 */
export function closeText(close: number | null | undefined): string {
  if (!ok(close)) return "–";
  return Math.abs(close).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: Math.abs(close) < 20 ? 4 : 2 });
}

/**
 * A price in dollars, written out: "$1,465" (whole dollars from 1,000), "$77.20", "$0.4321". The totals formatter
 * rounds to thousands ("$1K" for an index at 1,465, "$48K" for Bitcoin; dataaudit W12), which is right for sums of
 * money and wrong for a price.
 */
export function dollarPrice(price: number | null | undefined): string {
  if (!ok(price)) return "–";
  const a = Math.abs(price);
  const d = a >= 1000 ? 0 : a >= 1 ? 2 : 4;
  const text = a.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
  return `${price < 0 && Number(text.replace(/,/g, "")) !== 0 ? MINUS : ""}$${text}`;
}

/**
 * A sum of dollars with its sign in front of the dollar sign and a real minus: "−$4.85B", "$570.9M", "$0"
 * (a dollar sign followed by a hyphen was printed on the Bitcoin page; dataaudit W14).
 */
export function signedDollars(amount: number | null | undefined): string {
  if (!ok(amount)) return "–";
  const a = Math.abs(amount);
  const body = a >= 1e9 ? `${(a / 1e9).toFixed(2)}B` : a >= 1e6 ? `${(a / 1e6).toFixed(1)}M` : a >= 1e3 ? `${(a / 1e3).toFixed(0)}K` : a.toFixed(0);
  return `${amount < 0 && Number(body.replace(/[BMK]/, "")) !== 0 ? MINUS : ""}$${body}`;
}

/** True when a stored verdict or print is older than `maxHours` at `now` (or carries no readable time). */
export function olderThan(at: string | number | null | undefined, maxHours: number, now: number): boolean {
  const t = typeof at === "number" ? at : at ? Date.parse(at) : NaN;
  return !Number.isFinite(t) || now - t > maxHours * 3600_000;
}

/** "3 days", "5 hours", "20 minutes": how old a stored time is, for an "as of … ago" note. */
export function ageWords(at: string | number | null | undefined, now: number): string {
  const t = typeof at === "number" ? at : at ? Date.parse(at) : NaN;
  if (!Number.isFinite(t) || now < t) return "an unknown time";
  const m = (now - t) / 60_000;
  const n = (x: number, w: string) => `${Math.round(x)} ${w}${Math.round(x) === 1 ? "" : "s"}`;
  return m < 90 ? n(Math.max(1, m), "minute") : m < 36 * 60 ? n(m / 60, "hour") : n(m / 1440, "day");
}

/**
 * The note beside this site's own same-day temperature (dataaudit M20): when it was worked out, and, for a day already
 * under way, that it is a forecast while the crowd can see the thermometer ("crowd 57° to 58° >99% · ours 58.1°F").
 */
export function forecastIssueNote(readAt: string | null | undefined, day: string, stationToday: string): string {
  const t = readAt ? Date.parse(readAt) : NaN;
  const at = Number.isFinite(t) ? new Date(t).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " ET" : null;
  const issued = at ? `worked out ${at}` : "time not stored";
  return day <= stationToday ? `${issued}; a forecast, not a reading: the day is under way and the crowd can see the thermometer` : issued;
}

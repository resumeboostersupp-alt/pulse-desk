// How the Kalshi and Polymarket tabs put a figure into words. Pure, so the list row, the opened question and the
// cost calculator cannot word the same figure two ways, and so each rule is tested (bet-format.test.ts).

/** When a question closes, in words: hours or minutes when close, days within two months, else the date (New York). */
export function closesText(iso: string | null, now = Date.now()): string {
  if (!iso) return "No close date";
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "No close date";
  const minutes = (t - now) / 60000;
  // The list leaves out questions past their closing time, but a page left open can outlive one. Polymarket's
  // closing time is an estimate and a question past it can still trade, so this says only that the time has passed.
  if (minutes <= 0) return "Past its closing time";
  if (minutes < 60) return `Closes in ${Math.max(1, Math.round(minutes))} min`;
  const hours = minutes / 60;
  if (hours < 23.5) {
    const h = Math.round(hours);
    return `Closes in ${h} ${h === 1 ? "hour" : "hours"}`;
  }
  const days = hours / 24;
  if (days < 60) {
    const d = Math.max(1, Math.round(days));
    return `Closes in ${d} ${d === 1 ? "day" : "days"}`;
  }
  // e2e2: the New York date, not the UTC one. Kalshi's "by the end of the day" questions close at 11:59 PM Eastern,
  // stored as 03:59 or 04:59 UTC the next day, so the UTC date read a day late ("2027-04-19" for April 18).
  return `Closes ${NY_DAY.format(t)}`;
}
const NY_DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" });

/**
 * A chance as a percentage for a list. Whole points in the middle; one decimal near the ends, so an outcome that is
 * still trading never reads as a flat 0% or 100%, and beyond a tenth of a point it says "under" or "over".
 */
export function chancePct(x: number | null | undefined, fine = false): string {
  if (x == null || !Number.isFinite(x)) return "—";
  if (x < 0.001) return "under 0.1%";
  if (x > 0.999) return "over 99.9%";
  // `fine` (the opened question's table) keeps a decimal below 10 and above 90, where a point is a large share.
  const edge = fine ? 0.1 : 0.01;
  // Rounded the way the prediction box rounds, so the two never differ by a tenth; the bounds above keep it off 0.0 and 100.0.
  if (x < edge || x > 1 - edge) return `${(x * 100).toFixed(1)}%`;
  return `${Math.round(x * 100)}%`;
}

/** Dollars with a thousands separator and cents. */
export function money(x: number): string {
  if (!Number.isFinite(x)) return "—";
  return `$${Math.abs(x).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/**
 * How often a pick at this chance is wrong, in words that never round a real chance of losing down to nothing:
 * "about 5 times in 100", or "about 3 times in 1,000" when it is under one in a hundred.
 */
export function wrongTimes(chance: number): string {
  const lose = Math.min(1, Math.max(0, 1 - chance));
  const per100 = Math.round(lose * 100 + 1e-9);
  if (per100 >= 1) return `about ${per100} ${per100 === 1 ? "time" : "times"} in 100`;
  const per1000 = Math.round(lose * 1000 + 1e-9);
  if (per1000 >= 1) return `about ${per1000} ${per1000 === 1 ? "time" : "times"} in 1,000`;
  return "less than once in 1,000";
}

/**
 * The trading fee on an order of `shares` at `price`, in dollars. Both exchanges charge rate × price × (1 − price) a
 * share. Kalshi rounds the fee on an order up to the next cent; Polymarket's rate is the one it lists for the
 * question (zero where it lists none).
 */
export function orderFee(venue: string, rate: number, price: number, shares: number): number {
  if (!(rate > 0) || !(price > 0 && price < 1) || !(shares > 0)) return 0;
  const raw = rate * shares * price * (1 - price);
  return venue === "kalshi" ? Math.ceil(raw * 100 - 1e-9) / 100 : raw;
}

/** Kalshi's rate when the question carries none (bets.ts kalshiRateOf); Polymarket's highest listed rate (bets-strategy.ts POLY_RATE_CEILING). */
const KALSHI_STANDARD = 0.07;
const POLY_CEILING = 0.05;

/**
 * The rate the stake figures charge (e2e1): the same rate the board and the gaps list charge for the question. Kalshi:
 * its series' stored rate (0 for a fee-free series, 0.035 for S&P and Nasdaq), else the standard 0.07. Polymarket: its
 * listed rate, and an unknown one (null) at its highest listed rate, so the stake's "if right" is never overstated. The
 * calculator charged Kalshi 0.07 whatever the series and an unknown Polymarket fee nothing.
 */
export function stakeFeeRate(venue: string, feeRate: number | null | undefined): number {
  const r = typeof feeRate === "number" && Number.isFinite(feeRate) ? feeRate : null;
  if (venue === "kalshi") return r != null && r >= 0 && r <= 0.2 ? r : KALSHI_STANDARD;
  return r == null ? POLY_CEILING : r > 0 && r < 1 ? r : 0;
}

/** How many times in 100 a share bought at `cost`, with `feePerShare` on top, must win to get its money back. */
export function breakEven(cost: number, feePerShare: number): number {
  return Math.min(100, Math.ceil((cost + Math.max(0, feePerShare)) * 100 - 1e-9));
}

/**
 * When a stored price was read, from the stored list's "YYYY-MM-DD HH:MM" (UTC): the clock time when it is from
 * today, the date as well when it is not, and how long ago once that is an hour or more, so an old stored price
 * never passes for a fresh one.
 */
export function storedWhen(at: string | null | undefined, now = Date.now()): string {
  if (!at) return "the last refresh";
  const t = Date.parse(`${at.slice(0, 16).replace(" ", "T")}:00Z`);
  if (!Number.isFinite(t)) return "the last refresh";
  const today = new Date(now).toISOString().slice(0, 10) === at.slice(0, 10);
  const hours = (now - t) / 3600000;
  const ago = hours >= 48 ? `, ${Math.floor(hours / 24)} days ago` : hours >= 1 ? `, ${Math.floor(hours)} ${Math.floor(hours) === 1 ? "hour" : "hours"} ago` : "";
  return `${today ? at.slice(11, 16) : at.slice(0, 16)} UTC${ago}`;
}

/**
 * The stored list's day move, kept beside a live price only while the live price is within a point of the stored
 * one. Past that the stored move is out of date (Albot vs Loge, 2026-12-02: stored 53 with +27.5 on the day, live
 * 45.5 a minute later with Polymarket's own day move +0.5), so it is dropped rather than shown beside a newer price.
 */
export function moveBesideLive(stored: number | null, live: number | null, change: number | null | undefined): number | null {
  if (change == null) return null;
  if (live == null || stored == null) return change;
  return Math.abs(live - stored) >= 0.01 - 1e-9 ? null : change;
}

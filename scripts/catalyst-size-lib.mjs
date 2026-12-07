// The event building of register entry 2026-12-07-catalyst-size-history, kept apart from the file reading in
// scripts/backtest-catalyst-size.mjs so it can be tested with fixtures (scripts/catalyst-size.test.mjs). The size
// maths itself (score, Spearman, hit rate, the judge) is the site's own: src/lib/catalyst-size.ts.
// Every number here is the register's: change one and it is a new entry.
import { SIZE_RULE, median, reportMove, sampleSd, sizeScore, typicalOf } from "../src/lib/catalyst-size.ts";

export const FIRST_DAY = "2010-01-01";
export const LAST_DAY = "2026-11-27";
export const PLACEBO_SHIFT = 10;

const DAYMS = 86400000;
const dayNum = (d) => Math.round(Date.parse(d + "T00:00:00Z") / DAYMS);

/** Calendar quarter of a day: "2024Q3". */
export const quarterOf = (d) => `${d.slice(0, 4)}Q${Math.floor((Number(d.slice(5, 7)) - 1) / 3) + 1}`;

/** Listings of one symbol (dates, any order) with repeats dropped: a listing within 20 calendar days after an earlier listing of the same symbol. */
export function dropRepeats(dates) {
  const s = [...new Set(dates)].sort();
  return s.filter((d, i) => !(i > 0 && dayNum(d) - dayNum(s[i - 1]) <= SIZE_RULE.repeatDays));
}

/** V at row k: sd of the 20 log returns ending at close[k-1]; needs rows k-21..k-1. */
export function volAt(close, k) {
  const n = SIZE_RULE.volDays;
  if (k - n - 1 < 0) return null;
  const r = [];
  for (let i = k - n; i <= k - 1; i++) {
    const a = close[i - 1], b = close[i];
    if (!(a > 0) || !(b > 0)) return null;
    r.push(Math.log(b / a));
  }
  return sampleSd(r);
}

/**
 * One stock's events. prices: {dates[], close[]} (every row, ascending). Returns every kept listing with its window
 * (k), MOVE, V, the earlier events' M8 and m, the close before, and the placebo move; plus counts of drops.
 */
export function stockEvents(symbol, listingDates, prices) {
  const kept = dropRepeats(listingDates);
  const counts = { listed: new Set(listingDates).size, repeat: new Set(listingDates).size - kept.length, noRow: 0 };
  const at = new Map(prices.dates.map((d, i) => [d, i]));
  const events = [];
  for (const d of kept) {
    const k = at.get(d);
    if (k == null || k < 1 || k + 1 >= prices.dates.length) { counts.noRow++; continue; }
    const move = reportMove(prices.close[k - 1], prices.close[k + 1]);
    if (move == null) { counts.noRow++; continue; }
    const earlier = events.filter((e) => e.k + 1 <= k - 1).map((e) => e.move);
    const { m8, m } = typicalOf(earlier);
    const pk = k + PLACEBO_SHIFT;
    const placebo = pk + 1 < prices.dates.length ? reportMove(prices.close[pk - 1], prices.close[pk + 1]) : null;
    events.push({ symbol, date: d, k, end: prices.dates[k + 1], move, vol: volAt(prices.close, k), m8, m, before: prices.close[k - 1], placebo });
  }
  return { events, counts };
}

/** c_Y for every year in `years`: the median of MOVE / V over events whose window ended before 1 January of Y. */
export function cByYear(events, years) {
  const pairs = events.filter((e) => e.vol != null && e.vol > 0).map((e) => [e.end, e.move / e.vol]).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const out = {};
  for (const Y of years) {
    const cut = `${Y}-01-01`;
    out[Y] = median(pairs.filter((p) => p[0] < cut).map((p) => p[1]));
  }
  return out;
}

/** Scored events with the registered filters; why each other event was dropped is counted. */
export function scoreEvents(events, c) {
  const drop = { tooEarlyOrLate: 0, fewEarlier: 0, noVol: 0, under1: 0 };
  const scored = [];
  for (const e of events) {
    if (e.date < FIRST_DAY || e.date > LAST_DAY) { drop.tooEarlyOrLate++; continue; }
    if (e.m < SIZE_RULE.minEvents) { drop.fewEarlier++; continue; }
    if (e.vol == null || !(e.vol > 0)) { drop.noVol++; continue; }
    if (!(e.before >= SIZE_RULE.minPrice)) { drop.under1++; continue; }
    const cy = c[Number(e.date.slice(0, 4))];
    const score = sizeScore(e.m8, e.m, e.vol, cy);
    if (score == null) { drop.noVol++; continue; }
    scored.push({ ...e, score, group: quarterOf(e.date) });
  }
  return { scored, drop };
}

// formulas2 (brief item 3, owner 2026-12-22: "Let's continue auditing our formulas and data for weaknesses and upgrade
// them"): one rule for a one-session spike, so an unconfirmed spike never sets a high, a low, a range or a usual move.
//
// pipeline12's census (2026-12-22 10:30Z, 24,543 Screener packs) found 1,741 closes more than SPIKE (3) times above or
// below BOTH neighbours: 1,688 with no second store for the day, 9 that another store shows too, 44 newest bars. The
// readers left them in, except where an older filter caught them: the Screener's bars drop a stretch only at 5x and only
// when the next close comes back within 25% (marketstack.ts badRunDays), so a 3x-5x spike, or a larger one whose next
// close does not come back that close, stayed in every figure measured from the pack (the 52-week range and "at a
// 52-week high", the 63-day high and low, the usual move behind "x usual", the indicator facts behind the Signal card).
//
// The rule: an interior close more than SPIKE times above both neighbours, or below both, the same session it is undone
// (pipeline12 spikesOf), is left out of every figure unless another store holds the same close for that session (the
// kept census lists those as confirmed). The newest close has one neighbour only; it is the newest-jump rule's
// (ratings4/newest-jump.ts and pipeline13/price-checks.ts), not this one. Under a cent the same rule holds: a one-tick
// spike is no price level either. Nothing stored is changed: the close is only left out of what is worked out from it.
import { SPIKE, spikesOf } from "../pipeline12/bar-spikes.ts";

export { SPIKE };

/** The days of the interior one-session spikes in a day-sorted series, less those another store confirmed. */
export function spikeDaysOut(days: readonly string[], closes: readonly number[], confirmed: readonly string[] = []): Set<string> {
  const ok = new Set(confirmed);
  const out = new Set<string>();
  for (const s of spikesOf(days, closes)) if (s.after != null && !ok.has(s.day)) out.add(s.day);
  return out;
}

/** The same series with those spikes left out (a new array; the input is not changed). */
export function withoutSpikes<T extends { day: string; close: number }>(bars: readonly T[], confirmed: readonly string[] = []): T[] {
  const out = spikeDaysOut(
    bars.map((b) => b.day),
    bars.map((b) => b.close),
    confirmed,
  );
  return out.size ? bars.filter((b) => !out.has(b.day)) : bars.slice();
}

/** The confirmed spikes as a WITH item `spike_ok (symbol, day)`, read once from kv "pipeline13-price-checks". */
export const SPIKE_OK_WITH = `spike_ok as (
    select e.key as symbol, d.value::date as day
    from kv k cross join lateral jsonb_each(case when jsonb_typeof(k.value -> 'spikesConfirmed') = 'object' then k.value -> 'spikesConfirmed' else '{}'::jsonb end) e
    cross join lateral jsonb_array_elements_text(case when jsonb_typeof(e.value) = 'array' then e.value else '[]'::jsonb end) d
    where k.key = 'pipeline13-price-checks'
  )`;

/**
 * The same rule in SQL, for the readers that walk a stored history in the database (Screen everything's year high, RSI
 * and changes; the Live tab's breadth). `src` is a relation (symbol, day, close); the result keeps those columns, less
 * the spikes. Needs SPIKE_OK_WITH earlier in the same WITH list.
 */
export const SPIKE_FREE_SQL = (src: string): string => `(
    select z.symbol, z.day, z.close from (
      select symbol, day, close,
        lag(close) over (partition by symbol order by day) as p,
        lead(close) over (partition by symbol order by day) as q
      from ${src}
    ) z
    where not (z.p > 0 and z.q > 0 and z.close > 0
               and ((z.close > ${SPIKE} * z.p and z.close > ${SPIKE} * z.q) or (z.close * ${SPIKE} < z.p and z.close * ${SPIKE} < z.q))
               and not exists (select 1 from spike_ok o where o.symbol = z.symbol and o.day = z.day))
  )`;

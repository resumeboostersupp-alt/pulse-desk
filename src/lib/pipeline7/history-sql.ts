// pipeline7 (formulas1 L3): the stored daily history a screen reads, on one share basis, as a WITH list ending in
// `hist (symbol, day, close)`. $1 is the scan's newest session (text), $2 how many calendar days back.
//
// The nightly scan's store (screen_days) holds raw closes and only the sessions since it began, so a split inside the
// window read as a crash and a year was never there. The long store (closes_daily) holds two years with the factor
// that puts each close on today's shares. A stock whose long store reaches the newest session is read from it; any
// other stock from the scan's rows through screen_days_adj (the same rows with the recorded splits applied). The two
// are never mixed within one stock.
//
// formulas2: a one-session spike (a close more than 3x above or below both neighbours, undone the next session) that no
// other store confirms is left out (formulas2/spikes.ts, the one rule every high, low and usual move reads), so it never
// sets the year's high or low, the RSI or a change.
import { SPIKE_FREE_SQL, SPIKE_OK_WITH } from "../formulas2/spikes.ts";

export const HISTORY_WITH = `
  scanned as (select symbol from screen_days where day = $1::date),
  long as (
    select c.symbol, c.day, c.close * c.adj_factor as close from closes_daily c
    where c.day > $1::date - $2::int and c.day <= $1::date and c.symbol in (select symbol from scanned)
  ),
  complete as (select symbol from long group by symbol having max(day) = $1::date),
  hist_raw as (
    select symbol, day, close from long where symbol in (select symbol from complete)
    union all
    select a.symbol, a.day, a.close_adj as close from screen_days_adj a
    where a.day > $1::date - $2::int and a.day <= $1::date and not exists (select 1 from complete f where f.symbol = a.symbol)
  ),
  ${SPIKE_OK_WITH},
  hist as ${SPIKE_FREE_SQL("hist_raw")}`;

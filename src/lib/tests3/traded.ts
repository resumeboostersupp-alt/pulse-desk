// tests3: past tests run again with their price lines ($1, $5) read on prices as they traded, and the check of the answers
// finished tests were marked with. Every figure from traded-results.ts; the older verdicts never move here.
import { tradedResults as T } from "./traded-results.ts";

type Out = { registerId: string; verdict: "descriptive record"; said: string };
const pct = (x: number) => `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(2)}%`;
const n0 = (x: number) => x.toLocaleString("en-US");
const t1 = (x: number) => x.toFixed(1);
const s = T.strict.first.traded, was = T.strict.first.published, b = T.strict.storeSplits.traded;

/** Beside the shown BUY's own past figure, wherever the fuller note stands. */
export const STRICT_TRADED = `With its $5 line read on prices as they really traded, that test gives ${pct(s.spy.mean)} over SPY (t ${t1(s.spy.t)}) and ${pct(s.any.mean)} over stocks as easy to trade (t ${t1(s.any.t)}). Nearly all of the change is one fund on one day, so the answer is the same: it did not pass.`;

type Family = (typeof T.swing.families)[number];
export const swingTraded = (id: string): Family | null => T.swing.families.find((f) => f.id === id) ?? null;
export const swingNote = (id: string): string | null => {
  const f = swingTraded(id);
  return f && `with its $5 line on prices as they really traded: ${pct(f.now.meanExcess)} against SPY a trade (was ${pct(f.was.meanExcess)}), ${n0(f.now.trades)} trades; it still did not pass`;
};
/** Under the table of the five setups: both figures, plainly. */
export const SWING_TRADED = `The setups need a price of $5 or more. The table read that on saved prices, which later share splits had changed. On prices as they really traded, the average trade against SPY is: ${T.swing.families.map((f) => `${f.name} ${pct(f.now.meanExcess)} (was ${pct(f.was.meanExcess)})`).join(", ")}. All five still lose to SPY, and none passes.`;

export const strictTradedLedger = (): Out => ({ registerId: T.strict.registerId, verdict: "descriptive record", said: `The older rule run again on the files we hold today: ${pct(was.spy.mean)} over SPY after costs on the older prices, ${pct(s.spy.mean)} (t ${t1(s.spy.t)}) on prices as they traded; over stocks as easy to trade ${pct(was.any.mean)} and ${pct(s.any.mean)} (t ${t1(s.any.t)}). ${T.strict.moved.leave.under5} of ${n0(T.strict.moved.before)} BUYs left the list and ${T.strict.moved.join.fiveOrMore + T.strict.moved.join.laggardListMoved} joined. Nearly all of the change is one fund that doubled. It still did not pass. Two programs written apart agree.` });
export function olderTradedLedger(): Out {
  const o = T.older.traded.all, p = T.older.published.all;
  return { registerId: T.older.registerId, verdict: "descriptive record", said: `The older stock BUY: ${pct(o.net)} over SPY after costs on prices as they traded (${pct(p.net)} before), ${pct(o.gap)} against any stock (t ${t1(o.t)}): no lead, as before. The five swing setups against SPY: ${T.swing.families.map((f) => `${f.name} ${pct(f.now.meanExcess)} (${pct(f.was.meanExcess)} before)`).join(", ")}. None passes. The stock BUY we show, with splits from our price store as well: ${pct(b.spy.mean)} over SPY. Two programs written apart agree.` };
}
export const answerKeyLedger = (): Out => ({ registerId: T.key.registerId, verdict: "descriptive record", said: `${T.key.agree} of ${T.key.checked} outcomes agree when worked out again from separate files: football and hockey scores, swing trades, dividends, trading days, half days and weather station days all agree. ${T.key.kinds.splits[0] - T.key.kinds.splits[1]} gains that span a share split differ by more than 1 point; each is still on the same side of zero. Our calendar counts two days the exchange shut for mourning (2018-12-05 and 2025-01-09) as trading days; the tests count days by prices, so none is touched. No verdict moves. Bets and player props are not checked, because open tests hold them.` });

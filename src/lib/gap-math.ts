// The arithmetic behind "prices that are provably wrong", kept apart from the fetching so it can be tested.
//
// A gap is real money only after everything that stands between the quote and the payout: both exchanges'
// fees, how many shares actually stand at each price, and what the same money would earn doing nothing
// until the bet settles. Nothing here forecasts anything.

/** One price that can be bought at: what a share costs there and how many stand at it. */
export type Level = { price: number; size: number };
/** One side of a pair. The fee per share is `rate × price × (1 − price)` on both exchanges; Kalshi rounds each order's fee up to the next cent. */
export type Leg = { levels: Level[]; rate: number; roundUp: boolean };
/** Running totals after each stretch of the books: pairs bought, dollars put in (prices and fees), and dollars locked in. */
export type Step = { pairs: number; outlay: number; profit: number };
export type Walk = { pairs: number; outlay: number; fees: number; profit: number; steps: Step[] };

/** A leg's fee on `raw` dollars of rate × price × (1 − price) × shares: Kalshi's rounded up to the cent once an order. */
const orderFee = (leg: Leg, raw: number) => (leg.roundUp ? Math.max(0, Math.ceil(raw * 100 - 1e-9)) / 100 : raw);

/**
 * Buys "yes" down one book and "no" down the other, a pair at a time, for as long as a pair still costs
 * less than the dollar it pays after both fees. Each pair pays exactly one dollar whichever way the
 * question ends, so the profit is the pairs bought less everything paid for them.
 *
 * audit18: the fees are costed at the walked size: each leg is ONE order for all the pairs walked (as the one-winner
 * field is since audit17, bets-strategy.ts fieldAtSets), so Kalshi's round-up to the cent is paid once a leg, on the
 * whole order. Before, each stretch of the books (a new price on either side) was charged as an order of its own and
 * rounded up on its own: a walk across five price levels paid up to five round-ups a leg, which can end a walk early
 * (a stretch "eaten" by its own round-up) and understates what the depth on offer leaves. A stretch is now taken while
 * what it adds to both orders' fees still leaves it paying for itself.
 */
export function walkPair(yes: Leg, no: Leg, maxPairs = Infinity): Walk {
  const sorted = (leg: Leg) => leg.levels.filter((l) => l.price > 0 && l.price < 1 && l.size >= 1).map((l) => ({ price: l.price, size: Math.floor(l.size) })).sort((a, b) => a.price - b.price);
  const a = sorted(yes);
  const b = sorted(no);
  const run: Walk = { pairs: 0, outlay: 0, fees: 0, profit: 0, steps: [] };
  let best: Walk = { pairs: 0, outlay: 0, fees: 0, profit: 0, steps: [] };
  let i = 0;
  let j = 0;
  // Each leg's running rate × price × (1 − price) × shares, for its one order.
  let rawYes = 0;
  let rawNo = 0;
  while (i < a.length && j < b.length) {
    // audit20: the walk goes on while a pair still costs under a dollar BEFORE fees, and keeps the longest run of stretches
    // that locks in the most. It used to stop at the first stretch that did not pay for itself after fees; with Kalshi's
    // round-up to the cent falling on the whole order, a first stretch of one or two pairs at the best price can be eaten
    // by its own round-up while the pairs behind it pay for both (the live check's `sizes`: 23 of 123 cross pairs eaten
    // on one contract and paying on 100 at 13:00Z on 2026-12-24), and the walk said "under one pair pays". Past a pair
    // that costs a dollar or more before fees no later stretch can add anything: both books only get dearer.
    if (!(1 - (a[i].price + b[j].price) > 1e-9)) break;
    // audit22 (register 2026-12-25-audit22-gap-record-at-100): a walk may stop at `maxPairs` pairs, the stretch that
    // crosses it taken in part (the gap record's walk stops at LIST_CONTRACTS, the size the gaps list shows).
    if (run.pairs >= maxPairs) break;
    const take = Math.min(a[i].size, b[j].size, Math.floor(maxPairs - run.pairs));
    const nextYes = rawYes + yes.rate * a[i].price * (1 - a[i].price) * take;
    const nextNo = rawNo + no.rate * b[j].price * (1 - b[j].price) * take;
    // What this stretch adds to the two orders' fees (the round-up falls on the whole order, not on the stretch).
    const fees = orderFee(yes, nextYes) - orderFee(yes, rawYes) + (orderFee(no, nextNo) - orderFee(no, rawNo));
    const cost = take * (a[i].price + b[j].price) + fees;
    run.pairs += take;
    run.outlay += cost;
    run.fees += fees;
    run.profit += take - cost;
    run.steps.push({ pairs: run.pairs, outlay: run.outlay, profit: run.profit });
    if (run.profit > best.profit + 1e-9) best = { ...run, steps: [...run.steps] };
    rawYes = nextYes;
    rawNo = nextNo;
    a[i].size -= take;
    b[j].size -= take;
    if (a[i].size < 1) i += 1;
    if (b[j].size < 1) j += 1;
  }
  return best;
}

/** What a given number of dollars locks in: the walk cut off where the money runs out, read straight along the stretch it stops in. */
export function atStake(steps: Step[], stake: number): Step {
  let before: Step = { pairs: 0, outlay: 0, profit: 0 };
  for (const step of steps) {
    if (step.outlay <= stake) {
      before = step;
      continue;
    }
    const part = (stake - before.outlay) / (step.outlay - before.outlay);
    return { pairs: Math.floor(before.pairs + part * (step.pairs - before.pairs)), outlay: stake, profit: before.profit + part * (step.profit - before.profit) };
  }
  return before;
}

/** What the same dollars would earn left in cash at this yearly rate for this long. */
export const cashEarned = (outlay: number, rate: number, years: number) => outlay * (Math.pow(1 + rate, Math.max(0, years)) - 1);

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const iso = (y: number, m: number, d: number) => (y >= 2020 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31 ? `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}` : null);

/** Every full calendar date written in a piece of rules text, as year-month-day, in order. */
export function datesIn(text: string): string[] {
  const found = new Set<string>();
  const add = (x: string | null) => {
    if (x) found.add(x);
  };
  const month = "(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?";
  for (const m of text.matchAll(new RegExp(`\\b${month}\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`, "gi"))) add(iso(Number(m[3]), MONTHS.indexOf(m[1].toLowerCase().slice(0, 3)) + 1, Number(m[2])));
  for (const m of text.matchAll(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+${month},?\\s+(\\d{4})\\b`, "gi"))) add(iso(Number(m[3]), MONTHS.indexOf(m[2].toLowerCase().slice(0, 3)) + 1, Number(m[1])));
  for (const m of text.matchAll(/\b(20\d{2})-(\d{2})-(\d{2})\b/g)) add(iso(Number(m[1]), Number(m[2]), Number(m[3])));
  return [...found].sort();
}

export type RuleSide = { rules: string; closes: string | null; early?: boolean };

/**
 * Reasons two listings that share their words may still not be one bet. A pair is only a locked-in dollar if
 * both exchanges settle the same way on the same facts; these are the differences a machine can see. An empty
 * list does not prove the rules agree: it says nothing here caught a difference.
 */
/**
 * Whether the two sets of rules name different last dates, and so describe two different bets. "Before 2028" on
 * one exchange and "before 2029" on the other share every word of the question, and buying both sides of that is
 * not a locked-in dollar: an event in between loses both. Such a pair is set aside, with this as the reason.
 */
export function rulesDiffer(kalshi: string, polymarket: string): string | null {
  const k = datesIn(kalshi);
  const p = datesIn(polymarket);
  return k.length && p.length && k.at(-1) !== p.at(-1) ? `the last date in Kalshi's rules is ${k.at(-1)}, in Polymarket's ${p.at(-1)}` : null;
}

export function ruleFlags(kalshi: RuleSide, polymarket: RuleSide): string[] {
  const flags: string[] = [];
  const days = (a: string, b: string) => Math.round(Math.abs(Date.parse(a) - Date.parse(b)) / 86400000);
  if (kalshi.closes && polymarket.closes && days(kalshi.closes, polymarket.closes) > 1) {
    flags.push(`Closing dates are ${days(kalshi.closes, polymarket.closes)} days apart (Kalshi ${kalshi.closes}, Polymarket ${polymarket.closes}).`);
  }
  if (!kalshi.rules || !polymarket.rules) flags.push("One exchange's rules could not be read, so they were not compared.");
  return flags;
}

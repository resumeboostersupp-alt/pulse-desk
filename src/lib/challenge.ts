// A pretend account that follows the one stock rule this site has scored and
// kept, in its most aggressive form that passed: hold the strongest half of
// the past year's top tenth, equally weighted, and re-check once a month. It starts with $1,000 and aims at $1,000,000. No real money moves.
//
// The account is run by the collector, not by hand: it buys what the rule
// names at the last stored close and never looks ahead. Every trade is charged
// a cost so the record is not flattered by free trading.

export const CHALLENGE_START = 1000;
export const CHALLENGE_GOAL = 1_000_000;
/** Charged on the dollar value of every purchase and sale. */
export const CHALLENGE_COST = 0.001;
/**
 * The share of the winners list the account holds, strongest first. Half the
 * list is the strongest twentieth of all stocks: the most aggressive version
 * that still beat the whole list in both halves of history. Narrower ones
 * scored higher and fell further without clearing that bar.
 */
export const CHALLENGE_SHARE = 0.5;

export type Position = { symbol: string; name: string; shares: number; paid: number };
export type Trade = { day: string; symbol: string; side: "buy" | "sell"; shares: number; price: number };
export type Account = {
  /** The session the account was opened at. */
  opened: string;
  /** The month-end ranking the holdings were last set from. */
  asOf: string;
  cash: number;
  positions: Position[];
  /** One point per session: the account's value at that close, and what the same $1,000 would be in every scanned stock held equally. */
  history: Array<{ day: string; value: number; bench?: number }>;
  /** What the account did and when, newest last, in plain words. */
  log?: Array<{ day: string; text: string }>;
  /** Every trade, newest last. Kept to the most recent 400. */
  trades: Trade[];
  /** Dollars paid in trading costs so far. */
  costs: number;
  rebalances: number;
};

export type ListPick = { symbol: string; name: string };
export type Prices = Map<string, number>;

/** What the account is worth at these prices. A position with no price is carried at what was paid. */
export function valueOf(account: Pick<Account, "cash" | "positions">, prices: Prices): number {
  return account.positions.reduce((sum, p) => sum + p.shares * (prices.get(p.symbol) ?? p.paid), account.cash);
}

/**
 * Sets the holdings to an equal share of every pick that has a price, selling
 * what is no longer picked and trimming or adding to the rest. Returns a new
 * account; the one passed in is left alone.
 */
export function rebalance(account: Account, picks: ListPick[], prices: Prices, day: string, asOf: string): Account {
  const wanted = picks.filter((pick) => (prices.get(pick.symbol) ?? 0) > 0);
  if (!wanted.length) return account;
  const total = valueOf(account, prices);
  const held = new Map(account.positions.map((p) => [p.symbol, p]));
  const trades: Trade[] = [];
  let traded = 0;
  // First pass: what trading to the targets would cost, so the targets can be set from what is left.
  const targetBefore = total / wanted.length;
  for (const pick of wanted) traded += Math.abs(targetBefore - (held.get(pick.symbol)?.shares ?? 0) * prices.get(pick.symbol)!);
  for (const p of account.positions) if (!wanted.some((pick) => pick.symbol === p.symbol)) traded += p.shares * (prices.get(p.symbol) ?? p.paid);
  const cost = traded * CHALLENGE_COST;
  const target = (total - cost) / wanted.length;
  const positions: Position[] = [];
  for (const p of account.positions) {
    if (wanted.some((pick) => pick.symbol === p.symbol)) continue;
    trades.push({ day, symbol: p.symbol, side: "sell", shares: p.shares, price: prices.get(p.symbol) ?? p.paid });
  }
  for (const pick of wanted) {
    const price = prices.get(pick.symbol)!;
    const before = held.get(pick.symbol);
    const shares = target / price;
    const change = shares - (before?.shares ?? 0);
    if (Math.abs(change * price) > 0.005) trades.push({ day, symbol: pick.symbol, side: change > 0 ? "buy" : "sell", shares: Math.abs(change), price });
    // The price paid is the average over what was already held and what was added.
    const paid = before && change > 0 ? (before.shares * before.paid + change * price) / shares : before ? before.paid : price;
    positions.push({ symbol: pick.symbol, name: pick.name, shares, paid });
  }
  const sold = account.positions.filter((p) => !wanted.some((pick) => pick.symbol === p.symbol)).length;
  const bought = wanted.filter((pick) => !held.has(pick.symbol)).length;
  const text = account.positions.length
    ? `Re-set to the ${asOf} ranking: sold ${sold} that left, bought ${bought} new, kept and re-weighted ${wanted.length - bought}. Cost $${cost.toFixed(2)}.`
    : `Opened with $${CHALLENGE_START.toLocaleString()} on the ${asOf} ranking: bought ${wanted.length} stocks in equal shares. Cost $${cost.toFixed(2)}.`;
  return {
    ...account,
    asOf,
    cash: 0,
    positions,
    log: [...(account.log ?? []), { day, text }].slice(-200),
    trades: [...account.trades, ...trades].slice(-400),
    costs: account.costs + cost,
    rebalances: account.rebalances + 1,
  };
}

/** A new account, all in cash. */
export function openAccount(day: string): Account {
  return { opened: day, asOf: "", cash: CHALLENGE_START, positions: [], history: [], trades: [], costs: 0, rebalances: 0 };
}

/**
 * Writes the day's value into the history, replacing an earlier mark for the
 * same day. `allMove` is the average stock's move that session; the benchmark
 * starts at the same $1,000 and follows it, so the two lines can be compared.
 */
export function mark(account: Account, prices: Prices, day: string, allMove?: number | null): Account {
  const value = valueOf(account, prices);
  const earlier = account.history.filter((point) => point.day < day);
  const last = earlier.at(-1);
  // The first mark is the starting line. After that the benchmark compounds the average stock's daily move.
  // An account opened before the benchmark existed starts it level at its first mark.
  const before = last ? (last.bench ?? CHALLENGE_START) : null;
  const bench = before == null ? CHALLENGE_START : allMove != null && Number.isFinite(allMove) ? before * (1 + allMove) : before;
  const history = account.history.filter((point) => point.day !== day);
  history.push({ day, value, bench });
  history.sort((a, b) => (a.day < b.day ? -1 : 1));
  return { ...account, history: history.slice(-3000) };
}

/** Years to turn `from` into `to` at a steady yearly growth rate. null when it never gets there. */
export function yearsTo(from: number, to: number, yearly: number): number | null {
  if (!(from > 0) || !(to > from)) return to <= from ? 0 : null;
  if (!(yearly > 0)) return null;
  return Math.log(to / from) / Math.log(1 + yearly);
}

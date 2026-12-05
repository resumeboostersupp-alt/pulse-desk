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
 * The share of the strongest-tenth list the account holds, strongest first. Half the
 * list is the strongest twentieth of all stocks: the most aggressive version
 * that still beat the whole list in both halves of history. Narrower ones
 * scored higher and fell further without clearing that bar.
 */
export const CHALLENGE_SHARE = 0.5;
/**
 * Which rule the account follows.
 *   "funds"    nine broad funds in equal amounts, each held only while above its ten-month average, the rest in cash.
 *              The one rule here that passed its test on data with nothing missing.
 *   "winners"  the strongest half of the strongest-tenth stock list. It passed only on this site's survivor-only history
 *              and failed on complete data, among all stocks and among the biggest companies alone.
 * Changing this takes effect at the account's next monthly re-set.
 */
export const CHALLENGE_RULE: "funds" | "winners" = "funds";

/** `last` is the price the position was last valued at, so a stock with no price today is carried at that and not at what was paid. */
export type Position = { symbol: string; name: string; shares: number; paid: number; last?: number };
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
  /** The rule the holdings were last set by. Absent on accounts opened before there was a choice, which followed the strongest-tenth list. */
  rule?: "funds" | "winners";
  /** Holdings that had no price at the last mark and were carried at their last valued price: stocks that were acquired, delisted or missed by the scan. */
  unpriced?: number;
};

export type ListPick = { symbol: string; name: string };
export type Prices = Map<string, number>;

/** The price a position is valued at: today's if there is one, else the last one it was valued at. */
export const priceOf = (p: Position, prices: Prices) => prices.get(p.symbol) ?? p.last ?? p.paid;

/** What the account is worth at these prices. A position with no price today is carried at its last valued price. */
export function valueOf(account: Pick<Account, "cash" | "positions">, prices: Prices): number {
  return account.positions.reduce((sum, p) => sum + p.shares * priceOf(p, prices), account.cash);
}

/** A stored price and the day's own return disagreeing by more than this is read as a share split, not a move. */
export const SPLIT_GAP = 1.3;

/**
 * Keeps share counts right through stock splits. `moved` is how far each stock
 * actually moved since the account was last valued, as growth (1.02 is +2%),
 * built from each day's own return, which a split does not disturb. When the
 * stored price says something very different, the share count is changed so
 * the position's value follows the real move. A 2-for-1 split halves the
 * price and doubles the shares; nothing is gained or lost.
 */
export function applySplits(account: Account, prices: Prices, moved: Map<string, number>, day: string): Account {
  const fixed: string[] = [];
  const positions = account.positions.map((p) => {
    const price = prices.get(p.symbol);
    const growth = moved.get(p.symbol);
    if (price == null || !(price > 0) || p.last == null || !(p.last > 0) || growth == null || !(growth > 0)) return p;
    const stored = price / p.last;
    if (Math.abs(Math.log(stored / growth)) <= Math.log(SPLIT_GAP)) return p;
    const shares = (p.shares * p.last * growth) / price;
    fixed.push(p.symbol);
    return { ...p, shares, paid: (p.paid * p.shares) / shares };
  });
  if (!fixed.length) return account;
  return { ...account, positions, log: [...(account.log ?? []), { day, text: `Share counts adjusted for a split in ${fixed.join(", ")}. The value of ${fixed.length === 1 ? "that holding" : "those holdings"} is unchanged by it.` }].slice(-200) };
}

/**
 * Sets the holdings to an equal share of every pick that has a price, selling
 * what is no longer picked and trimming or adding to the rest. Returns a new
 * account; the one passed in is left alone.
 */
export function rebalance(account: Account, picks: ListPick[], prices: Prices, day: string, asOf: string, options: { invest?: number; note?: string } = {}): Account {
  // The share of the account to put into the picks; the rest stays in cash.
  const invest = Math.min(1, Math.max(0, options.invest ?? 1));
  const wanted = picks.filter((pick) => (prices.get(pick.symbol) ?? 0) > 0);
  if (!wanted.length) return account;
  const total = valueOf(account, prices);
  const held = new Map(account.positions.map((p) => [p.symbol, p]));
  const trades: Trade[] = [];
  let traded = 0;
  // First pass: what trading to the targets would cost, so the targets can be set from what is left.
  const targetBefore = (total * invest) / wanted.length;
  for (const pick of wanted) traded += Math.abs(targetBefore - (held.get(pick.symbol)?.shares ?? 0) * prices.get(pick.symbol)!);
  for (const p of account.positions) if (!wanted.some((pick) => pick.symbol === p.symbol)) traded += p.shares * priceOf(p, prices);
  const cost = traded * CHALLENGE_COST;
  const target = ((total - cost) * invest) / wanted.length;
  const positions: Position[] = [];
  for (const p of account.positions) {
    if (wanted.some((pick) => pick.symbol === p.symbol)) continue;
    trades.push({ day, symbol: p.symbol, side: "sell", shares: p.shares, price: priceOf(p, prices) });
  }
  for (const pick of wanted) {
    const price = prices.get(pick.symbol)!;
    const before = held.get(pick.symbol);
    const shares = target / price;
    const change = shares - (before?.shares ?? 0);
    if (Math.abs(change * price) > 0.005) trades.push({ day, symbol: pick.symbol, side: change > 0 ? "buy" : "sell", shares: Math.abs(change), price });
    // The price paid is the average over what was already held and what was added.
    const paid = before && change > 0 ? (before.shares * before.paid + change * price) / shares : before ? before.paid : price;
    positions.push({ symbol: pick.symbol, name: pick.name, shares, paid, last: price });
  }
  const sold = account.positions.filter((p) => !wanted.some((pick) => pick.symbol === p.symbol)).length;
  const bought = wanted.filter((pick) => !held.has(pick.symbol)).length;
  const text = account.positions.length
    ? `Re-set to the ${asOf} ranking: sold ${sold} that left, bought ${bought} new, kept and re-weighted ${wanted.length - bought}. Cost $${cost.toFixed(2)}.`
    : `Opened with $${CHALLENGE_START.toLocaleString()} on the ${asOf} ranking: bought ${wanted.length} stocks in equal shares. Cost $${cost.toFixed(2)}.`;
  const said = options.note ? `${options.note} ${text}` : text;
  return {
    ...account,
    asOf,
    cash: (total - cost) * (1 - invest),
    positions,
    log: [...(account.log ?? []), { day, text: said }].slice(-200),
    trades: [...account.trades, ...trades].slice(-400),
    costs: account.costs + cost,
    rebalances: account.rebalances + 1,
  };
}

/** A new account, all in cash. */
export function openAccount(day: string): Account {
  return { opened: day, asOf: "", cash: CHALLENGE_START, positions: [], history: [], trades: [], costs: 0, rebalances: 0 };
}

/** One session's benchmark move, as a fraction (0.01 is +1%). */
export type DayMove = { day: string; move: number };

/**
 * How far the benchmark grew over every session after `after` up to and including `through`, as growth (1.02 is +2%).
 * Each session's move is compounded once, so a session the collector missed is still counted when the next mark is
 * written. null when no move in that stretch is known.
 */
export function benchGrowth(moves: readonly DayMove[], after: string, through: string): number | null {
  let growth = 1;
  let seen = 0;
  const done = new Set<string>();
  for (const m of moves) {
    if (!(m.day > after && m.day <= through) || done.has(m.day) || !Number.isFinite(m.move)) continue;
    done.add(m.day);
    growth *= 1 + m.move;
    seen++;
  }
  return seen ? growth : null;
}

/**
 * Writes the day's value into the history, replacing an earlier mark for the
 * same day. The benchmark starts at the same $1,000 and follows the average
 * holding's move, so the two lines can be compared. `allMove` is either one
 * session's move (the old form, right only when no session was missed) or the
 * list of each session's move, which is compounded over every session since
 * the last mark.
 */
export function mark(account: Account, prices: Prices, day: string, allMove?: number | null | readonly DayMove[]): Account {
  const value = valueOf(account, prices);
  const earlier = account.history.filter((point) => point.day < day);
  const last = earlier.at(-1);
  // The first mark is the starting line. After that the benchmark compounds the average holding's daily moves.
  // An account opened before the benchmark existed starts it level at its first mark.
  const before = last ? (last.bench ?? CHALLENGE_START) : null;
  const growth = Array.isArray(allMove) ? (last ? benchGrowth(allMove as readonly DayMove[], last.day, day) : null) : typeof allMove === "number" && Number.isFinite(allMove) ? 1 + allMove : null;
  const bench = before == null ? CHALLENGE_START : growth != null ? before * growth : before;
  const history = account.history.filter((point) => point.day !== day);
  history.push({ day, value, bench });
  // Remember the price each holding was valued at, for the next day's split check and for days it has no price.
  const positions = account.positions.map((p) => ({ ...p, last: priceOf(p, prices) }));
  const unpriced = account.positions.filter((p) => !prices.has(p.symbol)).length;
  history.sort((a, b) => (a.day < b.day ? -1 : 1));
  return { ...account, positions, unpriced, history: history.slice(-3000) };
}

/** A cash payout by a fund or stock: `perShare` dollars for every share held at the close before `day` (the ex-date). */
export type Distribution = { symbol: string; day: string; perShare: number };

/**
 * Pays the account the dividends and fund distributions it was owed since its last mark. On the ex-date the price
 * falls by the payout; without this the account would lose that amount while its benchmark, built from
 * dividend-adjusted closes, kept it. A position earns a payout when it was held at the last mark and the ex-date
 * falls after that mark and on or before `through`. The cash is credited at once (the real payment comes a few
 * days later; the difference is small and is said in the log).
 */
export function creditDistributions(account: Account, payouts: readonly Distribution[], through: string): Account {
  const since = account.history.at(-1)?.day;
  if (!since || !account.positions.length) return account;
  let paid = 0;
  const who: string[] = [];
  const done = new Set<string>();
  for (const d of payouts) {
    const key = `${d.symbol}|${d.day}`;
    if (done.has(key) || !(d.day > since && d.day <= through) || !(d.perShare > 0) || !Number.isFinite(d.perShare)) continue;
    const held = account.positions.find((p) => p.symbol === d.symbol);
    if (!held || !(held.shares > 0)) continue;
    done.add(key);
    paid += held.shares * d.perShare;
    if (!who.includes(d.symbol)) who.push(d.symbol);
  }
  if (!(paid > 0)) return account;
  const text = `Paid $${paid.toFixed(2)} in dividends from ${who.join(", ")}, added to cash on the ex-date.`;
  return { ...account, cash: account.cash + paid, log: [...(account.log ?? []), { day: through, text }].slice(-200) };
}

/** Years to turn `from` into `to` at a steady yearly growth rate. null when it never gets there. */
export function yearsTo(from: number, to: number, yearly: number): number | null {
  if (!(from > 0) || !(to > from)) return to <= from ? 0 : null;
  if (!(yearly > 0)) return null;
  return Math.log(to / from) / Math.log(1 + yearly);
}

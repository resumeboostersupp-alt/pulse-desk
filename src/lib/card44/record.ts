// card37 to card41: how a made-up $100 went, from cards that are over. Every choice is made here before any real card's end was looked
// at, and was tried on made-up cards only (record.test.ts); a second program (research/card44/second.py) was set beside it.
// - In order of the end. A card counts in full as it was first shown, at its first price and with its fee.
// - A tie that pays half, a game called off, and a card with no answer are left out of every sum and counted beside it, as the
//   register's judges do (kpm157/judge.server.ts).
// - Half-filled: only the shares that were bought count, at their part of the cost, rounded up to the cent. None bought: left out.
// - $100 that runs out: `goneOn` is the first day on which a card cost more than was left. The count goes on below that, as the judge's.
// - A near miss is a loss, like any other. Close losses are told only together with close wins.
// The page uses this shape and, on a kind's day, the judge's own answer (record.server.ts). Pure.
export type End = "won" | "lost" | "tie" | "off" | "none";
export type Ended = { key: string; day: string; endsAt: number; /** a share, with its fee */ cost1: number; shares: number; cost: number; /** bought; absent: all */ filled?: number; end: End; /** how far from the other answer, in goals, points, degrees */ by?: number };
export type Sums = {
  counted: number; left: { tie: number; off: number; none: number; notBought: number };
  start: number; end: number | null; worstFall: number; goneOn: string | null; points: Array<[string, number]>;
  /** won or lost in all with $1 on each card instead */ oneDollar: number | null;
  /** of 1: how many came true, and how many had to for the money back */ came: number | null; needed: number | null;
  longestLosingRun: number;
};
const r4 = (x: number) => Math.round(x * 1e4) / 1e4;
const inOrder = (xs: readonly Ended[]) => [...xs].sort((a, b) => a.endsAt - b.endsAt || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));

export function sumsOf(cards: readonly Ended[], start = 100): Sums {
  const left = { tie: 0, off: 0, none: 0, notBought: 0 }, points: Array<[string, number]> = [];
  let money = start, top = start, worst = 0, goneOn: string | null = null, flat = 0, came = 0, needed = 0, n = 0, run = 0, longest = 0;
  for (const c of inOrder(cards)) {
    if (c.end === "tie" || c.end === "off" || c.end === "none") { left[c.end]++; continue; }
    const shares = Math.min(c.filled ?? c.shares, c.shares);
    if (!(shares > 0)) { left.notBought++; continue; }
    const cost = shares === c.shares ? c.cost : Math.ceil((c.cost * shares * 100) / c.shares - 1e-6) / 100, won = c.end === "won";
    if (goneOn == null && cost > money + 1e-9) goneOn = c.day;
    money += (won ? shares : 0) - cost;
    top = Math.max(top, money);
    worst = Math.max(worst, top - money);
    flat += (won ? 1 : 0) / c.cost1 - 1;
    came += won ? 1 : 0;
    needed += c.cost1;
    n++;
    run = won ? 0 : run + 1;
    longest = Math.max(longest, run);
    const last = points.at(-1);
    if (last?.[0] === c.day) last[1] = r4(money); else points.push([c.day, r4(money)]);
  }
  return { counted: n, left, start, end: n ? r4(money) : null, worstFall: r4(worst), goneOn, points, oneDollar: n ? r4(flat) : null, came: n ? r4(came / n) : null, needed: n ? r4(needed / n) : null, longestLosingRun: longest };
}

/** Losses and wins that were decided by `close` or less. Both, or the losses alone would make the record look better than it was. */
export function nearOnes(cards: readonly Ended[], close: number): { lost: number; won: number } {
  const near = cards.filter((c) => c.by != null && c.by <= close + 1e-9);
  return { lost: near.filter((c) => c.end === "lost").length, won: near.filter((c) => c.end === "won").length };
}

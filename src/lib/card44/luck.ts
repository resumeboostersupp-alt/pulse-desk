// card44, part 4: how big luck is. Only for a kind whose own past numbers are in the register: weather long shots
// (2026-12-31-card13-weather-high-history: 337 picks on past days, 53 came true, 11 cents a share with the fee). The other kinds have
// no such number, and then nothing is said. No card of ours is read. Exact sums; the second program is research/card44/second.py. Pure.
import { PAST } from "../card13/ids.ts";

/** The chance that n bets of the same amount, each won with chance p at `cost` a share, end below where they began. */
export function behindAfter(n: number, p: number, cost: number): number {
  let chance = (1 - p) ** n, sum = 0;
  for (let wins = 0; wins <= n && wins < n * cost - 1e-9; wins++) {
    sum += chance;
    chance *= ((n - wins) / (wins + 1)) * (p / (1 - p));
  }
  return Math.min(1, sum);
}
const nearest = (p: number) => { const of = p < 0.1 ? 100 : 10, n = Math.max(1, Math.round(p * of)); return `${n} ${n === 1 ? "time" : "times"} in ${of}`; };
export const weatherLuck = () => ({ after20: behindAfter(20, PAST.came, PAST.cost), after100: behindAfter(100, PAST.came, PAST.cost) });
export const LUCK_TITLE = "How big is luck?";
export function luckWords(): string[] {
  const x = weatherLuck();
  return [
    "Very big. A good kind of card can lose for a long time. A bad kind can win for a long time.",
    `We have past numbers for one kind only: weather long shots. On past days, ${PAST.picks} picks like them, taken together, made a little money. Suppose the new ones are just as good. After 20 cards, you would still have lost money about ${nearest(x.after20)}. After 100 cards, about ${nearest(x.after100)}.`,
    "So a few wins or losses tell you almost nothing. For the other kinds we have no such numbers yet.",
  ];
}

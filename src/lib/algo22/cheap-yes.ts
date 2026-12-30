// algo22: the arithmetic of 2026-12-01-cheap-yes-forward. Which bets are read is register entry
// 2026-12-29-algo22-cheap-yes-rows: on each exchange the first 300 scored bets to settle, never more. Pure.
//   result     1 less the ask when yes, minus the ask when no; no fee, as the entry says.
//   the word   USABLE at a mean three plain standard errors or more above zero over the 300, else NOT USABLE.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { rd, type OnceCell } from "../algo11/cells.ts";

export const cheapRule = { needs: 300, tBar: 3, since: "2026-12-02", from: 0.02, to: 0.2, hoursBefore: 24 } as const;
export type CheapBet = { price: number; ask: number; yes: boolean; day: string };

const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
export function cheapFigures(bets: readonly CheapBet[]) {
  const d = bets.map((b) => (b.yes ? 1 : 0) - b.ask), n = d.length, m = mean(d);
  const se = m != null && n > 1 ? Math.sqrt(d.reduce((a, x) => a + (x - m) ** 2, 0) / (n - 1) / n) : null;
  return { n, mean: m, se, t: m != null && se ? m / se : null, priced: mean(bets.map((b) => b.price)), asked: mean(bets.map((b) => b.ask)), cameTrue: mean(bets.map((b) => (b.yes ? 1 : 0))) };
}
export function cheapCell(bets: readonly CheapBet[]): OnceCell {
  const f = cheapFigures(bets), enough = f.n >= cheapRule.needs, ok = enough && f.t != null && f.t >= cheapRule.tBar;
  return { rows: f.n, dueDays: new Set(bets.map((b) => b.day)).size, meanD: rd(f.mean, 6), t: rd(f.t, 3), z: null, halves: [], p: null, enough, barsOk: ok, own: { verdict: !enough ? "TOO FEW TO TELL" : ok ? "USABLE" : "NOT USABLE" } };
}

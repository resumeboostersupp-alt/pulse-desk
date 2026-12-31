// kpm159: the second program for "pay up to" and "how much". It shares no line with card.ts: fees from the two exchanges' published
// formulas, the limit found by walking up, the amount found by adding shares one at a time. Used by the test and the count route.
const kalshi = (p: number, n: number, rate: number) => Math.ceil(Number((rate * n * p * (1 - p) * 100).toFixed(6))) / 100;
const poly = (p: number, n: number, rate: number) => Number((n * rate * p * (1 - p)).toFixed(5));
function order(venue: string, p: number, n: number, rate: number | null): number {
  if (venue === "kalshi") return kalshi(p, n, rate != null && rate > 0 && rate < 1 ? rate : 0.07);
  return poly(p, n, rate == null ? 0.05 : rate > 0 && rate < 1 ? rate : 0);
}
const dearer = (venue: string, p: number, n: number, rate: number | null) => { const a = order(venue, p, n, rate), b = order(venue, p, n, null); return a > b ? a : b; };
const share = (venue: string, p: number, rate: number | null) => dearer(venue, p, 100, rate) / 100;

export function limitB(near: number, venue: string, rate: number | null): number | null {
  let best: number | null = null;
  for (let cents = 2; cents <= 95; cents++) if (cents / 100 + share(venue, cents / 100, rate) + 0.02 <= near + 1e-9) best = cents / 100;
  return best;
}
export function amountB(b: { venue: string; price: number; feeRate: number | null; near: number; resting: number }, budget: number, eventLeft: number, dayLeft: number, lossLeft = Infinity): { shares: number; cost: number } {
  const c = b.price + share(b.venue, b.price, b.feeRate), odds = (1 - c) / c;
  // Kelly as (win chance x odds - lose chance) / odds.
  const kelly = (b.near * odds - (1 - b.near)) / odds;
  if (!(budget > 0) || !(kelly > 0)) return { shares: 0, cost: 0 };
  const most = [budget * (b.price <= 0.2 + 1e-9 ? 0.01 : 0.05), (budget * kelly) / 4, eventLeft, dayLeft, lossLeft].reduce((x, y) => (y < x ? y : x));
  let shares = 0, cost = 0;
  while (shares < Math.floor(b.resting)) {
    const n = shares + 1, next = Math.ceil(Number(((n * b.price + dearer(b.venue, b.price, n, b.feeRate)) * 100).toFixed(5))) / 100;
    if (next > most + 1e-9) break;
    [shares, cost] = [n, next];
  }
  return { shares, cost };
}

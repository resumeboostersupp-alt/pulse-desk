// The arithmetic of the forward test 2026-12-02-outside-forward, kept apart from the database so it can be
// tested. An outside source said one chance, the exchange quoted another; the rule below says when that gap is
// wide enough to count as a paper trade, what it cost, and what it paid.

export const THRESHOLD = 0.05;
export const MAX_SPREAD = 0.1;

/** Fee per share for buying at this price. Kalshi rounds the fee on an order up to the cent; a 20-share order is assumed. Polymarket is charged at its highest listed rate. */
export function feeAt(venue: string, price: number): number {
  const raw = (venue === "kalshi" ? 0.07 : 0.05) * price * (1 - price);
  return venue === "kalshi" ? Math.ceil(raw * 20 * 100 - 1e-9) / 100 / 20 : raw;
}

export type Entry = { side: "yes" | "no"; price: number; fee: number; edge: number };

/** The paper trade a mark triggers, or null. `threshold` is the registered 5 points unless a reported-only variant asks otherwise. */
export function entryFor(venue: string, chance: number, bid: number | null, ask: number | null, threshold = THRESHOLD): Entry | null {
  if (bid == null || ask == null || !(bid > 0) || !(ask < 1) || !(ask > bid) || ask - bid > MAX_SPREAD + 1e-9) return null;
  if (!(chance >= 0 && chance <= 1)) return null;
  const yesFee = feeAt(venue, ask);
  const yesEdge = chance - ask - yesFee;
  if (yesEdge >= threshold - 1e-9) return { side: "yes", price: ask, fee: yesFee, edge: yesEdge };
  const noPrice = 1 - bid;
  const noFee = feeAt(venue, noPrice);
  const noEdge = bid - chance - noFee;
  if (noEdge >= threshold - 1e-9) return { side: "no", price: noPrice, fee: noFee, edge: noEdge };
  return null;
}

/** What a paper trade returned per dollar staked once the bet settled. */
export function resultOf(entry: Entry, cameTrue: boolean): number {
  const won = entry.side === "yes" ? cameTrue : !cameTrue;
  return ((won ? 1 : 0) - entry.price - entry.fee) / (entry.price + entry.fee);
}

export type Tally = { entries: number; blocks: number; mean: number; se: number; t: number; won: number; paid: number; fee: number };

/** Mean result with a standard error across blocks (a block is one source's entries on one question). */
export function tally(rows: Array<{ block: string; result: number; won: boolean; price: number; fee: number }>): Tally {
  const n = rows.length;
  const sums = new Map<string, number>();
  const counts = new Map<string, number>();
  for (const r of rows) {
    sums.set(r.block, (sums.get(r.block) ?? 0) + r.result);
    counts.set(r.block, (counts.get(r.block) ?? 0) + 1);
  }
  const base = { entries: n, blocks: sums.size, won: n ? rows.filter((r) => r.won).length / n : 0, paid: n ? rows.reduce((a, r) => a + r.price, 0) / n : 0, fee: n ? rows.reduce((a, r) => a + r.fee, 0) / n : 0 };
  if (sums.size < 3) return { ...base, mean: n ? rows.reduce((a, r) => a + r.result, 0) / n : 0, se: 0, t: 0 };
  const mean = [...sums.values()].reduce((a, b) => a + b, 0) / n;
  let v = 0;
  for (const [block, sum] of sums) v += (sum - mean * (counts.get(block) ?? 0)) ** 2;
  const se = Math.sqrt((v * sums.size) / (sums.size - 1)) / n;
  return { ...base, mean, se, t: se > 0 ? mean / se : 0 };
}

export const NEEDED_BLOCKS = 100;
/** The registered verdict for a tally. */
export function verdictOf(t: Tally): "usable" | "nothing found" | "filling in" {
  if (t.blocks < NEEDED_BLOCKS) return "filling in";
  if (t.t >= 3) return "usable";
  if (t.mean < t.se) return "nothing found";
  return "filling in";
}

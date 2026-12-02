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
/** Amendment 1: with this many settled questions and still no result three standard errors above zero, the answer is no at this size. */
export const STOP_BLOCKS = 300;
/** The registered verdict for a tally. */
export function verdictOf(t: Tally): "usable" | "nothing found" | "filling in" {
  if (t.blocks < NEEDED_BLOCKS) return "filling in";
  if (t.t >= 3) return "usable";
  if (t.mean < t.se || t.blocks >= STOP_BLOCKS) return "nothing found";
  return "filling in";
}

/** Sources whose figure is not a price anyone stands behind, or is known to lean one way: never written to the record. */
// The corrected weather forecast passed its own test against the raw models but not against the market, and may be
// admitted only under a further amendment registered before its first mark.
const NEVER = [/^manifold$/, /^espn-predictor$/, /^open-meteo-ensemble$/, /^open-meteo-corrected$/, /^cboe-/];
const PART_GAME = /spread|handicap|margin|by more than|total|over\/under|combined|half|quarter|period|\b[12]H\b|\b[1-4]Q\b|regulation|race to|first to score/i;
const TOUCH = /\b(hit|reach|touch|dip|fall to|down to|up to)\b/i;
const DEADLINE = /\b(by|before|any month|at any point)\b/i;

/**
 * Amendment 1 of 2026-12-02-outside-forward: whether a read may be written to the forward record. A read is kept
 * out when its chance is not comparable to the exchange's price for that question, so that a loss in the record
 * says something about the source and not about a mismatch.
 */
export function admitMark(read: { id: string; method?: string }, question: { title: string; rules: string; closesAt: string | null }, now: number): boolean {
  const id = read.id;
  const method = read.method ?? "";
  const text = `${question.title} ${question.rules}`;
  if (NEVER.some((re) => re.test(id))) return false;
  if (id.startsWith("deribit-dvol-")) {
    const hours = question.closesAt ? (Date.parse(question.closesAt) - now) / 3600000 : null;
    return !!method && !/doubled/i.test(method) && !TOUCH.test(question.title) && hours != null && hours >= 12;
  }
  if (id === "fed-futures") return /before the decision/i.test(method);
  if (id === "predictit") return !!method;
  if (id.startsWith("espn-")) return !PART_GAME.test(text);
  if (id === "smarkets") return !PART_GAME.test(text);
  // Amendment 3: one sportsbook's current winner line, on the same terms as the two lines above. The twice-weekly
  // soccer file (football-data-*) and Hyperliquid's outcome markets are shown and logged but not scored.
  if (id === "bovada-moneyline") return !PART_GAME.test(text);
  // Amendment 4: the consensus of at least three bookmakers, on the same terms.
  if (id === "the-odds-api") return !PART_GAME.test(text);
  if (id.startsWith("cleveland-") || id === "bls") return !DEADLINE.test(text);
  // Amendment 2: the options-chain reading for coins is a market's own price for the same level and date.
  if (id.startsWith("deribit-options-")) {
    const hours = question.closesAt ? (Date.parse(question.closesAt) - now) / 3600000 : null;
    return !!method && !TOUCH.test(question.title) && hours != null && hours >= 12;
  }
  // Anything else is a model, a base rate or background: shown beside the price, never written to the record.
  return false;
}

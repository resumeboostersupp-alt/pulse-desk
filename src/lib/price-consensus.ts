// One price-validation layer and the consolidated last price (feeds round 4, 2026-12-08). Pure.
//
// THE QUESTION. Several sources carry the same price: for a US stock Alpaca's IEX feed (licensed for display under the
// owner's key), Yahoo's chart feed and Pyth; for a coin its exchange, Kraken and Pyth. Before this each page picked
// its own. Here one rule picks, says which source the figure came from and why, and flags a print that the other
// live sources do not support.
//
// THE RULE (consolidate):
//  1. A print older than the class's limit is "stale" and takes no part (stocks in the session and coins: 15 minutes
//     and 2 minutes; a closed market: any print from the last session counts, so closed stocks are never "stale").
//  2. Consensus of the OTHER fresh prints is their median. A print further from it than the band is "outside". The
//     band is 0.5% for a stock at $5 or more, 1% for coins, 2% under $5 (a one-cent spread on a $0.50 stock is 2%).
//     With one other source the two simply disagree: neither is called wrong, both are shown, and the pick falls to
//     the priority order with the status "disagree". With two or more others that agree among themselves the
//     outlier is REJECTED: it can never be the price shown.
//  3. Among the prints left, the freshest wins; within FRESH_TIE_MS of each other the class's priority order wins
//     (stocks: Alpaca IEX, Pyth, Yahoo - the licensed real-time exchange print first; coins: the coin's own exchange,
//     Kraken, Pyth). The price shown is ONE source's own print, never an average or a mix of two.
//  4. One source only: status "single", and the label says so ("IEX only" when it is Alpaca's IEX print: IEX is one
//     exchange of sixteen, about 2-3% of volume, so its last trade can sit away from the consolidated tape).
// Shown on the page: the chosen source, its time, the others with their gaps, and the reason, in the hover text.
// Disagreements and rejections are kept (table price_checks) so a disagreement rate can be reported and audited.
// Not a forecast and not an input to any score: display only.

export type PriceClass = "stock" | "coin";
export type SourcePrint = {
  /** A short fixed name: "Alpaca (IEX)", "Yahoo", "Pyth", "Coinbase", "Kraken", an exchange's name. */
  source: string;
  price: number;
  /** The print's own time (ms), or null when the source gives none (then it is treated as read at `readAt`). */
  asOf: number | null;
  /** When this site read it (ms). */
  readAt: number;
};

export const STALE_MS: Record<PriceClass, number> = { stock: 15 * 60_000, coin: 2 * 60_000 };
export const FRESH_TIE_MS = 15_000;
export const PRIORITY: Record<PriceClass, readonly string[]> = { stock: ["Alpaca (IEX)", "Pyth", "Yahoo"], coin: ["Coinbase", "Kraken", "Pyth"] };

/** The band around the consensus, as a share of it. */
export function bandFor(cls: PriceClass, price: number): number {
  if (cls === "coin") return 0.01;
  return price < 5 ? 0.02 : 0.005;
}

export function median(xs: readonly number[]): number | null {
  const s = xs.filter((x) => Number.isFinite(x)).slice().sort((a, b) => a - b);
  if (!s.length) return null;
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export type JudgedPrint = SourcePrint & {
  verdict: "chosen" | "agrees" | "disagrees" | "rejected" | "stale" | "not a price" | "after hours";
  /** This print against the median of the other fresh prints, as a share; null when there is no other. */
  gap: number | null;
  ageMs: number | null;
};

export type Consolidated = {
  price: number | null;
  source: string | null;
  asOf: number | null;
  status: "agree" | "disagree" | "single" | "none";
  /** A short label for the row: "Alpaca (IEX), agrees with 2 others", "IEX only", "Yahoo only", "sources disagree". */
  label: string;
  /** One sentence on why this print was chosen. */
  why: string;
  band: number | null;
  prints: JudgedPrint[];
};

const pctText = (x: number) => `${x >= 0 ? "+" : "−"}${(Math.abs(x) * 100).toFixed(Math.abs(x) < 0.001 ? 3 : 2)}%`;

/**
 * The consolidated price from every source's print. `open`: the market is in session (coins: always true); when it
 * is closed no print is stale for age alone.
 */
export function consolidate(prints: readonly SourcePrint[], cls: PriceClass, now: number, open = true, closedAt: number | null = null): Consolidated {
  const judged: JudgedPrint[] = prints.map((p) => {
    const ok = Number.isFinite(p.price) && p.price > 0;
    const t = p.asOf != null && Number.isFinite(p.asOf) ? p.asOf : p.readAt;
    const ageMs = Number.isFinite(t) ? Math.max(0, now - t) : null;
    const stale = ok && open && (ageMs == null || ageMs > STALE_MS[cls]);
    return { ...p, verdict: !ok ? "not a price" : stale ? "stale" : "agrees", gap: null, ageMs };
  });
  // dataaudit5 D4: a closed stock market's figure is its session's close. A print timed more than two minutes after
  // that close (`closedAt`) is an after-hours trade (Alpaca's IEX feed carries them): it takes no part in choosing
  // while a print of the close is there, so the label names the source of the figure the page shows.
  if (!open && cls === "stock" && closedAt != null && Number.isFinite(closedAt)) {
    const late = (p: JudgedPrint) => p.verdict === "agrees" && p.asOf != null && Number.isFinite(p.asOf) && p.asOf > closedAt + 120_000;
    if (judged.some((p) => p.verdict === "agrees" && !late(p))) for (const p of judged) if (late(p)) p.verdict = "after hours";
  }
  const fresh = judged.filter((p) => p.verdict === "agrees");
  if (!fresh.length) {
    const why = judged.length ? "No source has a fresh print: every one is older than the limit or not a price." : "No source answered.";
    return { price: null, source: null, asOf: null, status: "none", label: "no fresh price", why, band: null, prints: judged };
  }
  const band = bandFor(cls, median(fresh.map((p) => p.price)) ?? fresh[0].price);
  // An outlier is rejected only when at least two OTHER sources agree with each other inside the band and it sits
  // outside the band around them.
  for (const p of fresh) {
    const others = fresh.filter((o) => o !== p);
    const m = median(others.map((o) => o.price));
    if (m == null || others.length < 2) continue;
    if (others.every((o) => Math.abs(o.price / m - 1) <= band) && Math.abs(p.price / m - 1) > band) p.verdict = "rejected";
  }
  const usable = fresh.filter((p) => p.verdict !== "rejected");
  const usableMedian = median(usable.map((p) => p.price));
  let disagree = false;
  for (const p of fresh) {
    // A kept print is measured against the other kept prints; a rejected one against the kept prints as a whole.
    const m = p.verdict === "rejected" ? usableMedian : median(usable.filter((o) => o !== p).map((o) => o.price));
    p.gap = m != null ? p.price / m - 1 : null;
    if (p.verdict !== "rejected" && p.gap != null && Math.abs(p.gap) > band) disagree = true;
  }
  if (disagree) for (const p of usable) if (p.gap != null && Math.abs(p.gap) > band) p.verdict = "disagrees";
  const order = PRIORITY[cls];
  const rank = (s: string) => { const i = order.indexOf(s); return i < 0 ? order.length : i; };
  const time = (p: JudgedPrint) => (p.asOf != null && Number.isFinite(p.asOf) ? p.asOf : p.readAt);
  const newest = Math.max(...usable.map(time));
  // The freshest; prints within FRESH_TIE_MS of the newest are a tie, settled by the priority order. When the
  // sources disagree, freshness cannot say who is right, so the priority order alone decides.
  const pool = disagree ? usable : usable.filter((p) => newest - time(p) <= FRESH_TIE_MS);
  const chosen = pool.slice().sort((a, b) => rank(a.source) - rank(b.source) || time(b) - time(a))[0];
  chosen.verdict = "chosen";
  const others = usable.filter((p) => p !== chosen);
  const rejected = fresh.filter((p) => p.verdict === "rejected");
  const only = usable.length === 1 && !rejected.length;
  const status: Consolidated["status"] = only ? "single" : disagree ? "disagree" : "agree";
  const short = chosen.source === "Alpaca (IEX)" ? "IEX" : chosen.source;
  const label = only ? `${short} only` : disagree ? `${chosen.source}; sources disagree` : `${chosen.source}, agrees with ${others.length} other${others.length === 1 ? "" : "s"}`;
  const parts: string[] = [];
  if (only) parts.push(chosen.source === "Alpaca (IEX)" ? "Only Alpaca's IEX print is fresh. IEX is one exchange of sixteen, so its last trade can sit away from the full tape." : `Only ${chosen.source} has a fresh print, so there is nothing to check it against.`);
  else if (disagree) parts.push(`The fresh sources differ by more than the ${(band * 100).toFixed(1)}% band and none can be shown wrong by two others, so ${chosen.source} is shown as the first in the fixed order (${order.join(", ")}).`);
  else parts.push(pool.length > 1 ? `${chosen.source} is first in the fixed order (${order.join(", ")}) among prints within ${FRESH_TIE_MS / 1000} seconds of the newest.` : `${chosen.source} has the newest print.`);
  for (const p of others) if (p.gap != null) parts.push(`${p.source} ${pctText(p.price / chosen.price - 1)} against it.`);
  for (const p of rejected) parts.push(`${p.source} was left out: ${pctText(p.gap ?? 0)} from the other sources, outside the ${(band * 100).toFixed(1)}% band.`);
  for (const p of judged.filter((x) => x.verdict === "after hours")) parts.push(`${p.source}'s ${p.price} is a trade after the close, not the close: it is not the figure shown.`);
  for (const p of judged.filter((x) => x.verdict === "stale")) parts.push(`${p.source} is stale (${Math.round((p.ageMs ?? 0) / 60_000)} minutes old).`);
  return { price: chosen.price, source: chosen.source, asOf: chosen.asOf, status, label, why: parts.join(" "), band, prints: judged };
}

/** The rows worth keeping from one consolidation: every rejected or disagreeing print, with what it was judged against. */
export function checkRows(market: string, c: Consolidated): Array<{ market: string; source: string; price: number; consensus: number; gap: number; band: number; verdict: string; others: Array<{ source: string; price: number }> }> {
  if (c.band == null) return [];
  const fresh = c.prints.filter((p) => p.verdict !== "stale" && p.verdict !== "not a price");
  return c.prints
    .filter((p) => (p.verdict === "rejected" || p.verdict === "disagrees" || (p.verdict === "chosen" && c.status === "disagree")) && p.gap != null)
    .map((p) => ({ market, source: p.source, price: p.price, consensus: p.price / (1 + p.gap!), gap: p.gap!, band: c.band!, verdict: p.verdict, others: fresh.filter((o) => o !== p).map((o) => ({ source: o.source, price: o.price })) }));
}

/** The share of checks (with two or more fresh sources) in which a print disagreed or was rejected. Null with no checks. */
export function disagreementRate(checks: number, flagged: number): number | null {
  return checks > 0 ? Math.min(1, Math.max(0, flagged / checks)) : null;
}

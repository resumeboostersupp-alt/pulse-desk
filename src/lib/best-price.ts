// The fee-aware best-price table (picks round 2026-12-08; advantage map section 2.2): for a question listed on both
// exchanges, what each side costs on each venue after that venue's fee, which venue is cheaper, and whether the two
// listings settle on the same source. Arithmetic on stored quotes, not a forecast: nothing here is tested or badged,
// and every figure carries the time its quote was stored. Fees are bet-value.ts feePerShare, the one fee rule on the
// site; the pair figure equals bet-value.ts pairAfterFees (tested). Pure.
import { noPrice } from "./bet-format-num.ts";
import { feePerShare } from "./bet-value.ts";

export type VenueQuote = { venue: "kalshi" | "polymarket"; id: string; url: string; bid: number | null; ask: number | null; bidSize: number | null; askSize: number | null; feeRate: number | null; settles: string; closesAt: string | null; seenAt: string | null };
export type SideCost = { venue: "kalshi" | "polymarket"; price: number; fee: number; cost: number; size: number | null };
export type RuleCheck = {
  /** same: both listings name the same source. different: they name different ones. unknown: one or both name none. */
  source: "same" | "different" | "unknown";
  /** Hours between the two listings' closes; null when one has none. */
  closeGapHours: number | null;
  /** True when a gap between the two cannot be read as a lock-in: the rules differ or cannot be compared. */
  differs: boolean;
  notes: string[];
};
export type PriceRow = {
  key: string;
  title: string;
  kalshi: VenueQuote;
  polymarket: VenueQuote;
  yes: { kalshi: SideCost | null; polymarket: SideCost | null; best: "kalshi" | "polymarket" | null; saving: number | null };
  no: { kalshi: SideCost | null; polymarket: SideCost | null; best: "kalshi" | "polymarket" | null; saving: number | null };
  /** $1 less the cheapest Yes on one venue plus No on the other, after both fees; above zero reads as a gap. */
  pairAfterFees: number | null;
  rules: RuleCheck;
  /** What a positive pair figure may be called. */
  gapLabel: "none" | "gap, same source named" | "not a lock-in: the rules differ" | "not a lock-in: rules not comparable";
  /** Bookmakers' chance for Yes with the margin removed, where stored: a reference, not a price that can be bought here. */
  books: { chance: number; source: string; asOf: string | null } | null;
  /** Earlier sightings of a gap on this pair (arb_sightings). */
  sightings: { spells: number; lastSeen: string | null; best: number | null } | null;
  /** The older of the two quotes. */
  asOf: string | null;
};

const ok = (x: number | null): x is number => x != null && Number.isFinite(x) && x > 0 && x < 1;

/** What buying one share of a side costs on a venue: the ask for Yes, 1 - bid for No, plus that venue's fee. */
export function sideCost(q: VenueQuote, side: "yes" | "no"): SideCost | null {
  const price = side === "yes" ? q.ask : q.bid == null ? null : noPrice(q.bid);
  if (!ok(price)) return null;
  const fee = feePerShare(q.venue, price, q.feeRate);
  return { venue: q.venue, price, fee, cost: price + fee, size: side === "yes" ? q.askSize : q.bidSize };
}

const STOP = new Set(["the", "of", "and", "a", "an", "to", "by", "as", "on", "for", "in", "at", "per", "from", "www", "com", "org", "gov", "net", "https", "http", "official", "data", "website", "site", "report", "reports", "reported"]);

/** The words of a settlement source that identify it: lower case, no punctuation, domains split, filler dropped. */
export function sourceWords(s: string): string[] {
  return [...new Set(s.toLowerCase().replace(/[^a-z0-9]+/g, " ").split(" ").filter((w) => w.length > 1 && !STOP.has(w)))];
}

/** Two names of the same source: one's identifying words sit inside the other's, or they read the same once joined ("Federal Reserve" and "federalreserve.gov"). */
export function sameSource(a: string, b: string): boolean {
  const wa = sourceWords(a);
  const wb = sourceWords(b);
  if (!wa.length || !wb.length) return false;
  const ja = wa.join("");
  const jb = wb.join("");
  if (ja === jb || ja.includes(jb) || jb.includes(ja)) return true;
  const [small, big] = wa.length <= wb.length ? [wa, new Set(wb)] : [wb, new Set(wa)];
  return small.every((w) => big.has(w));
}

/** Whether two listings of "the same" question settle the same way, as far as the stored text and closes can say. */
export function compareRules(k: Pick<VenueQuote, "settles" | "closesAt">, p: Pick<VenueQuote, "settles" | "closesAt">): RuleCheck {
  const ks = (k.settles ?? "").trim();
  const ps = (p.settles ?? "").trim();
  const notes: string[] = [];
  let source: RuleCheck["source"];
  if (!ks || !ps) {
    source = "unknown";
    notes.push(!ks && !ps ? "Neither listing names its settlement source." : `${!ks ? "Kalshi's" : "Polymarket's"} listing names no settlement source.`);
  } else if (sameSource(ks, ps)) source = "same";
  else {
    source = "different";
    notes.push(`Different sources named: Kalshi "${ks}", Polymarket "${ps}".`);
  }
  const kc = k.closesAt ? Date.parse(k.closesAt) : NaN;
  const pc = p.closesAt ? Date.parse(p.closesAt) : NaN;
  const closeGapHours = Number.isFinite(kc) && Number.isFinite(pc) ? Math.abs(kc - pc) / 3600000 : null;
  if (closeGapHours != null && closeGapHours > 24) notes.push(`The two close ${closeGapHours >= 48 ? `${Math.round(closeGapHours / 24)} days` : `${Math.round(closeGapHours)} hours`} apart.`);
  return { source, closeGapHours, differs: source !== "same" || (closeGapHours != null && closeGapHours > 24), notes };
}

function best(k: SideCost | null, p: SideCost | null): { best: "kalshi" | "polymarket" | null; saving: number | null } {
  if (!k && !p) return { best: null, saving: null };
  if (!k || !p) return { best: (k ?? p)!.venue, saving: null };
  return k.cost <= p.cost ? { best: "kalshi", saving: p.cost - k.cost } : { best: "polymarket", saving: k.cost - p.cost };
}

export function priceRow(input: { key: string; title: string; kalshi: VenueQuote; polymarket: VenueQuote; books?: PriceRow["books"]; sightings?: PriceRow["sightings"] }): PriceRow {
  const { kalshi: k, polymarket: p } = input;
  const yes = { kalshi: sideCost(k, "yes"), polymarket: sideCost(p, "yes") };
  const no = { kalshi: sideCost(k, "no"), polymarket: sideCost(p, "no") };
  const ways = [yes.kalshi && no.polymarket ? 1 - (yes.kalshi.cost + no.polymarket.cost) : null, yes.polymarket && no.kalshi ? 1 - (yes.polymarket.cost + no.kalshi.cost) : null].filter((x): x is number => x != null);
  const pair = ways.length ? Math.max(...ways) : null;
  const rules = compareRules(k, p);
  const gapLabel: PriceRow["gapLabel"] = pair == null || pair <= 0.001 ? "none" : rules.source === "different" || (rules.closeGapHours != null && rules.closeGapHours > 24) ? "not a lock-in: the rules differ" : rules.source === "unknown" ? "not a lock-in: rules not comparable" : "gap, same source named";
  const times = [k.seenAt, p.seenAt].filter((x): x is string => !!x).sort();
  return { key: input.key, title: input.title, kalshi: k, polymarket: p, yes: { ...yes, ...best(yes.kalshi, yes.polymarket) }, no: { ...no, ...best(no.kalshi, no.polymarket) }, pairAfterFees: pair, rules, gapLabel, books: input.books ?? null, sightings: input.sightings ?? null, asOf: times[0] ?? null };
}

/** Gaps first (largest), then the largest saving from choosing the cheaper venue. */
export function sortPriceRows(rows: readonly PriceRow[]): PriceRow[] {
  const save = (r: PriceRow) => Math.max(r.yes.saving ?? 0, r.no.saving ?? 0);
  return [...rows].sort((a, b) => Math.max(b.pairAfterFees ?? -1, 0) - Math.max(a.pairAfterFees ?? -1, 0) || save(b) - save(a) || (a.key < b.key ? -1 : 1));
}

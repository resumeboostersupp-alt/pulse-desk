// The "outside view" of one bet and whether it matches the market (betsmedia3, 2026-12-12). Pure.
//
// One number, where the stored outside readings allow one: a CONSENSUS CHANCE for the card's focus outcome from the
// sources that price the SAME question (other venues' prices, and the forecasts and models the site already works
// out), set beside the market's own chance. The weighting below was written down BEFORE any outcome was looked at
// and is fixed; a change to it is a new version and a new registered test, never an edit.
//
// WEIGHT of one same-question source = kind x recency x liquidity (OUTSIDE_VIEW_RULE):
//   kind       the other exchange (real money, an order book)                         1.0
//              a reference: a forecast or model worked out for this outcome            1.0 when its registered test
//                                                                                     passed, 0.6 while untested
//              a real-money crowd with small position limits (PredictIt)               0.7
//              a play-money crowd (Manifold)                                           0.4
//   recency    the figure's own time: within 6 hours 1.0, a day 0.75, three days 0.4, older 0.15 (and marked stale);
//              no time given 0.5
//   liquidity  crowds only, where the trader count is stored: sqrt(traders / 100), between 0.3 and 1
// Two markets on one venue are ONE source (the heavier stands). A PROXY carries no weight: its chance is for a
// different bet and cannot be mapped onto this outcome, so it is shown beside the number, labelled, never inside it.
// Media stance is not a chance and is never part of the number either; it is counted beside it.
//
// SPREAD is the highest minus the lowest same-question chance (null with one source: one source cannot disagree with
// itself, and the card says it rests on one).
//
// DOES IT MATCH THE MARKET? gap = outside view - market chance. The COST of acting on a gap is what the venue
// charges to take the side the gap points to: for a higher outside view, the ask plus the taker fee, less the market
// chance; for a lower one, the market chance less (the bid minus the fee on the No side). Where the bid or ask is not
// stored the fee alone is used and the card says so. One of five fixed wordings (never "bet yes" or "bet no"):
//   "not enough outside evidence"                 no same-question source, or their weight together is under 0.4
//   "outside sources disagree with each other"    two or more sources, 10 points or more apart, the market between them
//   "outside sources agree with the market"       the gap is no larger than the cost, or no larger than the spread
//   "outside sources lean higher than the market" the gap is above both
//   "outside sources lean lower than the market"  the gap is below both
// Every gap is UNTESTED until the registered tests pass: whether a gap says anything the price does not is exactly
// what they measure.
import { feePerShare } from "../bet-value.ts";
import type { OutsideRow, OutsideSummary } from "./outside-read.ts";
import type { StanceBalance } from "../bet-media/stance.ts";

export type MediaBalance = StanceBalance;

export const OUTSIDE_VIEW_VERSION = 1;
export const OUTSIDE_VIEW_RULE = Object.freeze({
  kind: Object.freeze({ exchange: 1.0, referencePassed: 1.0, reference: 0.6, crowdReal: 0.7, crowdPlay: 0.4 }),
  recency: Object.freeze([
    [6, 1.0],
    [24, 0.75],
    [72, 0.4],
  ] as ReadonlyArray<readonly [number, number]>),
  recencyOld: 0.15,
  recencyUnknown: 0.5,
  /** A figure older than this many hours is marked stale on the card. */
  staleHours: 72,
  liquidityFull: 100,
  liquidityFloor: 0.3,
  minWeight: 0.4,
  disagree: 0.1,
});

export const VIEW_WORDS = Object.freeze({
  agree: "outside sources agree with the market",
  higher: "outside sources lean higher than the market",
  lower: "outside sources lean lower than the market",
  disagree: "outside sources disagree with each other",
  thin: "not enough outside evidence",
} as const);
export type ViewVerdict = keyof typeof VIEW_WORDS;

/** The tests every gap waits on (registered in research/register.json before any outcome was read). */
export const OUTSIDE_VIEW_TESTS = Object.freeze({ forward: "2026-12-12-bet-outside-view-forward", history: "2026-12-12-bet-outside-view-history" });

export type ViewSource = {
  source: string;
  name: string;
  kind: "exchange" | "reference" | "crowd";
  chance: number;
  weight: number;
  /** The three factors, for the hover: kind, recency, liquidity. */
  parts: { kind: number; recency: number; liquidity: number };
  asOf: string | null;
  ageHours: number | null;
  stale: boolean;
  url: string;
  note: string;
};

export type OutsideView = {
  v: 1;
  outcomeId: string;
  label: string;
  /** The market's own chance for the outcome (the stored price), and its quote. */
  market: number | null;
  bid: number | null;
  ask: number | null;
  /** The consensus chance; null when nothing prices the same question. */
  chance: number | null;
  /** Highest minus lowest same-question chance; null with fewer than two sources. */
  spread: number | null;
  low: number | null;
  high: number | null;
  /** Independent same-question sources behind the number. */
  n: number;
  weight: number;
  sources: ViewSource[];
  /** Labelled proxies beside the number: never in it. */
  proxies: Array<{ name: string; question: string; chance: number | null; why: string; url: string }>;
  gap: number | null;
  /** What the venue charges to act on a gap in the direction it points (fee plus the distance to the quote). */
  cost: number | null;
  costNote: string;
  /** True when the gap is larger than both the cost and the sources' own spread. */
  beyond: boolean;
  verdict: ViewVerdict;
  words: (typeof VIEW_WORDS)[ViewVerdict];
  line: string;
  /** What would change the reading, in words. */
  change: string;
  stale: string[];
  media: MediaBalance | null;
  /** Whether the media balance points the same way as the gap; context only. */
  mediaBeside: string | null;
  tested: false;
  testIds: string[];
};

const pct = (x: number) => (x < 0.005 ? "under 1%" : x > 0.995 ? "over 99%" : `${Math.round(x * 100)}%`);
const pts = (x: number) => {
  const p = Math.abs(x * 100);
  const r = p < 9.95 ? Math.round(p * 10) / 10 : Math.round(p);
  return `${r} ${r === 1 ? "point" : "points"}`;
};
const isChance = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x) && x >= 0 && x <= 1;

const REAL_MONEY_CROWDS = new Set(["predictit", "smarkets", "kalshi", "polymarket"]);

/** The weight of one same-question row for the focus outcome, with its three factors. */
export function weightOf(r: Pick<OutsideRow, "kind" | "source" | "asOf" | "traders" | "note">, now: number): { weight: number; parts: ViewSource["parts"]; ageHours: number | null; stale: boolean } {
  const R = OUTSIDE_VIEW_RULE;
  const kind = r.kind === "exchange" ? R.kind.exchange : r.kind === "reference" ? (/test passed/i.test(r.note) ? R.kind.referencePassed : R.kind.reference) : REAL_MONEY_CROWDS.has(r.source) ? R.kind.crowdReal : R.kind.crowdPlay;
  const t = r.asOf ? Date.parse(r.asOf) : NaN;
  const ageHours = Number.isFinite(t) ? Math.max(0, (now - t) / 3600_000) : null;
  const recency = ageHours == null ? R.recencyUnknown : (R.recency.find(([h]) => ageHours <= h)?.[1] ?? R.recencyOld);
  const liquidity = r.kind === "crowd" && r.traders != null && Number.isFinite(r.traders) ? Math.max(R.liquidityFloor, Math.min(1, Math.sqrt(Math.max(0, r.traders) / R.liquidityFull))) : 1;
  return { weight: Math.round(kind * recency * liquidity * 1000) / 1000, parts: { kind, recency, liquidity: Math.round(liquidity * 100) / 100 }, ageHours: ageHours == null ? null : Math.round(ageHours * 10) / 10, stale: ageHours != null && ageHours > R.staleHours };
}

export type ViewFocus = { id: string; label: string; price: number | null; bid: number | null; ask: number | null; feeRate?: number | null };

/**
 * Which outcome the card's outside view is about: the first of the card's outcomes (in its own order, the leading
 * one first) that a same-question source prices; with none, the leading outcome itself.
 */
export function focusOf<T extends { id: string }>(outcomes: readonly T[], outside: Pick<OutsideSummary, "rows"> | null | undefined): T | null {
  if (!outcomes.length) return null;
  const priced = new Set((outside?.rows ?? []).filter((r) => r.relation === "same").flatMap((r) => r.pairs.map((p) => p.outcomeId)));
  return outcomes.find((o) => priced.has(o.id)) ?? outcomes[0];
}

/** What it costs, in points of chance, to act on a gap of the given sign at this venue. */
export function costOf(venue: string, f: ViewFocus, sign: 1 | -1): { cost: number | null; note: string } {
  if (!isChance(f.price)) return { cost: null, note: "no market price stored" };
  const m = f.price;
  if (sign > 0) {
    if (isChance(f.ask) && f.ask > 0 && f.ask < 1) {
      const fee = feePerShare(venue, f.ask, f.feeRate);
      return { cost: Math.max(0, f.ask - m) + fee, note: `the ask (${Math.round(f.ask * 100)}¢) plus the taker fee (${(fee * 100).toFixed(1)}¢), less the market chance` };
    }
    const fee = feePerShare(venue, m, f.feeRate);
    return { cost: fee, note: `the taker fee only (${(fee * 100).toFixed(1)}¢): no ask is stored, so the real cost is higher` };
  }
  if (isChance(f.bid) && f.bid > 0 && f.bid < 1) {
    const fee = feePerShare(venue, 1 - f.bid, f.feeRate);
    return { cost: Math.max(0, m - f.bid) + fee, note: `the market chance less the bid (${Math.round(f.bid * 100)}¢), plus the taker fee on the No side (${(fee * 100).toFixed(1)}¢)` };
  }
  const fee = feePerShare(venue, 1 - m, f.feeRate);
  return { cost: fee, note: `the taker fee only (${(fee * 100).toFixed(1)}¢): no bid is stored, so the real cost is higher` };
}

/**
 * The outside view of the focus outcome. `outside` is the stored reading (bet-outside); `media` the stance balance
 * toward the same outcome, where one was read.
 */
export function outsideView(venue: string, focus: ViewFocus, outside: Pick<OutsideSummary, "rows" | "state"> | null | undefined, media: MediaBalance | null, now: number): OutsideView {
  const R = OUTSIDE_VIEW_RULE;
  const bySource = new Map<string, ViewSource>();
  for (const r of outside?.rows ?? []) {
    if (r.relation !== "same") continue;
    const pair = r.pairs.find((p) => p.outcomeId === focus.id);
    if (!pair || !isChance(pair.chance)) continue;
    const w = weightOf(r, now);
    const s: ViewSource = { source: r.source, name: r.sourceName, kind: r.kind, chance: pair.chance, weight: w.weight, parts: w.parts, asOf: r.asOf, ageHours: w.ageHours, stale: w.stale, url: r.url, note: r.note };
    const had = bySource.get(r.source);
    if (!had || s.weight > had.weight) bySource.set(r.source, s);
  }
  const sources = [...bySource.values()].sort((a, b) => b.weight - a.weight || a.name.localeCompare(b.name));
  const proxies = (outside?.rows ?? []).filter((r) => r.relation === "proxy").map((r) => ({ name: r.sourceName, question: r.question, chance: r.chance, why: r.why, url: r.url }));
  const weight = Math.round(sources.reduce((s, x) => s + x.weight, 0) * 1000) / 1000;
  const n = sources.length;
  const chance = n && weight > 0 ? sources.reduce((s, x) => s + x.chance * x.weight, 0) / weight : null;
  const low = n ? Math.min(...sources.map((s) => s.chance)) : null;
  const high = n ? Math.max(...sources.map((s) => s.chance)) : null;
  const spread = n >= 2 ? high! - low! : null;
  const market = isChance(focus.price) ? focus.price : null;
  const gap = chance != null && market != null ? chance - market : null;
  const { cost, note: costNote } = gap == null ? { cost: null, note: market == null ? "no market price stored" : "no outside figure to set against the price" } : costOf(venue, focus, gap >= 0 ? 1 : -1);
  const stale = sources.filter((s) => s.stale).map((s) => `${s.name}: ${Math.round((s.ageHours ?? 0) / 24)} days old`);

  let verdict: ViewVerdict;
  if (n === 0 || weight < R.minWeight || gap == null || cost == null) verdict = "thin";
  else if (n >= 2 && spread! >= R.disagree && low! < market! && high! > market!) verdict = "disagree";
  else if (Math.abs(gap) <= cost || Math.abs(gap) <= (spread ?? 0)) verdict = "agree";
  else verdict = gap > 0 ? "higher" : "lower";
  const beyond = verdict === "higher" || verdict === "lower";

  const lbl = `"${focus.label}"`;
  const names = sources.map((s) => s.name).join(", ");
  let line: string;
  let change: string;
  if (verdict === "thin") {
    if (n === 0) {
      line = proxies.length ? `Not enough outside evidence: no outside source prices ${lbl} itself. The nearest is a proxy (${proxies[0].name}), a different bet, shown beside and not counted.` : `Not enough outside evidence: no outside source the site reads prices ${lbl}.`;
      change = "One same-question figure from another venue, or a forecast worked out for this outcome, would give an outside view.";
    } else if (gap == null || cost == null) {
      line = `Not enough to compare: ${names} ${n === 1 ? "puts" : "put"} ${lbl} at ${pct(chance!)}, but no market price is stored for it here.`;
      change = "A stored market price for this outcome would allow the comparison.";
    } else {
      line = `Not enough outside evidence: the only same-question ${n === 1 ? "figure is" : "figures are"} ${names} at ${pct(chance!)}, too old or too thinly traded to weigh (weight ${weight.toFixed(2)} of the ${R.minWeight.toFixed(1)} needed).`;
      change = "A fresher figure, a more heavily traded one, or a second independent source would give an outside view.";
    }
  } else {
    const head = `Outside view of ${lbl}: ${pct(chance!)} from ${n === 1 ? `one source (${names})` : `${n} independent sources (${names})`}${spread != null ? `, ${pts(spread)} apart` : ""}; the market says ${pct(market!)}.`;
    const gapText = `${pts(gap!)} ${gap! >= 0 ? "above" : "below"} the market`;
    if (verdict === "disagree") {
      line = `${head} Outside sources disagree with each other: they run from ${pct(low!)} to ${pct(high!)} and the market sits between them.`;
      change = `It would read as a lean if the sources came within ${pts(R.disagree)} of each other on one side of the market.`;
    } else if (verdict === "agree") {
      const why = Math.abs(gap!) <= cost! ? `the gap (${gapText}) is no larger than what it costs to act on it here (${pts(cost!)}: ${costNote})` : `the gap (${gapText}) is no larger than the sources' own spread (${pts(spread ?? 0)})`;
      line = `${head} Outside sources agree with the market: ${why}.`;
      const bar = Math.max(cost!, spread ?? 0);
      change = `It would read "lean higher" with the outside view above ${pct(Math.min(1, market! + bar))}, or "lean lower" below ${pct(Math.max(0, market! - bar))}${n === 1 ? "; a second independent source would also firm it up" : ""}.`;
    } else {
      line = `${head} Outside sources lean ${verdict} than the market: the gap (${gapText}) is larger than the cost of acting on it here (${pts(cost!)}: ${costNote})${spread != null ? ` and than the sources' own spread (${pts(spread)})` : ""}.${n === 1 ? " It rests on one source." : ""}`;
      const bar = Math.max(cost!, spread ?? 0);
      change = `It would read "agree" if the market moved to within ${pts(bar)} of ${pct(chance!)}, or if the outside figures moved toward the price.`;
    }
  }
  let mediaBeside: string | null = null;
  if (media && media.reliable && (media.word === "leans yes" || media.word === "leans no")) {
    const m = media.word === "leans yes" ? 1 : -1;
    if (beyond) mediaBeside = (gap! > 0 ? 1 : -1) === m ? `Media stance ${media.word}, the same way as the outside lean.` : `Media stance ${media.word}, the other way from the outside lean.`;
    else if (verdict === "agree") mediaBeside = `Media stance ${media.word}; the outside figures agree with the price.`;
    else mediaBeside = `Media stance ${media.word}.`;
  }
  return { v: 1, outcomeId: focus.id, label: focus.label, market, bid: focus.bid, ask: focus.ask, chance: chance == null ? null : Math.round(chance * 10000) / 10000, spread: spread == null ? null : Math.round(spread * 10000) / 10000, low, high, n, weight, sources, proxies, gap: gap == null ? null : Math.round(gap * 10000) / 10000, cost: cost == null ? null : Math.round(cost * 10000) / 10000, costNote, beyond, verdict, words: VIEW_WORDS[verdict], line, change, stale, media, mediaBeside, tested: false, testIds: [OUTSIDE_VIEW_TESTS.forward] };
}

/** The compact chip for a card's one line: "outside 34% · +6 vs market", "outside agrees", "no outside view". */
export function viewChip(v: Pick<OutsideView, "verdict" | "chance" | "gap"> | null | undefined): string {
  if (!v || v.verdict === "thin" || v.chance == null || v.gap == null) return "no outside view";
  const g = Math.round(v.gap * 100);
  if (v.verdict === "disagree") return `outside split · ${Math.round(v.chance * 100)}%`;
  if (v.verdict === "agree") return `outside agrees · ${Math.round(v.chance * 100)}%`;
  return `outside ${Math.round(v.chance * 100)}% · ${g > 0 ? "+" : "−"}${Math.abs(g)} vs market`;
}

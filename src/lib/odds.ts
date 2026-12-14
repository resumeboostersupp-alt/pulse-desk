// Arithmetic for reading event markets: where a ladder of "above X" contracts
// puts the middle of the crowd's view, and whether two venues are pricing the
// same field of names.

import { quoteOf } from "./bets.ts";

export type Rung = { strike: number; p: number };

/**
 * The value the crowd thinks is as likely to be beaten as not, from a ladder
 * of "above X" prices. Read off where the price crosses 50%, between the two
 * rungs either side. null when the ladder never crosses.
 */
export function impliedMiddle(rungs: Rung[]): number | null {
  const sorted = [...rungs].filter((r) => Number.isFinite(r.strike) && r.p >= 0 && r.p <= 1).sort((a, b) => a.strike - b.strike);
  for (let i = 0; i + 1 < sorted.length; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (a.p >= 0.5 && b.p < 0.5) {
      const span = a.p - b.p;
      return span > 0 ? a.strike + ((a.p - 0.5) / span) * (b.strike - a.strike) : (a.strike + b.strike) / 2;
    }
  }
  return null;
}

/**
 * The whole ladder of "above X" prices as a cumulative chance curve (charts-d): [strike, chance] sorted by strike, each
 * chance held at or under the one before (a narrower "above" cannot be worth more; such rungs are counted in
 * `crossed`), and the middle read off the drawn curve. Null under three usable rungs.
 */
export function ladderCurve(rungs: ReadonlyArray<readonly [number, number]>): { points: Array<[number, number]>; crossed: number; middle: number | null } | null {
  if (rungs.some(([k, p]) => !Number.isFinite(k) || !Number.isFinite(p) || p < 0 || p > 1)) return null;
  const sorted = [...rungs].map(([k, p]) => [k, p] as [number, number]).sort((a, b) => a[0] - b[0]);
  if (sorted.length < 3) return null;
  let crossed = 0;
  const points: Array<[number, number]> = [];
  for (const [k, p] of sorted) {
    const prev = points.length ? points[points.length - 1][1] : 1;
    if (p > prev) crossed++;
    points.push([k, Math.min(p, prev)]);
  }
  return { points, crossed, middle: impliedMiddle(points.map(([strike, p]) => ({ strike, p }))) };
}

/**
 * A card read with the rest of what its source said, for display only: the plain-words note, and the source's own
 * chance for one outcome and how it was worked out when it gave one. None of this moves a pick.
 */
export type CardReadFull = import("./card-reads").CardRead & { detail?: string; chance?: number; chanceFor?: string; method?: string };

export type Outcome = { name: string; p: number; ticker?: string; /** This outcome's own closing time, when the venue gives one (audit M6). */ closes?: string | null };
export type FieldPick = { label: string; chance: number };
export type Field = {
  venue: "Kalshi" | "Polymarket";
  id: string;
  title: string;
  volume: number;
  closes: string | null;
  outcomes: Outcome[];
  /** The question's own rules, used only to ask outside sources; not sent to the page. */
  rules?: string;
  /** Set when the prices come from the site's stored exchange lists, not this read: when they were stored (debugall A5). */
  storedAt?: string;
  /**
   * Whether exactly one outcome can win, as the venue says (Kalshi's mutually_exclusive). false: a set of separate
   * yes/no questions, which names no crowd pick and no pick of ours. Missing where the venue does not say (audit C4).
   */
  exclusive?: boolean;
  /** A named outside source's chance for each outcome it speaks on, by ticker, when it spoke on enough to count; for the collector. */
  sourceChances?: Record<string, number>;
  /** What the prices favour, and what this site picks: an outside source's call, or the crowd's when none speaks. */
  crowdPick?: FieldPick | null;
  /** Up to four outside figures about this question, for the card. */
  reads?: CardReadFull[];
  ourPick?: (FieldPick & { basis: "source" | "crowd"; source: string | null; url: string | null; agrees: boolean; partial: boolean; /** The source's chance for each outcome it speaks on, by ticker. */ byTicker?: Record<string, number> }) | null;
};

/** A name reduced to what two venues would agree on: no accents, case, titles or punctuation. */
export function nameKey(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\b(mr|mrs|ms|dr|sen|rep|gov|president|jr|sr|ii|iii)\b\.?/g, " ")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export type SharedName = { name: string; kalshi: number; poly: number; gap: number };
export type FieldMatch = { kalshi: Field; poly: Field; shared: SharedName[] };

const GENERIC = new Set(["yes", "no", "other", "none", "another person", "someone else", "democratic", "republican", "democrat", "democrats", "republicans", "field"]);

const FILLER = new Set(["who", "will", "be", "the", "next", "of", "as", "after", "a", "an", "to", "in", "for", "by", "on", "at", "and", "or", "is", "which", "what", "win", "winner", "wins", "named", "become", "election", "elections", "before", "this", "these"]);

/** The words of a title that say what it is about. */
export function topicWords(title: string): Set<string> {
  return new Set(nameKey(title).split(" ").filter((word) => word.length > 2 && !FILLER.has(word)));
}

/**
 * Pairs of events on two venues that list at least three of the same names
 * and whose titles share at least two topic words. Names alone are not enough:
 * the same politicians are listed for a party chair and for a presidential
 * nomination. Even a pair that passes can settle differently, because the
 * wording and the rules differ. Each event is used once, with the partner it
 * shares the most names with.
 */
/** True when two words differ by at most one letter added, dropped or changed. */
function oneEditApart(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i += 1;
      j += 1;
      continue;
    }
    edits += 1;
    if (edits > 1) return false;
    if (a.length > b.length) i += 1;
    else if (b.length > a.length) j += 1;
    else {
      i += 1;
      j += 1;
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

/**
 * The same person spelled two ways by the two venues ("Gadi Eisenkot" on one, "Gadi Eizenkot" on the other; tabs
 * upgrade 2026-12-07): the same number of words, every word but the last identical, and the last words (five letters
 * or more) one letter apart. Used only when the exact key finds nothing, and only when exactly one name qualifies.
 */
export function spellingTwin(key: string, keys: Iterable<string>): string | null {
  const words = key.split(" ");
  const last = words[words.length - 1] ?? "";
  if (words.length < 2 || last.length < 5) return null;
  const head = words.slice(0, -1).join(" ");
  const hits: string[] = [];
  for (const other of keys) {
    const w = other.split(" ");
    if (w.length !== words.length || w.slice(0, -1).join(" ") !== head) continue;
    const l = w[w.length - 1] ?? "";
    if (l.length >= 5 && l !== last && oneEditApart(l, last)) hits.push(other);
  }
  return hits.length === 1 ? hits[0] : null;
}

/**
 * The largest median gap, in chance, over the shared names a venue lists at 5% or more, at which two events can still
 * be one question (debug2, 2026-12-13). Two different questions that list the same people ("Who will run for the
 * nomination" against "Election winner", or one pardon question to 2029 against one to 2027) are priced tens of
 * points apart on most names; one question on two venues is within a few points on most names.
 */
export const PAIR_MEDIAN_GAP_MAX = 0.15;

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** The median gap over the names either venue prices at 5% or more (all names when none is). */
export function pairMedianGap(shared: readonly SharedName[]): number {
  const priced = shared.filter((s) => Math.max(s.kalshi, s.poly) >= 0.05);
  const use = priced.length ? priced : shared;
  return use.length ? median(use.map((s) => Math.abs(s.gap))) : 0;
}

export function matchFields(kalshi: Field[], poly: Field[], minShared = 3): FieldMatch[] {
  const found: Array<FieldMatch & { overlap: number }> = [];
  for (const k of kalshi) {
    const kNames = new Map(k.outcomes.map((o) => [nameKey(o.name), o]));
    const kTopic = topicWords(k.title);
    for (const p of poly) {
      let common = 0;
      const pTopic = topicWords(p.title);
      for (const word of pTopic) if (kTopic.has(word)) common += 1;
      if (common < 2) continue;
      // How alike the two titles are (shared topic words over all of them): the closest titles pair first.
      const overlap = common / (kTopic.size + pTopic.size - common);
      const shared: SharedName[] = [];
      for (const o of p.outcomes) {
        const key = nameKey(o.name);
        const near = key && !GENERIC.has(key) && !kNames.has(key) ? spellingTwin(key, kNames.keys()) : null;
        const twin = key && !GENERIC.has(key) ? kNames.get(key) ?? (near ? kNames.get(near) : undefined) : undefined;
        if (twin) shared.push({ name: o.name, kalshi: twin.p, poly: o.p, gap: twin.p - o.p });
      }
      if (shared.length < minShared || pairMedianGap(shared) > PAIR_MEDIAN_GAP_MAX) continue;
      found.push({ kalshi: k, poly: p, overlap, shared: shared.sort((a, b) => Math.max(b.kalshi, b.poly) - Math.max(a.kalshi, a.poly)) });
    }
  }
  // Closest titles first, then the most shared names: a big field of names (an election winner) shares more names
  // with a neighbouring question (who will run) than that question's own twin does, so names alone paired them wrong.
  found.sort((a, b) => b.overlap - a.overlap || b.shared.length - a.shared.length);
  const usedK = new Set<string>();
  const usedP = new Set<string>();
  return found.filter((match) => {
    if (usedK.has(match.kalshi.id) || usedP.has(match.poly.id)) return false;
    usedK.add(match.kalshi.id);
    usedP.add(match.poly.id);
    return true;
  }).map(({ kalshi: k, poly: p, shared }) => ({ kalshi: k, poly: p, shared }));
}

/** One Polymarket market of an event as the Gamma API lists it (the fields read here). */
export type PolyFieldMarket = { groupItemTitle?: string; question?: string; outcomePrices?: string; bestBid?: number | null; bestAsk?: number | null; lastTradePrice?: number | null; closed?: boolean; active?: boolean; volumeNum?: number | null };

/**
 * A Polymarket event's priced names (dataaudit2 W1, 2026-12-13). Closed and inactive markets are left out: Gamma keeps
 * an inactive placeholder beside the live market under the same name ("Robert F. Kennedy Jr." at outcomePrices 0.49,
 * no bid, ask 98¢, next to the live book at 0.3¢/0.4¢), and the Politics page read the placeholder as Polymarket's
 * price, a 49-point "gap". The price is the same rule as the stored lists (bets.ts quoteOf): the mid of a book at most
 * 20¢ wide, else the last trade held inside the quote; the listing's outcomePrices only when the market has no book
 * and no trade at all is never used. One row per name: the most traded market wins.
 */
export function polyFieldOutcomes(markets: ReadonlyArray<PolyFieldMarket>): Outcome[] {
  const unit = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) && x >= 0 && x <= 1 ? x : typeof x === "string" && x.trim() !== "" && Number.isFinite(Number(x)) && Number(x) >= 0 && Number(x) <= 1 ? Number(x) : null);
  const best = new Map<string, { o: Outcome; volume: number }>();
  for (const m of markets) {
    if (!m || m.closed === true || m.active === false) continue;
    const p = quoteOf(unit(m.bestBid), unit(m.bestAsk), unit(m.lastTradePrice));
    if (p == null || p <= 0) continue;
    const name = m.groupItemTitle || m.question || "Yes";
    const volume = typeof m.volumeNum === "number" && Number.isFinite(m.volumeNum) ? m.volumeNum : 0;
    const key = nameKey(name) || name;
    const had = best.get(key);
    if (!had || volume > had.volume) best.set(key, { o: { name, p }, volume });
  }
  return [...best.values()].map((x) => x.o).sort((a, b) => b.p - a.p);
}

/** A list path with Kalshi's place-in-the-list added, encoded (audit M7): a raw "+", "/" or "=" in it broke the next page. */
export function withCursor(path: string, cursor: string | null | undefined): string {
  return cursor ? `${path}${path.includes("?") ? "&" : "?"}cursor=${encodeURIComponent(cursor)}` : path;
}

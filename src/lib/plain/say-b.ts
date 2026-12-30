// Plain lines for the blocks other rounds landed after stage A (plain reading stage B, 2026-12-13): Best bets,
// Potential shortages, Dividends. Same rules as say.ts: each builder takes the figures its card already holds and
// only words them. It never computes a new figure, never ranks and never says what to do. Pure.
import { inHundredWords, placeOnly } from "./scale.ts";
import { trustFor, type Trust, type TrustKind } from "./trust.ts";
import { dayShort } from "./dates.ts";
import { TWO_SIDES, gameDayOf, gameStartOf, gameState, dayWords } from "../game-day.ts";
import { stateWords } from "../bet-card.ts";
import { closesText } from "../../components/ui/bet-format.ts";
import type { PlainLine } from "./say.ts";

const fin = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
const stop = (s: string) => (/[.!?]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`);
const cents = (x: number) => `${(x * 100).toFixed(1)}¢`;

// ------------------------------------------------------------------ Best bets right now

/** Best bets' four badge words, as trust kinds. Anything else reads "Not tested yet" (never upgraded). */
export function trustKindOfBadge(badge: string): TrustKind {
  return badge === "Passed" ? "passed" : badge === "Did not pass" ? "failed" : badge === "Too few to tell" ? "too-few" : "untested";
}

export type BestBetIn = {
  /** The outcome in full, e.g. "Fed cuts in January: Yes". */
  name: string;
  side: "yes" | "no";
  venue: string;
  /** Cost per share with the fee, 0 to 1. For a lock-in: both legs together. */
  cost: number;
  /** A lock-in's second leg, by venue and side. */
  second: { venue: string; side: "yes" | "no" } | null;
  /** The listed side's chance by the reason (outside view, model), where it implies one. */
  implied: number | null;
  reasonLabel: string;
  reasonSentence: string;
  /** What the reason type is, in the list's own words (REASON_WHAT). */
  reasonWhat: string;
  badge: string;
  record: string;
  testId: string | null;
  stale: boolean;
  /** A kept set (bets that pay whatever happens): the whole set's cost and pay-out in dollars (debug2). */
  set?: { outlay: number; pays: number } | null;
};

const usd = (x: number) => `$${x.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function plainBestBet(b: BestBetIn): PlainLine {
  const kind = trustKindOfBadge(b.badge);
  const sideWord = b.side === "yes" ? "Yes" : "No";
  // A kept set's cost is dollars for the whole set, not one share's price: drawn as a share it read "2513788.6¢ a share".
  if (b.set) {
    return {
      says: `Buying every leg of this set costs ${usd(b.set.outlay)} after fees, at the sizes the check found, and it pays ${usd(b.set.pays)} whichever way it settles.`,
      means: `That leaves ${usd(b.set.pays - b.set.outlay)}, but only if every leg fills at those prices and none is voided.${b.stale ? " These prices are old: check the exchanges first." : ""}`,
      scale: null,
      scaleLabel: null,
      trust: trustFor(kind, { what: `for ${b.reasonLabel.toLowerCase()} rows`, record: stop(b.record), testId: b.testId }),
    };
  }
  if (b.second) {
    const other = b.second.side === "yes" ? "Yes" : "No";
    return {
      says: `Buying ${sideWord} on ${b.venue} and ${other} on ${b.second.venue} costs ${cents(b.cost)} in all after fees, and one of the two pays $1 when it settles.`,
      means: `That leaves ${cents(1 - b.cost)} a pair, but only if both exchanges settle the question the same way and both prices are still there.${b.stale ? " These prices are old: check both exchanges first." : ""}`,
      scale: null,
      scaleLabel: null,
      trust: trustFor(kind, { what: `for ${b.reasonLabel.toLowerCase()} rows`, record: stop(b.record), testId: b.testId }),
    };
  }
  const market = inHundredWords(b.cost);
  const own = fin(b.implied) ? inHundredWords(b.implied) : null;
  return {
    says: `${sideWord} on ${b.venue} costs ${cents(b.cost)} a share after the fee. A share pays $1 if ${b.side === "yes" ? "it happens" : "it does not happen"}, and nothing otherwise.`,
    means: `${market ? `A price of ${cents(b.cost)} is the market saying about ${market}. ` : ""}${own ? `The reason it is listed puts it at ${own}. ` : ""}Why it is listed: ${stop(b.reasonSentence)}${b.stale ? " This price is old: check the exchange first." : ""}`,
    scale: placeOnly(b.cost, 0, 1, `price from 0¢ (left) to $1 (right)${own ? "; the tick is the reason's own estimate" : ""}`, fin(b.implied) ? b.implied : null),
    scaleLabel: `costs ${cents(b.cost)}`,
    trust: trustFor(kind, { what: `for ${b.reasonLabel.toLowerCase()} rows`, record: stop(b.record), testId: b.testId }),
  };
}

// ------------------------------------------------------------------ Potential shortages (Commodities)

export type ShortageIn = {
  name: string;
  /** Tightness 0 to 100, 50 normal; null when no fresh part could be scored. */
  score: number | null;
  /** The level word the card prints ("Normal", "Tightening", "Tight", "Shortage signals"), or null. */
  level: string | null;
  /** The card's one sentence of reason. */
  reason: string | null;
  /** What would ease it, the card's own words. */
  eases: string | null;
  /** How many parts were scored, of how many listed. */
  parts: { scored: number; of: number };
};

const LEVEL_MEANS: Record<string, string> = {
  Normal: "about usual",
  Tightening: "a little tighter than usual",
  Tight: "tighter than usual",
  "Shortage signals": "much tighter than usual",
};

/** The whole score is untested as a forecast, and its parts with a history showed no edge on price: never softened. */
export const SHORTAGE_TRUST_RECORD = "The parts of the score that have a history showed no edge on price, and the whole score has no judged test yet.";

export function plainShortage(s: ShortageIn): PlainLine {
  const trust = trustFor("untested", { what: "", record: SHORTAGE_TRUST_RECORD });
  if (!fin(s.score)) {
    return {
      says: `There is too little fresh data to score how tight supply of ${s.name} is.`,
      means: `${s.parts.scored} of ${s.parts.of} parts had a fresh figure. No level is given rather than a guess.`,
      scale: null,
      scaleLabel: null,
      trust,
    };
  }
  const read = s.level ? LEVEL_MEANS[s.level] ?? null : null;
  return {
    says: `Supply of ${s.name} scores ${Math.round(s.score)} of 100 for tightness, where 50 is normal${s.level ? ` (${s.level.toLowerCase()})` : ""}.`,
    means: `${read ? `Supply reads ${read}, from ${s.parts.scored} of ${s.parts.of} parts. ` : `From ${s.parts.scored} of ${s.parts.of} parts. `}${s.reason ? stop(s.reason) : ""}${s.eases ? ` What would ease it: ${stop(s.eases.replace(/^[A-Z]/, (c) => c.toLowerCase()))}` : ""} It describes today; it is not a price forecast.`.replace(/\s+/g, " ").trim(),
    scale: placeOnly(s.score, 0, 100, "from 0 (loose, left) to 100 (tight, right); the tick is 50, normal", 50),
    scaleLabel: `${Math.round(s.score)} of 100`,
    trust,
  };
}

// ------------------------------------------------------------------ Dividends

export const DIVIDEND_TRUST_RECORD = "No test here says a high yield or a run of raises predicts the next payment or the price.";

export function dividendTrust(): Trust {
  return trustFor("untested", { what: "", record: DIVIDEND_TRUST_RECORD });
}

// ------------------------------------------------------------------ Bets: does the outside view match the market?

export type OutsideViewIn = {
  label: string;
  /** The outside consensus chance, 0 to 1, or null when nothing prices the same question. */
  chance: number | null;
  /** This exchange's own chance. */
  market: number | null;
  /** Outside minus market, in chance units (0.05 = 5 points). */
  gap: number | null;
  /** What it costs here to act on the gap, in chance units. */
  cost: number | null;
  /** Highest minus lowest outside chance. */
  spread: number | null;
  n: number;
  beyond: boolean;
  change: string;
  /** The registered forward test for gaps, when known. */
  testId: string | null;
};

const pts1 = (x: number) => {
  const p = Math.round(Math.abs(x) * 1000) / 10;
  return p < 9.95 ? p.toFixed(1).replace(/\.0$/, "") : String(Math.round(p));
};

/** Gaps are being recorded forward and are not judged: never softened, never upgraded. */
export const OUTSIDE_TRUST_RECORD = "Whether a gap like this says anything the price does not is being recorded forward and has not been judged.";

export function plainOutsideView(v: OutsideViewIn): PlainLine {
  const trust = trustFor("untested", { what: "", record: OUTSIDE_TRUST_RECORD, testId: v.testId });
  const mkt = inHundredWords(v.market);
  const out = inHundredWords(v.chance);
  if (!out) {
    return {
      says: `No source outside this exchange prices the same question${mkt ? `; this exchange's price says ${mkt}` : ""}.`,
      means: "There is nothing to compare the price with, so the card makes no comparison.",
      scale: null,
      scaleLabel: null,
      trust,
    };
  }
  const apart = fin(v.gap) ? (Math.abs(v.gap) < 0.005 ? "They agree to within a point." : `The outside view is ${pts1(v.gap)} points ${v.gap > 0 ? "higher" : "lower"}.`) : "";
  const cost = fin(v.cost) ? ` Acting on it here costs about ${pts1(v.cost)} points.` : "";
  const verdict = v.beyond
    ? " The gap is bigger than that cost and bigger than how far the outside sources disagree with each other."
    : fin(v.gap) && Math.abs(v.gap) >= 0.005
      ? " The gap is not bigger than both that cost and how far the outside sources disagree with each other, so it may be noise."
      : "";
  return {
    says: `${v.n === 1 ? "One source" : `${v.n} sources`} outside this exchange ${v.n === 1 ? "puts" : "put"} "${v.label}" at ${out}${mkt ? `; this exchange's price says ${mkt}` : ""}.`,
    means: `${apart}${cost}${verdict} What would change it: ${stop(v.change.replace(/^[A-Z]/, (c) => c.toLowerCase()))}`.trim(),
    scale: fin(v.market) ? placeOnly(v.market, 0, 1, "the market's chance from 0 (left) to 100 in 100 (right); the tick is the outside view", v.chance) : null,
    scaleLabel: mkt ? `market ${mkt}` : null,
    trust,
  };
}

// ------------------------------------------------------------------ Bets: how much outside media covers a question (betsmedia4)

/** Below this many good stories a card says plainly that few outside sources cover the question (owner 2026-12-13). */
export const FEW_SOURCES = 3;
export const FEW_SOURCES_LINE = "Few outside sources cover this question.";
export type CoverageIn = { n: number; days: number; newest: string | null; nowMs?: number };
/** "5 articles about this question in the last 14 days; newest Fri Dec 11." plus the few-sources line below three. */
export function coverageWords(c: CoverageIn): string {
  const n = fin(c.n) && c.n > 0 ? Math.round(c.n) : 0;
  const count = n === 0 ? `No articles about this question in the last ${c.days} days.` : `${n} ${n === 1 ? "article" : "articles"} about this question in the last ${c.days} days`;
  const day = n > 0 && c.newest ? dayShort(c.newest, c.nowMs) : null;
  const first = n === 0 ? count : `${count}${day ? `; newest ${day}` : ""}.`;
  return n < FEW_SOURCES ? `${first} ${FEW_SOURCES_LINE}` : first;
}
/** The board's coverage column: "0", "1-2", "3-5" or "6+" good stories, the same buckets as the summary. */
export type CoverageBucket = "0" | "1-2" | "3-5" | "6+";
export const COVERAGE_BUCKETS: readonly CoverageBucket[] = ["0", "1-2", "3-5", "6+"];
export const coverageBucket = (n: number | null | undefined): CoverageBucket => (!fin(n) || n <= 0 ? "0" : n <= 2 ? "1-2" : n <= 5 ? "3-5" : "6+");

/** The board's coverage chip: "No articles", "1-2 articles", "3-5 articles", "6+ articles" (a bucket is never "1-2 article"). */
export function coverageChipText(n: number | null | undefined): string {
  const b = coverageBucket(n);
  return b === "0" ? "No articles" : `${b} articles`;
}

/**
 * When a Kalshi game is decided, in place of its close time (the market stays open about three days after the game):
 * "Game on Dec 15; settles after the result", "Game today (Dec 13); …", "Game was on Dec 12; no result stored yet"
 * (kpm5: it read "Played", which a game put off, or still going past midnight, is not). A start time in the ticker is
 * said, in New York time. Null for anything that is not a game, which keeps its close time. `key` is a question key
 * ("e:" or "b:" and the ticker) or a ticker; `title`, where the caller has it, must name two sides.
 */
export function gameWhenText(venue: string, key: string, closesAt: string | null, nowMs: number, title?: string | null): string | null {
  const id = key.replace(/^[eb]:/, "");
  const day = gameDayOf(venue, id, closesAt, title);
  if (!day) return null;
  const state = gameState(day, nowMs);
  if (state === "played") return `Game was on ${dayWords(day)}; no result stored yet`;
  const start = gameStartOf(id);
  if (start && Date.parse(start) <= nowMs) return `Game was due to start at ${clockET(start)}; settles after the result`;
  return state === "today" ? `Game today (${dayWords(day)}${start ? `, ${clockET(start)}` : ""}); settles after the result` : `Game on ${dayWords(day)}${start ? `, ${clockET(start)}` : ""}; settles after the result`;
}
const clockET = (iso: string) => `${new Date(iso).toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" })} ET`;

/**
 * What a row says about when, in one order everywhere (kpm5): an event that starts at its stated end (`starts`, from the
 * listing's own rules: closeIsStart), a close that has passed, a game's day, else the close. A start is never called an end.
 */
export function whenText(o: { venue: string; key: string; closesAt: string | null; now: number; title?: string | null; starts?: boolean }): string {
  if (o.starts && o.closesAt) {
    const t = Date.parse(o.closesAt);
    if (t <= o.now) return `Was due to start ${dayTimeET(o.closesAt)}; settles after the result`;
    return closesText(o.closesAt, o.now).replace(/^Closes/, "Starts");
  }
  // Polymarket gives many games their start as the stated end and others a day or a week later; with no start in the stored
  // rules the site cannot tell which, so it says so instead of calling it a close.
  if (o.venue === "polymarket" && o.closesAt && o.title && TWO_SIDES.test(o.title))
    return Date.parse(o.closesAt) <= o.now ? "Past its stated end; the game may still be on" : `${closesText(o.closesAt, o.now).replace(/^Closes/, "Stated end")} (may be the game's start)`;
  return stateWords(o.venue, o.closesAt, o.now) ?? gameWhenText(o.venue, o.key, o.closesAt, o.now, o.title) ?? closesText(o.closesAt, o.now);
}
export const dayTimeET = (iso: string) => `${new Date(iso).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} ET`;

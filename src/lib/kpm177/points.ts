// kpm177: the sentences of a listing's whole rule that speak of overtime, a tie, an event moved or called off, or someone who does not
// play, kept word for word beside the terms of kpm4. Both rule texts of Kalshi and the whole description of Polymarket are in the
// answers the site already reads; kpm4 keeps the first sentence on a tie and the first on a call-off, at most 300 letters each, and
// none on overtime or a player. Nothing is asked of an exchange, and no field of kpm4's terms changes: two are added. Pure.
import { sentencesOf } from "../bet-terms.ts";
import type { Terms } from "../plain/bet-terms-words.ts";
import { namesOf } from "../plain/rule-points.ts";
import { isLeague } from "../card2/ids.ts";

/** At most this much is kept of one listing; a rule that needs more is not called whole. */
export const KEEP = { sentence: 500, sentences: 6, letters: 1500 } as const;

const text = (x: unknown): string => (typeof x === "string" ? x.replace(/\s+/g, " ").trim() : "");
/** The whole rule in one Kalshi or Polymarket answer. */
export const wholeRule = (venue: string, m: Record<string, unknown>): string => (venue === "polymarket" ? text(m.description) : [m.rules_primary, m.rules_secondary].map(text).filter(Boolean).join(" "));

const inTerms = (t: Terms): string[] => [t.must, t.tie, t.off, t.gap, t.early, t.part].filter((s): s is string => !!s);
/** True when the kept terms hold this sentence whole, or all of it but an opening that names none of the points. */
const holds = (kept: readonly string[], s: string) => kept.some((k) => k === s || (s.endsWith(k) && !namesOf(s.slice(0, s.length - k.length)).length));

/** The terms with `more` (sentences on the five points that they lack) and `all` (none was left out). The terms alone when the rule is empty. */
export function withPoints(t: Terms, rule: string): Terms {
  const list = sentencesOf(rule);
  if (!list.length) return t;
  const kept = inTerms(t), more: string[] = [];
  let all = true, letters = 0;
  for (const s of list) {
    if (!namesOf(s).length || holds(kept, s) || more.includes(s)) continue;
    if (s.length > KEEP.sentence || more.length >= KEEP.sentences || letters + s.length > KEEP.letters) { all = false; continue; }
    more.push(s);
    letters += s.length;
  }
  return { ...t, ...(more.length ? { more } : {}), ...(all ? { all: true as const } : {}) };
}
/** The terms as they were before this round, for a page while the switch is off. */
export function withoutPoints(t: Terms | null): Terms | null {
  if (!t || (t.more === undefined && t.all === undefined)) return t;
  const { more: _more, all: _all, ...rest } = t;
  return rest;
}

const SERIES = /^KX([A-Z]+?)(?:GAME|SPREAD|TOTAL)-/, SLUG = /polymarket\.com\/event\/(?:nba|nhl|nfl|cfb|cbb|ncaaf|ncaab)-/;
/** Only what a bet card can be about is stored: who wins, by how much and how many points, in the leagues of the cards. */
export const cardGame = (b: { venue: string; id: string; url: string }): boolean => (b.venue === "kalshi" ? isLeague(SERIES.exec(b.id)?.[1] ?? "") : SLUG.test(b.url));
export const NEAR_DAYS = 8;
/** True from eight days before the game. The earliest day the listing states stands for the game's own. */
export function near(t: Terms, closesAt: string | null, now: number): boolean {
  const at = [t.starts, t.game, t.occ, t.due, closesAt].map((x) => Date.parse(x ?? "")).filter(Number.isFinite);
  return at.length > 0 && Math.min(...at) < now + NEAR_DAYS * 86_400_000;
}
/** What the bets run stores for one bet read just now: its terms, with the points where a card may need them. */
export function storedPoints<B extends { venue: string; id: string; url: string; closesAt: string | null; terms?: Terms }>(b: B, raw: Record<string, unknown>, now: number): B {
  return b.terms && cardGame(b) && near(b.terms, b.closesAt, now) ? { ...b, terms: withPoints(b.terms, wholeRule(b.venue, raw)) } : b;
}

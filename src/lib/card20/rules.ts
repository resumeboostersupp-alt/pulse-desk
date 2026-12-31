// card20: what the exchange's own rule says about overtime, a tie, and a game that is moved or called off, for one bet, in one plain
// line. Worked out on the server, so the page never loads the reader of rules. Only from the sentences the site holds of that listing (bet_rules: the start of the rule, and the sentences kpm4 kept). A
// sentence in words we know is said in easy words; any other is quoted; and where none is held, the line says so. What a sport does
// by itself is never added. Pure.
import type { Terms } from "../plain/bet-terms-words.ts";
import { sentencesOf } from "../bet-terms.ts";
import { lookThere, VENUE_NAME, type RuleKind } from "./card-words.ts";

export type HeldRule = { rule: string | null; terms: Terms | null };
const held = (h: HeldRule): string[] => [...new Set([...sentencesOf(h.rule), h.terms?.must, h.terms?.tie, h.terms?.off, h.terms?.part, h.terms?.gap, h.terms?.early].filter((s): s is string => !!s))];

const HALF = "50\\s?[-/]\\s?50", GAME = "(?:this|the) (?:game|match)", MARKET = "(?:this|the) market";
const TIE = /\b(?:ties?|tied|draws?)\b/i, MOVED = /\b(?:postpon\w*|reschedul\w*)\b/i, OFF = /\b(?:cancell?ed|cancell?ation|called off|abandon\w*)\b/i, OVER = /\b(?:overtime|extra time|shoot-?outs?)\b/i;
/** Whole sentences only: a longer one may add a condition, and is quoted instead. */
const KNOWN: ReadonlyArray<{ about: RegExp; is: RegExp; say: (m: RegExpExecArray) => string }> = [
  { about: TIE, is: new RegExp(`^If ${GAME} ends in a (?:tie|draw), ${MARKET} (?:will )?resolves? (?:to )?${HALF}\\.$`, "i"), say: () => "A tie: a share pays 50¢, on both sides." },
  { about: MOVED, is: new RegExp(`^If ${GAME} is postponed, ${MARKET} will remain open and close after the rescheduled (?:game|match) has finished \\(within (\\w+ (?:days?|weeks?|months?))\\)\\.$`, "i"), say: (m) => `Moved to another day: the bet stays open until the game has been played, within ${m[1].toLowerCase()}.` },
  { about: MOVED, is: new RegExp(`^If ${GAME} is postponed, ${MARKET} will remain open (?:until ${GAME} has been completed|and close after the rescheduled (?:game|match) has finished)\\.$`, "i"), say: () => "Moved to another day: the bet stays open until the game has been played." },
  { about: OFF, is: new RegExp(`^If ${GAME} is cancell?ed, ${MARKET} will resolve to a fair (?:market )?price\\.$`, "i"), say: () => "Called off for good: a share pays what the exchange calls a fair price. That can be less than you paid." },
  { about: OFF, is: new RegExp(`^If ${GAME} is cancell?ed(?: entirely)?, (?:with no make-?up game, )?${MARKET} will resolve (?:to )?${HALF}\\.$`, "i"), say: () => "Called off for good: a share pays 50¢, on both sides." },
];
/** `quote`: the exchange's own sentence, where it is not in words we know. */
type Point = { name: string; text?: string; quote?: string };
function pointOf(name: string, about: RegExp, list: readonly string[]): Point {
  const hits = list.filter((s) => about.test(s));
  if (!hits.length) return { name };
  if (about === OVER) {
    const all = hits.join(" "), counts = /\(including overtime\)/i.test(all), not = /\(excluding overtime\)/i.test(all);
    if (counts !== not) return { name, text: counts ? "Overtime: it counts." : "Overtime: it does not count." };
  }
  for (const s of hits) for (const k of KNOWN) { const m = k.about === about ? k.is.exec(s) : null; if (m) return { name, text: k.say(m) }; }
  return { name, quote: hits[0] };
}
const listed = (xs: readonly string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} or ${xs[xs.length - 1]}` : xs[0]);
const SILENT: Record<string, string> = { Overtime: "overtime", "A tie": "a tie", "Moved to another day": "a game moved to another day", "Called off for good": "a game called off for good" };

/** `h` undefined: no rule of this bet is in our store. */
export function ruleLine(kind: RuleKind, venue: string, h: HeldRule | undefined): string {
  const v = VENUE_NAME(venue), look = lookThere(venue);
  const list = h ? held(h) : [];
  if (!list.length) return `We hold no rule from ${v} for this bet, so we cannot say. ${look}`;
  if (kind !== "game") return h?.terms?.gap ? `The rule on ${v} says “${h.terms.gap}”` : `The part of the rule we hold from ${v} does not say. ${look}`;
  const points = [pointOf("Overtime", OVER, list), pointOf("A tie", TIE, list), pointOf("Moved to another day", MOVED, list), pointOf("Called off for good", OFF, list)];
  // One sentence often covers two points: it is quoted once, under both names.
  const quotes = new Map<string, string[]>();
  for (const p of points) if (p.quote) quotes.set(p.quote, [...(quotes.get(p.quote) ?? []), p.name]);
  const said = [...points.flatMap((p) => (p.text ? [p.text] : [])), ...[...quotes].map(([q, names]) => `${names.map((n, i) => (i ? n.toLowerCase() : n)).join(", ")}: the rule says “${q}”`)];
  const silent = points.filter((p) => !p.text && !p.quote).map((p) => SILENT[p.name] ?? p.name);
  return [...said, ...(silent.length ? [`The part of the rule we hold from ${v} does not say what happens with ${listed(silent)}. ${look}`] : [])].join(" ");
}

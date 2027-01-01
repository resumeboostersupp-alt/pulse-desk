// card20: what the exchange's own rule says about overtime, a tie, and a game that is moved or called off, for one bet, in one plain
// line. Worked out on the server, so the page never loads the reader of rules. Only from the sentences the site holds of that listing (bet_rules: the start of the rule, and the sentences kpm4 kept). A
// sentence in words we know is said in easy words; any other is quoted; and where none is held, the line says so. What a sport does
// by itself is never added. Pure.
import type { Terms } from "../plain/bet-terms-words.ts";
import { sentencesOf } from "../bet-terms.ts";
import { namesOf, type Point as About } from "../plain/rule-points.ts";
import { lookThere, VENUE_NAME, type RuleKind } from "./card-words.ts";

export type HeldRule = { rule: string | null; terms: Terms | null };
const held = (h: HeldRule): string[] => [...new Set([...sentencesOf(h.rule), h.terms?.must, h.terms?.tie, h.terms?.off, h.terms?.part, h.terms?.gap, h.terms?.early].filter((s): s is string => !!s))];
/** kpm177: the same with the sentences kept since; one that our own limit cut short is left out where it is held whole. */
export function heldSentences(h: HeldRule): string[] {
  const all = [...new Set([...held(h), ...(h.terms?.more ?? [])])];
  return all.filter((s) => !s.endsWith("…") || !all.some((x) => x !== s && !x.endsWith("…") && x.startsWith(s.slice(0, -1))));
}

const HALF = "50\\s?[-/]\\s?50", GAME = "(?:this|the) (?:game|match)", MARKET = "(?:this|the) market";
/** Whole sentences only: a longer one may add a condition, and is quoted instead. */
const KNOWN: ReadonlyArray<{ about: About; is: RegExp; say: (m: RegExpExecArray) => string }> = [
  { about: "tie", is: new RegExp(`^If ${GAME} ends in a (?:tie|draw), ${MARKET} (?:will )?resolves? (?:to )?${HALF}\\.$`, "i"), say: () => "A tie: a share pays 50¢, on both sides." },
  { about: "moved", is: new RegExp(`^If ${GAME} is postponed, ${MARKET} will remain open and close after the rescheduled (?:game|match) has finished \\(within (\\w+ (?:days?|weeks?|months?))\\)\\.$`, "i"), say: (m) => `Moved to another day: the bet stays open until the game has been played, within ${m[1].toLowerCase()}.` },
  { about: "moved", is: new RegExp(`^If ${GAME} is postponed, ${MARKET} will remain open (?:until ${GAME} has been completed|and close after the rescheduled (?:game|match) has finished)\\.$`, "i"), say: () => "Moved to another day: the bet stays open until the game has been played." },
  { about: "off", is: new RegExp(`^If ${GAME} is cancell?ed, ${MARKET} will resolve to a fair (?:market )?price\\.$`, "i"), say: () => "Called off for good: a share pays what the exchange calls a fair price. That can be less than you paid." },
  { about: "off", is: new RegExp(`^If ${GAME} is cancell?ed(?: entirely)?, (?:with no make-?up game, )?${MARKET} will resolve (?:to )?${HALF}\\.$`, "i"), say: () => "Called off for good: a share pays 50¢, on both sides." },
];
/** Soccer: the exchange's own words for "extra time does not count". */
const NINETY = /\bafter 90 minutes plus stoppage time \(does not include extra time or penalties\)|\bonly the result at the end of 90 minutes plus stoppage time\b/i;
const NO_EXTRA = "Extra time: it does not count. Only the 90 minutes and the time added to them do.";
/** A sentence in words we know, said easily; null for any other. */
export function sayOf(sentence: string): string | null {
  for (const k of KNOWN) { const m = k.is.exec(sentence); if (m) return k.say(m); }
  return null;
}
/** The exchange's sentence in quotes; "50-50" is said in cents after it. */
export const quoted = (s: string): string => `“${s}”${/\b50\s?[-/]\s?50\b/.test(s) ? " (50-50: a share pays 50¢, on both sides.)" : ""}`;
/** Said in easy words under another point ("canceled entirely, with no make-up game" is no move): not quoted under this one as well. */
const isOther = (s: string, about: About) => KNOWN.some((k) => k.about !== about && k.is.test(s)) && !KNOWN.some((k) => k.about === about && k.is.test(s));
/** `quote`: the exchange's own sentence, where it is not in words we know. */
type Point = { name: string; text?: string; quote?: string };
function pointOf(name: string, about: About, list: readonly string[]): Point {
  const hits = list.filter((s) => namesOf(s).includes(about) && !isOther(s, about));
  if (!hits.length) return { name };
  if (about === "over") {
    if (hits.every((s) => NINETY.test(s))) return { name, text: NO_EXTRA };
    const all = hits.join(" "), counts = /\(including overtime\)/i.test(all), not = /\(excluding overtime\)/i.test(all);
    if (counts !== not) return { name, text: counts ? "Overtime: it counts." : "Overtime: it does not count." };
  }
  for (const s of hits) for (const k of KNOWN) { const m = k.about === about ? k.is.exec(s) : null; if (m) return { name, text: k.say(m) }; }
  return { name, quote: hits[0] };
}
/** kpm177: every sentence held on a point, not the first alone: a second one may say what the first leaves out. */
function allOn(name: string, about: About, list: readonly string[]): Point[] {
  const hits = list.filter((s) => namesOf(s).includes(about) && !isOther(s, about)), overs = hits.join(" "), mixed = /\(including overtime\)/i.test(overs) && /\(excluding overtime\)/i.test(overs);
  const easy = (s: string): string | null => {
    if (about !== "over") { for (const k of KNOWN) { const m = k.about === about ? k.is.exec(s) : null; if (m) return k.say(m); } return null; }
    if (NINETY.test(s)) return NO_EXTRA;
    return mixed ? null : /\(including overtime\)/i.test(s) ? "Overtime: it counts." : /\(excluding overtime\)/i.test(s) ? "Overtime: it does not count." : null;
  };
  const said = hits.map((s): Point => { const text = easy(s); return text ? { name, text } : { name, quote: s }; });
  return said.length ? said.filter((p, i) => !p.text || said.findIndex((x) => x.text === p.text) === i) : [{ name }];
}
const listed = (xs: readonly string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} or ${xs[xs.length - 1]}` : xs[0]);
const SILENT: Record<string, string> = { Overtime: "overtime", "A tie": "a tie", "Moved to another day": "a game moved to another day", "Called off for good": "a game called off for good" };
const SHORT: Record<string, string> = { ...SILENT, "Moved to another day": "a move to another day", "Called off for good": "a game called off" };
/** kpm177: why the rule is silent on `what`. `cut`: only its start is stored; else kpm4 read it all but kept the first sentence on each point. Only a rule read whole may be called silent; else it may be our own cut. */
function silence(venue: string, whole: boolean, what: string, cut = true): string {
  const v = VENUE_NAME(venue);
  return whole ? `We read all of the rule shown with this bet on ${v}. We found nothing in it on ${what}. The full terms on ${v} may say more.` : `We have only ${cut ? "the start" : "a part"} of this rule. That part says nothing on ${what}. Read the full rule on the bet's own page on ${v} first.`;
}

/** `h` undefined: no rule of this bet is in our store. `tell`: kpm177's switch, which tells a silent rule from one we cut. */
export function ruleLine(kind: RuleKind, venue: string, h: HeldRule | undefined, tell = false): string {
  const v = VENUE_NAME(venue), look = lookThere(venue);
  const list = h ? (tell ? heldSentences(h) : held(h)) : [];
  if (!list.length) return `We hold no rule from ${v} for this bet, so we cannot say. ${look}`;
  if (tell && kind !== "game" && !h?.terms?.gap) return silence(venue, h?.terms != null && !h.terms.cut, kind === "coin" ? "a missing price" : "a report that is late or changed");
  if (kind !== "game") return h?.terms?.gap ? `The rule on ${v} says “${h.terms.gap}”` : `The part of the rule we hold from ${v} does not say. ${look}`;
  const FOUR = [["Overtime", "over"], ["A tie", "tie"], ["Moved to another day", "moved"], ["Called off for good", "off"]] as const;
  const points = FOUR.flatMap(([name, about]) => (tell ? allOn(name, about, list) : [pointOf(name, about, list)]));
  // One sentence often covers two points: it is quoted once, under both names.
  const quotes = new Map<string, string[]>();
  for (const p of points) if (p.quote) quotes.set(p.quote, [...(quotes.get(p.quote) ?? []), p.name]);
  const said = [...points.flatMap((p) => (p.text ? [p.text] : [])), ...[...quotes].map(([q, names]) => `${names.map((n, i) => (i ? n.toLowerCase() : n)).join(", ")}: the rule says ${tell ? quoted(q) : `“${q}”`}`)];
  const silent = points.filter((p) => !p.text && !p.quote).map((p) => (tell ? SHORT : SILENT)[p.name] ?? p.name);
  if (tell) return [...said, ...(silent.length ? [silence(venue, h?.terms?.all === true, listed(silent), !h?.terms || h.terms.cut === true)] : [])].join(" ");
  return [...said, ...(silent.length ? [`The part of the rule we hold from ${v} does not say what happens with ${listed(silent)}. ${look}`] : [])].join(" ");
}

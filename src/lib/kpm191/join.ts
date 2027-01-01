// kpm191 (register 2027-01-01-kpm191-pairs-funnel): a wider way to tell that a Kalshi question and a Polymarket question
// ask the same thing. The site's own key (bets.ts matchKey) wants every word equal, so "Oscar Winner: Best Picture (In
// 2027)" never met "Oscars 2027: Best Picture Winner". USED FOR COUNTS ONLY (funnel.server.ts): it joins nothing on a
// page, in a list or in a record, and a joined pair is not a checked pair. Written from two thirds of a labelled lot,
// measured once on the last third (data/fixtures/kpm191-pair-labels.json). Pure.
import { periodYear } from "../bets.ts";

const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[’']s\b/g, "").replace(/[’']/g, "").replace(/\bu\.s\.?/g, "us");
/** Two names of one thing. Each pair stands in the stored titles of both exchanges. */
const ALIAS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bpro football\b/g, "nfl"], [/\bpro basketball\b/g, "nba"], [/\benglish premier league\b/g, "epl"], [/\buefa champions league\b/g, "champions league"],
  [/\bbafta film\b(?: awards?)?/g, "bafta"], [/\biihf world juniors\b/g, "world juniors"], [/\bdonald trump\b/g, "trump"],
  [/\bdarts championship\b/g, "championship"], [/\bchess championship\b/g, "championship"], [/^(?:who|which artists) will\b/g, " "], [/\bthis year\b/g, " "], [/\bwho will be added to\b|\bwhich companies will be added to\b/g, "added"],
  [/\b(?:champions?(?! league)|winners?|wins?)\b/g, "winner"], [/\bchampions?hip winner\b/g, "winner"], [/\b(?:nominees?|nominations?|nominated)\b/g, "nominee"], [/\boscars\b/g, "oscar"], [/\balbums\b/g, "album"], [/\bafc championship\b/g, "afc"], [/\bnfc championship\b/g, "nfc"],
];
/** Words that carry no part of the question: one that asks for a nominee says so, one that says nothing asks for the winner. "1st round", "top", "before" and every number but a year are NOT here. */
const FILLER = new Set("the a an of in on for to be is will by at or and who what which with from as it this that next new best singles winner award awards season regular ap does do any before pentagon pentagons".split(" "));
const MONTH = /^(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*$/;

/** A question's words with the names made one and the year taken out; the year and any other last day stand apart. */
export function askedOf(title: string, closesAt: string | null): { words: string; year: string; day: string } {
  let t = plain(title);
  for (const [re, to] of ALIAS) t = t.replace(re, to);
  // "before Jan 1, 2028" is the whole of 2027; any other day stays part of the question.
  const whole = /\bbefore jan(?:uary)? 1,? 20\d\d\b|\bbefore 20\d\d\b|\bby dec(?:ember)? 31\b/.test(t);
  const day = whole ? "" : (/\b(?:before|by|on)\s+([a-z]{3})[a-z]*\.?\s+(?:\d{1,2},?\s+)?20\d\d\b/.exec(t)?.[0] ?? "");
  const words = [...new Set(t.replace(/\b20\d\d\s*[-/–]\s*\d\d(?:\d\d)?\b/g, " ").replace(/\b20\d\d\b/g, " ").replace(/\bbefore jan(?:uary)? 1\b/g, " ").replace(/[^a-z0-9]+/g, " ").split(" ").filter((w) => w && !FILLER.has(w) && !(day && (MONTH.test(w) || /^\d{1,2}$/.test(w)))))].sort().join(" ");
  return { words, year: periodYear(title, closesAt), day };
}

/** "Sandro Kopp" of "M25 Marrakech: Sandro Kopp vs Michiel De Krom": the two sides of a game's own winner question; null for a spread, a total or a part of the game. */
export function sidesOf(title: string): [string, string] | null {
  // A dash or a second market's name after the teams: not the game's own winner.
  if (/\s-\s|\bo\/u\b|\bspread\b|\btotal\b|\bhalf\b/i.test(title)) return null;
  const t = plain(title).replace(/\([^()]*(?:\([^()]*\)[^()]*)*\)\s*$/, "").trim();
  const m = /^(?:[^:]{2,60}:\s+)?([^:]+?)\s+vs\.?\s+([^:]+)$/.exec(t);
  return m ? [nameOf(m[1]), nameOf(m[2])] : null;
}
export const nameOf = (s: string): string => plain(s).replace(/[^a-z0-9]+/g, " ").trim();
const inside = (a: string, b: string): boolean => {
  const [x, y] = [a.split(" ").filter((w) => w.length > 1 && w !== "fc"), new Set(b.split(" "))];
  return x.length > 0 && x.every((w) => y.has(w));
};
const oneSide = (a: string, b: string) => inside(a, b) || inside(b, a);

/** Whether the two games are between the same two sides, in either order. */
export const sameGame = (a: [string, string], b: [string, string]): boolean => (oneSide(a[0], b[0]) && oneSide(a[1], b[1])) || (oneSide(a[0], b[1]) && oneSide(a[1], b[0]));

/** Whether two outcomes are the same person, team or answer, by name. */
export const sameOutcome = (a: string, b: string, game: boolean): boolean => (game ? oneSide(nameOf(a), nameOf(b)) : nameOf(a) !== "" && nameOf(a) === nameOf(b));

export type Question = { title: string; closesAt: string | null };
/** Whether two questions read as the same one. Says nothing on a tie, a called-off event or who decides. */
export function sameAsked(k: Question, p: Question): boolean {
  const [kg, pg] = [sidesOf(k.title), sidesOf(p.title)];
  if (kg || pg) return !!kg && !!pg && sameGame(kg, pg) && Math.abs(Date.parse(k.closesAt ?? "") - Date.parse(p.closesAt ?? "")) <= 8 * 86400_000;
  const [a, b] = [askedOf(k.title, k.closesAt), askedOf(p.title, p.closesAt)];
  return a.words !== "" && a.words === b.words && a.year === b.year && a.day === b.day;
}

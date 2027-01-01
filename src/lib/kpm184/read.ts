// kpm184: whose point spread a stored Polymarket bet is. The listing says "Rockets vs. Warriors: Spread -7.5" and names no team; its
// rule does: 'resolve to "Rockets" if the Rockets win the game by 8 or more points'. Only that sentence decides. Neither the order of
// the two sides nor a price is ever used, and where the sentence is missing, or anything in it does not fit the listing, the bet is
// left out with the reason. The readers of the running tests (card7, algo29, card10) are not changed; since kpm185 hockey, football and
// basketball hand them such a bet through asNamed() (kpm185/spreads.ts). Pure.
//
// IMPORTS: none, so the node test runs this file.
export type PolyListing = { event: string; outcome: string; other: string | null };
export type Held = { rule: string | null; must?: string | null };
export type Form = "winner" | "spread, no team named" | "spread, team named" | "total" | "team total" | "part of the game" | "player or other";
export const splitEvent = (event: string): { title: string; label: string } => { const i = event.indexOf(":"); return i < 0 ? { title: event.trim(), label: "" } : { title: event.slice(0, i).trim(), label: event.slice(i + 1).trim() }; };
const LINE = String.raw`\d+(?:\.\d+)?`, SHORT = new RegExp(String.raw`^Spread ([+-])(${LINE})$`), NAMED = new RegExp(String.raw`^(?:Spread:? )?(.+?) \([+-]${LINE}\)$`);
const PART = /\b(?:[12]H|[1-4]Q|[1-3]P|(?:1st|2nd|3rd|4th|first|second|third|fourth) (?:half|quarter|period|inning)|F5)\b/i;
/** How a game bet is written. */
export function formOf(event: string): Form {
  const { label } = splitEvent(event);
  if (event.includes("|")) return "player or other";
  if (!label) return "winner";
  if (PART.test(label)) return "part of the game";
  if (SHORT.test(label)) return "spread, no team named";
  if (NAMED.test(label)) return "spread, team named";
  if (new RegExp(`^O/U ${LINE}$`).test(label)) return "total";
  return !label.includes(":") && new RegExp(`^.+ O/U ${LINE}$`).test(label) ? "team total" : "player or other";
}

export const WHY_NOT = {
  form: "it is no spread of the whole game without a team's name",
  names: "its two sides are not the two teams of its title",
  noRule: "no rule is stored for it",
  silent: "the stored rule does not say in the one wording we know who must win by how much",
  twoWays: "the stored rule says it in two ways that do not agree",
  team: "the rule names a team that is on neither side",
  number: "the rule's number is not the listing's",
  sign: "the listing has a plus sign, which we have never seen explained",
} as const;
export type WhyNot = keyof typeof WHY_NOT;
/** `team` must win by over `line`. `yes`: whether that is the side the listing's price belongs to (its first outcome). */
export type Spread = { team: string; against: string; line: number; yes: boolean };

const plain = (s: string) => s.replace(/\\/g, "").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim(), same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const SAYS = /\bresolves? to "([^"]{1,60})" if (?:the )?(.{1,60}?) wins? the (?:game|match) by (\d{1,3}) or more (?:points?|goals?|runs?)\b/gi, ELSE = /\botherwise,? (?:this market|it)(?: will)? resolves? to "([^"]{1,60})"/gi;

export function spreadOf(b: PolyListing, held: Held | null | undefined): Spread | { why: WhyNot } {
  const { title, label } = splitEvent(b.event), m = SHORT.exec(label), sides = /^(.+?) (?:vs\.?|@|at) (.+?)$/i.exec(title), other = b.other?.trim() ?? "", first = b.outcome.trim();
  if (!m || formOf(b.event) !== "spread, no team named") return { why: "form" };
  if (!sides || !other || same(first, other) || !((same(first, sides[1]) && same(other, sides[2])) || (same(first, sides[2]) && same(other, sides[1])))) return { why: "names" };
  if (m[1] === "+") return { why: "sign" };
  const text = plain(`${held?.rule ?? ""} ${held?.must ?? ""}`);
  if (!text) return { why: "noRule" };
  const said = [...text.matchAll(SAYS)].map((x) => ({ paid: x[1].trim(), wins: x[2].trim(), by: Number(x[3]) })), els = [...text.matchAll(ELSE)].map((x) => x[1].trim());
  if (!said.length) return { why: "silent" };
  const s = said[0];
  if (said.some((x) => !same(x.paid, x.wins) || !same(x.paid, s.paid) || x.by !== s.by)) return { why: "twoWays" };
  const yes = same(s.paid, first);
  if (!yes && !same(s.paid, other)) return { why: "team" };
  const team = yes ? first : other, against = yes ? other : first;
  if (els.some((x) => !same(x, against))) return { why: "twoWays" };
  // "by 8 or more" is "over 7.5"; a whole number in the listing could end level and is left out with the rest.
  return Number(m[2]) + 0.5 === s.by ? { team, against, line: Number(m[2]), yes } : { why: "number" };
}
/** The same bet written the way the older readers know ("Spread: Rockets (-7.5)"), so that game and side are found by them, unchanged. */
export const asNamed = <T extends PolyListing>(b: T, s: Spread): T => ({ ...b, event: `${splitEvent(b.event).title}: Spread: ${s.team} (-${s.line})` });

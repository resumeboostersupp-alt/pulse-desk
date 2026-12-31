// The words of "Before you trust this bet" (kpm4): what a listing's kept terms say, line by line, and which points they do
// not cover. Kept apart from the reader (bet-terms.ts) so a page loads the words and not the reading. Pure.

import { GAME_BET, namesOf, PLAYER_BET, pointLabel, type Point } from "./rule-points.ts";

/** Raised when the reading below changes what it would keep; stored terms of another number are read again. */
export const TERMS_V = 1;

export type Terms = {
  v: number;
  /** The sentence that says what must happen for Yes (or for the named side). */
  must?: string;
  /** Who or what decides, as named (a host or a name), and the sentence that names it. */
  by?: string;
  who?: string;
  tie?: string;
  /** Postponed, cancelled, abandoned, moved. */
  off?: string;
  /** A figure not published, late or revised. */
  gap?: string;
  /** A sentence about ending before the stated close, and Kalshi's own flag for it. */
  early?: string;
  can?: boolean;
  /** A sentence in which a share pays something other than $1 or nothing. */
  part?: string;
  /** Kalshi: when a result is expected, the last moment it allows itself, and the wait after a result, in seconds. */
  due?: string;
  last?: string;
  wait?: number;
  /** Read from the stored start of the rules only (the first 400 characters), not from the whole text. */
  cut?: boolean;
  /** When the event itself is due to start, where the rules state a time in New York. */
  starts?: string;
  /** algo28: two more times from the same answers, kept to be measured beside known starts. No page and no count uses either as a start: Kalshi's occurrence time, Polymarket's game start time. */
  occ?: string;
  game?: string;
  /** kpm177, only while its switch is on: the rule's other sentences on overtime, a tie, a move, a call-off or someone who does not play; `all` when none of them was left out. */
  more?: string[];
  all?: true;
};

const one = (s: unknown): string => (typeof s === "string" ? s.replace(/\s+/g, " ").trim() : "");

/** Words that follow a source's name and are not part of it ("IMF PortWatch is above 190", "Flashscore may be used"). */
const AFTER_NAME = /(?:\s+(?:for (?:the|its|each|this|December|November|January|April|February)|in the|on the|released|reported|closing|provided|is|are|was|were|has|have|may|might|can|could|will|would|shall|should|be|before|after|from|during|between|above|below|under|over|to|that|which|who|whose|with|within|upon|exactly|used|considered|reports?|showing?)\b|['’]s (?=[a-z(“"])).*$/;
/** Things that are named after "as determined by" and are not a source. */
const NOT_A_SOURCE = /^(?:[A-Z]{2,5} )?rules?$|^Section \d|payout|^(?:the )?(?:official )?(?:rules|terms|date|time|market|exchange)$|^polymarket|\.amazonaws\.com$/i;

/** A source's name with what the sentence went on to say taken off; "" when what is left names nobody. */
export function tidySource(name: string | null | undefined): string {
  let s = one(name).replace(/^.*\breported by (?:the )?(?=[A-Z])/, "").replace(/…$/, "").replace(AFTER_NAME, "").replace(/[\s,;:.–-]+$/, "").replace(/^the\s+/i, "");
  if (s.endsWith(")") && !s.includes("(")) s = s.replace(/\)+$/, "").trim();
  if (s.includes("(") && !s.includes(")")) s = s.slice(0, s.indexOf("(")).trim();
  return !s || NOT_A_SOURCE.test(s) ? "" : s.slice(0, 80);
}

const NY = /* @__PURE__ */ new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
/** "Jan 3, 2027, 8:20 PM ET": always with the year, since some bets close years away. */
export const etWords = (x: string): string => `${NY.format(new Date(x))} ET`;

export type TermLine = { name: string; text: string; quoted?: boolean };

const waitWords = (s: number): string => {
  if (s < 90) return `${Math.round(s)} seconds`;
  if (s < 5400) return `${Math.round(s / 60)} minutes`;
  if (s < 172800) return `${Math.round(s / 3600)} ${Math.round(s / 3600) === 1 ? "hour" : "hours"}`;
  return `${Math.round(s / 86400)} days`;
};

/** Polymarket's stated end for a game is often the moment it starts; true when the listing's own rules show that. */
export const closeIsStart = (venue: string, t: Terms | null | undefined, closesAt: string | null): boolean =>
  venue === "polymarket" && !!t?.starts && !!closesAt && Math.abs(Date.parse(t.starts) - Date.parse(closesAt)) <= 60_000;

/** When the money is settled, in steps: trading stops, the result is due, the last moment allowed, the wait. */
export function moneyLine(venue: string, t: Terms | null, closesAt: string | null): string {
  const v = venue === "polymarket" ? "Polymarket" : "Kalshi";
  const close = closesAt && Number.isFinite(Date.parse(closesAt)) ? closesAt : null;
  const steps: string[] = [];
  // Polymarket's stated end for a game is its start: the market trades on through the game.
  if (closeIsStart(venue, t, close)) steps.push(`${etWords(close!)} is when the event starts, not when trading or the bet ends.`);
  else if (close) steps.push(venue === "polymarket" ? `${v}'s stated end is ${etWords(close)}; it can trade past it.` : `Trading stops by ${etWords(close)}.`);
  if (t?.due) steps.push(`${v} expects the result by ${etWords(t.due)}.`);
  if (t?.last && t.last !== t.due) steps.push(`It allows itself until ${etWords(t.last)}.`);
  if (t?.wait != null) steps.push(t.wait === 0 ? "No wait is stated after the result." : `Then ${waitWords(t.wait)} pass before the money is paid.`);
  else steps.push("How long after the result the money is paid, the rules we hold do not say.");
  return steps.join(" ");
}

/** The lines of "Before you trust this bet", and the points the rules held do not cover. */
export function termLines(t: Terms): { lines: TermLine[]; unsaid: string[] } {
  const lines: TermLine[] = [];
  const unsaid: string[] = [];
  const put = (name: string, text: string | undefined, missing: string) => {
    if (!text) unsaid.push(missing);
    else {
      // One sentence often covers two points ("cancelled or tied, 50-50"): it is shown once, under both names.
      const twin = lines.find((l) => l.quoted && l.text === text);
      if (twin) twin.name = `${twin.name}; ${name.toLowerCase()}`;
      else lines.push({ name, text, quoted: true });
    }
  };
  put("What must happen", t.must, "what must happen, in one sentence");
  if (t.by && !t.who) lines.push({ name: "Who decides", text: `${t.by}.` });
  else put("Who decides", t.who, "who decides, or from which source");
  put("A tie", t.tie, "a tie");
  put("Called off or moved", t.off, "an event called off or moved");
  put("A missing or changed figure", t.gap, "a figure that is missing, late or changed later");
  if (t.early) lines.push({ name: "Can it close early", text: t.early, quoted: true });
  else if (t.can != null) lines.push({ name: "Can it close early", text: t.can ? "Yes, Kalshi marks it as one that can close before its stated time." : "No, by Kalshi's own mark on the listing." });
  else unsaid.push("whether it can close early");
  if (t.part) put("When a share pays part of $1", t.part, "");
  return t.all || t.more ? withMore(t, lines, unsaid) : { lines, unsaid };
}

/** kpm177: the added sentences under the points they speak of, and the silences told by the same reading; a silence only where the whole rule was read. */
function withMore(t: Terms, lines: TermLine[], unsaid: string[]): { lines: TermLine[]; unsaid: string[] } {
  const held = [t.must, t.tie, t.off, t.gap, t.early, t.part, ...(t.more ?? [])];
  const said = new Set<Point>(held.flatMap(namesOf));
  for (const s of t.more ?? []) lines.push({ name: pointLabel(namesOf(s)), text: s, quoted: true });
  const left = unsaid.filter((u) => !(u === "a tie" && said.has("tie")) && !(u === "an event called off or moved" && (said.has("moved") || said.has("off"))));
  if (t.all) {
    const must = t.must ?? "", game = GAME_BET.test(must);
    if (game && !said.has("over")) left.push("overtime");
    if (game && said.has("moved") && !said.has("off")) left.push("a game called off for good");
    if (game && said.has("off") && !said.has("moved")) left.push("a game moved to another day");
    if (game && PLAYER_BET.test(must) && !said.has("out")) left.push("a player who does not play");
  }
  return { lines, unsaid: left };
}

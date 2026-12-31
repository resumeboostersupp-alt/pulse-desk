// kpm177: which of five points a sentence of an exchange's rule is about: overtime, a tie, an event moved to another day, one called
// off, and someone who does not play. It only finds the sentence; what the sentence means is never worked out here. Pure.
export const POINTS = ["over", "tie", "moved", "off", "out"] as const;
export type Point = (typeof POINTS)[number];

/** Words that look like a point and are not one: a tennis "Main Draw", a drug "rescheduled from Schedule I", a proof "withdrawn", who breaks a scoreless spell. */
const NOT_ONE = /\b(?:main|qualifying|qualifier|singles|doubles|lottery|cup|bracket) draws?\b|\bdraws? (?:results?|numbers?|date)\b|\breschedul\w* (?:from|to|as|under) (?:a lower )?(?:drug )?schedule\b|\bretracted, withdrawn\b/gi;
const ABOUT: Readonly<Record<Point, RegExp>> = {
  over: /\b(?:overtimes?|extra[- ]time|shoot-?outs?|extra innings|stoppage time|penalty kicks?)\b/i,
  tie: /\b(?:ties?|tied|draws?|drawn|dead[- ]heat)\b/i,
  moved: /\b(?:postpon\w*|reschedul\w*|delay(?:ed|s)?|make-?up (?:game|match|date)|moved to (?:a|an|another) \w*\s?(?:day|date)|(?:game|match|event|fight|bout|contest)\b.{0,160}?\b(?:does|do|did|is|has|was|will|can)(?:not| not) (?:be(?:en)? )?(?:start|started|begin|begun|commence|take place|taken place|held|play|played|occur|happen|resume|finish(?:ed)?|completed?|concluded?))\b/i,
  off: /\b(?:cancell?ed|cancell?ations?|cancels?|called off|abandon\w*|forfeit\w*|walkover|no[- ]contest|suspended|suspension|voided?)\b/i,
  out: /\b(?:does|do|did|has|is|are|was|will)(?:not| not) (?:play(?:ed)?|start|enter|participat\w+|appear|compete|dress|take the (?:field|court|ice)|active)\b|\b(?:inactive|scratched|DNP|injur\w+|ruled out|withdraws?|withdrew|withdrawn|withdrawal|pulls out|retires? (?:from|before|during) the (?:match|game|event)|disqualif\w+)\b/i,
};
/** "If the game is cancelled, does not start by Friday or is abandoned": the game does not start, no player is meant. */
const GAME_NOT = /\b(?:game|match|event|fight|bout|contest|season|series|tournament)\b.{0,160}?\b(?:does|do|did|has|is|are|was|will)(?:not| not) (?:be )?(?:play(?:ed)?|start|active)\b/gi;
const PERSON = /\b(?:players?|pitchers?|fighters?|athletes?|competitors?|participants?|goalies?|goaltenders?|quarterbacks?|golfers?|drivers?|starters?|he|she|they)\b/i;
/** The points a sentence is about, in the order above; none for most. */
export function namesOf(sentence: string | null | undefined): Point[] {
  const s = (sentence ?? "").replace(NOT_ONE, " ");
  const people = PERSON.test(s) ? s : s.replace(GAME_NOT, " ");
  return s ? POINTS.filter((p) => ABOUT[p].test(p === "out" ? people : s)) : [];
}

export const POINT_NAME: Readonly<Record<Point, string>> = { over: "Overtime", tie: "A tie", moved: "Moved to another day", off: "Called off for good", out: "Someone who does not play" };
/** One label for a sentence on one or more points: "Moved to another day, called off for good". */
export const pointLabel = (points: readonly Point[]): string => points.map((p, i) => (i ? POINT_NAME[p].toLowerCase() : POINT_NAME[p])).join(", ");

/** What the main sentence of a bet shows it to be about; used only to say which silence is worth telling. */
export const GAME_BET = /\b(?:game|match|fight|bout)\b/i;
export const PLAYER_BET = /\b(?:records?|scores?|throws?|rush(?:es)?|makes?|hits?)\b[^.]{0,60}\b(?:points|rebounds|assists|steals|blocks|touchdowns?|yards|receptions|goals?|shots|saves|strikeouts|hits|home runs?|three-pointers)\b/i;

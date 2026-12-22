// outside3 (register 2026-12-22-outside2-matcher-corpus, amended by 2026-12-22-outside3-corpus-as-drawn): the crowd
// matcher's candidate version 3, written from the corpus's two WORKING thirds only (thirds 1 and 2), before the held-out
// third 0 was labelled. Pure. Version 2 (bet-outside/crowd-match.ts) is unchanged and stays on the board unless version 3
// passes the registered bar on third 0, measured once.
//
// Version 3 is version 2 run on wordings first put through four general rewrites, each from a pair of the working thirds:
//   1. "America" is the United States: it reads as "US" (version 2 drops "us" as filler but keeps "America" as a word,
//      so "Will the US declare war on Iran" and "Will America declare war on Iran" read apart). "American" is left alone,
//      and so is "America" inside a name (followed by a capitalised word, or after one in capitals: "SAVE America Act").
//   2. Only the House impeaches: beside "impeach", the word "House" adds nothing (the White House is left alone).
//   3. "Wil" is a misspelling of "will".
//   4. "Jensen" names one person in these questions: Jensen Huang (as version 2 already does for Trump, Musk, Putin).
import { matchCrowd, type CrowdEvent, type CrowdMarket, type CrowdMatch } from "../bet-outside/crowd-match.ts";

export const CROWD_MATCH_V3 = 3;

const REWRITES: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bWil\b/g, "Will"],
  [/\bwil\b/g, "will"],
  [/\bJensen\b(?! Huang)/g, "Jensen Huang"],
];

/** One wording through version 3's rewrites. */
export function v3Text(s: string): string {
  let out = s.replace(/\bAmerica\b(?![\w'’])/g, (w, at: number, all: string) => (/^ ?[A-Z]/.test(all.slice(at + w.length, at + w.length + 2)) || /\b[A-Z]{2,} $/.test(all.slice(Math.max(0, at - 12), at)) ? w : "US"));
  out = REWRITES.reduce((x, [re, to]) => x.replace(re, to), out);
  if (/impeach/i.test(out)) out = out.replace(/\b(?:the )?House(?: of Representatives)?\b/g, (w, at: number, all: string) => (/\bWhite $/.test(all.slice(Math.max(0, at - 6), at)) ? w : " "));
  return out.replace(/\s{2,}/g, " ").trim();
}

/** Version 3: version 2 on the rewritten wordings (the event's title and outcomes, the market's question and answers). */
export function matchCrowdV3(e: CrowdEvent, m: CrowdMarket): CrowdMatch | null {
  const ev: CrowdEvent = { title: v3Text(e.title), closesAt: e.closesAt, outcomes: e.outcomes.map((o) => ({ id: o.id, label: v3Text(o.label) })) };
  const mk: CrowdMarket = { ...m, question: v3Text(m.question), answers: m.answers ? m.answers.map((a) => ({ ...a, text: v3Text(a.text) })) : m.answers };
  return matchCrowd(ev, mk);
}

// cause1 (2026-12-30-cause1-news-archive-and-its-clock): the trap of the whole program. A headline written BECAUSE the
// price moved is not news that moved it. This first plain rule marks such headlines from the first row kept; round 3 tests
// it on headlines read and labelled first. A changed rule is a new version beside this one. Pure.
export const TALK_VERSION = 1;
/** 0: not talk of the move. 1: talk of the move and nothing else. 2: talk of the move that also names a reason. */
export type Talk = 0 | 1 | 2;

const PAPER = "(?:shares?|stocks?|ADRs?|units?)";
const MOVE = "(?:ris(?:e|es|ing)|rose|jump(?:s|ed|ing)?|surg(?:e|es|ed|ing)|soar(?:s|ed|ing)?|climb(?:s|ed|ing)?|rall(?:y|ies|ied|ying)|gain(?:s|ed|ing)?|spik(?:e|es|ed|ing)|pop(?:s|ped|ping)?|rocket(?:s|ed|ing)?|skyrocket(?:s|ed|ing)?|explod(?:e|es|ed|ing)|fall(?:s|ing)?|fell|drop(?:s|ped|ping)?|plung(?:e|es|ed|ing)|sink(?:s|ing)?|sank|slid(?:e|es|ing)?|tumbl(?:e|es|ed|ing)|crash(?:es|ed|ing)?|slump(?:s|ed|ing)?|declin(?:e|es|ed|ing)|plummet(?:s|ed|ing)?|tank(?:s|ed|ing)?|dip(?:s|ped|ping)?|mov(?:e|es|ed|ing)|halt(?:s|ed)?|(?:trad(?:e|es|ed|ing) )?(?:sharply |significantly |much )?(?:higher|lower|up|down)(?! to\\b))";
const RULES: readonly RegExp[] = [
  // "Acme shares are trading higher", "Acme stock jumps 30%"
  new RegExp(`\\b${PAPER}\\b(?:[^.;:]{0,30}?)\\b${MOVE}\\b`, "i"),
  // "Why is Acme stock moving", "What's going on with Acme shares"
  new RegExp(`\\b(?:why|what(?:['’]s| is) (?:going on|happening|up|driving|behind|moving))\\b.*\\b(?:${PAPER}|${MOVE})\\b`, "i"),
  // "Acme trades higher", "Acme trading up 12%"
  /\btrad(?:es?|ed|ing) (?:sharply |significantly |much )?(?:higher|lower|up|down)\b/i,
  // lists of movers
  /\b(?:(?:top|biggest|largest|premarket|pre-market|after-hours|midday|mid-day|morning|today['’]s|day['’]s) (?:[\w-]+ ){0,2}(?:gainers?|losers?|movers?|decliners?|advancers?)|(?:gainers|losers|decliners) (?:and|&) (?:gainers|losers|decliners)|\d+ [\w -]{0,40}stocks? (?:moving|to watch|that (?:are )?mov))\b/i,
  /\b(?:52|fifty-two)[- ]week (?:highs?|lows?)\b|\b(?:hits?|reach(?:es)?|touch(?:es)?|sets?) (?:a |an |its )?(?:new |fresh )?(?:all-time|record|multi-year|yearly) (?:high|low)\b/i,
  // "circuit breaker", "volatility halt"
  /\b(?:circuit[- ]breaker|volatility (?:halt|pause|trading pause))\b/i,
];
const REASON = /\b(?:after|on (?!with\b|(?:mon|tues|wednes|thurs|fri|satur|sun)day|the day)|following|amid|because|as (?!of\b|well\b|much\b)|due to|thanks to|over|in response to|upon)\b/i;

/** The first plain rule. A headline that both tells of a move and gives a reason is 2: still never news before the move. */
export function talkOf(headline: string): Talk {
  const h = headline.replace(/\s+/g, " ").trim();
  for (const r of RULES) { const m = r.exec(h); if (m) return REASON.test(h.slice(m.index)) ? 2 : 1; }
  return 0;
}

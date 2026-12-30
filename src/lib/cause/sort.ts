// cause3 (2026-12-30-cause3-companies-own-words): what a company's own news paper tells, by plain rules on its title and first
// paragraphs. VERSION 0 IS A DRAFT AND UNTESTED: written before one paper of the corpus was read, only so that the program
// runs end to end. It is stored nowhere, used by no study and never judged as the rule; version 1 is written after the first
// 300 papers are labelled and judged on the 300 kept aside (sort-judge.ts). Pure.
import { talkOf } from "./talk.ts";

export const SORT_VERSION = 0, SORT_TESTED = false;
/** In the register's order: of two kinds told alike, the higher one counts. */
export const KINDS = ["takeover-target", "takeover-talk", "takeover-buyer", "trial", "fda", "forecast", "results", "share-sale", "buyback", "dividend", "debt", "contract", "partner", "chief", "legal", "product", "move-talk", "routine", "other"] as const;
export type Kind = (typeof KINDS)[number];
export const DIRECTED: readonly Kind[] = ["trial", "fda", "forecast", "results", "legal", "contract", "chief"];
export type Way = -1 | 0 | 1;
export type Sorted = { kind: Kind; way: Way };

const RULES: ReadonlyArray<[Kind, RegExp]> = [
  ["takeover-talk", /\b(?:strategic alternatives|unsolicited|non-?binding (?:proposal|offer|indication)|(?:rejects?|reviews?|confirms? receipt of) [^.]{0,60}(?:proposal|offer)|takeover speculation)\b/i],
  ["takeover-target", /\bto be acquired\b|\bagree(?:s|d|ment)? to be (?:acquired|bought|taken private)|\bgo-?private\b|\btender offer (?:for|to acquire) (?:all|any and all)|\bper share in cash\b|\bstockholders approve (?:the )?(?:merger|acquisition by)/i],
  ["takeover-buyer", /\b(?:to acquire|acquires|acquired|completes? (?:the |its )?(?:acquisition|purchase|sale|divestiture)|agreement to (?:acquire|purchase|sell)|divest(?:s|iture)?|merger with|business combination)\b/i],
  ["fda", /\b(?:FDA|Food and Drug Administration|EMA|CHMP|European Commission)\b[^.]{0,120}\b(?:approv\w*|clear(?:s|ed|ance)|accept\w*|reject\w*|complete response|clinical hold|designation|grant\w*|refus\w*|advisory committee)\b|\bcomplete response letter\b|\b510\(k\)|\b(?:receives?|granted|announces) (?:U\.?S\.? )?FDA\b/i],
  ["trial", /\b(?:phase (?:[1-4]|I{1,3}V?)[ab]?|clinical (?:trial|study|data)|pivotal|top-?line|primary endpoint)\b[^.]{0,160}\b(?:results?|data|met|meets?|achiev\w*|fail\w*|endpoint|demonstrat\w*|discontinu\w*)\b|\btop-?line (?:results|data)\b/i],
  ["forecast", /\b(?:rais\w*|increas\w*|lower\w*|cut\w*|reduc\w*|updat\w*|reaffirm\w*|withdraw\w*|provid\w*|issu\w*|narrow\w*)\b[^.]{0,60}\b(?:guidance|outlook|forecast)\b/i],
  ["results", /\b(?:preliminary|first|second|third|fourth|full)[- ](?:quarter|year)\b[^.]{0,60}\b(?:results|revenue|sales|earnings)\b|\bmonthly (?:sales|traffic|operating)\b|\bpreliminary (?:unaudited )?(?:results|revenue)\b/i],
  ["share-sale", /\b(?:pric(?:es|ing) (?:of )?(?:an? |its )?[^.]{0,60}offering|(?:public|registered direct|follow-?on|private|equity|common stock|secondary) offering|private placement|at-the-market|convertible (?:senior )?notes)\b/i],
  ["buyback", /\b(?:(?:share|stock) (?:repurchase|buyback)|repurchase (?:program|authorization|of (?:shares|common stock))|buyback)\b/i],
  ["dividend", /\b(?:(?:declares?|increases?|raises?|announces?|suspends?)\b[^.]{0,60}\b(?:dividend|distribution)|(?:reverse |forward )?stock split)\b/i],
  ["debt", /\b(?:senior notes|credit (?:facility|agreement)|term loan|refinanc\w*|notes offering|redemption of|indebtedness|forbearance|event of default|indenture)\b/i],
  ["chief", /\b(?:appoint\w*|names?|resign\w*|retire\w*|succe(?:ed|ssion)\w*|steps? down)\b[^.]{0,100}\b(?:chief|CEO|CFO|president|chair\w*|director|board)\b/i],
  ["legal", /\b(?:settle(?:s|ment)|lawsuit|litigation|jury|court|patent (?:ruling|infringement)|investigation|subpoena|delist\w*|(?:Nasdaq|NYSE)[^.]{0,60}(?:notice|deficien\w*|non-?compliance))\b/i],
  ["contract", /\b(?:award(?:s|ed)?|wins?|secures?|receives?)\b[^.]{0,80}\b(?:contracts?|orders?|task order)\b|\b(?:purchase|supply|multi-?year) (?:order|agreement|contract)\b/i],
  ["partner", /\b(?:partner(?:s|ship|ing)?|collaborat\w*|licens(?:e|ing) agreement|joint venture|strategic alliance|teams? up)\b/i],
  ["product", /\b(?:launch\w*|unveil\w*|introduc\w*|opens?|opening|commercial availability|milestone|production|deliver(?:s|ed|ies)|expands?|expansion)\b/i],
  ["routine", /\b(?:investor (?:presentation|day|conference)|to present at|presentation (?:materials|slides)|annual meeting|webcast|slides?|participat\w* in [^.]{0,40}conference|reg(?:ulation)? FD disclosure)\b/i],
];
const GOOD: Partial<Record<Kind, RegExp>> = {
  trial: /\b(?:met (?:its|the|all|both)|meets?|positive|achiev\w*|statistically significant|successful\w*)\b/i,
  fda: /\b(?:approv(?:es|ed|al)|clear(?:s|ed|ance)|grant(?:s|ed)|accept(?:s|ed|ance)|lift\w* [^.]{0,30}hold|removed)\b/i,
  forecast: /\b(?:rais\w*|increas\w*|above|exceed\w*|ahead of)\b/i,
  results: /\b(?:record|exceed\w*|above|increase\w*|growth)\b/i,
  legal: /\b(?:favorable|dismiss\w*|regain(?:s|ed) compliance|in favor of|wins?)\b/i,
  contract: /\b(?:award\w*|wins?|secures?|receives?)\b/i,
};
const BAD: Partial<Record<Kind, RegExp>> = {
  trial: /\b(?:did not (?:meet|achieve)|fail\w*|not statistically|miss(?:es|ed)|discontinu\w*|terminat\w*|halt\w*)\b/i,
  fda: /\b(?:complete response letter|clinical hold|refus\w*|reject\w*|not approv\w*|declin\w*|voted against)\b/i,
  forecast: /\b(?:lower\w*|cut\w*|reduc\w*|withdr\w*|below|suspend\w*)\b/i,
  results: /\b(?:below|decrease\w*|decline\w*|shortfall|loss)\b/i,
  legal: /\b(?:delist\w*|deficien\w*|non-?compliance|subpoena|against the company|unfavorable)\b/i,
  contract: /\b(?:terminat\w*|cancel\w*|loss of)\b/i,
};
const first = (s: string): Kind | null => {
  let best: { k: Kind; at: number } | null = null;
  // what is told first counts; the register's order settles a tie
  for (const [k, r] of RULES) { const m = r.exec(s); if (m && (!best || m.index < best.at - 25)) best = { k, at: m.index }; }
  return best?.k ?? null;
};
export function sortPaper(w: { title: string; lead: string }): Sorted {
  const kind: Kind = (talkOf(w.title) ? "move-talk" : null) ?? (w.title ? first(w.title) : null) ?? first(w.lead.slice(0, 500)) ?? "other";
  // the title says which way first; a no is looked for before a yes ("did not meet")
  for (const s of [w.title, w.lead.slice(0, 500)]) {
    if (BAD[kind]?.test(s)) return { kind, way: -1 };
    if (GOOD[kind]?.test(s)) return { kind, way: 1 };
  }
  return { kind, way: 0 };
}

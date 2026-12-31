// earn12: does ONE sentence kept from a company's own report say that the company has a material weakness in its controls at the time of
// the report? Version ws4, register 2026-12-31-earn12-weak-controls-ws4. Pure. Never edited after its seal (research/earn/round12-seals-ws4.json):
// a mended finder is a new version with a new entry. ws1 and ws2 did not pass and stay as they were sealed and judged.
import { OTHER, tidy } from "./sign-words2.ts";
export const WORDS4_VERSION = "ws4";

const MW = "material weakness(?:es)?";
/** Words that make what follows them a thing that could be, or a thing being checked. "May" the month is not one of them. */
const OPEN = /\b([Ii]f|[Ww]hether|could|might|may|would|[Uu]nless|[Ii]n the event|[Ss]hould (we|the|our)|[Aa]ssess(ing|es)? the risk|[Rr]isk that|[Oo]btaining an understanding|is defined|[Aa]ny|[Uu]ndetected|[Nn]o assurance|cannot (assure|be certain|provide|give)|[Oo]ccasionally|[Ff]rom time to time)\b/;
const NOT_OVER = /\b(not|n't|until|once|before|when|cannot|unable)\b[^.;]{0,70}\b(resolved|eliminated|remediated|corrected|remedied)/i;
const OVER = /\b(has|have|had|was|were|been|is|are) (now |since |fully |successfully |subsequently |been )*(remediated|corrected|resolved|eliminated|remedied)|\b(we|company|management) (have |has )?(fully |successfully |since |subsequently )?remediated|\bno longer|(completed|completion of) (the|our) remediation|\bremediation\b[^.;]{0,80}\b(was|is|has been) (now )?completed?\b|\bresult of the remediation/i;
/** An earlier year or an earlier report: the sentence does not say that the weakness is still there ... */
const PAST = /\bprevious(ly)?\b|\bin the past\b|\b(prior|earlier|last|preceding) (fiscal )?(years?|periods?|quarters?)\b|\bearlier (in|this)\b|\bformerly\b|\bhistorically\b|\bhad (identified|determined|concluded)\b|\bFor example\b|\b[Ii]n (January |February |March |April |May |June |July |August |September |October |November |December )?(fiscal (year )?)?(19|20)\d\d, (we|the|our|management)\b|\b(audits?|preparation|review|issuance|filing) of (our|the|its)\b[^.;]{0,140}\b20\d\d\b|\b(described|reported|disclosed|discussed)\b[^.;]{0,30} in (our|the|its) ([\w,]+ ){0,4}(Annual|Quarterly) Report\b/i;
/** ... unless it says so. */
const STILL = /\bnot (yet )?(been )?(fully |yet )*(remediated|corrected|remedied)|\bcontinues? to (have|exist|be)|\bstill\b|\bremains?\b|\bongoing\b/i;
const NONE = new RegExp(`\\bno (?:[a-z]+ ){0,3}${MW}|\\b(?:not|neither|never)\\b[^.;,]{0,60}\\b${MW}`, "i");
/** "Not effective", "did not maintain", "not remediated": a "not" that does not take the weakness away. */
const OTHER_NOT = /\b(not|n't) (yet )?((be|been|being|fully|properly|adequately|effectively) )*(effective|maintain\w*|remediat\w+|operat\w+|design\w*|implement\w*|corrected|remedied|(have |had )?(a |an )?(sufficient|adequate|enough|appropriate|proper|effective))/gi;
/** Words that may stand between "the" and the weakness and still point at one that is there. */
const KIND = "(?:(?:related|identified|existing|current|ongoing|remaining|unremediated|outstanding|aforementioned|foregoing|above|following|same|disclosed|described|two|three|four|five|several|other|noted|and|such) ){0,3}";
const STATED: readonly RegExp[] = [
  new RegExp(`\\b(?:we|management|company|partnership|trust|bank|corporation|registrant|auditors?|firm|officers?|it|has|have|and|evaluation|assessment|also|he|they|LLP) (?:have |has |also |each |\\w+ly ){0,3}(?:identified|found|concluded|determined)\\b[^.;]{0,200}?\\b${MW}`, "i"),
  new RegExp(`\\b(?:has|have|had) (?:a|an|one or more|two|three|several|certain|the following) (?:[a-z]+ ){0,2}${MW}`, "i"),
  new RegExp(`\\b${MW}\\b[^.;]{0,60}?\\b(?:has|have) (?:also )?been (?:identified|included)`, "i"),
  new RegExp(`\\b(?:the|these|this|our|those|its) ${KIND}${MW}`, "i"),
  new RegExp(`\\b(?:not (?:been |be )?(?:fully |operating )?effective|ineffective|did not (?:design and )?maintain)\\b[^;]{0,340}?\\b${MW}`, "i"),
  new RegExp(`\\bthere (?:is|are|was|were|existed|exists?) (?:a |an |certain |several |two |three |one or more )?${MW}`, "i"),
  new RegExp(`\\b(?:notwithstanding|despite|due to|because of|in light of) (?:such|a|an|certain|the existence of(?: an?| the| these| such| certain)?) (?:[a-z]+ ){0,2}?${MW}`, "i"),
  new RegExp(`\\b${MW}\\b[^.;]{0,80}?\\b(?:described|discussed|disclosed|noted|identified|set forth|referred to|mentioned) (?:above|below|herein|elsewhere)`, "i"),
  new RegExp(`\\b${MW} (?:continues?|remains?|still exists?)\\b`, "i"),
  new RegExp(`\\binformation (?:related to|regarding|about|on|concerning) (?:the |our )?identified ${MW}`, "i"),
];
/** Said even inside a sentence about what could happen: the thing is there already. */
const STANDS: readonly RegExp[] = [
  new RegExp(`\\b(?:our|the|its) (?:existing|current|ongoing|unremediated|identified) ${MW}`, "i"),
  new RegExp(`\\b${MW}\\b[^.;]{0,60}?\\b(?:described|discussed|disclosed|noted|identified) (?:above|below|herein|elsewhere)`, "i"),
  new RegExp(`\\b(?:remediat\\w+|remedy|correct|address|resolve) (?:the|our|these|this) ${KIND}${MW}`, "i"),
];

/** True only when the sentence states it. Anything unclear is false. */
export function statesWeakness(sentence: string | null | undefined): boolean {
  const s = tidy(sentence);
  if (!/material weakness/i.test(s) || OTHER.test(s) || NONE.test(s.replace(OTHER_NOT, "").replace(/\b(due to|because)\b/gi, ";"))) return false;
  if (OVER.test(s) && !NOT_OVER.test(s)) return false;
  if (PAST.test(s) && !STILL.test(s)) return false;
  const first = s.search(/material weakness/i);
  for (const p of STANDS) {
    const m = p.exec(s);
    // "If we identify a material weakness and cannot remediate the material weakness ..." speaks of one that is not there.
    if (m && !(OPEN.test(s.slice(0, m.index)) && first < m.index)) return true;
  }
  for (const p of STATED) {
    const m = p.exec(s);
    // Only what stands before the weakness can make it a mere possibility; "and may identify others in the future" after it does not.
    if (m && !OPEN.test(s.slice(0, m.index + m[0].length))) return true;
  }
  return false;
}

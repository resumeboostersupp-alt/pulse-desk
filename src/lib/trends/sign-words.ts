// earn11: does ONE sentence kept from a company's own report say that the company has substantial doubt about going on, or a material
// weakness in its controls, at the time of the report? Register 2026-12-31-earn11-signs-of-trouble. Pure. Version ws1: never edited
// after its seal (research/earn/round11-seals.json); a mended finder is a new version with a new entry.
//
// The words alone will not do: an auditor's report tells how "the risk that a material weakness exists" is looked at, a list of risks
// says what could happen, and a report may tell of another company's doubt. So a sentence is taken only when it states the thing.
export const WORDS_VERSION = "ws1";
export type Said = "doubt" | "weak";

/** Words that make what follows them a thing that could be, or a thing being checked. "May" the month is not one of them. */
const OPEN = /\b([Ii]f|[Ww]hether|could|might|may|would|[Uu]nless|[Ii]n the event|[Ss]hould (we|the|our)|[Aa]ssess(ing|es)? the risk|[Oo]btaining an understanding|is defined|any)\b/;
const OVER: Readonly<Record<Said, RegExp>> = {
  doubt: /\b(has|have|had|was|were|been|is|are) (been )?(alleviated|resolved|removed|eliminated)|\balleviate[sd]? (the|such|this|that|any) (substantial )?doubt|no longer/i,
  weak: /\b(has|have|had|was|were|been|is|are) (now |since |fully |successfully |been )*(remediated|corrected|resolved|eliminated)|\bwe (fully |successfully )?remediated|no longer|(completed|completion of) (the|our) remediation/i,
};
const NOT_OVER = /\b(not|n't|until|once|before|when)\b[^.;]{0,80}\b(alleviated|resolved|removed|eliminated|remediated|corrected)|\bnot alleviate/i;
/** The company itself: "its ability" after another company's full name is that company's. */
const OTHER = /\b(Corporation|Corp\.|Inc\.|LLC|L\.P\.|Ltd\.?|plc|Holdings)('s)?,? (has |have |had )?(disclosed|announced|reported|stated|said|filed)\b/;

const STATED: Readonly<Record<Said, readonly RegExp[]>> = {
  doubt: [
    /\b(raises?|raised|raising|casts?|creates?|created) (a )?(substantial doubt)/i,
    /\bthere (is|was|exists?|remains?|continues to be) (a )?substantial doubt/i,
    /\bsubstantial doubt (exists|existed|remains|continues to exist)/i,
    /\b(express(es|ed|ing)?|includ(es|ed|ing)|contain(s|ed|ing)?) (an? )?([a-z]+ ){0,8}substantial doubt/i,
    /\bthe substantial doubt (regarding|about|as to)/i,
  ],
  weak: [
    /\b(identified|found|concluded|determined)\b[^.;]{0,160}\bmaterial weakness(es)?/i,
    /\b(has|have|had) (a|an|one or more|two|three|several|certain|the following) ([a-z]+ ){0,2}material weakness(es)?/i,
    /\bmaterial weakness(es)?\b[^.;]{0,60}\b(has|have) been (identified|included)/i,
    /\bmaterial weakness(es)? (exists|existed|described|discussed|identified|noted|continues?|remains?|that (we|management|the Company) (have |has )?identified|in our)/i,
    /\bnot (been )?effective\b[^.]{0,200}\bmaterial weakness/i,
    /\b(remediate|remediating|remediation of|address|addressing) (the|these|this|our|such|those) ([a-z]+ ){0,3}material weakness/i,
    /\b(the|these|this) following (were |was |are |is )?([a-z]+ ){0,3}material weakness/i,
  ],
};
/** Said even inside a sentence about what could happen: the thing is there already. */
const STANDS: Readonly<Record<Said, RegExp>> = {
  doubt: /\b(conclusion|concluded|determined) that there is substantial doubt/i,
  weak: /\b(our|the) (existing|current|ongoing|unremediated) material weakness|\bmaterial weakness(es)? (described|discussed|disclosed|noted) (above|below|herein|elsewhere)/i,
};

/** True only when the sentence states it. Anything unclear is false. */
export function states(what: Said, sentence: string | null | undefined): boolean {
  const s = String(sentence ?? "").replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();
  if (!s || (what === "doubt" ? !/substantial doubt/i.test(s) : !/material weakness/i.test(s))) return false;
  if (OVER[what].test(s) && !NOT_OVER.test(s)) return false;
  if (what === "doubt" && (OTHER.test(s) || /\b(do|does|did) not (raise|cast|create)|\bno substantial doubt|not[^.;]{0,30}substantial doubt/i.test(s))) return false;
  if (what === "weak" && (/\b(no|not (have|identif\w+|find|detect\w*)( any| a)?) ([a-z]+ ){0,3}material weakness/i.test(s) || /\b(previously (identified|reported|disclosed)|in the past|prior years?|formerly)\b/i.test(s) && !/\b(not|continue[sd]?|remains?|still)\b/i.test(s))) return false;
  if (STANDS[what].test(s)) return true;
  for (const p of STATED[what]) {
    const m = p.exec(s);
    // Only what stands before it in the sentence can make it a mere possibility; "and if we fail to mend it ..." after it does not.
    if (m && !OPEN.test(s.slice(0, m.index + m[0].length))) return true;
  }
  return false;
}

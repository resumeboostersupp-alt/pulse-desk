// earn12: does ONE sentence kept from a company's own report say that there is substantial doubt that this company can go on, at the time of
// the report? Version ws3, register 2026-12-31-earn12-doubt-ws3. Pure. Never edited after its seal (research/earn/round12-seals.json): a
// mended finder is a new version with a new entry. ws1 (sign-words.ts) did not pass for doubt and stays as it was sealed and judged.
import { OTHER, tidy } from "./sign-words2.ts";
export const WORDS3_VERSION = "ws3";

/** The name of the accounting rule holds the words "an entity's ability to continue as a going concern". */
const TITLE = /(disclosures? of )?uncertainties about an?d? entity's ability to continue as a going concern/gi;
const OPEN = /\b([Ii]f|[Ww]hether|could|might|may|would|[Uu]nless(?! mitigated)|[Ii]n the event|[Tt]o the extent|[Ss]hould (we|the|our)|[Aa]ny (conditions?|events?)|(is|are) required to|requires?|responsibility to|determination of|[Ii]ndicators|[Rr]isk that|had (determined|concluded|expressed|raised|identified|been)|deemed)\b/;
const OVER = /\b(has|have|had|was|were|been|is|are) (now |since |been )*(alleviated|resolved|removed|eliminated|overcome|mitigated)|\balleviat(es|ed|ion|ing)\b[^.;]{0,60}\bdoubt|\b(plans?|that|which|will|and|actions|effectively|believes?) (alleviate|mitigate)\b|\b(sufficient|able) to (alleviate|mitigate|overcome)|\bno longer\b[^.;,]{0,60}substantial doubt|substantial doubt\b[^.;]{0,140}\bno longer/i;
const NOT_OVER = /\b(not|n't|until|once|before|cannot|neither|no assurance)\b[^.;]{0,100}\b(alleviat|resolv|remov|eliminat|overc[oa]me|mitigat)/i;
const NONE = /\bno (substantial|subst\w*$|conditions?|events?|such (conditions?|events?))\b|\bnot (raise|cast|create|give rise to|result in|express|have|identify|believe there is|believe that there is)\b (an?y? )?(substantial )?doubt|\bsubstantial doubt\b[^.;]{0,140}\b(was|were|is|has|does|did|do) not (been )?(raised|exist)/i;
const PAST = /\b(previously(?! (disclosed|reported|discussed|stated|described|announced|noted))|historically|formerly|in the past|in prior (years|periods))\b/i, STILL = /\b(continues|remains?|still)\b/i;
/** Somebody else's ability, or a company in general. */
const ELSE = /substantial doubt (about|regarding|as to|on|of|over|related to|concerning)( whether)? (the |such |an? |each |their |any |that )?(portfolio |other )?(entity|customer|borrower|subsidiary|issuer|company's customer|portfolio company|tenant|lessee|licensee|guarantor|counterparty|ability of (a|an|such) )|substantial doubt (about|regarding|as to) their ability/i;
const TELLS = /\b(?!Company\b|We\b|Management\b|Partnership\b|Trust\b|Corporation\b|Fund\b|It\b|Note\b|LLP\b|Registrant\b)[A-Z][\w.&]+ (has |have |had |recently |also |publicly ){0,2}(announced|disclosed)\b/;

const SD = "(?:an? |the |this )?substantial doubt";
const STATED: readonly RegExp[] = [
  new RegExp(`\\b(?:raises?|raising|casts?|casting|creates?|creating|gives? rise to|giving rise to|leads? to|led to|leading to|results? in|resulting in|causes?|causing|indicates?|expresses|expressing|expressed) ${SD}`, "i"),
  new RegExp(`\\b(?:has|have) (?:also |each |all )?(?:raised|cast|created|expressed|identified|resulted in|given rise to) ${SD}`, "i"),
  /\bthere (is|exists?|remains?|continues to (be|exist)) (a |also )?substantial doubt/i,
  /\bsubstantial doubt\b[^.;]{0,160}?\b(exists|remains|continues to exist|still exists|exis$)/i,
  /\b(includ(es|ed|ing)|contain(s|ed|ing)?) (an? )?([a-z]+ ){0,8}substantial doubt/i,
  /(^[^A-Za-z0-9]+|\S+ \S+ )the substantial doubt (regarding|about|as to)/i,
];
/** The start of a sentence is lost and what is left does not say whether the doubt is there or only looked for. */
function headless(before: string): boolean {
  const b = before.trim().replace(/,$/, "");
  if (/^(that|which|and|or|to|by \S+)?$/i.test(b) || /^((conditions?|events?|factors?|circumstances) )?(exist\w* )?(that|which)$/.test(b)) return true;
  return /^[a-z]/.test(b) && (/\baggregate,?( that| which)?$/.test(b) || /\b(conditions?|events?) (and|or) (events?|conditions?)\b/.test(b));
}
/** What stands before the doubt in its own clause: a finding, or a result, ends the talk of what could happen. */
function clause(before: string): string {
  let b = before;
  const found = [...b.matchAll(/\b(has|have|we|management|and|it|also|been) (also )?(concluded|determined)\b/gi)].pop();
  if (found) return b.slice(found.index);
  if (/\bwhether\b|\bevaluat/i.test(b)) return b;
  const so = [...b.matchAll(/\b(as a result|accordingly|therefore|consequently|thus)\b,?|, which (?=$)/gi)].pop();
  if (so) b = b.slice(so.index);
  return b;
}

/** True only when the sentence states it. Anything unclear is false. */
export function statesDoubt(sentence: string | null | undefined): boolean {
  // The store cuts a sentence at 400 characters: "there is sub" at the very end is "there is substantial doubt".
  const s = tidy(sentence).replace(TITLE, "").replace(/\bthere is (a )?sub[a-z]*( d[a-z]*)?$/i, "there is substantial doubt");
  if (!/substantial doubt/i.test(s) || OTHER.test(s) || TELLS.test(s) || ELSE.test(s) || NONE.test(s)) return false;
  if (OVER.test(s) && !NOT_OVER.test(s)) return false;
  if (PAST.test(s) && !STILL.test(s)) return false;
  for (const p of STATED) {
    const m = p.exec(s);
    if (!m) continue;
    const before = s.slice(0, m.index);
    if (/^(raise|cast|create|give rise|raising|expressed|indicate) /i.test(`${m[0]} `) && headless(before)) continue;
    if (!OPEN.test(clause(before) + m[0])) return true;
  }
  return false;
}

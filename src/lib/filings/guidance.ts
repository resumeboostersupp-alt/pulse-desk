// The guidance class of a results press release (EX-99.1 of an 8-K item 2.02), for register entry
// 2026-12-14-filings-b2-guidance. Pure pattern rules, version fl1. Before any price is read, 300 releases drawn by a
// seeded shuffle (seed 20261214) are hand-labelled and these rules must reach precision >= 0.85 on RAISED and on CUT;
// the rules are NOT tuned on that sample (a changed rule is a new version and a new register entry).
import { splitSentences } from "./define.ts";

export type GuidanceClass = "RAISED" | "CUT" | "REAFFIRMED" | "NONE";
export const GUIDANCE_VERSION = "fl1";

const TOPIC = /\b(guidance|outlook|forecast|full[- ]year (?:revenue|sales|eps|earnings|expectations)|expectations for (?:fiscal|the full year|full[- ]year))\b/i;
const CUT = /\b(lower(?:s|ed|ing)?|reduc(?:es|ed|ing)|cut(?:s|ting)?|decreas(?:es|ed|ing)|revis(?:es|ed|ing) (?:its |our |the )?(?:\w+ )?(?:guidance|outlook|forecast) (?:down|lower)|withdr(?:aw|aws|ew|awn|awing)|suspend(?:s|ed|ing)?|no longer (?:provid|expect))\w*/i;
const RAISED = /\b(rais(?:es|ed|ing)|increas(?:es|ed|ing)|lift(?:s|ed|ing)?|boost(?:s|ed|ing)?|upgrad(?:es|ed|ing)|revis(?:es|ed|ing) (?:its |our |the )?(?:\w+ )?(?:guidance|outlook|forecast) (?:up|higher))\b/i;
const REAFFIRMED = /\b(reaffirm(?:s|ed|ing)?|reiterat(?:es|ed|ing)|maintain(?:s|ed|ing)?|confirm(?:s|ed|ing)?)\b/i;
/** A raise of something that is not guidance (a dividend, a price, capital) in the same sentence does not count. */
const NOT_GUIDANCE = /\b(dividend|share repurchase|buyback|capital|debt|credit facility|prices?)\b/i;

export type GuidanceRead = { cls: GuidanceClass; sentence: string | null };

/** The release's class: CUT if any guidance sentence cuts or withdraws, else RAISED, else REAFFIRMED, else NONE. */
export function guidanceClass(text: string): GuidanceRead {
  let raised: string | null = null;
  let reaffirmed: string | null = null;
  for (const s of splitSentences(text)) {
    if (s.length > 800 || !TOPIC.test(s)) continue;
    if (CUT.test(s)) return { cls: "CUT", sentence: s.slice(0, 400) };
    if (!raised && RAISED.test(s) && !(NOT_GUIDANCE.test(s) && !/\bguidance|outlook\b/i.test(s))) raised = s.slice(0, 400);
    if (!reaffirmed && REAFFIRMED.test(s)) reaffirmed = s.slice(0, 400);
  }
  if (raised) return { cls: "RAISED", sentence: raised };
  if (reaffirmed) return { cls: "REAFFIRMED", sentence: reaffirmed };
  return { cls: "NONE", sentence: null };
}

/** The labelling sample: a seeded shuffle (mulberry32) of the accessions, the first n. Same seed, same list. */
export function drawSample(accessions: readonly string[], n = 300, seed = 20261214): string[] {
  let a = seed >>> 0;
  const rand = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const xs = [...accessions].sort();
  for (let i = xs.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [xs[i], xs[j]] = [xs[j], xs[i]];
  }
  return xs.slice(0, n);
}

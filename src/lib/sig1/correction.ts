// sig1 (2026-12-23): whether a register entry's pass survives the whole-register false-discovery correction
// (register 2026-12-14-m6-register-wide-fdr, results in m6-register-fdr-results.ts), in words a pill or a sentence can
// carry. A pass that does not survive could be one of the chance passes: it may not be shown as a plain "passed".
import { m6RegisterFdr } from "../m6-register-fdr-results.ts";

export type Correction = { state: "survives" | "does not survive" | "no readable p" | "not counted"; adjustedP: number | null };

export function correctionOf(registerId: string): Correction {
  const e = m6RegisterFdr.perEntry.find((x) => x.registerId === registerId);
  if (!e) return { state: "not counted", adjustedP: null };
  const state = e.word === "survives the whole-register correction" ? "survives" : e.word === "does not survive the whole-register correction" ? "does not survive" : "no readable p";
  return { state, adjustedP: typeof e.bestBh === "number" ? e.bestBh : e.bestBh == null ? null : Number(e.bestBh) };
}

/** The short word for a history pass: plain "passed" only when it survives the correction. */
export function passWord(registerId: string, inPart = false): string {
  const c = correctionOf(registerId);
  const head = inPart ? "passed in part" : "passed";
  return c.state === "survives" ? head : c.state === "does not survive" ? `${head}, not after correction` : `${head}, unconfirmed`;
}

/** One sentence on the correction, for a line that names a history pass. Empty when the pass survives. */
export function correctionSentence(registerId: string): string {
  const c = correctionOf(registerId);
  if (c.state === "survives") return "";
  if (c.state === "does not survive") return ` It does not survive the whole-register correction for the ${m6RegisterFdr.m} parts tested across the site (adjusted p ${c.adjustedP ?? "above 0.05"}), so it could be a chance pass.`;
  return " The whole-register correction cannot confirm it (its results give no p).";
}

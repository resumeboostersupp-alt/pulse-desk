// "Best plays" (owner 2026-12-14: "lets upgrade all of our indicators and buy signals to identify the best plays";
// models6 brief, ALL indicators item 3). ONE ranked list, built only from signals that earned a place; until one has,
// the view says so plainly and shows the strongest candidates labelled "not tested yet", never as best. Pure: every
// figure comes from a stored results file. No sizing, no orders, nothing here is advice.
//
// A signal EARNS A PLACE only when all three hold:
//   1. its registered test passed on held-out years whose sample includes the companies that later failed (one of the
//      registered survivor-free tests below reads "passed" in the test ledger);
//   2. it survives the false-discovery correction across every idea the register tried
//      (2026-12-14-m6-register-wide-fdr, scripts/m6-register-fdr.mjs);
//   3. a frozen composite turning the passed signals into one list is registered (none yet: it is written only after a
//      signal earns a place, so no list exists before then).
import { CHEAP_RULE } from "./cheap-screen.ts";

/** The registered tests whose samples include companies that later failed (Tiingo's research store). */
export const SURVIVOR_FREE_TESTS = ["2026-12-08-survivor-free-rules-history", "2026-12-09-tiingo-rule-sweep-sample", "2026-12-09-tiingo-explosive4-bars-survivor-audit"] as const;

export type FdrEntry = { registerId: string; raw: string; word: string };
export type FdrFile = { m: number; judged: number; passes: number; perEntry: readonly FdrEntry[] };
export type ArmWhole = { n: number; rate: number; baseRate: number; excess: number; se: number; z: number; avg: number; baseAvg: number; retSe: number };
export type ArmSummary = { flagged: { dropRate: number; median: number } };
export type NextOpenArm = { id: string; label: string; verdict: string; whole: ArmWhole; summary: ArmSummary };
export type NextOpenFile = { registerId: string; costs: string; oneX: { base: { whole: { dropRate: number } }; arms: readonly NextOpenArm[] } };

export type Candidate = { id: string; label: string; registerId: string; line: string; z: number };
export type BestPlaysState = {
  earned: string[];
  head: string;
  reason: string;
  survivorFree: Array<{ registerId: string; verdict: string }>;
  candidates: Candidate[];
};

const pct = (x: number, d = 1) => `${(x * 100).toFixed(d)}%`;
/** 95% ranges from the file's own month-block bootstrap standard errors (whole months resampled), in points. */
export function ranges(w: Pick<ArmWhole, "excess" | "se" | "avg" | "baseAvg" | "retSe">): string {
  const pts = (x: number) => (x * 100).toFixed(1);
  const gap = w.avg - w.baseAvg;
  return `Ranges that would cover the true gap 95 times in 100, by resampling whole months: ${pts(w.excess - 1.96 * w.se)} to ${pts(w.excess + 1.96 * w.se)} points more 30% rises, and ${pts(gap - 1.96 * w.retSe)} to ${pts(gap + 1.96 * w.retSe)} points of average return.`;
}
const signed = (x: number, d = 1) => `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(d)}%`;

export function bestPlaysState(fdr: FdrFile, nextOpen: NextOpenFile, survivorFree: ReadonlyArray<{ registerId: string; verdict: string }>): BestPlaysState {
  const survives = fdr.perEntry.filter((e) => e.word === "survives the whole-register correction").map((e) => e.registerId);
  const freePassed = survivorFree.filter((s) => s.verdict === "passed").map((s) => s.registerId);
  const earned = survives.filter((id) => freePassed.includes(id));
  const base = nextOpen.oneX.base.whole;
  const candidates: Candidate[] = nextOpen.oneX.arms
    .filter((a) => a.verdict === "PASS ON HISTORY")
    .map((a) => ({
      id: a.id,
      label: a.label,
      registerId: nextOpen.registerId,
      z: a.whole.z,
      line: `Stocks under $10, "${a.label}": on five years of today's survivors, measured from the next open after costs, ${pct(a.whole.rate)} of its flags rose ${pct(CHEAP_RULE.jump, 0)} within ${CHEAP_RULE.horizon} sessions against ${pct(a.whole.baseRate)} for any stock under $10, but ${pct(a.summary.flagged.dropRate)} also fell ${pct(CHEAP_RULE.drop, 0)} against ${pct(base.dropRate)}; the average flag returned ${signed(a.whole.avg)} against ${signed(a.whole.baseAvg)}, and the median flag ${signed(a.summary.flagged.median)}. ${ranges(a.whole)} Not tested yet on companies that later failed.`,
    }))
    .sort((x, y) => y.z - x.z);
  const freeWords = survivorFree.map((s) => s.verdict);
  const freeLine = freeWords.length && freeWords.every((v) => v === "not yet run") ? "none of the survivor-free tests has run yet (they wait on a research store that fills at 400 symbols a month)" : `the survivor-free tests read: ${freeWords.join(", ")}`;
  const head = earned.length ? "A signal has earned a place; its list waits on a registered composite" : "Nothing has earned a place yet";
  const reason = earned.length
    ? `${earned.length} signal${earned.length === 1 ? "" : "s"} passed on companies that later failed and survived the correction across all ${fdr.m} tested parts in the register; the frozen composite that turns ${earned.length === 1 ? "it" : "them"} into one list is registered next, before any list is shown.`
    : `A place needs a pass on held-out years that include the companies that later failed, and a pass that survives the correction for every idea the register tried (${fdr.passes} of ${fdr.judged} judged tests passed at least in part; ${survives.length} of those ${survives.length === 1 ? "survives" : "survive"} the correction across all ${fdr.m} tested parts). ${survives.length === 1 ? "The one that survives has not been tested on companies that later failed" : survives.length ? `The ${survives.length} that survive have not been tested on companies that later failed` : "None survives"}, and ${freeLine}.`;
  return { earned, head, reason, survivorFree: [...survivorFree], candidates };
}

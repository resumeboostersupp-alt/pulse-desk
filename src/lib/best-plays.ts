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

/** The registered tests whose samples include companies that later failed (Tiingo's research store). The last one is
 *  the Under $10 arms' own route (models7 audit G2: before it, no survivor-free test covered the arms, so the one pass
 *  that survives the correction could never earn a place whatever the data said). */
export const SURVIVOR_FREE_TESTS = ["2026-12-08-survivor-free-rules-history", "2026-12-09-tiingo-rule-sweep-sample", "2026-12-09-tiingo-explosive4-bars-survivor-audit", "2026-12-14-m7-cheap-arms-survivor-free"] as const;

/** The Under $10 arms' route to a place (models7 audit G2, G3): the arms' original entry must survive the correction,
 *  their RETURN must beat stocks of the same recent volatility (a jump-rate pass is a bigger-swings claim, not a buy
 *  signal), and that return claim must pass again on companies that later failed. */
export const CHEAP_ROUTE = { original: "2026-12-02-cheap-stock-jump", volMatched: "2026-12-14-m7-cheap-arms-vol-matched", survivorFree: "2026-12-14-m7-cheap-arms-survivor-free" } as const;

/** Per arm, the volatility-matched verdicts (src/lib/m7-vol-matched-results.ts once kept; null before the run). */
type MatchedMeans = { mean: { jump: number | null; drop: number | null; r1: number | null }; se: { jump: number | null; r1: number | null } };
export type VolMatchedArm = { id: string; jumpVerdict: string; returnVerdict: string; whole: MatchedMeans; first: MatchedMeans; second: MatchedMeans };
export type VolMatchedFile = { registerId: string; arms: readonly VolMatchedArm[] } | null;

export type FdrEntry = { registerId: string; raw: string; word: string };
export type FdrFile = { m: number; judged: number; passes: number; perEntry: readonly FdrEntry[] };
export type ArmWhole = { n: number; rate: number; baseRate: number; excess: number; se: number; z: number; avg: number; baseAvg: number; retSe: number };
export type ArmSummary = { flagged: { dropRate: number; median: number } };
export type NextOpenArm = { id: string; label: string; verdict: string; whole: ArmWhole; summary: ArmSummary };
export type NextOpenFile = { registerId: string; costs: string; oneX: { base: { whole: { dropRate: number } }; arms: readonly NextOpenArm[] } };

/** tag: the pill beside a candidate; "no rise edge" once its return failed against stocks of the same volatility. */
export type Candidate = { id: string; label: string; registerId: string; line: string; z: number; tag: "not tested yet" | "no rise edge" };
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

/** One line on an arm against stocks of the same recent volatility, in points with a 95% range. */
export function volMatchedLine(v: VolMatchedArm | undefined): string {
  if (!v) return "Against stocks of the same recent volatility: registered, not run yet.";
  const p = (x: number | null) => (x == null ? "–" : `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(1)}`);
  const range = (x: number | null, se: number | null) => (x == null || se == null ? "" : ` (${(100 * (x - 1.96 * se)).toFixed(1)} to ${(100 * (x + 1.96 * se)).toFixed(1)})`);
  const word = (w: string, why: string) => (w === "PASS ON HISTORY" ? "passed" : w === "VOID" ? "void" : `did not pass${why}`);
  return `Against stocks of the same recent volatility on the same day: 30% rises ${p(v.whole.mean.jump)} points${range(v.whole.mean.jump, v.whole.se.jump)}, ${word(v.jumpVerdict, ", it must clear the bar in both halves")}; 30% falls ${p(v.whole.mean.drop)} points; return after costs ${p(v.whole.mean.r1)} points per 20 sessions${range(v.whole.mean.r1, v.whole.se.r1)} (earlier half ${p(v.first.mean.r1)}, later half ${p(v.second.mean.r1)}), ${word(v.returnVerdict, ", it must beat them in both halves")}.`;
}

export function bestPlaysState(fdr: FdrFile, nextOpen: NextOpenFile, survivorFree: ReadonlyArray<{ registerId: string; verdict: string }>, volMatched: VolMatchedFile = null): BestPlaysState {
  const survives = fdr.perEntry.filter((e) => e.word === "survives the whole-register correction").map((e) => e.registerId);
  const freePassed = survivorFree.filter((s) => s.verdict === "passed").map((s) => s.registerId);
  // A test that is itself survivor-free and survives the correction; or the Under $10 route, all three legs.
  const cheapEarned =
    survives.includes(CHEAP_ROUTE.original) && freePassed.includes(CHEAP_ROUTE.survivorFree) && (volMatched?.arms ?? []).some((a) => a.returnVerdict === "PASS ON HISTORY")
      ? [CHEAP_ROUTE.original]
      : [];
  const earned = [...new Set([...survives.filter((id) => freePassed.includes(id) && (SURVIVOR_FREE_TESTS as readonly string[]).includes(id) && id !== CHEAP_ROUTE.survivorFree), ...cheapEarned])];
  const base = nextOpen.oneX.base.whole;
  const candidates: Candidate[] = nextOpen.oneX.arms
    .filter((a) => a.verdict === "PASS ON HISTORY")
    .map((a) => ({
      id: a.id,
      label: a.label,
      registerId: nextOpen.registerId,
      z: a.whole.z,
      tag: volMatched?.arms.find((v) => v.id === a.id)?.returnVerdict === "NO EDGE" ? ("no rise edge" as const) : ("not tested yet" as const),
      line: `Stocks under $10, "${a.label}": on five years of today's survivors, measured from the next open after costs, ${pct(a.whole.rate)} of its flags rose ${pct(CHEAP_RULE.jump, 0)} within ${CHEAP_RULE.horizon} sessions against ${pct(a.whole.baseRate)} for any stock under $10, but ${pct(a.summary.flagged.dropRate)} also fell ${pct(CHEAP_RULE.drop, 0)} against ${pct(base.dropRate)}; the average flag returned ${signed(a.whole.avg)} against ${signed(a.whole.baseAvg)}, and the median flag ${signed(a.summary.flagged.median)}. ${ranges(a.whole)} ${volMatchedLine(volMatched?.arms.find((v) => v.id === a.id))} Not tested yet on companies that later failed.`,
    }))
    .sort((x, y) => y.z - x.z);
  const freeWords = survivorFree.map((s) => s.verdict);
  const freeLine = freeWords.length && freeWords.every((v) => v === "not yet run") ? "none of the survivor-free tests has run yet (they wait on a research store that fills at 400 symbols a month)" : `the survivor-free tests read: ${freeWords.join(", ")}`;
  const head = earned.length ? "A signal has earned a place; its list waits on a registered composite" : "Nothing has earned a place yet";
  const reason = earned.length
    ? `${earned.length} signal${earned.length === 1 ? "" : "s"} passed on companies that later failed and survived the correction across all ${fdr.m} tested parts in the register; the frozen composite that turns ${earned.length === 1 ? "it" : "them"} into one list is registered next, before any list is shown.`
    : `A place needs a pass on held-out years that include the companies that later failed, and a pass that survives the correction for every idea the register tried (${fdr.passes} of ${fdr.judged} judged tests passed at least in part; ${survives.length} of those ${survives.length === 1 ? "survives" : "survive"} the correction across all ${fdr.m} tested parts). ${survives.includes(CHEAP_ROUTE.original) ? `${survives.length === 1 ? "The one that survives" : "One of them"}, the Under $10 lists' extra 30% rises, is a bigger-swings result: their flags also fell 30% more often, so it is not by itself a sign the price goes up, and it has not been tested on companies that later failed${survives.length === 1 ? "" : `; the other${survives.length === 2 ? " is" : "s are"} no test on such companies either`}` : survives.length === 1 ? "The one that survives has not been tested on companies that later failed" : survives.length ? `The ${survives.length} that survive have not been tested on companies that later failed` : "None survives"}, and ${freeLine}.`;
  return { earned, head, reason, survivorFree: [...survivorFree], candidates };
}

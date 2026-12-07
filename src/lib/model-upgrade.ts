// The three model upgrades registered 2026-12-07 (brief models3): a chance of a big move either way built only from
// passed readings, the Picks list re-fitted with small boosted trees on a held-out stretch, and whether the combined
// passed model's edge depends on the market's regime. The figures live in model-upgrade-results.ts, written once by
// scripts/backtest-models3.mjs. Pure: no server, no clock. Nothing here is typed in by hand; the words below are built
// from the stored figures and the stored verdict only.
import type { Bucket, Half, T, Trials } from "./picks-models.ts";

export const BIG_MOVE_ID = "2026-12-07-big-move-either-way-history";
export const BOOST_ID = "2026-12-07-picks-boosted-trees-holdout";
export const REGIME_ID = "2026-12-07-combined-regime-history";
export const UPGRADE_IDS = [BIG_MOVE_ID, BOOST_ID, REGIME_ID] as const;

export const UPGRADE_VERDICTS = ["passed", "passed in part", "did not pass", "too few to tell", "void"] as const;
export type UpgradeVerdict = (typeof UPGRADE_VERDICTS)[number];

type Run = { registerId: string; status: "scored" | "not yet run"; generatedAt: string | null; entrySha256: string | null; verdict: UpgradeVerdict | null; headline: string; why: string[] };

export type Prob = {
  n: number;
  blocks: number;
  baseRate: number | null;
  brier: { model: number | null; comparator: number | null };
  gain: T;
  early: Half;
  late: Half;
  calibration: { slope: number | null; intercept: number | null };
  buckets: Bucket[];
};

export type BigMoveRun = Run & {
  rows: number;
  /** Rows left out because their 20-session swing could not be read (the same rows for every model). */
  dropped: number;
  bigLabels: number;
  predictedFrom: string | null;
  predictedTo: string | null;
  vsVol: Prob | null;
  vsBase: Prob | null;
  placebo: { gain: T; early: Half; late: Half; passes: boolean } | null;
  /** Reported only: does the model help on each side separately (gain against the swing baseline). */
  sides: { up: { rate: number | null; gain: T } ; down: { rate: number | null; gain: T } } | null;
  /** Reported only: the top tenth by chance each date: share that moved 25% up, 25% down, either; all stocks' shares. */
  topTenth: { dates: number; up: number | null; down: number | null; big: number | null; allUp: number | null; allDown: number | null; allBig: number | null } | null;
  weights: { month: string | null; names: string[]; w: number[]; a: number | null } | null;
  trials: Trials | null;
};

export type ListStats = { mean: number | null; t: number | null; early: number | null; late: number | null };
export type BoostRun = Run & {
  months: number;
  from: string | null;
  to: string | null;
  cost: number;
  boost: ListStats | null;
  ridge: ListStats | null;
  mom: ListStats | null;
  placebo: (ListStats & { passes: boolean }) | null;
  vsRidge: { mean: number | null; t: number | null } | null;
  vsMom: { mean: number | null; t: number | null } | null;
  avoid: { mean: number | null; t: number | null } | null;
  selfCheck: { maxDiff: number; months: number } | null;
  fits: Array<{ month: string; rows: number; splits: number[] }>;
  groups: Array<{ group: number; n: number; beat: number | null; gap: number | null }>;
  monthly: Array<{ month: string; boost: number; ridge: number; mom: number; average: number }>;
  trials: Trials | null;
};

export type RegimeOne = {
  id: "vix20" | "spy200";
  words: string;
  datesOn: number;
  datesOff: number;
  gainOn: number | null;
  gainOff: number | null;
  b: number | null;
  t: number | null;
  earlyB: number | null;
  lateB: number | null;
  placeboT: number | null;
  verdict: "depends" | "no dependence" | "too few to tell" | "void";
};
export type RegimeRun = Run & { dates: number; reproduced: { ok: boolean; n: number; mean: number | null; stored: number | null } | null; regimes: RegimeOne[]; trials: Trials | null };

export type UpgradeResults = { bigMove: BigMoveRun; boost: BoostRun; regime: RegimeRun };

/** A verdict the file holds, or null when it is missing or not one of the script's words. */
export function upgradeVerdict(run: { status?: string; verdict?: unknown } | null | undefined): UpgradeVerdict | null {
  if (!run || run.status !== "scored") return null;
  return (UPGRADE_VERDICTS as readonly string[]).includes(run.verdict as string) ? (run.verdict as UpgradeVerdict) : null;
}

const pct = (x: number | null | undefined, d = 1) => (x == null || !Number.isFinite(x) ? "–" : `${(x * 100).toFixed(d)}%`);

/**
 * The one-line answer for the big-move chance. It is about SIZE only: it never says up or down, whatever the verdict.
 * Before a pass it says plainly that no chance is shown.
 */
export function bigMoveAnswer(r: BigMoveRun): { answer: string; trust: string } {
  const v = upgradeVerdict(r);
  if (v === "passed") {
    const t = r.topTenth;
    return {
      answer: `Size, not direction: this chance of a 25% move either way within 10 sessions passed its test on history${t ? ` (its top tenth moved 25% ${pct(t.big)} of the time against ${pct(t.allBig)} for all stocks)` : ""}. It cannot tell up from down. The live record is not yet kept.`,
      trust: "passed on history; no live record yet",
    };
  }
  if (v == null) return { answer: "The chance of a 25% move either way has not been scored yet.", trust: "untested" };
  return {
    answer: `No chance is shown: a 25% move either way was ${v === "void" ? "not decided (the shuffled check also passed)" : v === "too few to tell" ? "too rare to judge" : "not predicted better by the passed readings than by recent swing alone"}.`,
    trust: v === "void" ? "test void" : v === "too few to tell" ? "too few to tell" : "tested, no edge",
  };
}

/** One plain line for the boosted-trees Picks list. */
export function boostLine(r: BoostRun): string {
  const v = upgradeVerdict(r);
  if (!v || !r.boost) return "The boosted-trees Picks list has not been scored yet.";
  const b = r.boost;
  const lead = v === "passed" ? "The boosted-trees list passed on the held-out stretch" : v === "void" ? "The boosted-trees test decided nothing (its shuffled check also passed)" : "Re-fitting Picks with boosted trees did not help";
  return `${lead}: over ${r.months} held-out months (${r.from} to ${r.to}) after a 0.5% round trip it was ${(b.mean ?? 0) >= 0 ? "ahead of" : "behind"} the average stock by ${pct(Math.abs(b.mean ?? 0), 2)} a month (t ${b.t == null ? "–" : b.t.toFixed(2)}), against ${pct(r.ridge?.mean, 2)} for the current list and ${pct(r.mom?.mean, 2)} for plain 12-month momentum (t ${r.mom?.t == null ? "–" : r.mom.t.toFixed(2)}; comparisons only, neither is a pass).`;
}

/** One plain line for the regime check. */
export function regimeLine(r: RegimeRun): string {
  const v = upgradeVerdict(r);
  if (!v) return "Whether the combined chance depends on the market's mood has not been checked yet.";
  const dep = r.regimes.filter((g) => g.verdict === "depends");
  if (dep.length) return `The combined chance helped ${dep.map((g) => `${(g.b ?? 0) > 0 ? "more" : "less"} ${g.words}`).join(", and ")}; everywhere else its edge did not depend on the market.`;
  const few = r.regimes.filter((g) => g.verdict === "too few to tell");
  if (few.length === r.regimes.length) return "Too few dates in each kind of market to tell whether the combined chance depends on it.";
  return `The combined chance's edge did not depend on the market's mood or trend on this history (${r.regimes.map((g) => `${g.words}: ${g.verdict}`).join("; ")}).`;
}

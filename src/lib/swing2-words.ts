/**
 * Swing round 2: the words the Swing setups tab puts beside the combined ranking, derived from the test results and
 * the forward tally only (owner 2026-12-08: "Rank all, label honestly"). Pure, so a node test checks that a ranking
 * that did not pass can never read as a call.
 */
import type { EngineId } from "./swing2.ts";

export type NwLine = { mean: number | null; t: number | null };
export type ArmPart = { dates: number; meanNet: number | null; meanUniverse: number | null; vsUniverse: NwLine; vsBaseline: NwLine | null };
export type ArmSummary = { full: ArmPart; halves: ArmPart[]; holdout: ArmPart; pRandom: number | null; hitRate: number | null; stopRate: number | null; worstFall: number | null; longestLosingDates: number; verdict?: string };

const sp = (x: number | null | undefined, d = 2) => (x == null || !Number.isFinite(x) ? "–" : `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(d)}%`);
const tf = (t: number | null | undefined) => (t == null || !Number.isFinite(t) ? "–" : t.toFixed(1).replace("-", "−"));

/** The badge beside the table: "Passed a test" needs the history test AND the forward record. A ranking whose history test ran and failed is never called "untested". */
export function badgeOf(history: string, forward: string): { label: string; tone: "up" | "down" | "muted"; title: string } {
  if (history === "passed" && forward === "passed") return { label: "Passed a test", tone: "up", title: "Its history test and its forward record both passed." };
  if (history === "passed") return { label: "Held on history, forward record running", tone: "muted", title: "Passed on history (today's listings only). Not shown as passed until the forward record, written live, passes too." };
  return { label: "No edge on history", tone: "down", title: "The model's ranking did not pass its history test. Its forward record is running. Not a call that these will rise." };
}

/** The sentence pair around the record line. `diff` is the list's mean difference from the average stock on history, `t` its stored t. */
export function verdictWords(history: string, diff: number | null = null, t: number | null = null): { head: string; tail: string } {
  if (history === "passed") return { head: "Held on history, not yet forward: not a call that these will rise.", tail: "It moves under \"Passed a test\" only once its forward record, written live, passes too." };
  const why = history === "no better than the simple model" ? "it beat the average stock but not a simple close-only model" : history === "not calibrated" ? "its chances were not accurate enough" : diff != null && diff < 0 ? (t != null && Math.abs(t) < 2 ? "its list trailed the average stock, by too little to rule out chance" : "its list did worse than the average stock, not better") : "its list did no better than the average stock";
  return { head: "This ranking did not pass its test: not a call that these will rise.", tail: `On history ${why}, so the chance shown is the model's estimate, not ours, and the order is a watch list with a live record, not a list to buy.` };
}

/** The list's after-cost record on history in one sentence. */
export function armLine(a: ArmSummary): string {
  return `On ${a.full.dates} past dates its list made ${sp(a.full.meanNet)} a trade after costs against ${sp(a.full.meanUniverse)} for the average stock (difference ${sp(a.full.vsUniverse.mean)}, t ${a.halves.map((h) => tf(h.vsUniverse.t)).join(" / ")} by half; last 12 months ${sp(a.holdout.vsUniverse.mean)}).`;
}

/** Engines whose own chance is at least 1.2 times the all-stock base rate. */
export function engineChips(engines: ReadonlyArray<{ id: EngineId; p: number }>, baseRate: number): EngineId[] {
  return engines.filter((e) => baseRate > 0 && e.p >= 1.2 * baseRate).map((e) => e.id);
}

/** A horizon arm's verdict in the table's words; `kind` picks what it was compared with. */
export function horizonNote(verdict: string, kind: string = "chance"): string {
  const yard = kind === "volatility" ? "the naive forecast" : kind === "return" ? "the average return" : "the base rate";
  if (verdict === "passed") return kind === "interval" ? "held its 80%" : `beat ${yard}`;
  if (verdict === "not calibrated") return "ranked well but not calibrated";
  if (kind === "interval") return "did not hold its 80%";
  return `no better than ${yard}`;
}

/**
 * What actually happened on history to stocks the model gave a chance like `p`: the observed rate of the calibration
 * bin (ten equal-count bins of the out-of-sample chances, in rising order) whose mean chance is nearest. Shown beside
 * the model's own figure so an over-confident estimate cannot stand alone.
 */
export function realizedFor(p: number, bins: ReadonlyArray<{ meanP: number; rate: number }>): number | null {
  if (!bins.length || !Number.isFinite(p)) return null;
  let best = bins[0];
  for (const b of bins) if (Math.abs(b.meanP - p) < Math.abs(best.meanP - p)) best = b;
  return best.rate;
}

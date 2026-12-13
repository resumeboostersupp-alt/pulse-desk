// sentiment-core / evaluate: scores a classifier against hand labels. Pure. Used by the regression tests of the
// market pages' fixture (data/fixtures/sentiment3-pairs.json) and available to the bet cards for theirs.
export type ClassScore = { n: number; called: number; right: number; precision: number | null; recall: number | null };
export type LabelScore<C extends string> = { pairs: number; right: number; accuracy: number | null; by: Record<C, ClassScore>; confusion: Record<C, Record<C, number>> };

const ratio = (a: number, b: number): number | null => (b > 0 ? Math.round((a / b) * 1000) / 1000 : null);

/** `truth` and `said` for every pair, over the classes given: accuracy, precision and recall per class, and the confusion table (rows = truth). */
export function scoreLabels<C extends string>(classes: readonly C[], rows: ReadonlyArray<{ truth: C; said: C }>): LabelScore<C> {
  const by = Object.fromEntries(classes.map((c) => [c, { n: 0, called: 0, right: 0, precision: null, recall: null } as ClassScore])) as Record<C, ClassScore>;
  const confusion = Object.fromEntries(classes.map((c) => [c, Object.fromEntries(classes.map((d) => [d, 0]))])) as Record<C, Record<C, number>>;
  let right = 0;
  for (const r of rows) {
    by[r.truth].n++;
    by[r.said].called++;
    confusion[r.truth][r.said]++;
    if (r.truth === r.said) {
      by[r.truth].right++;
      right++;
    }
  }
  for (const c of classes) {
    by[c].precision = ratio(by[c].right, by[c].called);
    by[c].recall = ratio(by[c].right, by[c].n);
  }
  return { pairs: rows.length, right, accuracy: ratio(right, rows.length), by, confusion };
}

/** The bar a class of asset must clear before its stance is shown as a lean; under it the page says "unclear". */
export const STANCE_BAR = 0.7;
/** Fewer labelled pairs than this and the class is "not measured", which also shows as unclear. */
export const STANCE_MIN_PAIRS = 30;

export type Gate = { shown: boolean; why: string };
export function classGate(score: Pick<LabelScore<string>, "pairs" | "accuracy"> | null | undefined, bar = STANCE_BAR, minPairs = STANCE_MIN_PAIRS): Gate {
  if (!score || score.pairs < minPairs || score.accuracy == null) return { shown: false, why: `not measured: ${score?.pairs ?? 0} labelled headlines for this kind of asset (${minPairs} needed)` };
  if (score.accuracy < bar) return { shown: false, why: `the stance rule was right on ${Math.round(score.accuracy * 100)}% of ${score.pairs} hand-labelled headlines, under the ${Math.round(bar * 100)}% bar` };
  return { shown: true, why: `the stance rule was right on ${Math.round(score.accuracy * 100)}% of ${score.pairs} hand-labelled held-out headlines` };
}

// The seam between the catalyst identifier and the shared sentiment core (src/lib/sentiment-core/, sentiment3's module,
// not on main when this was written). Two things here are not specific to catalysts: finding a negation in front of a
// phrase, and folding the same headline printed twice. To swap: re-bind the two exports below to sentiment-core's
// helpers; nothing else in this folder names a negation list. A swap can change what the rules match, so it needs a
// re-score of the fixture and a new RULES_VERSION.
import { normTitle } from "../news-pipeline.ts";

const NEGATORS = ["not", "no", "never", "fails to", "failed to", "fail to", "did not", "does not", "do not", "didn't", "doesn't", "unable to", "without", "declines to", "declined to", "refuses to", "won't", "will not", "cannot", "no longer"];
const NEG_RE = new RegExp(`\\b(?:${NEGATORS.map((n) => n.replace(/'/g, "['’]")).join("|")})\\b`, "i");

/** Is the phrase starting at `index` negated by a cue within `reach` words before it ("did not meet its primary endpoint")? */
export function negatedBefore(text: string, index: number, reach = 4): boolean {
  const before = text.slice(Math.max(0, index - 60), index);
  const words = before.trim().split(/\s+/).slice(-reach - 1).join(" ");
  return NEG_RE.test(words);
}

/** The words of a title for folding copies of one story. */
export const storyKey = (title: string): string => normTitle(title);

// "What people are saying" in plain words (sentiment3 + the plain-reading kit, 2026-12-13): what it says, what it
// means and how much to trust it, for <Plain> and <TrustLine>. Nothing is re-derived: every figure is the view's own.
// Both scores are registered forward tests with no outcome yet, so the trust is always "Not tested yet". Pure.
import type { PlainLine } from "./plain/say.ts";
import { placeOnly, NO_SCALE } from "./plain/scale.ts";
import { trustFor } from "./plain/trust.ts";
import { BLEND_TEST_ID } from "./sentiment3.ts";
import type { S3View } from "./sentiment3.ts";

const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n)}`;
const stories = (n: number) => `${n} independent stor${n === 1 ? "y" : "ies"}`;

/** "lean positive", "are mixed": a lean word as the end of a sentence about who leans. */
function leanPhrase(word: string): string {
  if (word === "mixed") return "are mixed";
  if (word === "leaning positive") return "lean slightly positive";
  if (word === "leaning negative") return "lean slightly negative";
  return `lean ${word}`;
}

export type SayingIn = Pick<S3View, "matched" | "media" | "experts" | "disagreement">;

/** The experts' sentence. */
function expertsSays(v: SayingIn): string {
  const b = v.experts.blend;
  const present = b.parts.filter((p) => p.value != null && !p.stale).length;
  if (b.score != null) return `Experts ${leanPhrase(v.experts.word)} (${signed(b.score)} on a scale from −100 to +100), from ${present} of ${b.parts.length} readings.`;
  return present === 1 ? "Only one expert reading is here, so there is no blend." : "No expert reading is here yet.";
}

/** The media sentence. */
function mediaSays(v: SayingIn): string {
  const m = v.media;
  const n = m.counts.independent;
  if (!v.matched) return "The site has no name list for this asset, so no story can be matched to it.";
  // sentiment7 (no-lean rule): a market whose headline matching is under the bar is given no tone at all.
  if (m.tone && !m.tone.shown) return n > 0 ? `News outlets wrote ${stories(n)} in 37 days. ${m.tone.line}` : "No independent news story about it is stored.";
  if (m.gate.shown && m.score.score != null) return `News outlets ${leanPhrase(m.word)}, across ${stories(n)} in 37 days.`;
  if (n > 0) return `News outlets wrote ${stories(n)} in 37 days. Our rule does not read their lean well enough yet to say it.`;
  return "No independent news story about it is stored.";
}

const MEANS_DIS: Record<SayingIn["disagreement"]["kind"], string> = {
  disagree: " Right now the two sides point in opposite ways.",
  agree: " Right now the two sides do not point in opposite ways.",
  "one-sided": " Only one side has enough to compare.",
  none: "",
};

export function plainSaying(v: SayingIn): PlainLine {
  const b = v.experts.blend;
  return {
    says: `${expertsSays(v)} ${mediaSays(v)}`,
    means: `Experts are people with money on it or a duty to report trades. Media is what news outlets wrote. The two are kept apart.${MEANS_DIS[v.disagreement.kind]}`,
    scale: b.score == null ? NO_SCALE : placeOnly(b.score, -100, 100, "experts' blend, from −100 (left) to +100 (right); 0 in the middle", 0),
    scaleLabel: b.score == null ? null : `Experts ${signed(b.score)}`,
    trust: trustFor("untested", { what: "", record: "Both scores are written down every trading day. They are judged once, on June 30, 2027.", testId: BLEND_TEST_ID }),
  };
}

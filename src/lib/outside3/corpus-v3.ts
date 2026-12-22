// outside3: version 3's verdict on a corpus pair, for the single measurement on the held-out third (register
// 2026-12-22-outside3-v3-measure). Pure.
// The corpus keeps version 2's verdict as the server worked it out on the full stored event, but shows only the first 12
// outcomes and answers of each side, without their ids. So version 3's verdict on a pair is:
//   - version 2's stored verdict, when version 3's rewrites change none of the pair's shown wordings (the two versions
//     then read the same words);
//   - else version 3 run on the shown wordings (outcomes beyond the 12 shown are not seen: said in the audit).
import type { CorpusPair } from "../outside2/corpus.ts";
import type { CrowdMarket } from "../bet-outside/crowd-match.ts";
import { matchCrowdV3, v3Text } from "./crowd-match-v3.ts";

export function pairWordings(p: Pick<CorpusPair, "ours" | "theirs">): string[] {
  return [p.ours.title, ...p.ours.outcomes, p.theirs.question, ...p.theirs.answers];
}

/** True when version 3's rewrites leave every shown wording of the pair as it is. */
export const untouched = (p: Pick<CorpusPair, "ours" | "theirs">) => pairWordings(p).every((s) => v3Text(s) === s.replace(/\s{2,}/g, " ").trim());

export function v3Says(p: CorpusPair): "same" | "proxy" | "none" {
  if (p.kind !== "crowd") return p.matcher.relation;
  if (untouched(p)) return p.matcher.relation;
  const ev = { title: p.ours.title, closesAt: p.ours.closesAt, outcomes: p.ours.outcomes.map((label, i) => ({ id: String(i), label })) };
  const m: CrowdMarket = { source: p.theirs.source, id: p.theirs.id, question: p.theirs.question, url: p.theirs.url ?? "", type: p.theirs.answers.length ? "multi" : "binary", chance: 0.5, answers: p.theirs.answers.length ? p.theirs.answers.map((text) => ({ text, chance: 0 })) : null, traders: null, closesAt: p.theirs.closesAt, asOf: null };
  const r = matchCrowdV3(ev, m);
  return r && !r.needsAnswers ? r.relation : "none";
}

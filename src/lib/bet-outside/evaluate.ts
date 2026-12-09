// Scores the same-question matcher against the labelled set (data/fixtures/betsoutside-eval.json), pair by pair, exactly
// as the collector runs it. Used by the regression test and by the report. Pure.
//
// A pair's label is what a careful reader would say of the two wordings: "same" (the same bet: a figure there is a
// figure for an outcome here), "proxy" (closely related, and worth showing labelled as a different bet) or "none".
//   same precision   of the pairs shown as "same question", the share labelled same. THE bar: >= 0.95.
//   same recall      of the pairs labelled same, the share shown as same.
//   proxy precision  of the pairs shown as a proxy, the share labelled proxy or same (a same question shown as a
//                    proxy is cautious, not wrong).
import { eventSig, matchCrowd, marketSig, type CrowdEvent, type CrowdMarket } from "./crowd-match.ts";

export type OutsideEvalFile = {
  about: string;
  events: Array<CrowdEvent & { key: string; subject: string }>;
  markets: CrowdMarket[];
  /** [event index, market index, label, batch] */
  pairs: Array<[number, number, "same" | "proxy" | "none", string]>;
};
export type OutsideScore = { pairs: number; truthSame: number; truthProxy: number; shownSame: number; sameRight: number; shownProxy: number; proxyRight: number; sameFound: number; samePrecision: number | null; sameRecall: number | null; proxyPrecision: number | null };

const blank = (): OutsideScore => ({ pairs: 0, truthSame: 0, truthProxy: 0, shownSame: 0, sameRight: 0, shownProxy: 0, proxyRight: 0, sameFound: 0, samePrecision: null, sameRecall: null, proxyPrecision: null });
const ratio = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 1000 : null);

export function evaluateOutside(f: OutsideEvalFile, verbose = false): { all: OutsideScore; byBatch: Record<string, OutsideScore>; bySubject: Record<string, OutsideScore>; notes: string[] } {
  const all = blank();
  const byBatch: Record<string, OutsideScore> = {};
  const bySubject: Record<string, OutsideScore> = {};
  const notes: string[] = [];
  const es = f.events.map((e) => eventSig(e));
  const ms = f.markets.map((m) => marketSig(m));
  for (const [ei, mi, truth, batch] of f.pairs) {
    const e = f.events[ei];
    const m = f.markets[mi];
    const r = matchCrowd(e, m, es[ei], ms[mi]);
    const shown = !r || r.needsAnswers ? "none" : r.relation;
    for (const s of [all, (byBatch[batch] ??= blank()), (bySubject[e.subject] ??= blank())]) {
      s.pairs++;
      if (truth === "same") s.truthSame++;
      if (truth === "proxy") s.truthProxy++;
      if (shown === "same") {
        s.shownSame++;
        if (truth === "same") {
          s.sameRight++;
          s.sameFound++;
        }
      }
      if (shown === "proxy") {
        s.shownProxy++;
        if (truth !== "none") s.proxyRight++;
      }
    }
    if (verbose && shown === "same" && truth !== "same") notes.push(`SAME-WRONG ${batch} ${e.title} || ${m.source}: ${m.question} => ${r?.why}`);
    if (verbose && shown === "proxy" && truth === "none") notes.push(`PROXY-WRONG ${batch} ${e.title} || ${m.source}: ${m.question} => ${r?.why}`);
    if (verbose && shown !== "same" && truth === "same") notes.push(`SAME-MISSED ${batch} ${e.title} || ${m.source}: ${m.question}${r ? ` => ${r.why}` : ""}`);
  }
  for (const s of [all, ...Object.values(byBatch), ...Object.values(bySubject)]) {
    s.samePrecision = ratio(s.sameRight, s.shownSame);
    s.sameRecall = ratio(s.sameFound, s.truthSame);
    s.proxyPrecision = ratio(s.proxyRight, s.shownProxy);
  }
  return { all, byBatch, bySubject, notes };
}

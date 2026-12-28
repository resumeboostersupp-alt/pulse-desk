// algo6 (the learning engine, round 6 of 175): which kinds of change to our own bet chance have passed when judged, pure.
// Register 2026-12-28-algo6-idea-kinds-read (kinds-v1). It orders what the engine looks at; it passes or fails nothing.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { IDEA_KINDS, judgedIdeas, type IdeaKind, type JudgedIdea } from "./params.ts";

/** The point where a Beta(a, b) with whole a and b holds `p` of its weight below. */
export function betaPoint(a: number, b: number, p: number): number {
  const n = a + b - 1;
  const below = (x: number) => {
    let term = (1 - x) ** n, sum = 0;
    for (let j = 0; j <= n; j++) {
      if (j >= a) sum += term;
      term = (term * (n - j) * x) / ((j + 1) * (1 - x));
    }
    return sum;
  };
  let [lo, hi] = [0, 1];
  for (let i = 0; i < 50; i++) {
    const mid = (lo + hi) / 2;
    if (below(mid) < p) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

export type KindLine = { kind: IdeaKind; history: { judged: number; passed: number }; forward: { judged: number; passed: number }; passShare: number; ci95: [number, number]; byGroup: Record<string, string> };
const rd = (x: number) => Math.round(x * 1000) / 1000;

export function kindTable(ideas: readonly JudgedIdea[] = judgedIdeas): KindLine[] {
  return IDEA_KINDS.map((kind) => {
    const mine = ideas.filter((i) => i.kind === kind);
    const sum = (on: JudgedIdea["on"]) => mine.filter((i) => i.on === on).reduce((a, i) => ({ judged: a.judged + i.parts, passed: a.passed + i.passed }), { judged: 0, passed: 0 });
    const [history, forward] = [sum("history"), sum("forward")];
    const [n, k] = [history.judged + forward.judged, history.passed + forward.passed];
    const byGroup: Record<string, string> = {};
    for (const g of new Set(mine.map((i) => i.group))) {
      const x = mine.filter((i) => i.group === g);
      byGroup[g] = `${x.reduce((a, i) => a + i.passed, 0)} of ${x.reduce((a, i) => a + i.parts, 0)}`;
    }
    return { kind, history, forward, passShare: rd((k + 1) / (n + 2)), ci95: [rd(betaPoint(k + 1, n - k + 1, 0.025)), rd(betaPoint(k + 1, n - k + 1, 0.975))], byGroup };
  });
}

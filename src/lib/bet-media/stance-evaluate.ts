// Scores the stance rules against the hand-labelled set (data/fixtures/betsmedia-stance.json). Pure. Used by the
// regression test and by the report: precision and recall for each class, on the half the rules were written from
// ("dev") and on the half they were not ("holdout").
import type { EventIn } from "./relevance.ts";
import { stanceOf, type ClassScore, type Stance, type StanceScore } from "./stance.ts";

export type StanceFile = {
  about: string;
  labelled: string;
  events: Array<EventIn & { key: string }>;
  pairs: Array<{ e: number; target: string; headline: string; outlet: string; url: string; at: string; stance: Stance; relevant: 0 | 1; from: string; split: "dev" | "holdout" }>;
};
export type StanceMiss = { headline: string; question: string; target: string; truth: Stance; said: Stance; cue: string | null; why: string };

const ratio = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 1000 : null);

export function scoreStance(f: StanceFile, split: "dev" | "holdout" | "all", keep: (p: StanceFile["pairs"][number]) => boolean = () => true): { score: StanceScore; misses: StanceMiss[]; confusion: Record<Stance, Record<Stance, number>> } {
  const blank = (): ClassScore => ({ n: 0, called: 0, right: 0, precision: null, recall: null });
  const by: Record<Stance, ClassScore> = { yes: blank(), no: blank(), neutral: blank() };
  const confusion: Record<Stance, Record<Stance, number>> = { yes: { yes: 0, no: 0, neutral: 0 }, no: { yes: 0, no: 0, neutral: 0 }, neutral: { yes: 0, no: 0, neutral: 0 } };
  const misses: StanceMiss[] = [];
  const heads = new Set<string>();
  let pairs = 0;
  let right = 0;
  for (const p of f.pairs) {
    if ((split !== "all" && p.split !== split) || !keep(p)) continue;
    const e = f.events[p.e];
    const target = e.outcomes.find((o) => o.id === p.target);
    if (!target) continue;
    const r = stanceOf(e, target, p.headline);
    pairs++;
    heads.add(p.url);
    by[p.stance].n++;
    by[r.stance].called++;
    confusion[p.stance][r.stance]++;
    if (r.stance === p.stance) {
      right++;
      by[p.stance].right++;
    } else misses.push({ headline: p.headline, question: e.title, target: target.label, truth: p.stance, said: r.stance, cue: r.cue, why: r.why });
  }
  for (const k of ["yes", "no", "neutral"] as const) {
    by[k].precision = ratio(by[k].right, by[k].called);
    by[k].recall = ratio(by[k].right, by[k].n);
  }
  return { score: { pairs, headlines: heads.size, accuracy: ratio(right, pairs) ?? 0, yes: by.yes, no: by.no, neutral: by.neutral, baseline: ratio(by.neutral.n, pairs) ?? 0 }, misses, confusion };
}

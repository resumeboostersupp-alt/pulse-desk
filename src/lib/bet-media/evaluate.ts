// Scores the matcher and the quality rules against the labelled set (data/fixtures/betsmedia-eval.json), exactly as a
// card would show: for each event the reading is built from EVERY headline in the set, and a labelled pair counts as
// shown when its headline is in the reading's shown or folded list.
// Used by the regression test and by the report. Pure.
import { matchHeadline, profileOf, type EventIn } from "./relevance.ts";
import { readMedia, type Article } from "./read.ts";

export type EvalFile = {
  now: string;
  events: Array<EventIn & { key: string }>;
  articles: Array<{ title: string; outlet: string; source: string; url: string; at: string; from: string }>;
  /** [event index, article index, relevant 0/1, quality (good / acceptable / poor) or null, batch] */
  pairs: Array<[number, number, 0 | 1, "good" | "acceptable" | "poor" | null, string]>;
};
export type Score = { pairs: number; relevant: number; good: number; matched: number; matchedRight: number; shown: number; shownRight: number; matchPrecision: number | null; matchRecall: number | null; shownPrecision: number | null; shownRecall: number | null };

const blank = (): Score => ({ pairs: 0, relevant: 0, good: 0, matched: 0, matchedRight: 0, shown: 0, shownRight: 0, matchPrecision: null, matchRecall: null, shownPrecision: null, shownRecall: null });
const ratio = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 1000 : null);

export function evaluate(f: EvalFile, verbose = false): { by: Record<string, Score>; all: Score; tiers: Record<string, number>; distinct: { shown: number; right: number }; notes: string[] } {
  const now = Date.parse(f.now);
  const articles: Article[] = f.articles.map((a, i) => ({ id: String(i), title: a.title, outlet: a.outlet, source: a.source, url: a.url, at: a.at }));
  const by: Record<string, Score> = {};
  const all = blank();
  const tiers: Record<string, number> = {};
  const notes: string[] = [];
  const reads = new Map<number, { profile: ReturnType<typeof profileOf>; shown: Map<string, { tier: number; official: boolean; reason: string }> }>();
  const headShown = new Map<number, boolean>();
  for (const [ei, ai, rel, q, batch] of f.pairs) {
    const e = f.events[ei];
    let r = reads.get(ei);
    if (!r) {
      const profile = profileOf(e);
      const read = readMedia(e, articles, now, e.outcomes.slice(0, 3), profile);
      const shown = new Map<string, { tier: number; official: boolean; reason: string }>();
      for (const s of [...read.shown, ...read.more]) if (s.label !== "older background") shown.set(s.url, { tier: s.tier, official: s.official, reason: s.reason });
      r = { profile, shown };
      reads.set(ei, r);
    }
    const a = f.articles[ai];
    const m = matchHeadline(r.profile, a.title, Date.parse(a.at), now, e.closesAt);
    const hit = r.shown.get(a.url);
    const isShown = !!hit;
    const good = rel === 1 && q !== "poor";
    const s = (by[e.subject] ??= blank());
    for (const x of [s, all]) {
      x.pairs++;
      x.relevant += rel;
      if (good) x.good++;
      if (m) {
        x.matched++;
        x.matchedRight += rel;
      }
      if (isShown) {
        x.shown++;
        if (good) x.shownRight++;
      }
    }
    if (isShown && hit) {
      const t = hit.official ? "official" : `tier ${hit.tier}`;
      tiers[t] = (tiers[t] ?? 0) + 1;
      headShown.set(ai, (headShown.get(ai) ?? true) && good);
    }
    if (verbose && isShown && !good) notes.push(`SHOWN-BAD ${batch} rel=${rel} q=${q} [${r.profile.kind}] ${e.title.slice(0, 60)} || ${a.outlet}: ${a.title.slice(0, 90)} => ${hit?.reason ?? ""}`);
    if (verbose && m && rel === 0) notes.push(`MATCH-BAD ${batch} [${r.profile.kind}] ${e.title.slice(0, 60)} || ${a.outlet}: ${a.title.slice(0, 90)} => ${m.reason}`);
  }
  for (const x of [...Object.values(by), all]) {
    x.matchPrecision = ratio(x.matchedRight, x.matched);
    x.matchRecall = ratio(x.matchedRight, x.relevant);
    x.shownPrecision = ratio(x.shownRight, x.shown);
    x.shownRecall = ratio(x.shownRight, x.good);
  }
  return { by, all, tiers, distinct: { shown: headShown.size, right: [...headShown.values()].filter(Boolean).length }, notes };
}

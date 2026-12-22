// outside2 item 5 (register 2026-12-22-outside2-matcher-corpus): the labelled corpus for the cross-venue matchers,
// drawn by hash before anyone labels it. Pure: the server half (corpus.server.ts) hands in the stored open events and the
// stored crowd markets; nothing here reads the network or the database.
//
// Two matchers are measured, as the board uses them:
//   exchange  Kalshi and Polymarket, paired outcome by outcome when the stored match keys agree (bets.ts matchKey);
//   crowd     an exchange event and a Manifold or PredictIt market, paired by crowd-match.ts matchCrowd (version 2).
// A CANDIDATE is a pair the matcher could plausibly have to judge: the two wordings share at least two hard words of
// their signatures (crowd-match.ts sigOf), or the matcher already relates them. Candidates are drawn in three strata by
// md5 of the pair's id (lowest first): the matcher's "same" pairs, its "proxy" pairs, and the rest. Each pair's third is
// its md5's first hex digit mod 3; third 0 is HELD OUT and measured once.
import { createHash } from "node:crypto";
import { eventSig, marketSig, matchCrowd, sigOf, type CrowdMarket, type Sig } from "../bet-outside/crowd-match.ts";

export const CORPUS_RULE = Object.freeze({
  /** Hard words two wordings must share to be a candidate. */
  minShared: 2,
  /** Pairs drawn per stratum (fewer when the stratum is smaller). */
  draw: { same: 150, proxy: 100, rest: 200 } as const,
  /** Outcomes and answers shown per side in the labelling file. */
  shown: 12,
});

export type CorpusEvent = { venue: "kalshi" | "polymarket"; eventId: string; title: string; closesAt: string | null; outcomes: ReadonlyArray<{ id: string; label: string; matchKey: string }> };
export type Stratum = keyof typeof CORPUS_RULE.draw;
export type CorpusPair = {
  pairId: string;
  hash: string;
  third: 0 | 1 | 2;
  kind: "exchange" | "crowd";
  stratum: Stratum;
  ours: { venue: string; eventId: string; title: string; closesAt: string | null; outcomes: string[] };
  theirs: { source: string; id: string; question: string; closesAt: string | null; answers: string[]; url: string | null };
  /** The matcher's verdict: kept beside the pair for the measurement, never shown in the labelling file. */
  matcher: { relation: "same" | "proxy" | "none"; paired: Array<{ ours: string; theirs: string }> };
};

export const md5 = (s: string) => createHash("md5").update(s).digest("hex");
export const thirdOf = (hash: string) => (parseInt(hash[0], 16) % 3) as 0 | 1 | 2;

const shared = (a: ReadonlySet<string>, b: ReadonlySet<string>) => {
  let n = 0;
  for (const w of a) if (b.has(w)) n++;
  return n;
};

type Cand = Omit<CorpusPair, "hash" | "third" | "stratum"> & { stratum: Stratum };

/** Every candidate pair, with the matcher's verdict. */
export function candidates(events: readonly CorpusEvent[], markets: readonly CrowdMarket[]): Cand[] {
  const out: Cand[] = [];
  const shown = CORPUS_RULE.shown;
  const oursOf = (e: CorpusEvent) => ({ venue: e.venue, eventId: e.eventId, title: e.title, closesAt: e.closesAt, outcomes: e.outcomes.slice(0, shown).map((o) => o.label) });
  // Crowd: the matcher's own index of hard words, so only markets sharing at least one are looked at.
  const msigs: Sig[] = markets.map((m) => marketSig(m));
  const index = new Map<string, number[]>();
  msigs.forEach((s, i) => {
    for (const w of s.hard) index.set(w, [...(index.get(w) ?? []), i]);
  });
  for (const e of events) {
    const ce = { title: e.title, closesAt: e.closesAt, outcomes: e.outcomes.map((o) => ({ id: o.id, label: o.label })) };
    const es = eventSig(ce);
    const seen = new Set<number>();
    for (const w of es.sig.hard) for (const i of index.get(w) ?? []) seen.add(i);
    for (const i of seen) {
      const m = markets[i];
      const r = matchCrowd(ce, m, es, msigs[i]);
      const relation = r && !r.needsAnswers ? r.relation : "none";
      if (relation === "none" && shared(es.sig.hard, msigs[i].hard) < CORPUS_RULE.minShared) continue;
      const labelOf = (id: string) => e.outcomes.find((o) => o.id === id)?.label ?? id;
      out.push({
        pairId: `${e.venue}|${e.eventId}|${m.source}|${m.id}`,
        kind: "crowd",
        stratum: relation === "same" ? "same" : relation === "proxy" ? "proxy" : "rest",
        ours: oursOf(e),
        theirs: { source: m.source, id: m.id, question: m.question, closesAt: m.closesAt, answers: (m.answers ?? []).slice(0, shown).map((a) => a.text), url: m.url },
        matcher: { relation, paired: relation === "same" && r ? r.pairs.map((p) => ({ ours: labelOf(p.outcomeId), theirs: p.theirs })) : [] },
      });
    }
  }
  // Exchange: Kalshi event x Polymarket event; same when any outcome's stored match key agrees.
  const kal = events.filter((e) => e.venue === "kalshi");
  const pol = events.filter((e) => e.venue === "polymarket");
  const psig = pol.map((p) => sigOf(p.title, p.closesAt ? Date.parse(p.closesAt) : null).hard);
  const pidx = new Map<string, number[]>();
  psig.forEach((s, i) => {
    for (const w of s) pidx.set(w, [...(pidx.get(w) ?? []), i]);
  });
  const pkey = new Map<string, number[]>();
  pol.forEach((p, i) => {
    for (const o of p.outcomes) if (o.matchKey) pkey.set(o.matchKey, [...(pkey.get(o.matchKey) ?? []), i]);
  });
  for (const k of kal) {
    const ks = sigOf(k.title, k.closesAt ? Date.parse(k.closesAt) : null).hard;
    const look = new Set<number>();
    for (const w of ks) for (const i of pidx.get(w) ?? []) look.add(i);
    for (const o of k.outcomes) if (o.matchKey) for (const i of pkey.get(o.matchKey) ?? []) look.add(i);
    for (const i of look) {
      const p = pol[i];
      const paired: Array<{ ours: string; theirs: string }> = [];
      for (const o of k.outcomes) {
        if (!o.matchKey) continue;
        const t = p.outcomes.find((x) => x.matchKey === o.matchKey);
        if (t) paired.push({ ours: o.label, theirs: t.label });
      }
      if (!paired.length && shared(ks, psig[i]) < CORPUS_RULE.minShared) continue;
      out.push({
        pairId: `kalshi|${k.eventId}|polymarket|${p.eventId}`,
        kind: "exchange",
        stratum: paired.length ? "same" : "rest",
        ours: oursOf(k),
        theirs: { source: "polymarket", id: p.eventId, question: p.title, closesAt: p.closesAt, answers: p.outcomes.slice(0, shown).map((x) => x.label), url: null },
        matcher: { relation: paired.length ? "same" : "none", paired },
      });
    }
  }
  return out;
}

/** The registered draw: per stratum, the lowest md5 of the pair id first. Also each stratum's population (for weights). */
export function drawCorpus(cands: readonly Cand[]): { pairs: CorpusPair[]; population: Record<Stratum, number>; byKind: Record<CorpusPair["kind"], Record<Stratum, number>> } {
  const population = { same: 0, proxy: 0, rest: 0 } as Record<Stratum, number>;
  const byKind = { crowd: { same: 0, proxy: 0, rest: 0 }, exchange: { same: 0, proxy: 0, rest: 0 } } as Record<CorpusPair["kind"], Record<Stratum, number>>;
  const by = new Map<Stratum, Array<CorpusPair>>();
  for (const c of cands) {
    population[c.stratum]++;
    byKind[c.kind][c.stratum]++;
    const hash = md5(c.pairId);
    by.set(c.stratum, [...(by.get(c.stratum) ?? []), { ...c, hash, third: thirdOf(hash) }]);
  }
  const pairs: CorpusPair[] = [];
  for (const s of ["same", "proxy", "rest"] as const) pairs.push(...(by.get(s) ?? []).sort((a, b) => a.hash.localeCompare(b.hash)).slice(0, CORPUS_RULE.draw[s]));
  return { pairs: pairs.sort((a, b) => a.hash.localeCompare(b.hash)), population, byKind };
}

/** The labelling file: both wordings, closes and outcomes, in hash order; never the matcher's verdict or the stratum. */
export const blind = (pairs: readonly CorpusPair[]) => pairs.map((p) => ({ pairId: p.pairId, kind: p.kind, ours: p.ours, theirs: p.theirs }));

export type Label = "same" | "proxy" | "different";

/**
 * The measurement on one third: false pairs (the matcher said same, the label is not same), misses (labelled same, the
 * matcher did not say same), precision and recall, each also weighted to the candidate population by stratum. Give it
 * one matcher's pairs and that matcher's population (drawCorpus byKind).
 */
export function measure(pairs: readonly CorpusPair[], labels: ReadonlyMap<string, Label>, population: Record<Stratum, number>, said: (p: CorpusPair) => boolean = (p) => p.matcher.relation === "same") {
  const drawn = { same: 0, proxy: 0, rest: 0 } as Record<Stratum, number>;
  for (const p of pairs) drawn[p.stratum]++;
  const w = (s: Stratum) => (drawn[s] ? population[s] / drawn[s] : 0);
  let tp = 0;
  let fp = 0;
  let fn = 0;
  let wtp = 0;
  let wfp = 0;
  let wfn = 0;
  let labelled = 0;
  for (const p of pairs) {
    const l = labels.get(p.pairId);
    if (!l) continue;
    labelled++;
    const s = said(p);
    const truth = l === "same";
    if (s && truth) {
      tp++;
      wtp += w(p.stratum);
    } else if (s) {
      fp++;
      wfp += w(p.stratum);
    } else if (truth) {
      fn++;
      wfn += w(p.stratum);
    }
  }
  const ratio = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 1000 : null);
  return { labelled, truePairs: tp, falsePairs: fp, misses: fn, precision: ratio(tp, tp + fp), recall: ratio(tp, tp + fn), weighted: { precision: ratio(wtp, wtp + wfp), recall: ratio(wtp, wtp + wfn) } };
}

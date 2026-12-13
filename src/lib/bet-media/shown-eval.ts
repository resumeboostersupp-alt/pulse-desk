// Precision of what the live cards SHOWED (betsmedia3 stage C, 2026-12-13). Pure.
//
// data/fixtures/betsmedia3-relevance-live.json: 300 (card, headline) pairs the live cards listed on 2026-12-12 under
// matcher version 2, drawn by a fixed rule before any label and labelled by one person (see its `about`). The figure
// for version 2 is out of sample. The figure for the CURRENT matcher re-runs it on the same pairs: a pair it would no
// longer match counts as not shown. Version 3 was written from this sample, so its figure here is in sample and
// flatters it; the next out-of-sample read is the nightly sample log (bet_media_log).
import { matchHeadline, profileOf, MATCH_VERSION, type EventIn } from "./relevance.ts";

export type LivePair = { card: string; title: string; outlet: string; url: string; at: string; tier: number; reason: string; popPairs: number; relevant: 0 | 1 | null; quality: "good" | "acceptable" | "poor" | null };
export type LiveFile = { drawnAt: string; population: number; cards: Array<{ key: string; title: string; subject: string; outcomes: string[] }>; pairs: LivePair[] };
export type ShownCards = { readAt: string; cards: Array<{ key: string; title: string; subject: string; closesAt: string | null; outcomes: Array<{ id: string; label: string }> }> };

export type Precision = { shown: number; relevant: number; right: number; relevantShare: number | null; precision: number | null };
const r3 = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 1000 : null);
const tally = (ps: readonly LivePair[], w: (p: LivePair) => number = () => 1): Precision => {
  let shown = 0;
  let relevant = 0;
  let right = 0;
  for (const p of ps) {
    const x = w(p);
    shown += x;
    if (p.relevant === 1) relevant += x;
    if (p.relevant === 1 && (p.quality === "good" || p.quality === "acceptable")) right += x;
  }
  return { shown: Math.round(shown * 10) / 10, relevant: Math.round(relevant * 10) / 10, right: Math.round(right * 10) / 10, relevantShare: r3(relevant, shown), precision: r3(right, shown) };
};

export function scoreShownLive(f: LiveFile, shown: ShownCards): { labelled: number; v2: Precision; v2Weighted: Precision; v2BySubject: Record<string, Precision>; current: { version: number; kept: number; dropped: { relevant: number; not: number }; precision: Precision }; poor: number } {
  const labelled = f.pairs.filter((p) => p.relevant != null);
  const subject = new Map(f.cards.map((c) => [c.key, c.subject]));
  const full = new Map(shown.cards.map((c) => [c.key, c]));
  const perSample = new Map<string, number>();
  for (const p of labelled) perSample.set(p.url, (perSample.get(p.url) ?? 0) + 1);
  const bySubject: Record<string, LivePair[]> = {};
  for (const p of labelled) (bySubject[subject.get(p.card) ?? "Other"] ??= []).push(p);
  const now = Date.parse(shown.readAt);
  const kept: LivePair[] = [];
  const dropped = { relevant: 0, not: 0 };
  for (const p of labelled) {
    const c = full.get(p.card);
    if (!c) continue;
    const e: EventIn = { title: c.title, subject: c.subject, closesAt: c.closesAt, outcomes: c.outcomes };
    const m = matchHeadline(profileOf(e), p.title, Date.parse(p.at), now, c.closesAt);
    if (m) kept.push(p);
    else if (p.relevant === 1) dropped.relevant++;
    else dropped.not++;
  }
  return {
    labelled: labelled.length,
    v2: tally(labelled),
    v2Weighted: tally(labelled, (p) => p.popPairs / (perSample.get(p.url) ?? 1)),
    v2BySubject: Object.fromEntries(Object.entries(bySubject).sort((a, b) => b[1].length - a[1].length).map(([k, ps]) => [k, tally(ps)])),
    current: { version: MATCH_VERSION, kept: kept.length, dropped, precision: tally(kept) },
    poor: labelled.filter((p) => p.quality === "poor").length,
  };
}

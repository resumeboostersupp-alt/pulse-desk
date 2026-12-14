// betsread (owner 2026-12-14: "make sure they are accurate"): the relevance filter scored on the articles the deployed
// cards showed on the most traded open events. Pure: reads a fixture's cards and labelled pairs, runs the current
// matcher, and counts what it keeps. data/fixtures/betsread-popular-a.json is the in-sample set (the 100 events whose
// labels version 5 was written from); -b.json is the fresh set (the other 100, labelled after version 5 was fixed).
import { matchHeadline, profileOf } from "./relevance.ts";
import { READ_RULE } from "./read.ts";

export type PopularCard = { key: string; eventId: string; title: string; subject: string; closesAt: string | null; outcomes: Array<{ id: string; label: string }> };
export type PopularPair = { card: string; title: string; outlet: string; at: string; kind: string; relevant: 0 | 1; pattern: string };
export type PopularFile = { readAt: string; cards: PopularCard[]; pairs: PopularPair[] };
export type PopularScore = { pairs: number; relevant: number; kept: number; keptRelevant: number; dropped: { relevant: number; not: number }; precisionBefore: number; precisionAfter: number; cards: number; cardsAllRight: number };

const r3 = (x: number) => Math.round(x * 1000) / 1000;

/** Each pair as the step reads it: the card's window (30 days for a question closing more than 30 days out). */
export function scorePopular(f: PopularFile): PopularScore {
  const now = Date.parse(f.readAt);
  const cards = new Map(f.cards.map((c) => [c.key, c]));
  const profiles = new Map(f.cards.map((c) => [c.key, profileOf(c)]));
  let kept = 0;
  let keptRelevant = 0;
  const dropped = { relevant: 0, not: 0 };
  const byCard = new Map<string, number[]>();
  for (const p of f.pairs) {
    const c = cards.get(p.card)!;
    const close = c.closesAt ? Date.parse(c.closesAt) : NaN;
    const days = Number.isFinite(close) && close - now > READ_RULE.longIfCloseDays * 86400_000 ? READ_RULE.longDays : READ_RULE.days;
    const m = matchHeadline(profiles.get(p.card)!, p.title, Date.parse(p.at), now, c.closesAt, days);
    if (m) {
      kept++;
      keptRelevant += p.relevant;
      byCard.set(p.card, [...(byCard.get(p.card) ?? []), p.relevant]);
    } else if (p.relevant) dropped.relevant++;
    else dropped.not++;
  }
  const relevant = f.pairs.filter((p) => p.relevant).length;
  return { pairs: f.pairs.length, relevant, kept, keptRelevant, dropped, precisionBefore: r3(relevant / f.pairs.length), precisionAfter: kept ? r3(keptRelevant / kept) : 0, cards: byCard.size, cardsAllRight: [...byCard.values()].filter((v) => v.every((x) => x === 1)).length };
}

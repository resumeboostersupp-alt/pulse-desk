// kpm151, item 3: what every BUY now on the Kalshi and Polymarket boards rests on. Facts and counts only: when its
// price and its chance were read, which sources stand behind it, what is known of the game's start, whether two BUYs say
// opposite things, and whether the record writes down what the page shows. No ending of any bet is read. Pure.
import type { FairRef, Verdict } from "../bet-verdict.ts";
import { VERDICT_RULE } from "../bet-verdict.ts";
import type { ShownVerdict } from "../bets6.ts";
import { rowStart } from "../game-start.ts";

export type CountRow = { venue: string; id: string; eventId: string; subject: string; exclusive?: boolean; seenAt: string | null };
export type BuyFacts = {
  markets: Record<string, number>;
  /** Markets whose price is young enough for a BUY at all. */
  freshPrice: Record<string, number>;
  /** BUYs a visitor sees, by exchange and kind; and by subject. */
  shown: Record<string, number>;
  shownSubjects: Record<string, number>;
  /** BUYs the registered rule makes, which are what the record writes. */
  rule: Record<string, number>;
  /** Rule BUYs a visitor does not see, by kind and why. */
  notShown: Record<string, number>;
  /** Shown BUYs the record does not write under the same kind and side. */
  notWritten: Record<string, number>;
  priceAge: Record<string, number>;
  chanceAge: Record<string, number>;
  chanceFrom: Record<string, number>;
  start: Record<string, number>;
  /** Two shown BUYs that cannot both be right: opposite sides of a matched question, or Yes twice where one can win. */
  opposite: number;
  yesTwice: number;
  /** Questions with more than one shown BUY, and the most on one. */
  questions: number;
  severalOnOne: number;
  mostOnOne: number;
  /** Outside chances kept for these markets: all, with a price young enough, by family. */
  chances: Record<string, number>;
  chancesFresh: Record<string, number>;
};

const add = (o: Record<string, number>, k: string) => void (o[k] = (o[k] ?? 0) + 1);
const minutes = (at: string | null | undefined, now: number): number | null => {
  const t = Date.parse(at ?? "");
  return Number.isFinite(t) ? Math.max(0, (now - t) / 60_000) : null;
};
/** The words for an age, for prices (minutes) and chances (hours). */
export function ageGroup(min: number | null): string {
  if (min == null) return "not known";
  return min < 10 ? "under 10 minutes" : min < 30 ? "10 to 30 minutes" : min <= 45 ? "30 to 45 minutes" : min < 180 ? "45 minutes to 3 hours" : min < 720 ? "3 to 12 hours" : min <= 1440 ? "12 to 24 hours" : "over a day";
}
const START = { ahead: "over an hour before the start", inside: "within the hour before the start", started: "after the start", unknown: "start not known" } as const;

export function countBuys(rows: readonly CountRow[], shown: ReadonlyMap<string, ShownVerdict>, rule: ReadonlyMap<string, Verdict>, refs: ReadonlyMap<string, FairRef>, twin: (r: CountRow) => string | null, now: number): BuyFacts {
  const f: BuyFacts = { markets: {}, freshPrice: {}, shown: {}, shownSubjects: {}, rule: {}, notShown: {}, notWritten: {}, priceAge: {}, chanceAge: {}, chanceFrom: {}, start: {}, opposite: 0, yesTwice: 0, questions: 0, severalOnOne: 0, mostOnOne: 0, chances: {}, chancesFresh: {} };
  const onEvent = new Map<string, { buys: number; yes: number; exclusive: boolean }>();
  for (const r of rows) {
    const key = `${r.venue}|${r.id}`, v = shown.get(key), raw = rule.get(key), ref = refs.get(key);
    if (!raw && !v) continue;
    add(f.markets, r.venue);
    const age = minutes(r.seenAt, now), fresh = age != null && age <= VERDICT_RULE.maxQuoteAgeMin;
    if (fresh) add(f.freshPrice, r.venue);
    if (ref) {
      add(f.chances, `${r.venue} ${ref.family}`);
      if (fresh) add(f.chancesFresh, `${r.venue} ${ref.family}`);
    }
    const ruleBuy = raw && raw.call !== "NO BET" && raw.kind ? raw : null;
    const buy = v && v.call !== "NO BET" && v.kind ? v : null;
    if (ruleBuy) {
      add(f.rule, `${r.venue} ${ruleBuy.kind}`);
      if (!buy) add(f.notShown, `${ruleBuy.kind}: ${v?.wasCall ? "$25 would not fill" : ruleBuy.kind === "history" ? "its study of past days did not pass" : ruleBuy.kind === "cross" ? "the two rules are not one bet" : "another edge disagrees"}`);
    }
    if (!buy) continue;
    const kind = buy.kind as string;
    add(f.shown, `${r.venue} ${kind}`);
    add(f.shownSubjects, `${r.venue} ${r.subject}`);
    add(f.priceAge, `${kind}: ${ageGroup(age)}`);
    // A ladder pair is written by its own record; a cross pair from its Kalshi side only.
    if (kind !== "ladder" && !(ruleBuy && ruleBuy.kind === kind && ruleBuy.call === buy.call)) add(f.notWritten, `${r.venue} ${kind}`);
    if (kind === "fair" && ref) {
      add(f.chanceAge, ageGroup(minutes(ref.asOf, now)));
      add(f.chanceFrom, `${ref.family}: ${ref.sources.length === 1 ? "one source" : `${ref.sources.length} sources`}`);
    }
    const start = rowStart([{ venue: r.venue, id: r.id }], now, new Map());
    add(f.start, start ? START[start] : r.subject === "Sports" ? "sports, no start in its name" : "not a game");
    const there = twin(r), other = there ? shown.get(there) : undefined;
    if (r.venue === "kalshi" && other && other.call !== "NO BET" && other.call !== buy.call && !(kind === "cross" && other.kind === "cross")) f.opposite++;
    const ev = `${r.venue}|${r.eventId || r.id}`, e = onEvent.get(ev) ?? { buys: 0, yes: 0, exclusive: !!r.exclusive };
    e.buys++;
    if (buy.call === "BUY YES") e.yes++;
    onEvent.set(ev, e);
  }
  f.questions = onEvent.size;
  for (const e of onEvent.values()) {
    if (e.buys > 1) f.severalOnOne++;
    if (e.exclusive && e.yes > 1) f.yesTwice++;
    f.mostOnOne = Math.max(f.mostOnOne, e.buys);
  }
  return f;
}

export type OutsideAges = Record<string, Record<string, number>>;
/** How old each outside figure is, by source, over the questions Best bets may lean on: counts only. */
export function outsideAges(reads: ReadonlyArray<{ rows?: ReadonlyArray<{ relation?: string; kind?: string; sourceName?: string; asOf?: string | null }> } | null>, now: number): OutsideAges {
  const out: OutsideAges = {};
  for (const read of reads) for (const r of read?.rows ?? []) if (r.relation === "same") add((out[r.sourceName ?? r.kind ?? "not named"] ??= {}), ageGroup(minutes(r.asOf, now)));
  return out;
}

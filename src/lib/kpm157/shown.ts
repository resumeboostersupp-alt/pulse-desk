// kpm157 (register 2026-12-31-kpm157-shown-buys-forward): the rows of the record, from what the boards, Best bets and the cards
// show. Pure: the store part is store.server.ts.
import { subjectOf, type BoardBet } from "../bets-board.ts";
import type { FairRef } from "../bet-verdict.ts";
import type { BestBet } from "../best-bets.ts";
import type { ShownVerdict } from "../bets6.ts";
import type { Card } from "./card.ts";
import type { Closed } from "./words.ts";
import { BUYS_ID, CARD_RULE_ID, heldUntil, isMlb, isNba, isNfl } from "./kinds.ts";
import { COIN_RULE_ID } from "../card1/ids.ts";
import { NBA_CARDS_ID } from "../card7/ids.ts";
import { CARDS_RULE_ID as NFL_CARDS_ID } from "../card8/ids.ts";
import { CARDS_RULE_ID as MLB_CARDS_ID } from "../card10/ids.ts";
import { LINE_CARDS_ID, lineHeldUntil } from "../card2/ids.ts";
import { WX_CARDS_ID } from "../card13/ids.ts";

/** Best bets writes its own first 20 down (best-bets-record.ts BEST_TOP_N); a test holds the two together. */
export const LEANS_FROM = 20;
export type ShownRow = {
  what: "buy" | "card" | "lean"; venue: string; id: string; side: "yes" | "no"; kind: string; rule: string;
  unit: string; unit_day: string | null; subject: string; question: string; held_until: string; closes_at: string | null; starts_at: string | null; ends_at: string | null; start_state: string | null;
  price: number; fee: number; fee_rate: number | null; price_at: string | null; chance: number | null; low: number | null; high: number | null; chance_at: string | null; sources: string[];
  size: number | null; limit_price: number | null; shares: number | null; cost: number | null; words: object; edges: object[];
};
export type StartOf = (venue: string, id: string) => string | null;
const dayOf = (iso: string | null) => (iso ? iso.slice(0, 10) : null);

/** One question, the same on both exchanges: a paired question by its shared name, a game's Kalshi bets by the game in the ticker. */
export function unitOf(r: Pick<BoardBet, "venue" | "id" | "eventId" | "matchKey">, matched: ReadonlySet<string>): string {
  if (r.matchKey && matched.has(r.matchKey)) return `q|${r.matchKey.split("|")[0].trim()}`;
  const game = r.venue === "kalshi" ? /^KX(NFL|NHL|NBA|MLB|WNBA|NCAAF|NCAAB|EPL|MLS)[A-Z0-9]*-(\d\d[A-Z]{3}\d\d[A-Z0-9]+)/.exec(r.id) : null;
  return game ? `game|${game[1]}|${game[2]}` : `${r.venue}|${r.eventId}`;
}

export function buyRows(rows: readonly BoardBet[], verdicts: ReadonlyMap<string, ShownVerdict>, refs: ReadonlyMap<string, FairRef>, matched: ReadonlySet<string>, start: StartOf): ShownRow[] {
  return rows.flatMap((r): ShownRow[] => {
    const key = `${r.venue}|${r.id}`, v = verdicts.get(key);
    if (!v || v.call === "NO BET" || !v.kind) return [];
    const side = v.call === "BUY YES" ? "yes" : "no", e = v.edges.find((x) => x.kind === v.kind), ref = refs.get(key), subject = subjectOf(r.category, r.event);
    if (!e) return [];
    const flip = (x: number | null | undefined) => (x == null ? null : side === "yes" ? x : 1 - x);
    return [{
      what: "buy", venue: r.venue, id: r.id, side, kind: v.kind, rule: v.ruleId ?? BUYS_ID, unit: unitOf(r, matched), unit_day: dayOf(r.closesAt), subject, question: `${r.event}${r.outcome ? `: ${r.outcome}` : ""}`.slice(0, 300),
      held_until: heldUntil({ venue: r.venue, id: r.id, subject, event: r.event, url: r.url, kind: v.kind }), closes_at: r.closesAt, starts_at: ref?.startsAt ?? null, ends_at: null, start_state: start(r.venue, r.id) ?? (subject === "Sports" ? "start not known" : "not a game"),
      price: e.price, fee: e.fee, fee_rate: r.feeRate, price_at: v.quoteAt ?? r.seenAt, chance: v.kind === "fair" ? flip(ref?.p) : null, low: v.kind === "fair" ? flip(side === "yes" ? ref?.low : ref?.high) : null, high: v.kind === "fair" ? flip(side === "yes" ? ref?.high : ref?.low) : null,
      chance_at: v.kind === "fair" ? (ref?.asOf ?? ref?.at ?? null) : null, sources: v.kind === "fair" ? (ref?.sources ?? []).slice(0, 12) : [], size: side === "yes" ? r.askSize : r.bidSize, limit_price: null, shares: null, cost: null,
      words: { call: v.call, reason: v.reason.slice(0, 400), record: v.record.slice(0, 200), flags: v.flags.slice(0, 6) },
      edges: v.edges.slice(0, 5).map((x) => ({ kind: x.kind, side: x.side, edge: x.edge, price: x.price, fee: x.fee, cost: x.cost, ...(x.other ? { other: { venue: x.other.venue, id: x.other.id, side: x.other.side, cost: x.other.cost } } : {}) })),
    }];
  });
}

export function leanRows(list: readonly BestBet[], start: StartOf, ruleId: string): ShownRow[] {
  return list.slice(LEANS_FROM).map((b): ShownRow => {
    const l = b.leg, second = b.second;
    return {
      what: "lean", venue: l.venue, id: l.id, side: l.side, kind: `best-${b.reason.type}`, rule: b.tested.testId ?? ruleId, unit: `best|${b.eventKey}`, unit_day: dayOf(b.closesAt), subject: "", question: b.name.slice(0, 300),
      held_until: heldUntil({ venue: l.venue, id: l.id, subject: "", event: b.name, url: l.url }), closes_at: b.closesAt, starts_at: null, ends_at: null, start_state: start(l.venue, l.id),
      price: l.price, fee: l.fee, fee_rate: l.feeRate ?? null, price_at: l.quoteAt, chance: b.implied ?? null, low: null, high: null, chance_at: null, sources: [], size: l.size, limit_price: null, shares: null, cost: null,
      words: { place: b.rank, lead: b.lead.slice(0, 300), reason: b.reason.sentence.slice(0, 400), badge: b.tested.badge },
      edges: second ? [{ kind: b.reason.type, side: l.side, cost: l.cost, other: { venue: second.venue, id: second.id, side: second.side, cost: second.cost } }] : [],
    };
  });
}

export const cardRow = (c: Card, words: Closed): ShownRow => ({
  what: "card", venue: c.venue, id: c.id, side: c.side, kind: c.kind, rule: c.coin ? COIN_RULE_ID : isNba(c.kind) ? NBA_CARDS_ID : isNfl(c.kind) ? NFL_CARDS_ID : isMlb(c.kind) ? MLB_CARDS_ID : c.line ? LINE_CARDS_ID : c.weather ? WX_CARDS_ID : CARD_RULE_ID, unit: c.eventKey, unit_day: c.eventDay, subject: c.coin ? "Crypto" : c.weather ? "Weather" : "Sports", question: c.what,
  held_until: c.coin || c.weather ? "2027-12-31" : c.line ? lineHeldUntil(c.line.league) : "2027-06-30", closes_at: c.endsAt, starts_at: c.startsAt, ends_at: c.endsAt, start_state: c.coin || c.weather ? "not a game" : c.scoreAt ? "after the start" : "before the start",
  price: c.price, fee: c.fee, fee_rate: c.feeRate, price_at: c.priceAt, chance: c.chance, low: c.near, high: c.far, chance_at: c.scoreAt ?? c.chanceAt, sources: [c.line ? "the bookmakers" : "our own"], size: c.resting, limit_price: c.limit, shares: c.practice.shares, cost: c.practice.cost,
  words: { ...words, part: c.part, win: c.practice.win, score: c.score, ...(c.coin ? { coin: c.coin } : {}), ...(c.line ? { line: c.line } : {}), ...(c.weather ? { weather: c.weather } : {}) }, edges: [],
});

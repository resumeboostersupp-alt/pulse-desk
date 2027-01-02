// kpm195: a BUY as the boards or Best bets hold it, handed to the second program (trace.ts). Nothing is worked out here: each
// figure is the BUY's own. Pure.
import type { BestBet } from "../best-bets.ts";
import type { BoardBet } from "../bets-board.ts";
import type { FairRef } from "../bet-verdict.ts";
import type { ShownVerdict } from "../bets6.ts";
import { chanceNow, NO_LEAN } from "../kpm197/now.ts";
import type { Traced } from "./trace.ts";

/** PredictIt trades in whole cents: no price there is under 1 cent. */
export const LOWEST: Record<string, number> = { PredictIt: 0.01 };
/** What is stored about a listing beside the BUY on it. */
export type Listing = { event: string; outcome: string; eventId: string; exclusive: boolean; rule: string; closesAt: string | null };

/** `mate`: the one name two listings of one bet share. Null when the verdict is no BUY. */
export function fromBoard(r: BoardBet, v: ShownVerdict, ref: FairRef | null, rule: string, mate: string | null = null): Traced | null {
  if (v.call === "NO BET" || !v.kind) return null;
  const e = v.edges.find((x) => x.kind === v.kind), side = v.call === "BUY YES" ? "yes" as const : "no" as const;
  if (!e) return null;
  const line = v.line, own = v.kind === "own", p = own ? e.edge + e.cost : ref?.p ?? line?.p ?? null;
  return {
    where: "board", kind: v.kind, venue: r.venue, id: r.id, eventId: r.eventId, side, event: r.event, outcome: r.outcome, rule, closesAt: r.closesAt, exclusive: r.exclusive === true,
    quote: { bid: r.bid, ask: r.ask, bidSize: r.bidSize, askSize: r.askSize }, feeRate: r.feeRate, price: e.price, fee: e.fee, cost: e.cost, order: e.contracts ?? 100, priceAt: v.quoteAt ?? r.seenAt, madeAt: v.at ?? null,
    chance: v.kind === "fair" && p != null ? (side === "yes" ? p : 1 - p) : own ? p : null, chanceAt: v.kind === "fair" ? (ref?.asOf ?? line?.said ?? null) : null, startsAt: ref?.startsAt ?? line?.start ?? null,
    lead: e.edge, saidSize: v.fill?.contracts ?? null, reason: v.reason, other: e.other ? { venue: e.other.venue, id: e.other.id, side: e.other.side, cost: e.other.cost } : null, sameBet: mate,
  };
}

export function fromBest(r: BestBet, x: Listing | null, mate: string | null = null): Traced {
  const l = r.leg, set = r.setLegs.length > 0, one = /^One outside source puts \S+ at .*? \(([^()]*?) (?:under 1%|over 99%|\d+%)\)/.exec(r.reason.sentence)?.[1];
  const limit = r.one?.limit;
  return {
    where: "best", kind: r.reason.type, venue: l.venue, id: l.id, eventId: x?.eventId, side: l.side, event: x?.event ?? r.eventTitle, outcome: x?.outcome ?? r.outcome, rule: x?.rule ?? "", closesAt: x?.closesAt ?? r.closesAt,
    exclusive: x?.exclusive, quote: null, feeRate: l.feeRate, price: l.price, fee: l.fee, cost: l.cost, order: l.real?.shares ?? 100, priceAt: l.quoteAt,
    chance: chanceNow(r) ?? r.implied ?? null, saidChance: r.implied ?? null, notNow: r.lead === NO_LEAN, floor: one ? LOWEST[one] ?? null : null, most: limit?.is === "upTo" ? limit.most : null, saidSize: l.size, lead: r.second ? 1 - r.cost : null,
    reason: r.reason.sentence, other: r.second ? { venue: r.second.venue, id: r.second.id, side: r.second.side, cost: r.second.cost } : null, legs: set ? r.setLegs : null, sameBet: mate,
  };
}

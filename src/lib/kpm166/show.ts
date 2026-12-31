// kpm166: what a page and a bet card are told about a bookmakers' line on a game, and when it is set beside the price. An
// OUTSIDE chance only: our own chance never reads it. The BUY is the present outside kind (bet-verdict.ts fairEdge), not
// loosened: this file only adds that line and price must be at most 60 minutes apart. Pure.
import { flagFor, type Quote } from "../bet-models/mismatch.ts";
import { EDGE_NAMES, fairEdge, marketFlags, type FairRef, type VerdictMarket } from "../bet-verdict.ts";
import { feePerShare } from "../bet-value.ts";
import { fillFor, type ShownVerdict } from "../bets6.ts";
import { beforeStart } from "../game-start.ts";
import { FORWARD, RULE } from "./ids.ts";
import type { GameLine } from "./lines.ts";

/** One question's line: the chance of its "yes". */
export type LineOnBet = { p: number; low: number; high: number; books: number; source: GameLine["source"]; said: string; start: string };
/** kv kpm166-lines: every open question with a line, keyed "venue|id", and what was counted on the way. */
export type KeptLines = {
  at: string; version: string;
  rows: Record<string, [p: number, low: number, high: number, books: number, source: GameLine["source"], said: number, start: number]>;
  gates: Record<string, LineGates>;
  unsure: Record<string, number>; left: Record<string, number>;
  /** the lists: games still ahead, and how many of them a question was found for */
  lists: Record<string, { games: number; withQuestion: number; newest: string }>;
  /** open games by league (Kalshi's names), for deciding which lists are worth a request */
  leagues: Record<string, number>;
  /** questions now in their last 24 hours with a line and no row yet, and how many started without one */
  waiting: Array<[key: string, start: number]>; missed: number;
};
/** Questions at each gate, each within the one before it; `gapAnyAge` and `gapTogether` compare the flag with and without the 60 minutes. */
export type LineGates = { questions: number; onAList: number; beforeStart: number; lineUnderHour: number; twoSided: number; together: number; gapAnyAge: number; gapTogether: number };
export type ShownLines = { lines: KeptLines["rows"]; show: boolean; call: boolean };

const MIN = 60_000;
export function lineOn(rows: KeptLines["rows"], venue: string, id: string): LineOnBet | null {
  const r = rows[`${venue}|${id}`];
  return r ? { p: r[0], low: r[1], high: r[2], books: r[3], source: r[4], said: new Date(r[5]).toISOString(), start: new Date(r[6]).toISOString() } : null;
}
const ahead = (venue: string, id: string, l: LineOnBet, now: number) => beforeStart({ venue, id, stated: [l.start] }, now);
/** Minutes between line and price; null when either has no time. */
export const apart = (l: { said: string }, seenAt: string | null | undefined): number | null => { const d = Math.abs(Date.parse(l.said) - Date.parse(seenAt ?? "")) / MIN; return Number.isFinite(d) ? d : null; };
export const together = (l: { said: string }, seenAt: string | null | undefined): boolean => { const d = apart(l, seenAt); return d != null && d <= RULE.apartMin; };

/** "about 6 in 10"; the far ends in finer steps, so a long shot is never called one in ten. */
export function inTen(p: number): string {
  if (p < 0.01) return "less than 1 in 100";
  if (p < 0.075) return p < 0.035 ? "about 1 in 50" : "about 1 in 20";
  if (p > 0.99) return "more than 99 in 100";
  if (p > 0.925) return p > 0.965 ? "about 49 in 50" : "about 19 in 20";
  return `about ${Math.min(9, Math.max(1, Math.round(p * 10)))} in 10`;
}
const ago = (min: number) => (min < 1.5 ? "1 minute" : min < 90 ? `${Math.round(min)} minutes` : `${Math.round(min / 60)} hours`);
/** The sentence on the bet; null within the hour of the start, after it, or once the line is a day old. */
export function lineWords(l: LineOnBet, now: number, buy: "yes" | "no" | null = null): string | null {
  const age = (now - Date.parse(l.said)) / MIN;
  if (!(Date.parse(l.start) - now > 60 * MIN) || !(age >= -5 && age <= 1440)) return null;
  return `${l.books > 1 ? "Bookmakers say" : "One bookmaker says"} ${inTen(l.p)}${buy === "no" ? " that this happens" : ""} (read ${ago(Math.max(0, age))} ago).`;
}

const NAMES: Record<GameLine["source"], string> = { "the-odds-api": "bookmakers' average", "football-data": "bookmakers' line", bovada: "one bookmaker's line" };
const ref = (l: LineOnBet): FairRef => ({ family: "sports", p: l.p, low: l.low, high: l.high, at: l.said, asOf: l.said, sources: [NAMES[l.source]], startsAt: l.start });

/**
 * The board's verdict with the line beside it: the sentence, and where calling is on the outside kind of BUY. A bet that already
 * has an outside chance (`has`), a veto, a price that cannot be filled and a disagreement all stand as they were.
 */
export function withLine(v: ShownVerdict, m: VerdictMarket, on: ShownLines, has: boolean, now: number): ShownVerdict {
  const l = lineOn(on.lines, m.venue, m.id);
  if (!l || !ahead(m.venue, m.id, l, now)) return v;
  const shown: ShownVerdict = on.show ? { ...v, line: l } : v;
  if (!on.call || has || v.wasCall || (v.call === "NO BET" && v.edges.length) || marketFlags(m, now).veto || !together(l, m.seenAt)) return shown;
  const e = fairEdge(m, ref(l), now);
  if (!e || fillFor(m, e.side)?.fills === false) return shown;
  const edges = [...v.edges, e].sort((a, b) => b.edge - a.edge);
  if (v.edges.some((x) => x.side !== e.side)) return { ...shown, call: "NO BET", kind: null, edge: null, record: "", fill: null, proven: undefined, reason: `edges disagree: ${edges.map((x) => `${EDGE_NAMES[x.kind].toLowerCase()} says ${x.side === "yes" ? "Yes" : "No"}`).join(", ")}`, edges };
  // A BUY that stood keeps its own reason, record and rule; the line is only one more reason for the same side.
  if (v.call !== "NO BET") return { ...shown, edges };
  return { ...shown, call: e.side === "yes" ? "BUY YES" : "BUY NO", kind: "fair", edge: e.edge, reason: e.reason, record: `not tested yet (first answer ${FORWARD.sequential.checkpoints[0].date} at the earliest)`, edges, fill: fillFor(m, e.side), ruleId: FORWARD.id };
}

export type GameCard =
  | { card: true; side: "yes" | "no"; /** the bookmakers' chance that this side wins, and its range */ chance: number; low: number; high: number; /** minutes since the line stood */ ageMin: number; price: number; fee: number; /** the highest price in whole cents still worth paying after its fee, at the near end of the range */ payUpTo: number; practiceOnly: true }
  | { card: false; why: string };
/** The facts for one bet card. No amount, ever; practice only until the live record has passed. */
export function gameCard(venue: string, id: string, l: LineOnBet | null, q: Quote & { seenAt: string | null; bidSize: number | null; askSize: number | null }, now: number): GameCard {
  const no = (why: string): GameCard => ({ card: false, why });
  if (!l) return no("no bookmaker's list we read has this game");
  if (!ahead(venue, id, l, now)) return no("the game starts within the hour, or has started");
  const price = (now - Date.parse(q.seenAt ?? "")) / MIN;
  if (!(price >= -1 && price <= RULE.quoteMin)) return no("the price is too old");
  if (!together(l, q.seenAt)) return no("the bookmakers' line and the price were read more than an hour apart");
  if (q.bid == null || q.ask == null || !(q.bid > 0) || !(q.ask < 1) || !(q.ask > q.bid)) return no("there is no price on both sides");
  if (q.ask - q.bid > 0.1 + 1e-9) return no("the two prices are too far apart");
  const f = flagFor(venue, l, q);
  if (!f) return no("the price is not clearly better than the bookmakers' chance after the fee");
  if (fillFor(q, f.side)?.fills === false) return no("too little is on offer at the price");
  let cents = 0;
  for (let c = 1; c <= 99; c += 1) if (f.near - c / 100 - feePerShare(venue, c / 100, q.feeRate) >= -1e-9) cents = c;
  const yes = f.side === "yes";
  return { card: true, side: f.side, chance: f.chance, low: yes ? l.low : 1 - l.high, high: yes ? l.high : 1 - l.low, ageMin: Math.max(0, Math.round((now - Date.parse(l.said)) / MIN)), price: f.price, fee: f.fee, payUpTo: cents / 100, practiceOnly: true };
}

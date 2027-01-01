// kpm191 (register 2027-01-01-kpm191-pairs-funnel): where pairs of bets on two exchanges go before one could cost under
// $1 and be bought. Pure: counts and sums of what funnel.server.ts read. Nothing here knows how a bet ended, and no
// figure says that a pair pays: a pair the rule check does not accept can lose both sides.
import { crossAtSize } from "../bets-strategy.ts";

export type Leg = { bid: number | null; ask: number | null; bidSize: number | null; askSize: number | null; feeRate: number | null; at: number | null };
export type FunnelPair = {
  by: "site" | "wider"; kind: string; name: string; kalshi: Leg; polymarket: Leg;
  /** Days to the later of the two stated ends. */
  days: number | null;
  /** The site's own rule check: null when it accepts the two as one bet, else which reason it gives. */
  refused: string | null;
  /** What the stored words show to differ, by kind (bet-terms.ts pairKind); null when nothing was seen, which is not "the same". */
  differs: string | null;
};
export const LIMITS = { /** A price older than this is not compared (bet-verdict.ts). */ ageMin: 45, /** The two reads stand within this many minutes. */ apartMin: 10, /** The most pairs one figure is for (the gaps list's own size). */ pairs: 100 } as const;
export const STEPS = ["joined", "bothSides", "freshTogether", "underBeforeFees", "underAfterFees", "sizeKnownBothSides", "accepted"] as const;
export type Step = (typeof STEPS)[number];

const two = (l: Leg) => l.bid != null && l.ask != null && l.bid > 0 && l.ask < 1 && l.ask >= l.bid;
/** What a pair leaves of its $1 before and after both fees, at 100 a side; null without a price on both sides of both books. */
export function leaves(k: Leg, p: Leg): { before: number; after: number; yesOn: "kalshi" | "polymarket" } | null {
  if (!two(k) || !two(p)) return null;
  const x = crossAtSize(k.bid!, k.ask!, k.feeRate, p.bid!, p.ask!, p.feeRate, LIMITS.pairs);
  return x ? { before: Math.max(p.bid! - k.ask!, k.bid! - p.ask!), after: x.net, yesOn: x.cheap } : null;
}
export function fresh(k: Leg, p: Leg, now: number): boolean {
  if (k.at == null || p.at == null) return false;
  const old = LIMITS.ageMin * 60_000;
  return now - k.at <= old && now - p.at <= old && Math.abs(k.at - p.at) <= LIMITS.apartMin * 60_000;
}

export type Passed = Record<Step, boolean>;
export function passed(x: FunnelPair, now: number): Passed {
  const l = leaves(x.kalshi, x.polymarket);
  const sizes = l ? (l.yesOn === "kalshi" ? [x.kalshi.askSize, x.polymarket.bidSize] : [x.kalshi.bidSize, x.polymarket.askSize]) : [null];
  return { joined: true, bothSides: l != null, freshTogether: fresh(x.kalshi, x.polymarket, now), underBeforeFees: (l?.before ?? 0) > 0, underAfterFees: (l?.after ?? 0) > 0, sizeKnownBothSides: sizes.every((s) => s != null && s > 0), accepted: x.refused == null };
}

export type Counts = { inOrder: Record<Step, number>; alone: Record<Step, number> };
const none = (): Counts => ({ inOrder: Object.fromEntries(STEPS.map((s) => [s, 0])) as Record<Step, number>, alone: Object.fromEntries(STEPS.map((s) => [s, 0])) as Record<Step, number> });
/** `inOrder`: pairs that passed this step and every one before it. `alone`: pairs that pass this step, whatever the others say. */
export function countSteps(list: readonly FunnelPair[], now: number): Counts {
  const out = none();
  for (const x of list) {
    const p = passed(x, now);
    let all = true;
    for (const s of STEPS) {
      if (p[s]) out.alone[s] += 1;
      all &&= p[s];
      if (all) out.inOrder[s] += 1;
    }
  }
  return out;
}
export const tally = (list: ReadonlyArray<string | null>): Record<string, number> => list.reduce<Record<string, number>>((o, x) => ({ ...o, [x ?? "none"]: (o[x ?? "none"] ?? 0) + 1 }), {});

export type Worth = { pairs: number; dollars: number; outlay: number; yearlyPct: number | null; overBills: boolean | null };
/** What up to 100 pairs leave after both fees, and by the year on the money tied up. `bills`: the stored yearly rate of US Treasury bills. */
export function worthOf(after: number, days: number | null, bills: number | null, size: number | null = null): Worth {
  const pairs = Math.max(1, Math.min(LIMITS.pairs, Math.floor(size ?? LIMITS.pairs)));
  const dollars = after * pairs, outlay = (1 - after) * pairs;
  const yearly = days != null && days > 0 && outlay > 0 ? (dollars / outlay) * (365 / Math.max(1, days)) : null;
  return { pairs, dollars, outlay, yearlyPct: yearly == null ? null : yearly * 100, overBills: yearly == null || bills == null ? null : yearly > bills };
}

export type Snap = { at: number; bid: number | null; ask: number | null };
/**
 * Stored looks at one pair, oldest first: at each read of one side, the other side's last read if it is at most
 * `apartMin` older. Of the looks under $1 after fees that have a later look, how many were still under at the next one.
 */
export function looksOf(k: readonly Snap[], p: readonly Snap[], kRate: number | null, pRate: number | null): { looks: number; under: number; withNext: number; still: number } {
  const all = [...k.map((s) => ({ ...s, v: 0 })), ...p.map((s) => ({ ...s, v: 1 }))].sort((a, b) => a.at - b.at || a.v - b.v);
  const last: Array<Snap | null> = [null, null];
  const seen: Array<{ at: number; under: boolean }> = [];
  for (const s of all) {
    last[s.v] = s;
    const [a, b] = last;
    if (!a || !b || Math.abs(a.at - b.at) > LIMITS.apartMin * 60_000) continue;
    const l = leaves({ ...a, bidSize: null, askSize: null, feeRate: kRate }, { ...b, bidSize: null, askSize: null, feeRate: pRate });
    if (!l) continue;
    const look = { at: s.at, under: l.after > 0 };
    // Two reads of one round are one look: the later one, with both sides new, stands.
    if (seen.length && s.at - seen[seen.length - 1].at <= LIMITS.apartMin * 60_000) seen[seen.length - 1] = look;
    else seen.push(look);
  }
  const under = seen.filter((x) => x.under).length;
  const pairs = seen.slice(0, -1).map((x, i) => [x, seen[i + 1]] as const).filter(([x]) => x.under);
  return { looks: seen.length, under, withNext: pairs.length, still: pairs.filter(([, n]) => n.under).length };
}

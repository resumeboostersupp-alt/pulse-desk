// algo30: the register counted the way a visitor asks. What did a pass show: that a chance was honest, or that money was made
// after costs? And was it on days already past, or on days still to come when the test was written? Every verdict comes from
// the test ledger, every subject from sig21's placements. Pure.
import { NOT_STRATEGY, PLACED, type Reason, type Row } from "../sig21/placements.ts";
import type { MarketId } from "../sig21/axes.ts";
import { verdictState, type RegisterEntry, type Verdict, type VerdictState } from "../test-ledger.ts";

export const AREAS = ["Stocks and funds", "Commodities", "Currencies", "Bonds", "Coins", "Kalshi", "Polymarket", "Sports", "Weather", "Player props"] as const;
export type Area = (typeof AREAS)[number];
const AREA: Record<MarketId, Area> = {
  L: "Stocks and funds", M: "Stocks and funds", S: "Stocks and funds", F: "Stocks and funds", C: "Commodities", X: "Currencies", B: "Bonds", K: "Coins",
  ke: "Kalshi", km: "Kalshi", kp: "Kalshi", ko: "Kalshi", pe: "Polymarket", pm: "Polymarket", pp: "Polymarket", po: "Polymarket", sp: "Sports", w: "Weather", pr: "Player props",
};
/** money: ahead after its costs. chance: a chance that came true about as often as it said, or was closer than another. */
export type Kind = "money" | "chance" | "size of moves" | "other";
export type Judged = { id: string; verdict: Verdict };

/** A test of days that had not come when it was written. The register names them so; "walkforward" is a way to read the past. */
export const isLive = (id: string): boolean => /-forward(-|$)|-live-/.test(id);

const placed = (e: RegisterEntry): readonly Row[] | Reason | null => {
  if (PLACED[e.id]) return PLACED[e.id];
  for (const [r, ids] of Object.entries(NOT_STRATEGY)) if (ids.includes(e.id)) return r as Reason;
  return Array.isArray(e.strategyMap) ? (e.strategyMap as Row[]) : typeof e.strategyMap === "string" ? (e.strategyMap as Reason) : null;
};
const isPass = (v: Verdict) => verdictState(v) === "pass" || verdictState(v) === "part";

/** What a pass showed, and for which subjects; a row of the map with a verdict of its own overrules the entry's. */
export function passOf(e: RegisterEntry, verdict: Verdict): { kind: Kind; areas: Area[] } {
  const p = placed(e);
  if (p === "size") return { kind: "size of moves", areas: [] };
  if (!Array.isArray(p)) return { kind: "other", areas: [] };
  const rows = (p as readonly Row[]).filter((r) => isPass(r[3] ?? verdict)), of = (m: string) => rows.filter((r) => r[2] === m);
  const mine = of("after").length ? of("after") : of("score").length ? of("score") : rows;
  const kind: Kind = of("after").length ? "money" : of("score").length ? "chance" : rows.length ? "other" : "size of moves";
  return { kind, areas: [...new Set(mine.flatMap((r) => r[1].split(" ").map((m) => AREA[m as MarketId])))] };
}

export type Count = {
  tests: number; states: Record<VerdictState, number>;
  /** passed, or passed in part */ past: Record<Kind, number>; live: Record<Kind, number>;
  /** tests of days still to come that have an answer, and those still running */ liveJudged: number; liveOpen: number;
  areas: Array<{ area: Area; past: { chance: number; money: number }; live: { chance: number; money: number } }>;
};
export function countOf(entries: readonly RegisterEntry[], judged: readonly Judged[]): Count {
  const by = new Map(judged.map((j) => [j.id, j.verdict])), zero = (): Record<Kind, number> => ({ money: 0, chance: 0, "size of moves": 0, other: 0 });
  const c: Count = { tests: 0, states: { pass: 0, part: 0, fail: 0, "too few": 0, void: 0, record: 0, open: 0, closed: 0 }, past: zero(), live: zero(), liveJudged: 0, liveOpen: 0, areas: AREAS.map((area) => ({ area, past: { chance: 0, money: 0 }, live: { chance: 0, money: 0 } })) };
  for (const e of entries) {
    const v = by.get(e.id);
    if (!v) continue;
    const s = verdictState(v), live = isLive(e.id);
    c.tests++; c.states[s]++;
    if (live && s === "open") c.liveOpen++;
    if (live && (s === "pass" || s === "part" || s === "fail" || s === "too few")) c.liveJudged++;
    if (!isPass(v)) continue;
    const p = passOf(e, v), when = live ? "live" : "past";
    c[when][p.kind]++;
    if (p.kind === "money" || p.kind === "chance") for (const a of p.areas) c.areas.find((x) => x.area === a)![when][p.kind]++;
  }
  return c;
}

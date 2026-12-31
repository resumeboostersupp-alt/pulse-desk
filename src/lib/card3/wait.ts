// card3 (register 2026-12-31-card3-long-waits-last): two bets bought together tie money up until the later one settles. What $100
// becomes, when it is paid and the gain a year, in plain words; and the order that puts long waits last. What a visitor sees only:
// no stored list, no record and no call reads this. Pure.
import type { Edge, Verdict } from "../bet-verdict.ts";

export const WAIT = { days: 90 } as const;
const DAY = 86400_000, YEAR = 365.25 * DAY;
/** Until when money is tied up: `until` null where the settling day is not known. Undefined stands for a row that is no pair. */
export type Wait = { until: string | null; /** card20: say first what must hold; set only while that switch is on */ easy?: true };

const daysTo = (until: string, now: number) => (Date.parse(until) - now) / DAY;
export const isLong = (w: Wait | null | undefined, now: number): boolean => w?.until != null && daysTo(w.until, now) > WAIT.days;
/** 0: no pair, or paid within 90 days. 1: the day is not known. 2: over 90 days. */
export const waitGroup = (w: Wait | null | undefined, now: number): 0 | 1 | 2 => (w == null ? 0 : w.until == null || !Number.isFinite(Date.parse(w.until)) ? 1 : isLong(w, now) ? 2 : 0);
/** The list with long waits last; both parts keep the order they had, and nothing is left out. */
export function longLast<T>(rows: readonly T[], waitOf: (r: T) => Wait | null | undefined, now: number): T[] {
  const parts: [T[], T[], T[]] = [[], [], []];
  for (const r of rows) parts[waitGroup(waitOf(r), now)].push(r);
  return parts.flat();
}

/** The later of two closing days; null when either is not known. */
export function laterClose(a: string | null | undefined, b: string | null | undefined): Wait {
  const x = Date.parse(a ?? ""), y = Date.parse(b ?? "");
  return { until: Number.isFinite(x) && Number.isFinite(y) ? new Date(Math.max(x, y)).toISOString() : null };
}
type Called = Pick<Verdict, "call" | "kind"> & { edges: readonly Edge[] };
/** The edge a BUY rests on when it is two bets bought together (the other exchange, or two steps of one question). */
export const pairEdge = (v: Called | null | undefined): Edge | null => { const e = v && v.call !== "NO BET" ? v.edges.find((x) => x.kind === v.kind) : null; return e?.other ? e : null; };
/** A BUY's wait; undefined when it is no pair. `closesOf` gives a stored listing's closing time. */
export function waitOfCall(v: Called | null | undefined, closesAt: string | null, closesOf: (venue: string, id: string) => string | null | undefined): Wait | undefined {
  const o = pairEdge(v)?.other;
  return o ? laterClose(closesAt, closesOf(o.venue, o.id)) : undefined;
}

const money = (x: number) => (x < 1 ? (Math.round(x * 100) < 1 ? "less than a cent" : `about ${Math.round(x * 100)} ${Math.round(x * 100) === 1 ? "cent" : "cents"}`) : `about $${x.toFixed(2)}`);
/** card20: what must hold before $100 becomes more: two bets across the exchanges, two on one of them, or a whole set. */
export type Needs = "both sites" | "both bets" | "whole set";
const NEEDS: Record<Needs, string> = {
  "both sites": "Only if you buy both sides at these prices, and both sites pay by the same rule",
  "both bets": "Only if you buy both of the two bets at these prices",
  "whole set": "Only if you get every bet in the set at these prices",
};
/** card20: the same figures as waitWords(), with the condition first. */
export function waitWordsEasy(gain: number, w: Wait, now: number, fits: number | null, needs: Needs): string {
  return `${NEEDS[needs]}: ${waitWords(gain, w, now, fits).replace(/, paid in ([^:]+): (.*?) a year\. Your money/, ", paid in $1. That is $2 a year. Your money")}`;
}
/** "$100 becomes about $100.90, paid in 2028: about 50 cents a year." `gain` is a share of the cost, after fees; `fits` the dollars there is room for. */
export function waitWords(gain: number, w: Wait, now: number, fits: number | null = null): string {
  const head = `$100 becomes about $${(100 + 100 * gain).toFixed(2)}`, room = fits != null && fits < 100 ? ` Only about $${Math.max(1, Math.floor(fits))} fits at these prices.` : "";
  if (waitGroup(w, now) === 1) return `${head} after fees. We do not know when it is paid.${room}`;
  const end = new Date(w.until!), days = daysTo(w.until!, now);
  if (days <= WAIT.days) { const n = Math.max(1, Math.round(days)); return `${head} after fees, paid in about ${n} ${n === 1 ? "day" : "days"}.${room}`; }
  const when = days > 365 ? String(end.getUTCFullYear()) : end.toLocaleDateString("en-US", { timeZone: "UTC", month: "long", year: "numeric" });
  return `${head} after fees, paid in ${when}: ${money((100 * gain) / ((days * DAY) / YEAR))} a year. Your money is stuck until then, unless you sell.${room}`;
}
/** The same for a BUY on a board; null when it is no pair. */
export function callWaitWords(v: (Called & { wait?: Wait }) | null | undefined, now: number): string | null {
  const e = pairEdge(v), cost = e?.other ? e.cost + e.other.cost : 0;
  if (!e || !v?.wait || !(cost > 0)) return null;
  const fits = e.contracts != null ? e.contracts * cost : null;
  return v.wait.easy ? `${waitWordsEasy(e.edge / cost, v.wait, now, fits, e.kind === "cross" ? "both sites" : "both bets")} With only one of the two you can lose all you pay.` : waitWords(e.edge / cost, v.wait, now, fits);
}

/** The verdicts of the stored rows, each BUY that is a pair with its wait. The map given is not changed. */
export function withWaits<V extends Called>(rows: ReadonlyArray<{ venue: string; id: string; closesAt: string | null }>, verdicts: ReadonlyMap<string, V>, easy = false): Map<string, V & { wait?: Wait }> {
  const out = new Map<string, V & { wait?: Wait }>(verdicts), pairs = [...verdicts].filter(([, v]) => pairEdge(v));
  if (!pairs.length) return out;
  const closes = new Map(rows.map((r) => [`${r.venue}|${r.id}`, r.closesAt]));
  for (const [k, v] of pairs) { const w = waitOfCall(v, closes.get(k) ?? null, (venue, id) => closes.get(`${venue}|${id}`)); if (w) out.set(k, { ...v, wait: easy ? { ...w, easy: true } : w }); }
  return out;
}
/** A list ordered by the gap to the other exchange: the gaps that gain, long waits last among them, then the rest as they stood. */
export function gapsLongLast<T>(rows: readonly T[], gapOf: (r: T) => number | null, waitOf: (r: T) => Wait, now: number): T[] {
  const gains = rows.filter((r) => (gapOf(r) ?? 0) > 0);
  return gains.length ? [...longLast(gains, waitOf, now), ...rows.filter((r) => !((gapOf(r) ?? 0) > 0))] : [...rows];
}

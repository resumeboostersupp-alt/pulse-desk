// kpm198: what the grading calls asked, by exchange and day, and in which state the exchange says a bet is that it has not settled.
// Counts only: how a settled bet ended is not looked at. Pure.

export const DAYS = 14, ROOMY = 20;
export type Venue = "kalshi" | "polymarket";
/** One call on one exchange. `again`: bets asked about before; `roomy`: whether its last request had ROOMY empty places or more. */
export type Call = { asked: number; again: number; requests: number; roomy: boolean };
type Sum = { calls: number; asked: number; again: number; requests: number; roomy: number };
export type Tally = { v: 1; at: string; days: Record<string, Partial<Record<Venue, Sum>>>; /** Kalshi's word for the bets of the last call that closed and are not settled */ states: Record<string, number> };

export function addCalls(had: Tally | null, now: number, calls: Partial<Record<Venue, Call>>, states: Record<string, number>): Tally {
  const at = new Date(now).toISOString(), day = at.slice(0, 10), today = { ...had?.days[day] };
  for (const [v, c] of Object.entries(calls) as Array<[Venue, Call]>) {
    const s = today[v] ?? { calls: 0, asked: 0, again: 0, requests: 0, roomy: 0 };
    today[v] = { calls: s.calls + 1, asked: s.asked + c.asked, again: s.again + c.again, requests: s.requests + c.requests, roomy: s.roomy + (c.roomy ? 1 : 0) };
  }
  const days = Object.entries({ ...had?.days, [day]: today }).sort(([a], [b]) => (a < b ? 1 : -1)).slice(0, DAYS);
  return { v: 1, at, days: Object.fromEntries(days), states };
}
/** How many of these markets are in which state, by the exchange's own word. */
export function statesOf(markets: ReadonlyArray<{ status?: unknown }>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const m of markets) {
    const w = typeof m.status === "string" && /^[a-z_]{1,20}$/i.test(m.status) ? m.status.toLowerCase() : "no word";
    out[w] = (out[w] ?? 0) + 1;
  }
  return out;
}

/** One closed bet without an ending, as the status query gives it. `said` null: never asked about. */
export type Waiting = { venue: string; id: string; kind: string; said: string | null; asks: number; days: number; ago: number | null; gone: boolean; due: boolean };
export const AGES = [1, 3, 7, 14, 30] as const;
const ageOf = (d: number) => { const i = AGES.findIndex((a) => d < a); return i < 0 ? `over ${AGES.at(-1)} days` : `under ${AGES[i]} day${AGES[i] === 1 ? "" : "s"}`; };
const WORDS: Record<string, string> = { pending: "closed, not settled", open: "still trading", missing: "not returned", failed: "request failed", part: "paid out in part" };
const up = (o: Record<string, number>, k: string) => { o[k] = (o[k] ?? 0) + 1; };
/** The queue by exchange: what was last said, age, times asked, kind, and the day of the close. Names only for what is set aside. */
export function queueCounts(rows: readonly Waiting[], names = 500) {
  const out: Record<string, { waiting: number; dueNow: number; bySaid: Record<string, { bets: number; byAge: Record<string, number>; timesAskedMiddle: number; timesAskedMost: number }>; byKind: Record<string, Record<string, number>>; byDaysSinceClose: Record<string, number>; setAside: { paidInPart: string[]; notReturned: string[] } }> = {};
  const asks = new Map<string, number[]>();
  for (const r of rows) {
    const v = (out[r.venue] ??= { waiting: 0, dueNow: 0, bySaid: {}, byKind: {}, byDaysSinceClose: {}, setAside: { paidInPart: [], notReturned: [] } });
    const said = r.gone ? "no longer returned" : r.said == null ? "never asked" : (WORDS[r.said] ?? "answered"), s = (v.bySaid[said] ??= { bets: 0, byAge: {}, timesAskedMiddle: 0, timesAskedMost: 0 });
    v.waiting++; s.bets++;
    if (r.due) v.dueNow++;
    up(s.byAge, ageOf(r.days)); up((v.byKind[r.kind || "no kind"] ??= {}), said); up(v.byDaysSinceClose, String(Math.floor(r.days)));
    const key = `${r.venue}|${said}`; asks.set(key, [...(asks.get(key) ?? []), r.asks]);
    const list = r.said === "part" ? v.setAside.paidInPart : r.gone ? v.setAside.notReturned : null;
    if (list && list.length < names) list.push(r.id);
  }
  for (const [key, xs] of asks) {
    const [venue, said] = key.split("|"), sorted = xs.sort((a, b) => a - b), s = out[venue].bySaid[said];
    s.timesAskedMiddle = sorted[sorted.length >> 1]; s.timesAskedMost = sorted.at(-1)!;
  }
  return out;
}

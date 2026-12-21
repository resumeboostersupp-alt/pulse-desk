// pipeline8: what a call did, worked out again. Every graded record keeps its outcome in its own shape, so pipeline7
// built no recompute; each kind shown on a page has a reader here that says which stock it was, which two sessions its
// move runs between and which figure was stored. One rule then gives them all a second answer: the stored closes of the
// two sessions (closes_daily x adj_factor), SPY's over the same two where the figure is against SPY, and the stated cost.
//
//   kind                                   page                        what its outcome stores
//   cheap-a, cheap-b                       Under $10                   the stock's move over 20 sessions (Yahoo's closes)
//   opt-call, opt-put                      Options                     the stock's move over 5 sessions (Yahoo's closes)
//   sentiment-v2-day                       Track record                each stock's 5- and 20-session move from the next close
//   sentiment-day                          Track record                each stock's 20-session move from the next close
//   swing-setups-day, swing2-top20-day     Swing                       each trade's entry and exit day, net of a 0.5% round trip
//   signals1-day                           Today's signals             each stock's 20 sessions against SPY, after costs
//   screener2-wide-day, screener3-wide-60  Screener                    each stock's 20 or 60 sessions against SPY, after costs
//   screener4-best-5, -20, -60             Best buys                   each pick's 5, 20 or 60 sessions against SPY, after costs
//
// Not here, and why: picks-buy and picks-avoid run from month-end to month-end on their own month file, exploder weeks
// and under10-setup keep only packed or group figures, and best bets settle on a yes or no (audited by the graders).
// A stock that stopped trading (status s or n) or had no price keeps no move to compare. Pure.
import { nextSession } from "../nyse-calendar.ts";
import type { Subject } from "../reconcile/reconcile.ts";

export type GradedRow = { kind: string; subject: string; slot: string; outcome: any };
export type Move = {
  kind: string; page: string; symbol: string; from: string; to: string; stored: number;
  /** Taken off the stock's own move before the stored figure: SPY's move over the same sessions, and a round trip. */
  spy?: boolean; cost?: "swing" | "by price";
};

const ok = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const dayOf = (s: unknown): string | null => (typeof s === "string" && /^\d{4}-\d\d-\d\d/.test(s) ? s.slice(0, 10) : null);
export function sessionsOn(day: string, k: number): string {
  let d = day;
  for (let i = 0; i < k; i++) d = nextSession(d);
  return d;
}

const PAGE: Readonly<Record<string, string>> = {
  "cheap-a": "Under $10", "cheap-b": "Under $10", "opt-call": "Options", "opt-put": "Options", "sentiment-v2-day": "Track record", "sentiment-day": "Track record",
  "swing-setups-day": "Swing", "swing2-top20-day": "Swing", "signals1-day": "Today's signals", "screener2-wide-day": "Screener", "screener3-wide-60": "Screener",
  "screener4-best-5": "Best buys", "screener4-best-20": "Best buys", "screener4-best-60": "Best buys",
};
export const MOVE_KINDS: readonly string[] = Object.keys(PAGE);

/** The moves one graded row stores, each with its two sessions. */
export function movesOf(r: GradedRow): Move[] {
  const o = r.outcome;
  const page = PAGE[r.kind];
  if (!o || typeof o !== "object" || !page) return [];
  const out: Move[] = [];
  const add = (symbol: unknown, from: unknown, to: unknown, stored: unknown, more: Partial<Move> = {}) => {
    const a = dayOf(from);
    const b = dayOf(to);
    if (typeof symbol === "string" && a && b && b > a && ok(stored)) out.push({ kind: r.kind, page, symbol, from: a, to: b, stored, ...more });
  };
  const slot = dayOf(r.slot);
  switch (r.kind) {
    case "cheap-a":
    case "cheap-b":
      if (slot && !o.status) add(r.subject, slot, sessionsOn(slot, 20), o.ret);
      break;
    case "opt-call":
    case "opt-put":
      if (slot) add(r.subject, slot, sessionsOn(slot, 5), o.ret);
      break;
    case "sentiment-v2-day":
      for (const [s, x] of Object.entries(o.r5 ?? {})) add(s, o.entry, o.exit5, x);
      for (const [s, x] of Object.entries(o.r20 ?? {})) add(s, o.entry, o.exit20, x);
      break;
    case "sentiment-day":
      for (const [s, x] of Object.entries(o.rets ?? {})) add(s, o.entry, o.exit, x);
      break;
    case "swing-setups-day":
      for (const t of Array.isArray(o.trades) ? o.trades : []) add(t[0], t[2], t[3], t[5], { cost: "swing" });
      break;
    case "swing2-top20-day":
      for (const t of Array.isArray(o.trades) ? o.trades : []) add(t[0], t[2], t[3], t[5], { cost: "swing" });
      break;
    default:
      for (const x of Array.isArray(o.names) ? o.names : []) add(x[0], o.day, o.horizonDay, x[x.length - 1], { spy: true, cost: "by price" });
  }
  return out;
}

/** A stored close: the raw one (the price the cost rule reads) and the one on today's share basis (the one moves are made of). */
export type Close = { raw: number; adj: number };
export type Closes = ReadonlyMap<string, ReadonlyMap<string, Close>>;

/** One stored move against the same move from the stored closes; null when either close is missing. */
export function moveSubject(m: Move, closes: Closes): Subject | null {
  const of = (s: string) => {
    const a = closes.get(s)?.get(m.from);
    const b = closes.get(s)?.get(m.to);
    return a && b && a.adj > 0 && b.adj > 0 ? { a, move: b.adj / a.adj - 1 } : null;
  };
  const own = of(m.symbol);
  const spy = m.spy ? of("SPY") : null;
  if (!own || (m.spy && !spy)) return null;
  // The round trip each record states: half a percent, or one percent for a stock under $5 on the day of the call.
  const cost = m.cost === "swing" ? 0.005 : m.cost === "by price" ? (own.a.raw < 5 ? 0.01 : 0.005) : 0;
  // A price that sat on $5 may have been read either side of it: within the cost's own difference it is the same figure.
  const edge = m.cost === "by price" && Math.abs(own.a.raw - 5) < 0.05 ? 0.005 : 0;
  return { subject: `${m.symbol} (${m.kind})`, day: m.to, copies: [{ where: m.page, value: m.stored }, { where: `closes of ${m.from} and ${m.to}`, value: own.move - (spy?.move ?? 0) - cost }], tol: { abs: 0.01 + edge } };
}

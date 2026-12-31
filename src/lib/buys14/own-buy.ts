// buys14 (owner's yes 2026-12-28; register 2026-12-28-buys14-own-chance-buy-shown): when our own price-free Weather or Props
// chance may be called a BUY on the bet pages. A group opens only when its registered after-fee test (bp13) has a recorded
// look that PASSES and the first reading kept in the store agrees with it; it ends for good on a later look that loses or
// on a running loss. Until then ownBuys (own-buy.server.ts) answers null and every page draws what it drew before.
// There is no setting, key or date that opens a group. Never a stake, an amount or an order. Pure.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { flagFor } from "../bet-models/mismatch.ts";
import { centsWord, EDGE_NAMES, marketFlags, type Edge, type VerdictMarket } from "../bet-verdict.ts";
import { fillFor, type ShownVerdict } from "../bets6.ts";
import { designOf, judgeSequential, type Look } from "../bp7/sequential.ts";
import { feesCell, ownFees, type Flagged } from "../bp13/own-fees.ts";

/** own-buy-v1. FROZEN: a change is a new register entry. */
export const OWN_BUY = {
  registerId: "2026-12-28-buys14-own-chance-buy-shown",
  version: "own-buy-v1",
  tests: { Weather: ownFees.weatherId, Props: ownFees.propsId },
  /** The contract's first flagged row: at most this old. */
  maxForecastHours: 24,
  maxQuoteMin: 30,
  /** The side's price now against the price the flagged row would have paid, either way. */
  maxMove: 0.05,
  /** Minutes before the kickoff, or before the contract's day starts. */
  minMinutesBefore: 10,
  /** Hour (UTC) at which a contract's day starts at the easternmost station, in standard time. */
  dayStartsUtcHour: 5,
  loss: { minRows: 100, minDays: 10, t: -1.64 },
  review: { everyDays: 91, minRows: 300 },
} as const;
export type OwnGroup = keyof typeof OWN_BUY.tests;
export const OWN_GROUPS = ["Props", "Weather"] as const satisfies readonly OwnGroup[];

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const EPS = 1e-9;

// ------------------------------------------------------------------ what opens a group

type Entry = Parameters<typeof designOf>[0];
export type Passed = { ok: true; look: Look } | { ok: false; why: string };
/** The recorded look at which the entry passed, by its own frozen design; anything else, a broken record included, is no pass. */
export function passOf(entry: Entry, looks: readonly Look[] | undefined, today: string): Passed {
  if (!looks?.length) return { ok: false, why: "no look recorded" };
  try {
    const out = judgeSequential(designOf(entry), [...looks], today);
    return out.verdict === "PASSES" ? { ok: true, look: looks[out.at] } : { ok: false, why: out.said };
  } catch (e) {
    return { ok: false, why: `the recorded looks do not read: ${e instanceof Error ? e.message.slice(0, 160) : "unknown"}` };
  }
}

export type TestRead = { on: string; mean: number; error: number; bets: number; days: number };
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
/** What the test found, from the first reading kept in the store; null unless it is the recorded look and says it passed. */
export function keptRead(id: string, look: Look, kept: unknown): TestRead | null {
  const k = kept as { registerId?: unknown; checkpoint?: unknown; date?: unknown; cell?: Record<string, unknown> } | null;
  const c = k?.cell;
  if (!k || !c || k.registerId !== id || k.checkpoint !== look.checkpoint || k.date !== look.date || c.rows !== look.rows || c.z !== look.z || c.barsOk !== true) return null;
  const [mean, t, days] = [num(c.meanD), num(c.t), num(c.dueDays)];
  const halves = Array.isArray(c.halves) ? c.halves.map(num) : [];
  if (mean == null || t == null || days == null || mean <= 0 || t <= 0 || halves.length !== 2 || halves.some((h) => h == null || h <= 0)) return null;
  return { on: look.date, mean, error: mean / t, bets: look.rows, days };
}

// ------------------------------------------------------------------ what ends it

export type Closed = { on: string; by: "running loss" | "later look"; said: string };
export type Since = { graded: number; mean: number | null; closed: Closed | null };
const dayPlus = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const cents = (x: number) => `${x >= 0 ? "+" : ""}${centsWord(x)}`;

/** The flags due after the pass, walked in order of due day; the first day a bound is met ends the group. */
export function since(all: readonly Flagged[], passedOn: string, today: string): Since {
  const rows = all.filter((r) => r.day > passedOn).sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
  const whole = feesCell(rows);
  let closed: Closed | null = null;
  const keep = (c: Closed) => { if (!closed || c.on < closed.on) closed = c; };
  const L = OWN_BUY.loss, R = OWN_BUY.review;
  for (const day of [...new Set(rows.map((r) => r.day))]) {
    const c = feesCell(rows.filter((r) => r.day <= day));
    if (c.flags >= L.minRows && c.days >= L.minDays && c.mean != null && c.mean < 0 && c.t != null && c.t <= L.t) {
      keep({ on: day, by: "running loss", said: `${cents(c.mean)} a share after fees over ${c.flags} bets since it passed (t ${c.t.toFixed(1)})` });
      break;
    }
  }
  let from = passedOn;
  for (let on = dayPlus(passedOn, R.everyDays); on <= today; on = dayPlus(on, R.everyDays)) {
    const c = feesCell(rows.filter((r) => r.day < on && (from === passedOn || r.day >= from)));
    if (c.flags < R.minRows || c.mean == null) continue;
    if (c.mean <= 0) {
      keep({ on, by: "later look", said: `${cents(c.mean)} a share after fees over ${c.flags} bets at its later look` });
      break;
    }
    from = on;
  }
  return { graded: whole.flags, mean: whole.mean, closed };
}

// ------------------------------------------------------------------ one contract

/** A contract's stored forecast: its first row that carries a flag, and its newest row. */
export type OwnRow = {
  group: OwnGroup;
  /** When the first flagged row was written (ms), the side it flagged and that side's price then. */
  firstAt: number;
  side: "yes" | "no";
  paid: number;
  /** The newest row: when, the side it flags (null: none) and our chance of Yes. */
  lastAt: number;
  lastSide: "yes" | "no" | null;
  ours: number;
  kickoffAt: string | null;
};

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
/** The day in a Kalshi ticker (KXHIGHNY-26DEC29-B45.5: 2026-12-29), or null. */
export function tickerDay(ticker: string): string | null {
  const m = /-(\d{2})([A-Z]{3})(\d{2})(?:-|$)/.exec(ticker);
  const month = m ? MONTHS.indexOf(m[2]) + 1 : 0;
  if (!m || !month) return null;
  const day = `20${m[1]}-${String(month).padStart(2, "0")}-${m[3]}`;
  return Number.isFinite(Date.parse(day)) ? day : null;
}
/** The moment after which what we forecast is under way, ten minutes early; null when it is not known. */
function lastCall(m: VerdictMarket, row: OwnRow): number | null {
  const day = row.group === "Weather" ? tickerDay(m.id) : null;
  const at = row.group === "Weather" ? (day ? Date.parse(`${day}T00:00:00Z`) + OWN_BUY.dayStartsUtcHour * HOUR : NaN) : Date.parse(String(row.kickoffAt ?? ""));
  return Number.isFinite(at) ? at - OWN_BUY.minMinutesBefore * MIN : null;
}

/** The edge of our own chance on the quote now, or null when any condition of the entry's `row` is not met. */
export function ownEdge(m: VerdictMarket, row: OwnRow | null | undefined, now: number): Edge | null {
  if (!row || m.venue !== "kalshi" || marketFlags(m, now).veto) return null;
  const age = now - row.firstAt, quoteAge = now - Date.parse(String(m.seenAt ?? "")), until = lastCall(m, row);
  if (!(age >= 0 && age <= OWN_BUY.maxForecastHours * HOUR) || row.lastSide !== row.side) return null;
  if (!(quoteAge >= -MIN && quoteAge <= OWN_BUY.maxQuoteMin * MIN)) return null;
  if (until == null || now >= until) return null;
  const p = row.ours;
  if (!(p >= 0 && p <= 1)) return null;
  const ref = { p, low: Math.max(0, p - ownFees.range), high: Math.min(1, p + ownFees.range) };
  // The test's own fee, and the contract's own rate: the dearer of the two is the one shown.
  const [standard, listed] = [null, m.feeRate].map((feeRate) => flagFor("kalshi", ref, { bid: m.bid, ask: m.ask, feeRate }));
  if (!standard || !listed || standard.side !== row.side || listed.side !== row.side) return null;
  const f = listed.cost > standard.cost ? listed : standard;
  if (Math.abs(f.price - row.paid) > OWN_BUY.maxMove + EPS) return null;
  if (fillFor(m, row.side)?.fills !== true) return null;
  const hours = Math.max(0, Math.round((now - row.lastAt) / HOUR));
  return {
    kind: "own", side: f.side, edge: f.edge, price: f.price, fee: f.fee, cost: f.cost,
    reason: `our own forecast ${(f.chance * 100).toFixed(1)}% for ${f.side === "yes" ? "Yes" : "No"} (${row.group === "Weather" ? "temperature" : "player prop"}, written ${hours < 1 ? "under an hour" : `${hours} h`} ago, made without the price) vs ${centsWord(f.cost)} with the fee: ${centsWord(f.edge)} after fees, ${centsWord(f.edgeNear)} at the range's near end`,
  };
}

/** What stands beside the call: what the test found with its error, then what has happened since. */
export function ownRecord(test: TestRead, after: Pick<Since, "graded" | "mean">): string {
  const now = after.graded && after.mean != null ? `since then ${after.graded.toLocaleString("en-US")} graded, ${cents(after.mean)} a share` : "none graded since";
  return `tested: passed on ${test.on}: ${cents(test.mean)} a share after fees, give or take ${centsWord(test.error)} (${test.bets.toLocaleString("en-US")} bets, ${test.days} days); ${now}`;
}

/** The groups that are open, and the stored forecasts of their open contracts by ticker. */
export type OwnBuys = { groups: Partial<Record<OwnGroup, { registerId: string; record: string }>>; rows: ReadonlyMap<string, OwnRow> };

/** The board's verdict with our own chance beside its other edges. A quote veto, a thin book or a disagreement stands. */
export function withOwn(v: ShownVerdict, m: VerdictMarket, own: OwnBuys, now: number): ShownVerdict {
  const row = own.rows.get(m.id), open = row && own.groups[row.group];
  if (!open || v.wasCall || (v.call === "NO BET" && v.edges.length)) return v;
  const e = ownEdge(m, row, now);
  return e ? withEdge(v, m, e, open.record, open.registerId) : v;
}
/** The call once our own edge `e` stands beside the others: a BUY, or NO BET where another kind says the other side. Shared with kpm158's group "Coins". */
export function withEdge(v: ShownVerdict, m: VerdictMarket, e: Edge, record: string, registerId: string): ShownVerdict {
  const edges = [e, ...v.edges];
  if (v.edges.some((x) => x.side !== e.side)) return { ...v, call: "NO BET", kind: null, edge: null, record: "", fill: null, reason: `edges disagree: ${edges.map((x) => `${EDGE_NAMES[x.kind].toLowerCase()} says ${x.side === "yes" ? "Yes" : "No"}`).join(", ")}`, edges };
  return { ...v, call: e.side === "yes" ? "BUY YES" : "BUY NO", kind: "own", edge: e.edge, reason: e.reason, record, edges, fill: fillFor(m, e.side), proven: true, ruleId: registerId };
}

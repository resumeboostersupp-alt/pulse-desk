// Corporate actions on the stored closes (feeds round 4, 2026-12-08). Pure.
//
// THE FAULT. The nightly scan stores each session's close as Yahoo showed it that night (table screen_days). Yahoo's
// history is split-adjusted, but only as of the day it is read: after a later split every earlier STORED close is on
// the old share basis. A reader that walks stored closes across the split then sees a move the size of the split
// (math audit 3: SITM listed as an "extreme fall" on its 3-for-1 split, 2026-12-08; RYDE's 1-for-150 reads as
// +13,660% in one day). Forward grading that compares a stored entry close with a stored exit close is wrong by the
// same factor.
//
// THE FIX, without rewriting history. Stored rows are never changed. Each split found is one row of
// price_adjustments (symbol, effective day, factor): every stored close BEFORE the effective day times the factor is
// on today's share basis. The view screen_days_adj (migration 0074) applies them; adjustCloses below does the same in
// code. A reader moves to the adjusted basis by reading the view; which graded records do so is decided per record
// (research/feeds4-audit.md, owner decisions), because it changes graded outcomes.
//
// HOW A SPLIT IS FOUND, from sources already read, a few requests a run:
//  1. SUSPECT: two consecutive stored closes of a stock whose ratio is at least SUSPECT_UP or at most SUSPECT_DOWN (a
//     2-for-1 is 0.5, a 3-for-2 is 0.667; one-day moves that large without a split are rare among listed stocks).
//  2. CONFIRM: Yahoo's chart answer for that stock with its split events (the request the stock page already makes,
//     query1.finance.yahoo.com, at most PER_RUN stocks a run). A split event dated within EVENT_WINDOW_DAYS of the
//     jump, whose size matches the stored jump within JUMP_TOLERANCE (in log terms, leaving room for the day's own
//     move), is an adjustment. No matching event: the jump is a real move and the stock-day is remembered as checked.
//  The stored jump must match because a row written AFTER a split (a backfill) is already on the new basis: applying
//  the factor to it would adjust twice. Only a jump that is really there in the stored closes is ever adjusted.
// Dividends are not applied: a stored close is a price, and a cash dividend is a real fall in it. (A total-return
// series needs them; none is stored here, and saying so is better than a half-covered one.)

export const SUSPECT_UP = 1.45;
export const SUSPECT_DOWN = 0.69;
export const EVENT_WINDOW_DAYS = 4;
/** |ln(stored jump) - ln(1/ratio)| at most this: the split's size, give or take a one-day move of about 35%. */
export const JUMP_TOLERANCE = 0.3;
export const PER_RUN = 8;

export type StoredClose = { symbol: string; day: string; close: number };
export type Suspect = { symbol: string; day: string; prevDay: string; close: number; prev: number; jump: number };
export type Adjustment = { symbol: string; effective: string; factor: number; kind: "split"; ratio: string; source: string };

/** Consecutive stored closes whose ratio is a split's size. Rows may come in any order. */
export function splitSuspects(rows: readonly StoredClose[]): Suspect[] {
  const bySymbol = new Map<string, StoredClose[]>();
  for (const r of rows) if (r.close > 0 && Number.isFinite(r.close)) bySymbol.set(r.symbol, [...(bySymbol.get(r.symbol) ?? []), r]);
  const out: Suspect[] = [];
  for (const [symbol, list] of bySymbol) {
    list.sort((a, b) => (a.day < b.day ? -1 : 1));
    for (let i = 1; i < list.length; i++) {
      const jump = list[i].close / list[i - 1].close;
      if (jump >= SUSPECT_UP || jump <= SUSPECT_DOWN) out.push({ symbol, day: list[i].day, prevDay: list[i - 1].day, close: list[i].close, prev: list[i - 1].close, jump });
    }
  }
  return out.sort((a, b) => (a.day > b.day ? -1 : a.day < b.day ? 1 : a.symbol < b.symbol ? -1 : 1));
}

/** A split ratio (new shares per old share) in words: 3 -> "3:1", 0.1 -> "1:10", 1.5 -> "3:2". */
export function ratioText(ratio: number): string {
  if (!(ratio > 0) || !Number.isFinite(ratio)) return "";
  for (let den = 1; den <= 200; den++) {
    const num = ratio * den;
    if (Math.abs(num - Math.round(num)) < 1e-6 * Math.max(1, num) && Math.round(num) >= 1) return `${Math.round(num)}:${den}`;
  }
  return `${ratio.toFixed(4)}:1`;
}

const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const daysApart = (a: string, b: string) => Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000;

/**
 * The adjustment a suspect jump is, given the split events the source reports ({ t ms, ratio = new shares per old }):
 * the event nearest the jump's day, within the window, whose size matches the stored jump. Null: a real move.
 */
export function confirmSplit(s: Suspect, events: ReadonlyArray<{ t: number; ratio: number }>): Adjustment | null {
  let best: { ev: { t: number; ratio: number }; apart: number } | null = null;
  for (const ev of events) {
    if (!(ev.ratio > 0) || !Number.isFinite(ev.t) || Math.abs(ev.ratio - 1) < 1e-9) continue;
    const apart = daysApart(dayOf(ev.t), s.day);
    if (apart > EVENT_WINDOW_DAYS) continue;
    // A 3-for-1 (ratio 3) makes the stored close fall to a third: jump ~ 1/ratio.
    if (Math.abs(Math.log(s.jump) - Math.log(1 / ev.ratio)) > JUMP_TOLERANCE) continue;
    if (!best || apart < best.apart) best = { ev, apart };
  }
  if (!best) return null;
  return { symbol: s.symbol, effective: s.day, factor: 1 / best.ev.ratio, kind: "split", ratio: ratioText(best.ev.ratio), source: "Yahoo chart split event, matched to the jump in the stored closes" };
}

/** Stored closes on today's share basis: each close times every factor that took effect after its day. A new array. */
export function adjustCloses<T extends { symbol: string; day: string; close: number }>(rows: readonly T[], adjustments: ReadonlyArray<Pick<Adjustment, "symbol" | "effective" | "factor">>): Array<T & { closeAdj: number }> {
  const bySymbol = new Map<string, Array<{ effective: string; factor: number }>>();
  for (const a of adjustments) if (a.factor > 0 && Number.isFinite(a.factor)) bySymbol.set(a.symbol, [...(bySymbol.get(a.symbol) ?? []), { effective: a.effective, factor: a.factor }]);
  return rows.map((r) => {
    let f = 1;
    for (const a of bySymbol.get(r.symbol) ?? []) if (a.effective > r.day) f *= a.factor;
    return { ...r, closeAdj: r.close * f };
  });
}

/** One line for the run log. */
export const adjustNote = (found: number, real: number, left: number, failed = 0): string =>
  `price adjustments: ${found} split${found === 1 ? "" : "s"} recorded, ${real} large move${real === 1 ? "" : "s"} with no split${failed ? `, ${failed} not answered` : ""}${left ? `, ${left} still to check` : ""}`;

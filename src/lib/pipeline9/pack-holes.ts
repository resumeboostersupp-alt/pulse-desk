// pipeline9 (amendment 2026-12-21-pipeline9-holes-and-repeats, rule A): a session missing from a stock's stored closes
// (universe_bars) filled from the site's daily closes (closes_daily). The nightly step only ever added the newest
// session, so a hole stayed (ENJ's 2026-12-03, 12-04 and 12-10). VSH's 20-session move, first blamed on such a hole,
// was not one: its pack holds one close, and the figure came from another kept copy (screen-all.server.ts). Pure.
import { previousSession } from "../nyse-calendar.ts";
import { PREV_AGREE, SPECIAL_CLOSURES } from "../prev-close.ts";
import type { Pack } from "../screener-every.ts";

/** Sessions back from a pack's newest close that are looked at: past the 20-session move and its slack. */
export const HOLE_SESSIONS = 30;

/** previousSession, remembered: the same days are asked for thousands of stocks in one read. */
const before = new Map<string, string>();
function sessionBefore(day: string): string {
  let d = before.get(day);
  if (!d) before.set(day, (d = previousSession(day)));
  return d;
}

/** Sessions with no close between two the pack holds, newest first, looking `sessions` back from its newest close. */
export function packHoles(pack: Pick<Pack, "d"> & Partial<Pack>, sessions = HOLE_SESSIONS): string[] {
  const n = pack.d.length;
  if (n < 2) return [];
  const have = new Set(pack.d);
  const out: string[] = [];
  let d = pack.d[n - 1];
  for (let k = 0; k < sessions; k++) {
    d = sessionBefore(d);
    if (d <= pack.d[0]) break;
    if (!have.has(d) && !SPECIAL_CLOSURES.has(d)) out.push(d);
  }
  return out;
}

const agrees = (a: number | undefined, b: number | undefined): boolean => a != null && b != null && a > 0 && b > 0 && Math.abs(a / b - 1) <= PREV_AGREE;

/** The pack with each hole filled that `closes` holds, when the stored closes either side of it agree with `closes`. */
export function fillHoles(pack: Pack, holes: readonly string[], closes: ReadonlyMap<string, number>): { pack: Pack; filled: string[] } {
  const add = new Map<string, number>();
  for (const h of holes) {
    const c = closes.get(h);
    if (!(c != null && c > 0)) continue;
    const after = pack.d.findIndex((d) => d > h);
    if (after < 1) continue;
    if (agrees(pack.c[after - 1], closes.get(pack.d[after - 1])) && agrees(pack.c[after], closes.get(pack.d[after]))) add.set(h, c);
  }
  if (!add.size) return { pack, filled: [] };
  const rows = [...pack.d.map((d, i) => ({ d, c: pack.c[i], v: pack.v[i] ?? null })), ...[...add].map(([d, c]) => ({ d, c, v: null }))].sort((a, b) => (a.d < b.d ? -1 : 1));
  return { pack: { ...pack, d: rows.map((r) => r.d), c: rows.map((r) => r.c), v: rows.map((r) => r.v) }, filled: [...add.keys()].sort() };
}

/** Sessions both hold, among the newest HOLE_SESSIONS, whose closes differ by more than PREV_AGREE. Counted, never changed. */
export function packApart(pack: Pack, closes: ReadonlyMap<string, number>): Array<{ day: string; pack: number; daily: number }> {
  return pack.d.slice(-HOLE_SESSIONS).flatMap((d, i, days) => {
    const c = pack.c[pack.d.length - days.length + i];
    const o = closes.get(d);
    return o != null && o > 0 && c > 0 && !agrees(c, o) ? [{ day: d, pack: c, daily: o }] : [];
  });
}

// sig2 (2026-12-23, register 2026-12-23-sig2-unlabelled-last-close-read): a descriptive read of the names a graded
// session leaves unlabelled (no stored close on the horizon day). The shown hit rates count labelled names only, so a
// name that delists after a bad run drops out (survivorship). For each such name, except those a split left out: its
// last stored close on or before the horizon day, and the excess over SPY from the session's close to that day after
// the record's own cost. Never part of a mean, hit rate, t, placebo or judgement. Pure.

/** [symbol, last stored day, excess over SPY to that day after cost]. */
export type UnlabelledLast = [symbol: string, lastDay: string, excess: number];

const r6 = (x: number) => Math.round(x * 1e6) / 1e6;

/**
 * `names`: [symbol, close on the session on the same basis as `last`, the recorded close (for the cost band; defaults to
 * the first)]; `last`: symbol -> [day, close] (the last stored close on or before the horizon
 * day, after the session); `spy`: day -> SPY close (the session and every last day); `cost`: the record's round trip.
 */
export function unlabelledLast(
  names: ReadonlyArray<readonly [string, number, number?]>,
  last: ReadonlyMap<string, readonly [string, number]>,
  spy: ReadonlyMap<string, number>,
  day: string,
  cost: (close: number) => number,
): UnlabelledLast[] {
  const s0 = spy.get(day);
  const out: UnlabelledLast[] = [];
  for (const [s, c0, recorded] of names) {
    const l = last.get(s);
    if (!l || !(c0 > 0) || !(l[1] > 0) || !(s0! > 0)) continue;
    const s1 = spy.get(l[0]);
    if (!(s1! > 0)) continue;
    out.push([s, l[0], r6(l[1] / c0 - 1 - (s1! / s0! - 1) - cost(recorded ?? c0))]);
  }
  return out.sort((a, b) => (a[0] < b[0] ? -1 : 1));
}

/** The unlabelled names across graded outcomes: all of them, those a split left out, and the others' last-close read. */
export type UnlabelledTally = { n: number; split: number; last: number; mean: number | null };

/** The words beside a hit rate: how many names were left out of it, and how those with a last stored close did. */
export function unlabelledWords(u: UnlabelledTally | null | undefined): string {
  if (!u || (!u.n && !u.split)) return "";
  const parts: string[] = [];
  const other = Math.max(0, u.n - u.split);
  if (other) parts.push(`${other} name${other === 1 ? "" : "s"} with no close on the horizon day${u.mean == null ? "" : ` (to their last stored close: ${u.mean >= 0 ? "+" : "−"}${Math.abs(u.mean * 100).toFixed(2)}% vs SPY after costs, ${u.last} read)`}`);
  if (u.split) parts.push(`${u.split} left out at a split`);
  return `Not in the hit rate: ${parts.join("; ")}.`;
}

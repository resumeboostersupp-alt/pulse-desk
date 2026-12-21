// tabs20 item 3 (register 2026-12-21-tabs20-history-price-screen, a data rule, descriptive): the price screen applied to
// a stored Marketstack series AFTER the split repair (split-repair.ts), on closes already on today's share basis. The
// learn5 robustness run found 425 stock-dates above +100% and 100 below -90% against SPY at 20 sessions in the
// split-repaired export, the largest +789,899%. Read on the export of 2026-12-20, they come in four shapes:
//   R1 repair: a split applied twice before it happened (BKNG 25:1 on 2026-04-06, KLAC 10:1 on 2026-06-12: the daily
//      rows stored after the history pack's last day were divided by the split a second time from 2026-01-02 on);
//   R2 screen: a placeholder close of $0.001 or less (AKTS 0.0001 from 2025-07-28);
//   R3 screen: a share-basis step, 3x or more with no stored split, where the dollar volume stays within 3x (the shares
//      traded moved the other way: a reverse split nobody stored; HUBC 194,000 to 3,082,500,000 on 2026-01-02);
//   R4 screen: a 3x step onto a session with no volume (TOVX 6.06 to 85,098.81 on 2026-02-25).
// A real move (dollar volume jumps with the price) is never touched. Works on a copy: no stored row is rewritten. Pure.

export const SCREEN_VERSION = 1;
/** The registered constants (the entry fixes them; a change is a new entry and a new version). */
export const SCREEN = { step: 3, dollarVolume: 3, match: 0.06, window: 2, maxStretch: 260, tiny: 0.001 } as const;

export type ScreenKind = "split applied twice" | "placeholder close" | "share-basis step" | "step onto no volume";
/** One logged hit: the first day, the last day it covers, and for R1 the split factor and the multiplier put on the stretch. */
export type ScreenHit = { kind: ScreenKind; day: string; until: string; factor?: number; multiplier?: number; ratio?: number; version: number };

const matches = (r: number, f: number) => {
  if (!(r > 0 && f > 0)) return false;
  const R = Math.max(r, 1 / r), F = Math.max(f, 1 / f);
  return F > 1 && Math.abs(R / F - 1) <= SCREEN.match;
};
const r4 = (x: number) => Math.round(x * 1e4) / 1e4;

/**
 * Screens one series (days oldest first). `v`: volumes on the same basis (null when none are stored); `sf`: the stored
 * split factor per day (1 when none). Returns the closes and volumes after R1, which sessions to keep (R2 to R4) and the log.
 */
export function screenSeries(
  d: readonly string[],
  c0: readonly number[],
  v0: ReadonlyArray<number | null> | null,
  sf: readonly number[] | null,
): { c: number[]; v: Array<number | null> | null; keep: boolean[]; hits: ScreenHit[] } {
  const n = d.length;
  const c = [...c0];
  const v = v0 ? [...v0] : null;
  const hits: ScreenHit[] = [];
  const splitAt = (i: number) => sf != null && Number.isFinite(sf[i]) && sf[i] > 0 && sf[i] !== 1;
  const splits: number[] = [];
  for (let i = 0; i < n; i++) if (splitAt(i)) splits.push(i);
  const splitNear = (i: number, but = -1) => splits.some((q) => q !== but && Math.abs(q - i) <= SCREEN.window);

  // R1: a stretch closed by a step matching a stored split (within 2 sessions of its day) and opened, at most 260
  // sessions earlier, by a step the other way of the same size with no stored split near it: multiplied back.
  for (const j0 of splits) {
    const F = (sf as readonly number[])[j0];
    let j = -1;
    for (let k = Math.max(1, j0 - SCREEN.window); k <= Math.min(n - 1, j0 + SCREEN.window); k++) if (matches(c[k] / c[k - 1], F)) { j = k; break; }
    if (j < 0) continue;
    const up = c[j] / c[j - 1] > 1;
    let i = -1;
    for (let k = j - 1; k >= Math.max(1, j - SCREEN.maxStretch); k--) {
      const r = c[k] / c[k - 1];
      if (r > 1 !== up && matches(r, F)) { i = k; break; }
    }
    if (i < 0 || splitNear(i, j0)) continue;
    const m = c[j] / c[j - 1];
    for (let k = i; k < j; k++) {
      c[k] *= m;
      if (v && v[k] != null) v[k] = (v[k] as number) / m;
    }
    hits.push({ kind: "split applied twice", day: d[i], until: d[j - 1], factor: F, multiplier: r4(m), version: SCREEN_VERSION });
  }

  // R2: placeholder closes, logged as runs.
  const keep = new Array<boolean>(n).fill(true);
  for (let i = 0; i < n; i++) {
    if (c[i] > SCREEN.tiny) continue;
    keep[i] = false;
    const last = hits.at(-1);
    if (last && last.kind === "placeholder close" && i > 0 && d[i - 1] === last.until) last.until = d[i];
    else hits.push({ kind: "placeholder close", day: d[i], until: d[i], version: SCREEN_VERSION });
  }

  // R3 and R4: steps of 3x or more with no stored split near them, against the last kept session.
  let cut = -1;
  let prev = -1;
  for (let i = 0; i < n; i++) {
    if (!keep[i]) continue;
    if (prev < 0) { prev = i; continue; }
    const r = c[i] / c[prev];
    if (Math.max(r, 1 / r) >= SCREEN.step && !splitNear(i)) {
      const a = v?.[prev], b = v?.[i];
      if (!(b != null && b > 0)) {
        let k = i;
        while (k < n && !((v?.[k] ?? 0) > 0)) { keep[k] = false; k++; }
        hits.push({ kind: "step onto no volume", day: d[i], until: d[k - 1], ratio: r4(r), version: SCREEN_VERSION });
        i = k - 1;
        continue;
      }
      if (a != null && a > 0) {
        const dv = (c[i] * b) / (c[prev] * a);
        if (Math.max(dv, 1 / dv) <= SCREEN.dollarVolume) {
          cut = i;
          hits.push({ kind: "share-basis step", day: d[i], until: d[i], ratio: r4(r), version: SCREEN_VERSION });
        }
      }
    }
    prev = i;
  }
  if (cut >= 0) for (let k = 0; k < cut; k++) keep[k] = false;
  return { c, v, keep, hits };
}

// kpm158: the second program of 'coins-own-v1'. It shares only the frozen numbers with chance.ts and takes the stored prices
// themselves, so its hourly grid, its swing, its week and its Student tail are all its own. Used by the tests. Pure.
type Numbers = { week: readonly number[]; har: ReadonlyArray<readonly number[]>; ends: ReadonlyArray<readonly [number, number]> };
const MINUTE = 60_000;

/** Student's upper tail, by summing the density in the angle (x = root(df) tan a), where it has no far end. */
function upperTail(x: number, df: number): number {
  const n = 1500, from = Math.atan(x / Math.sqrt(df)), wide = Math.PI / 2 - from, f = (a: number) => Math.cos(a) ** (df - 1);
  let part = 0, all = 0;
  for (let i = 0; i < n; i++) part += f(from + ((i + 0.5) / n) * wide);
  for (let i = 0; i < n; i++) all += f(-Math.PI / 2 + ((i + 0.5) / n) * Math.PI);
  return (part * wide) / (all * Math.PI);
}
/** The week's weight of the minutes from a to b, counted minute by minute. */
function weigh(a: number, b: number, week: readonly number[]): number {
  let s = 0;
  const minutes = Math.round((b - a) / MINUTE);
  for (let i = 0; i < minutes; i++) {
    const d = new Date(a + (i + 0.5) * MINUTE);
    s += week[((d.getUTCDay() + 6) % 7) * 24 + d.getUTCHours()];
  }
  return s / 60;
}

/**
 * Given the stored prices, answers with the chance the price ends over `lo` and not over `hi` at `end`; null where the first
 * program should say nothing either.
 */
export function secondProgram(stored: ReadonlyArray<{ at: number; price: number }>, n: Numbers): (lo: number | null, hi: number | null, end: number) => number | null {
  const newest = stored.reduce((m, x) => Math.max(m, x.at), -Infinity);
  const at = (t: number) => { let best: { at: number; price: number } | null = null; for (const x of stored) if (x.at <= t && x.at >= t - 40 * MINUTE && (!best || x.at > best.at)) best = x; return best?.price ?? null; };
  const grid: Array<number | null> = [];
  for (let k = 0; k <= 720; k++) grid.push(at(newest - k * 60 * MINUTE));
  const logs: number[] = [];
  let held = 0, day = 0;
  for (const span of [24, 168, 720]) {
    let sq = 0, w = 0;
    held = 0;
    for (let k = 1; k <= span; k++) {
      const [older, newer] = [grid[k], grid[k - 1]];
      if (older === null || newer === null) continue;
      held++;
      sq += Math.log(newer / older) ** 2;
      w += weigh(newest - k * 60 * MINUTE, newest - (k - 1) * 60 * MINUTE, n.week);
    }
    if (span === 24) day = held;
    logs.push(Math.log(sq / w));
  }
  return (lo, hi, end) => {
    const hours = (end - newest) / 3_600_000;
    if (!(hours >= 1) || hours > 168 || day < 18 || held < 500) return null;
    const g = hours <= 6 ? 0 : hours <= 24 ? 1 : hours <= 72 ? 2 : 3;
    const [a, b, c, d] = n.har[g], variance = Math.exp(a + b * logs[0] + c * logs[1] + d * logs[2]) * weigh(newest, end, n.week);
    const over = (level: number) => { const x = Math.log(level / grid[0]!) / Math.sqrt(variance) / n.ends[g][1]; return x >= 0 ? upperTail(x, n.ends[g][0]) : 1 - upperTail(-x, n.ends[g][0]); };
    return (lo === null ? 1 : over(lo)) - (hi === null ? 0 : over(hi));
  };
}

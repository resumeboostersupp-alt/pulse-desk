// The pullback entry and how it is measured. Pure, so the measure itself can be
// tested on made-up prices with no memory, where it must find nothing.
//
// The first measure used here did not pass that check: it compared pullback
// days with the other days of the same month, at equal weight per month, and
// reported a large edge on random prices. It is kept below as `faultyGap` only
// so the size of that error can be shown beside the corrected figure.

export const PULLBACK = { line: 200, low: 10, horizon: 20 };
export type DayClose = [day: string, close: number];
export type PullCase = { day: string; fwd: number; dip: boolean };
export type PullStat = { pullbackDays: number; uptrendDays: number; months: number; pullbackMean: number; uptrendMean: number; gap: number; se: number; t: number; need: number };

/** Every uptrend day of one series that has a full forward window, marked as a pullback day or not. */
export function pullbackCases(rows: DayClose[]): PullCase[] {
  const out: PullCase[] = [];
  let sum = 0;
  for (let i = 0; i < rows.length; i++) {
    const close = rows[i][1];
    sum += close;
    if (i >= PULLBACK.line) sum -= rows[i - PULLBACK.line][1];
    if (i < PULLBACK.line - 1 || i + PULLBACK.horizon >= rows.length) continue;
    if (!(close > sum / PULLBACK.line)) continue;
    let dip = true;
    for (let k = 1; k < PULLBACK.low; k++) if (rows[i - k][1] <= close) dip = false;
    out.push({ day: rows[i][0], fwd: rows[i + PULLBACK.horizon][1] / close - 1, dip });
  }
  return out;
}

const monthIndex = (day: string) => Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7));

/**
 * The gap between pullback days and all uptrend days, every day counted once.
 * The error allows for days in one month, and in the month after, moving together:
 * each month's pullback days are summed into one block, and neighbouring blocks are allowed to be related.
 */
export function pullbackGap(cases: PullCase[]): PullStat {
  const dips = cases.filter((c) => c.dip);
  const empty = { pullbackDays: dips.length, uptrendDays: cases.length, months: 0, pullbackMean: 0, uptrendMean: 0, gap: 0, se: 0, t: 0, need: 0 };
  if (!cases.length || dips.length < 3) return empty;
  const uptrendMean = cases.reduce((a, c) => a + c.fwd, 0) / cases.length;
  const blocks = new Map<number, number>();
  for (const c of dips) blocks.set(monthIndex(c.day), (blocks.get(monthIndex(c.day)) ?? 0) + c.fwd - uptrendMean);
  let variance = 0;
  let total = 0;
  for (const [month, sum] of blocks) {
    total += sum;
    variance += sum * sum + 2 * sum * (blocks.get(month + 1) ?? 0);
  }
  const gap = total / dips.length;
  // Neighbouring blocks that happen to offset can make the estimate negative in a small sample; the plain block figure is the floor.
  const plain = [...blocks.values()].reduce((a, s) => a + s * s, 0);
  const se = Math.sqrt(Math.max(variance, plain)) / dips.length;
  return { pullbackDays: dips.length, uptrendDays: cases.length, months: blocks.size, pullbackMean: gap + uptrendMean, uptrendMean, gap, se, t: se > 0 ? gap / se : 0, need: 2 * se };
}

/** The withdrawn measure: same-month comparison, each month weighted equally. Biased; shown only beside the corrected one. */
export function faultyGap(cases: PullCase[]): { gap: number; t: number } {
  const byMonth = new Map<string, { all: number[]; dip: number[] }>();
  for (const c of cases) {
    const cell = byMonth.get(c.day.slice(0, 7)) ?? { all: [], dip: [] };
    cell.all.push(c.fwd);
    if (c.dip) cell.dip.push(c.fwd);
    byMonth.set(c.day.slice(0, 7), cell);
  }
  const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;
  const gaps = [...byMonth.values()].filter((cell) => cell.dip.length).map((cell) => mean(cell.dip) - mean(cell.all));
  if (gaps.length < 3) return { gap: 0, t: 0 };
  const m = mean(gaps);
  const se = Math.sqrt(gaps.reduce((a, b) => a + (b - m) ** 2, 0) / (gaps.length - 1) / gaps.length);
  return { gap: m, t: se > 0 ? m / se : 0 };
}

/** A made-up daily price path with no memory: each day's move is drawn afresh. Seeded, so a test is repeatable. */
export function randomPath(seed: number, sessions: number): DayClose[] {
  let state = seed >>> 0;
  const uniform = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let x = Math.imul(state ^ (state >>> 15), 1 | state);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  const rows: DayClose[] = [];
  let price = 100;
  for (let i = 0; i < sessions; i++) {
    const normal = Math.sqrt(-2 * Math.log(uniform() + 1e-12)) * Math.cos(2 * Math.PI * uniform());
    price *= Math.exp(0.0003 + 0.01 * normal);
    // Twenty-one sessions to a made-up month, twelve months to a year.
    const month = Math.floor(i / 21);
    rows.push([`${String(1900 + Math.floor(month / 12)).padStart(4, "0")}-${String((month % 12) + 1).padStart(2, "0")}-${String((i % 21) + 1).padStart(2, "0")}`, price]);
  }
  return rows;
}

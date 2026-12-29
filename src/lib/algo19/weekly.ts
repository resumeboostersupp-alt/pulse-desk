// algo19: a weekly question to our own graded contracts: where is our chance weakest against the price, and is it still
// weak on later days? Register 2026-12-29-algo19-weekly-weak-spot. Pure: no database, no network, no clock. Nothing on the
// site calls it. `countSlices` never sees how a contract ended.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { statOfTicker, stationOfTicker } from "../bp2/scoreboard.ts";
import { studentCdf } from "../bp7/sequential.ts";

export const WEEKLY = {
  registerId: "2026-12-29-algo19-weekly-weak-spot",
  version: "weak-spot-v1",
  /** The size of miss that matters: squared miss per contract, ours less the price's. */
  minGap: 0.01,
  /** A slice's due day counts with this many contracts in it. */
  minRowsADay: 5,
  /** A slice opens with this many counted due days: the earlier 60% name, the later 40% check. */
  minDays: 30,
  findShare: 0.6,
  alpha: 0.05,
  /** Fewer open slices than this and the scan is not run at all. */
  minOpen: 5,
} as const;

export type Row = { ticker: string; group: string; due: string; made: string; ours: number; hoursLeft: number };
type Slice = { name: string; family: string; whole?: true; has: (r: Row) => boolean };

const hour = (r: Row) => Number(r.made.slice(11, 13));
const station = (name: string, series: string): Slice => ({ name: `Weather, ${name}`, family: "Weather", has: (r) => stationOfTicker(r.ticker) === series });
const stat = (name: string, key: string): Slice => ({ name: `Props, ${name}`, family: "Props", has: (r) => statOfTicker(r.ticker) === key });
const all = () => true;

/** Fixed beforehand; none is chosen by the price. */
export const SLICES: readonly Slice[] = [
  { name: "Weather, all", family: "Weather", whole: true, has: all },
  { name: "Props, all", family: "Props", whole: true, has: all },
  { name: "Climate, all", family: "Climate", whole: true, has: all },
  station("Chicago high", "KXHIGHCHI"),
  station("Miami high", "KXHIGHMIA"),
  station("Austin high", "KXHIGHAUS"),
  station("Boston high", "KXHIGHTBOS"),
  station("Washington high", "KXHIGHTDC"),
  station("Los Angeles high", "KXHIGHLAX"),
  station("New York low", "KXLOWTNYC"),
  { name: "Weather, first written before noon UTC", family: "Weather", has: (r) => hour(r) < 12 },
  { name: "Weather, our chance under 10%", family: "Weather", has: (r) => r.ours < 0.1 },
  { name: "Weather, our chance 30% or more", family: "Weather", has: (r) => r.ours >= 0.3 },
  stat("rushing yards", "rushing yards"),
  stat("receiving yards", "receiving yards"),
  stat("receptions", "receptions"),
  { name: "Props, under 72 hours left", family: "Props", has: (r) => r.hoursLeft < 72 },
  { name: "Props, 120 hours or more left", family: "Props", has: (r) => r.hoursLeft >= 120 },
  { name: "Props, our chance under 20%", family: "Props", has: (r) => r.ours < 0.2 },
  { name: "Props, our chance 60% or more", family: "Props", has: (r) => r.ours >= 0.6 },
];

/** From when each family's rows belong to an open test of our OWN chance (either side of it). A later row of the same contract counts too. */
export const OWN_TESTS_FROM: Record<string, { at: string; entry: string }> = {
  Weather: { at: "2026-12-15T00:00:00Z", entry: "2026-12-14-weather-correction-cli-forward" },
  Props: { at: "2026-12-23T06:00:00Z", entry: "2026-12-23-models8-challengers-forward" },
  Climate: { at: "2026-12-23T06:00:00Z", entry: "2026-12-23-models8-challengers-forward" },
};
export const inOwnTest = (group: string, lastMade: string) => { const t = OWN_TESTS_FROM[group]; return !t || Date.parse(lastMade) >= Date.parse(t.at); };

export type Count = { slice: string; contracts: number; days: number; open: boolean };
/** How many contracts and counted due days each slice has. A narrower slice needs the rest of its family on the same day. */
export function countSlices(rows: readonly Row[]): Count[] {
  return SLICES.map((s) => {
    const mine = new Map<string, number>(), rest = new Map<string, number>();
    for (const r of rows) {
      if (r.group !== s.family) continue;
      const day = r.due.slice(0, 10), to = s.has(r) ? mine : rest;
      to.set(day, (to.get(day) ?? 0) + 1);
    }
    const days = [...mine].filter(([d, n]) => n >= WEEKLY.minRowsADay && (s.whole || (rest.get(d) ?? 0) >= WEEKLY.minRowsADay));
    return { slice: s.name, contracts: days.reduce((a, [, n]) => a + n, 0), days: days.length, open: days.length >= WEEKLY.minDays };
  });
}
export const canRun = (counts: readonly Count[]) => counts.filter((c) => c.open).length >= WEEKLY.minOpen;

/** Mean over days and the one-sided p that it is above 0 (Student's t). */
export function above(xs: readonly number[]): { mean: number; se: number; p: number } {
  const n = xs.length, mean = xs.reduce((a, b) => a + b, 0) / n;
  const se = Math.sqrt(xs.reduce((a, x) => a + (x - mean) ** 2, 0) / (n - 1) / n);
  return { mean, se, p: se > 0 ? 1 - studentCdf(mean / se, n - 1) : 1 };
}

export type Named = { slice: number; mean: number; se: number; held: boolean };
/**
 * One scan. `series[i]` holds slice i's figure for each due day, oldest first. The earlier days name (Holm over all
 * slices, open or not, and a mean of at least `minGap`); a named slice HELD UP when the later days alone are above 0 too.
 */
export function scan(series: ReadonlyArray<readonly number[]>, minGap: number = WEEKLY.minGap): Named[] {
  const seen = series.map((xs, i) => {
    if (xs.length < WEEKLY.minDays) return null;
    const cut = Math.floor(xs.length * WEEKLY.findShare);
    return { i, find: above(xs.slice(0, cut)), later: xs.slice(cut) };
  }).filter((x) => x !== null).sort((a, b) => a.find.p - b.find.p);
  const out: Named[] = [];
  for (let k = 0; k < seen.length; k++) {
    const { i, find, later } = seen[k];
    if (find.p > WEEKLY.alpha / (series.length - k)) break;
    if (find.mean < minGap) continue;
    out.push({ slice: i, mean: find.mean, se: find.se, held: above(later).p < WEEKLY.alpha });
  }
  return out;
}

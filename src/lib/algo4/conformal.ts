// algo4 (the learning engine, round 4 of 175; Wave A T1.3): conformal intervals by due date for the Brier gap of our
// chance to the price, conf-v1, pure. Registered first: 2026-12-27-algo4-conformal-intervals-read (rule and history
// replay) and 2026-12-27-algo4-conformal-weather-coverage-forward (the stored 80% interval's forward coverage).
//   unit   group x stat or station x due UTC day (or group x due day); g = mean (o-y)^2 - (p-y)^2;
//          c = mean (o-p)^2, the gap to expect if the price is exactly right; s = floor + sqrt(sum 4(o-p)^2 p(1-p)) / n;
//          score r = |g - c| / s.
//   q      the units of one due day are not independent, so the due days are the exchangeable items: with K calibration
//          days a unit weighs 1/((K+1) x its day's units) and the rest of the weight sits at infinity; q = the smallest
//          score whose cumulative weight reaches the level (null: too few days to speak).
//   interval  c - q s to c + q s.
// The price enters this diagnostic only. It never changes a shown chance, a label, a verdict or a register entry.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { clustered } from "../bp2/scoreboard.ts";
import { studentUpper, subOf, type Row } from "../algo1/scan.ts";
import { conformalRule as R, coverageRule as F } from "./params.ts";

export type Level = "unit" | "day";
export type CUnit = { group: string; key: string; day: string; n: number; g: number; c: number; s: number; r: number };

const DAY = 86_400_000;
const rd = (x: number | null | undefined, k = 4) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** k) / 10 ** k);
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
export const daysBefore = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) - n * DAY).toISOString().slice(0, 10);

export function unitsOf(rows: Row[], group: string, level: Level = "unit"): CUnit[] {
  const by = new Map<string, Row[]>();
  for (const r of rows) {
    if (r.g !== group) continue;
    const k = `${level === "unit" ? subOf(r) : "all"}|${r.day}`;
    const xs = by.get(k);
    if (xs) xs.push(r);
    else by.set(k, [r]);
  }
  const out: CUnit[] = [];
  for (const [k, rs] of [...by.entries()].sort()) {
    const n = rs.length;
    if (n < (R.minUnitRows[group] ?? 5)) continue;
    const g = mean(rs.map((r) => (r.o - r.y) ** 2 - (r.p - r.y) ** 2));
    const c = mean(rs.map((r) => (r.o - r.p) ** 2));
    const s = R.floor + Math.sqrt(rs.reduce((a, r) => a + 4 * (r.o - r.p) ** 2 * r.p * (1 - r.p), 0)) / n;
    out.push({ group, key: k.split("|")[0], day: k.split("|")[1], n, g, c, s, r: Math.abs(g - c) / s });
  }
  return out;
}

/** The day-weighted conformal quantile of the calibration units' scores (null: the level is out of reach on this few days). */
export function quantile(cal: CUnit[], level: number): number | null {
  const perDay = new Map<string, number>();
  for (const u of cal) perDay.set(u.day, (perDay.get(u.day) ?? 0) + 1);
  const K = perDay.size;
  let w = 0;
  for (const u of [...cal].sort((a, b) => a.r - b.r)) {
    w += 1 / ((K + 1) * (perDay.get(u.day) as number));
    if (w >= level - 1e-12) return u.r;
  }
  return null;
}

/** The calibration units of a target due day: due at least gapDays earlier. */
export const calibrationFor = (us: CUnit[], targetDay: string) => us.filter((u) => u.day <= daysBefore(targetDay, R.gapDays));

export type Replay = { group: string; level: Level; nominal: number; units: number; days: number; covered: number | null; halves: Array<number | null>; meanWidth: number | null; rivalCovered: number | null; rivalWidth: number | null; widthRatio: number | null };

/** The history replay: every unit due before replayBefore, each judged by an interval made only from earlier due days. */
export function replay(rows: Row[], group: string, level: Level = "unit"): Replay[] {
  const us = unitsOf(rows, group, level).filter((u) => u.day < R.replayBefore);
  const days = [...new Set(us.map((u) => u.day))].sort();
  return R.levels.map((nominal, i) => {
    const judged: Array<{ day: string; hit: boolean; w: number; rHit: boolean; rw: number }> = [];
    for (const d of days) {
      const cal = calibrationFor(us, d);
      const q = quantile(cal, nominal);
      if (q == null) continue;
      const m = mean(cal.map((u) => u.g));
      const sd = Math.sqrt(cal.reduce((a, u) => a + (u.g - m) ** 2, 0) / Math.max(1, cal.length - 1));
      for (const u of us.filter((x) => x.day === d)) judged.push({ day: d, hit: u.r <= q, w: 2 * q * u.s, rHit: Math.abs(u.g - m) <= R.rivalZ[i] * sd, rw: 2 * R.rivalZ[i] * sd });
    }
    const jd = [...new Set(judged.map((x) => x.day))].sort();
    const h = jd.length >> 1;
    const cover = (xs: typeof judged) => (xs.length ? rd(xs.filter((x) => x.hit).length / xs.length, 3) : null);
    const half = (ds: string[]) => cover(judged.filter((x) => ds.includes(x.day)));
    const width = judged.length ? mean(judged.map((x) => x.w)) : null;
    const rivalWidth = judged.length ? mean(judged.map((x) => x.rw)) : null;
    return {
      group, level, nominal, units: judged.length, days: jd.length, covered: cover(judged), halves: [half(jd.slice(0, h)), half(jd.slice(h))], meanWidth: rd(width),
      rivalCovered: judged.length ? rd(judged.filter((x) => x.rHit).length / judged.length, 3) : null, rivalWidth: rd(rivalWidth), widthRatio: width != null && rivalWidth ? rd(width / rivalWidth, 3) : null,
    };
  });
}

export type StoredQ = { group: string; calDays: number; calUnits: number; newestCalDay: string | null; q: Record<string, number | null> };

/** Tonight's q per group: calibration on units due at or before the day before the night (at least gapDays before any later due day). */
export function nightQ(rows: Row[], night: string): StoredQ[] {
  return R.groups.map((group) => {
    const cal = unitsOf(rows, group).filter((u) => u.day <= daysBefore(night, R.gapDays - 1));
    const days = [...new Set(cal.map((u) => u.day))].sort();
    return { group, calDays: days.length, calUnits: cal.length, newestCalDay: days[days.length - 1] ?? null, q: Object.fromEntries(R.levels.map((l) => [String(Math.round(l * 100)), rd(quantile(cal, l), 6)])) };
  });
}

/** The forward units so far: counts only, never whether one was covered. */
export function forwardUnitCounts(rows: Row[]) {
  const us = unitsOf(rows, F.group).filter((u) => u.day >= F.dueFrom && u.day <= F.dueTo);
  return { registerId: F.registerId, units: us.length, days: new Set(us.map((u) => u.day)).size, judgeOn: F.judgeOn };
}

/** The forward test's statistic, refused before its judge date. `nights`: night -> the q stored that night. */
export function forwardCoverage(rows: Row[], nights: ReadonlyMap<string, StoredQ[]>, today: string) {
  if (today < F.judgeOn) throw new Error(`the coverage entry is judged on ${F.judgeOn}: no forward coverage before it (today ${today})`);
  const keys = [...nights.keys()].sort();
  const lv = String(Math.round(F.level * 100));
  const byDay = new Map<string, number[]>();
  let noNight = 0;
  let units = 0;
  let hits = 0;
  for (const u of unitsOf(rows, F.group)) {
    if (u.day < F.dueFrom || u.day > F.dueTo) continue;
    const night = keys.filter((k) => k < u.day).pop();
    const q = night ? nights.get(night)?.find((x) => x.group === F.group)?.q[lv] : null;
    if (q == null) {
      noNight++;
      continue;
    }
    const hit = u.r <= q ? 1 : 0;
    units++;
    hits += hit;
    byDay.set(u.day, [...(byDay.get(u.day) ?? []), hit - F.bar]);
  }
  const days = [...byDay.keys()].sort();
  const c = clustered(byDay);
  const p = c?.t != null ? studentUpper(c.t, c.days - 1) : null;
  const h = days.length >> 1;
  const half = (ds: string[]) => {
    const xs = ds.flatMap((d) => byDay.get(d) as number[]);
    return xs.length ? mean(xs) + F.bar : null;
  };
  const halves = [half(days.slice(0, h)), half(days.slice(h))];
  const covered = units ? hits / units : null;
  const enough = units >= F.minUnits && days.length >= F.minDays;
  // The whole-register Benjamini-Hochberg step is applied to p by the builder round that records the verdict.
  const barsBeforeBh = enough && p != null && p <= 0.025 && halves.every((x) => x != null && x > F.bar) && (covered as number) <= F.ceiling;
  return { registerId: F.registerId, units, days: days.length, noNight, covered: rd(covered, 4), t: rd(c?.t, 3), p, halves: halves.map((x) => rd(x, 4)), enough, barsBeforeBh };
}

// sig4 (register 2026-12-24-sig4-si-change-forward): the forward record of short-interest change against stocks that
// swing as much. Rules fixed in the register before any record existed; expected answer written first: no edge. Pure:
// the writer and the read-only grade are in si-change.server.ts. Nothing here may be re-tuned after the first record.
import { nextSession, lastClosedSession } from "../nyse-calendar.ts";
import { fnv1a, neweyWestT } from "../signals/forward.ts";
import { siteCost } from "../sig3/own-cost.ts";

export const SI_CHANGE_ID = "2026-12-24-sig4-si-change-forward";
export const SI_CHANGE_KIND = "sig4-si-change";
/** Only settlement dates first seen after the entry count (registeredAt). */
export const SI_CHANGE_FROM_SEEN = "2026-12-24T07:17:00Z";
export const SI_HORIZON = 20;
export const VOL_WINDOW = 60;
export const VOL_MIN = 40;
export const LABELLED_SHARE = 0.9;
export const JUDGE_ON = "2027-12-31";
export const JUDGE_MIN_REPORTS = 20;
export const PLACEBO_PATHS = 200;
export const PLACEBO_SEED = 20261224;
export const PLACEBO_VOID_SHARE = 0.1;

/** [symbol, change, days to cover] */
export type SiName = [string, number, number | null];
export type SiChangeDetail = { registerId: string; date: string; prior: string | null; writtenAt: string; entry: string; names: SiName[]; rise: string[]; fall: string[] };

/** The first NYSE session whose close is after `ms`. */
export const entrySessionAfter = (ms: number): string => nextSession(lastClosedSession(ms, 0));

/** The record of one settlement date from its stored rows ([short, previous, adv, dtc, firstSeen, flags]). */
export function siChangeRecord(date: string, prior: string | null, rows: Record<string, readonly [number, number | null, number | null, number | null, number, string]>, writtenMs: number): SiChangeDetail {
  const names: SiName[] = [];
  for (const [s, r] of Object.entries(rows)) {
    const [short, prev, , dtc, , flags] = r;
    if (!(short > 0) || !(prev != null && prev > 0) || String(flags ?? "").includes("S")) continue;
    names.push([s, Math.round((short / prev - 1) * 1e6) / 1e6, dtc == null ? null : Number(dtc)]);
  }
  names.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  const k = Math.floor(names.length / 5);
  return {
    registerId: SI_CHANGE_ID, date, prior, writtenAt: new Date(writtenMs).toISOString(), entry: entrySessionAfter(writtenMs), names,
    rise: names.slice(0, k).map((x) => x[0]),
    fall: k ? names.slice(names.length - k).map((x) => x[0]) : [],
  };
}

const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
const r6 = (x: number | null) => (x == null ? null : Math.round(x * 1e6) / 1e6);

/** The standard deviation of the daily log returns in `closes` (oldest first, the last at the entry); null under VOL_MIN. */
export function volOf(closes: readonly number[]): number | null {
  const rs: number[] = [];
  const c = closes.slice(-(VOL_WINDOW + 1));
  for (let i = 1; i < c.length; i++) if (c[i] > 0 && c[i - 1] > 0) rs.push(Math.log(c[i] / c[i - 1]));
  if (rs.length < VOL_MIN) return null;
  const m = mean(rs)!;
  return Math.sqrt(rs.reduce((s, x) => s + (x - m) ** 2, 0) / (rs.length - 1));
}

export type SiGrade = { date: string; entry: string; labelled: number; riseN: number; riseUnlabelled: number; rise: number | null; fall: number | null; spread: number | null; riseCost: number | null; graded: boolean };

/**
 * One report: `ret` the 20-session return and `vol` the pre-entry volatility of each name (null when not stored), `close`
 * its entry close. Tenths of volatility over the labelled names; controls are the middle three fifths.
 */
export function gradeSiChange(d: SiChangeDetail, ret: (s: string) => number | null, vol: (s: string) => number | null, close: (s: string) => number | null, armOf?: (s: string) => "rise" | "fall" | null): SiGrade {
  const rise = new Set(d.rise);
  const fall = new Set(d.fall);
  const arm = armOf ?? ((s: string) => (rise.has(s) ? "rise" : fall.has(s) ? "fall" : null));
  const lab = d.names.map((x) => ({ s: x[0], r: ret(x[0]), v: vol(x[0]) })).filter((x): x is { s: string; r: number; v: number } => x.r != null && Number.isFinite(x.r) && x.v != null && Number.isFinite(x.v));
  const byVol = [...lab].sort((a, b) => a.v - b.v || (a.s < b.s ? -1 : 1));
  const tenth = new Map<string, number>();
  byVol.forEach((x, i) => tenth.set(x.s, Math.min(9, Math.floor((i * 10) / byVol.length))));
  const ctrl = new Map<number, number[]>();
  for (const x of lab) if (arm(x.s) == null) ctrl.set(tenth.get(x.s)!, [...(ctrl.get(tenth.get(x.s)!) ?? []), x.r]);
  const ex = (which: "rise" | "fall") => lab.filter((x) => arm(x.s) === which).map((x) => { const c = mean(ctrl.get(tenth.get(x.s)!) ?? []); return c == null ? null : x.r - c; }).filter((x): x is number => x != null);
  const riseN = d.names.filter((x) => arm(x[0]) === "rise").length;
  const riseLab = lab.filter((x) => arm(x.s) === "rise").length;
  const rx = ex("rise");
  const fx = ex("fall");
  const costs = lab.filter((x) => arm(x.s) === "rise").map((x) => close(x.s)).filter((c): c is number => c != null && c > 0).map(siteCost);
  const graded = riseN > 0 && riseLab / riseN >= LABELLED_SHARE;
  const r = mean(rx);
  const f = mean(fx);
  return { date: d.date, entry: d.entry, labelled: lab.length, riseN, riseUnlabelled: riseN - riseLab, rise: r6(r), fall: r6(f), spread: r != null && f != null ? r6(f - r) : null, riseCost: r6(mean(costs)), graded };
}

export type SiJudgement = { verdict: "passed" | "did not pass" | "void" | "too few reports, decided nothing"; reports: number; mean: number | null; t: number | null; p: number | null; cost: number | null; placeboReach: number | null };

const phi = (z: number) => 0.5 * (1 + erf(z / Math.SQRT2));
function erf(x: number): number {
  const s = Math.sign(x);
  const a = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * a);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-a * a);
  return s * y;
}

/** The registered primary over graded reports: mean RISE matched excess, NW t (lag 1), one-sided p = Phi(t). */
export function primaryOf(grades: readonly SiGrade[]): { reports: number; mean: number | null; t: number | null; p: number | null; cost: number | null } {
  const g = grades.filter((x) => x.graded && x.rise != null);
  const xs = g.map((x) => x.rise!);
  const t = neweyWestT(xs, 1);
  return { reports: g.length, mean: r6(mean(xs)), t: t == null ? null : Math.round(t * 1000) / 1000, p: t == null ? null : Math.round(phi(t) * 1e6) / 1e6, cost: r6(mean(g.map((x) => x.riseCost).filter((c): c is number => c != null))) };
}

/**
 * The placebo's RISE label for path `k`: as many names as the report's RISE arm, the lowest FNV-1a hashes of
 * symbol|date|k (seed PLACEBO_SEED) among its names; the FALL arm is kept.
 */
export function placeboArm(d: SiChangeDetail, k: number): (s: string) => "rise" | "fall" | null {
  const fall = new Set(d.fall);
  const pool = d.names.map((x) => x[0]).filter((s) => !fall.has(s));
  const pick = new Set(pool.sort((a, b) => fnv1a(`${a}|${d.date}|${k}`, PLACEBO_SEED) - fnv1a(`${b}|${d.date}|${k}`, PLACEBO_SEED) || (a < b ? -1 : 1)).slice(0, d.rise.length));
  return (s) => (pick.has(s) ? "rise" : fall.has(s) ? "fall" : null);
}

/** The judgement, once, as registered: due from JUDGE_ON; under JUDGE_MIN_REPORTS graded reports it decides nothing. */
export function judgeSiChange(grades: readonly SiGrade[], placeboTs: ReadonlyArray<number | null>): SiJudgement {
  const p = primaryOf(grades);
  const reach = placeboTs.length ? placeboTs.filter((t) => t != null && t <= -2).length / placeboTs.length : null;
  if (p.reports < JUDGE_MIN_REPORTS) return { verdict: "too few reports, decided nothing", ...p, placeboReach: reach };
  if (reach != null && reach >= PLACEBO_VOID_SHARE) return { verdict: "void", ...p, placeboReach: reach };
  const pass = p.t != null && p.t <= -2 && p.mean != null && p.cost != null && p.mean < -p.cost;
  return { verdict: pass ? "passed" : "did not pass", ...p, placeboReach: reach };
}

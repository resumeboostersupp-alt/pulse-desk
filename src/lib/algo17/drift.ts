// algo17: does our own chance get worse against the price than it used to be? Register
// 2026-12-28-algo17-drift-alarm-v2-own-chance. Pure: no database, no network, no clock.
//
// One number per family and due day: the mean, over that day's first stored rows, of our squared miss less the price's.
// Each day is ranked among the family's own earlier days, the rank is turned into a normal score, and the scores above an
// allowance are added up (a one-sided CUSUM). Ranks only, so the chance of a false alarm does not depend on the size or
// the shape of the misses. An alarm can only make the site more careful: `careful` cannot allow more than before.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { normInv } from "../bp7/sequential.ts";

export const DRIFT = {
  registerId: "2026-12-28-algo17-drift-alarm-v2-own-chance",
  version: "drift-v2",
  families: ["Weather", "Props", "Climate"],
  /** Families the false-alarm rate is shared over: the three above and one that may show its own chance later. */
  slots: 4,
  minRows: 20,
  minDays: 15,
  allowance: 0.5,
  bar: 17,
  /** A due day is read once all its rows are graded, or this long after it ends. */
  waitHours: 72,
  clearDays: 14,
} as const;
export type Family = (typeof DRIFT.families)[number];

const H = 3_600_000, DAY = 24 * H;

/** A contract's first stored crowd row. `gradedAt` with no `hit` is a void. */
export type FirstRow = { subject: string; group: string | null; due: string; quoted: number | null; ours: number | null; hit: boolean | null; gradedAt: string | null };
export type DayScore = { day: string; rows: number; gap: number; ours: number; price: number };
export type Days = { days: DayScore[]; thin: number; waitingDay: string | null; late: number };

/** The due days of one family that can be read at `now`, oldest first. A day never jumps ahead of one still waiting. */
export function daysOf(rows: readonly FirstRow[], family: string, now: number): Days {
  const by = new Map<string, FirstRow[]>();
  for (const r of rows) {
    if (r.group !== family || r.ours == null || !Number.isFinite(r.ours) || r.quoted == null || !(r.quoted > 0 && r.quoted < 1)) continue;
    if (r.hit == null && r.gradedAt != null) continue;
    const day = r.due.slice(0, 10);
    by.set(day, [...(by.get(day) ?? []), r]);
  }
  const out: Days = { days: [], thin: 0, waitingDay: null, late: 0 };
  for (const [day, all] of [...by].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const limit = Date.parse(`${day}T00:00:00Z`) + DAY + DRIFT.waitHours * H;
    const graded = all.filter((r) => r.hit != null && r.gradedAt != null && Date.parse(r.gradedAt) <= Math.min(limit, now));
    if (graded.length < all.length && now < limit) { out.waitingDay = day; break; }
    out.late += all.length - graded.length;
    if (graded.length < DRIFT.minRows) { out.thin += 1; continue; }
    let ours = 0, price = 0;
    for (const r of graded) {
      const y = r.hit ? 1 : 0;
      ours += (Math.min(1, Math.max(0, r.ours as number)) - y) ** 2;
      price += ((r.quoted as number) - y) ** 2;
    }
    const n = graded.length;
    out.days.push({ day, rows: n, gap: (ours - price) / n, ours: ours / n, price: price / n });
  }
  return out;
}

const lower = (sorted: readonly number[], x: number) => { let a = 0, b = sorted.length; while (a < b) { const m = (a + b) >> 1; if (sorted[m] < x) a = m + 1; else b = m; } return a; };
const upper = (sorted: readonly number[], x: number) => { let a = 0, b = sorted.length; while (a < b) { const m = (a + b) >> 1; if (sorted[m] <= x) a = m + 1; else b = m; } return a; };
const put = (sorted: number[], x: number) => { sorted.splice(lower(sorted, x), 0, x); };
/** The normal score of x's rank among the earlier days (a tie counts half). Above 0: a worse day than the usual one. */
export const scoreOf = (sorted: readonly number[], x: number) => normInv(((lower(sorted, x) + upper(sorted, x)) / 2 + 0.5) / (sorted.length + 1));

export type Alarm = { at: number; from: number; clearedAt: number | null };
export type Walk = { read: number; sum: number; peak: number; alarms: Alarm[] };

/** The rule, walked over one number a day. Days of a run in progress wait outside the comparison until the run ends. */
export function walk(xs: readonly number[], bar: number = DRIFT.bar, stopAtFirst = false): Walk {
  const ref: number[] = [];
  let run: number[] = [], sum = 0, peak = 0, from = -1, since: Array<{ x: number; z: number }> | null = null, read = 0;
  const alarms: Alarm[] = [];
  for (let i = 0; i < xs.length; i++) {
    const x = xs[i];
    if (ref.length < DRIFT.minDays) { put(ref, x); continue; }
    const z = scoreOf(ref, x);
    read += 1;
    if (since) {
      since.push({ x, z });
      const last = since.slice(-DRIFT.clearDays);
      if (last.length === DRIFT.clearDays && last.reduce((a, d) => a + d.z, 0) <= 0) {
        for (const d of last) put(ref, d.x);
        alarms[alarms.length - 1].clearedAt = i;
        since = null; run = []; sum = 0;
      }
      continue;
    }
    if (sum === 0) from = i;
    sum = Math.max(0, sum + z - DRIFT.allowance);
    peak = Math.max(peak, sum);
    run.push(x);
    if (sum === 0) { for (const r of run) put(ref, r); run = []; }
    else if (sum >= bar) {
      alarms.push({ at: i, from, clearedAt: null });
      if (stopAtFirst) break;
      since = [];
    }
  }
  return { read, sum, peak, alarms };
}

export type Careful = { newBuys: "as before" | "none"; rangeTimes: 1 | 2 };
/** What an alarm would do. There are two answers, and neither allows more than the site allows without one. */
export const careful = (on: boolean): Careful => (on ? { newBuys: "none", rangeTimes: 2 } : { newBuys: "as before", rangeTimes: 1 });

export type FamilyAnswer = {
  family: string;
  state: "too few days" | "watching" | "slipped";
  /** Due days read and contracts in them, days left out for under 20 graded rows, the first day still waiting for grades. */
  days: number; contracts: number; watched: number; thinDays: number; waitingDay: string | null; lateRows: number; newestDay: string | null;
  sum: number; bar: number;
  alarms: Array<{ raisedOn: string; since: string; clearedOn: string | null }>;
  would: Careful;
  words: string | null;
};

const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/** What the alarm says of one family's stored rows at `now`. Worked out afresh from the rows each time: nothing is kept. */
export function answer(rows: readonly FirstRow[], family: string, now: number): FamilyAnswer {
  const d = daysOf(rows, family, now), w = walk(d.days.map((x) => x.gap));
  const last = w.alarms.at(-1), on = !!last && last.clearedAt == null;
  const slipped = on ? d.days.slice(last.from) : [];
  return {
    family,
    state: on ? "slipped" : d.days.length <= DRIFT.minDays ? "too few days" : "watching",
    days: d.days.length, contracts: d.days.reduce((a, x) => a + x.rows, 0), watched: w.read, thinDays: d.thin, waitingDay: d.waitingDay, lateRows: d.late, newestDay: d.days.at(-1)?.day ?? null,
    sum: Math.round(w.sum * 100) / 100, bar: DRIFT.bar,
    alarms: w.alarms.map((a) => ({ raisedOn: d.days[a.at].day, since: d.days[a.from].day, clearedOn: a.clearedAt == null ? null : d.days[a.clearedAt].day })),
    would: careful(on),
    words: on ? `Our own ${family} chances have done worse against the price than they used to since ${day(slipped[0].day)}: ${slipped.reduce((a, x) => a + x.rows, 0).toLocaleString("en-US")} contracts over ${slipped.length} days. Until that ends we show a wider range and call no new BUY from them.` : null,
  };
}

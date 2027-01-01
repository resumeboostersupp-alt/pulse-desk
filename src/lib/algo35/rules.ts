// algo35 (register 2027-01-01-algo35-lost-half-hours): what may be read for a half hour that passed without a read of Kalshi's list, what
// Kalshi's refusals have in common, and the days' counts. Pure: rows in, numbers out; the clock is passed in.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { HALF_HOUR, type HalfHour } from "../kpm174/half-hours.ts";

const MIN = 60_000, DAY = 48 * HALF_HOUR;

// ------------------------------------------------------------------ pages a lost half hour left unread

export const CATCH = {
  /** Pages of Kalshi's list an ordinary run reads (the middle of 27 and of 28 runs on 31 December: 16 and 15). */
  pages: 15,
  /** A lost half hour older than this many half hours is left: the walk has come round since. */
  back: 6,
  /** The pages are asked for within this long, and only if the run has this much left for them and for storing them. */
  askMs: 14_000,
  leastLeftMs: 45_000,
} as const;
export type Made = Readonly<Record<string, number>>;
export type Owed = { slot: string; pages: number };

/** The pages still owed for the lost half hours before `slot`, oldest first. `made`: what earlier catch-ups read, by lost half hour. */
export function owed(list: readonly HalfHour[], made: Made, slot: number): Owed[] {
  return list
    .filter((h) => (h.how === "without a read" || h.how === "read by name") && Date.parse(h.slot) < slot && slot - Date.parse(h.slot) <= CATCH.back * HALF_HOUR)
    .map((h) => ({ slot: h.slot, pages: CATCH.pages - Math.max(0, made[h.slot] ?? 0) }))
    .filter((o) => o.pages > 0);
}

export type CatchFacts = {
  on: boolean;
  /** This run's own read: its pages, and whether an exchange refused. null: it read nothing of its own. */
  read: { pages: number; refused: boolean } | null;
  owed: readonly Owed[];
  /** When Kalshi's pause ends; null when none is on. */
  until: number | null;
  now: number;
  leftMs: number;
  /** Requests to Kalshi in the last 24 hours, and the daily average kept when the switch went on. */
  sentDay: number;
  limitDay: number | null;
};
/** How many more pages this run may read: 0 with the reason, or at most an ordinary run's. */
export function mayRead(f: CatchFacts): { pages: number; why: string } {
  const no = (why: string) => ({ pages: 0, why });
  if (!f.on) return no("switched off");
  if (!f.owed.length) return no("no half hour to make good");
  if (!f.read || f.read.pages <= 0) return no("this run read no page of its own");
  if (f.read.refused || (f.until ?? 0) > f.now) return no("an exchange asked us to wait");
  if (f.leftMs < CATCH.leastLeftMs) return no("too little time left in this run");
  if (f.limitDay == null) return no("the daily limit is not known");
  const pages = Math.min(CATCH.pages, f.owed.reduce((s, o) => s + o.pages, 0), Math.floor(f.limitDay - f.sentDay));
  return pages > 0 ? { pages, why: "" } : no("the day's requests are at their limit");
}

/** Which lost half hours the pages just read make good, the oldest first. */
export function share(list: readonly Owed[], pages: number): Record<string, number> {
  const out: Record<string, number> = {};
  let left = Math.max(0, pages);
  for (const o of list) {
    if (left <= 0) break;
    out[o.slot] = Math.min(o.pages, left);
    left -= out[o.slot];
  }
  return out;
}

// ------------------------------------------------------------------ the days' counts

export type Reading = { slot: string; half: number; nine: number };
const middle = (xs: readonly number[]): number | null => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; };

/** Every half hour from the first reading to `now`; one without a reading is the one before it plus 30 minutes, as registered. */
export function filled(readings: readonly Reading[], now: number): Array<Reading & { read: boolean }> {
  const by = new Map(readings.map((r) => [Date.parse(r.slot), r])), first = Math.min(...by.keys()), out: Array<Reading & { read: boolean }> = [];
  for (let s = first; Number.isFinite(first) && s + 20 * MIN <= now; s += HALF_HOUR) {
    const r = by.get(s), was = out.at(-1);
    out.push(r ? { ...r, read: true } : { slot: new Date(s).toISOString(), half: was!.half + 30, nine: was!.nine + 30, read: false });
  }
  return out;
}

export type DayCount = { day: string; whole: boolean; lost: number | null; half: number | null; nineInTen: number | null; readings: number; caughtUp: number };
/** One row a UTC day. `whole`: the day is over and its readings began with it. */
export function days(list: readonly HalfHour[], readings: readonly Reading[], pages: ReadonlyArray<{ slot: string; pages: number }>, now: number): DayCount[] {
  const all = filled(readings, now), names = [...new Set([...list.map((h) => h.slot), ...all.map((r) => r.slot)].map((s) => s.slice(0, 10)))].sort();
  return names.map((day) => {
    const mine = all.filter((r) => r.slot.startsWith(day)), halves = list.filter((h) => h.slot.startsWith(day));
    return {
      day, whole: Date.parse(`${day}T00:00:00Z`) + DAY <= now && mine.length === 48,
      lost: halves.length ? halves.filter((h) => h.how === "without a read" || h.how === "read by name").length : null,
      half: middle(mine.map((r) => r.half)), nineInTen: middle(mine.map((r) => r.nine)), readings: mine.filter((r) => r.read).length,
      caughtUp: pages.filter((p) => p.slot.startsWith(day)).reduce((s, p) => s + p.pages, 0),
    };
  });
}

// ------------------------------------------------------------------ what the refused moments have in common

export type Moment = { at: string; by: string; path: string; /** Requests of the whole site in the ten seconds before, this one included. */ sent10s: number | null; /** Different askers among them. */ askers: number | null };
/** The refusal's half hour is lost when its pause of 15 minutes reaches into the run that begins at minute 8, or the refusal falls in that run before its list. */
export const PAUSE_MIN = 15, RUN_AT_MIN = 8;
export type Costs = "the run it fell in" | "the next run" | "no run";
/** `listRead`: the run had already read its list when it was refused (it is the last of its steps). */
export function costs(at: string, listRead = false): Costs {
  const t = Date.parse(at), into = (t % HALF_HOUR) / MIN;
  if (into >= RUN_AT_MIN && into < RUN_AT_MIN + 4) return listRead ? "no run" : "the run it fell in";
  return (into + PAUSE_MIN) % 30 > RUN_AT_MIN && (into < RUN_AT_MIN || into + PAUSE_MIN > 30 + RUN_AT_MIN) ? "the next run" : "no run";
}
/** How many of these moments a pace of `per10s` requests in ten seconds would have forbidden: those with more than that. */
export const overPace = (m: readonly Moment[], per10s: number): number => m.filter((x) => x.sent10s != null && x.sent10s > per10s).length;

/** The list as a ring of `length` pages: the middle age of a page at the end of each half hour, with `read` pages a half hour. */
export function replayAges(length: number, runs: ReadonlyArray<{ slot: number; pages: number }>, ordinary: number): number[] {
  const first = runs[0]?.slot ?? 0, last = Array.from({ length }, (_, i) => first - Math.ceil((length - i) / ordinary) * HALF_HOUR), out: number[] = [];
  let at = 0;
  for (const r of runs) {
    for (let i = 0; i < Math.min(r.pages, length); i++) { last[at] = r.slot; at = (at + 1) % length; }
    out.push(middle(last.map((t) => (r.slot - t) / MIN))!);
  }
  return out;
}

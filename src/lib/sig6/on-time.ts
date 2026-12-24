// sig6 (signals audit round 6 of 20, 2026-12-24): was a forward record's row written before the prices it is graded on
// existed? Register 2026-12-24-sig6-monthly-on-time (amends 2026-12-02-model-stock-portfolio's forward record; the
// Plays page's top-tenth record, estimates kind 'factor', takes the same rule).
//
// A month-end row (slot "YYYY-MM") is on time when its stored write time (estimates.made_at, set by the database) is
// before 13:30 UTC on the next month's first NYSE session: before that session opens (09:30 New York is 13:30 UTC in
// summer and 14:30 UTC in winter), no price of the next month exists. A session row (slot "YYYY-MM-DD") is on time
// when written before 13:30 UTC on the next NYSE session. The same deadline as the Picks month-end
// (2026-12-24-sig5-picks-first-session-deadline). Pure: no database, no clock.
import { isSession, nextSession } from "../nyse-calendar.ts";

const MONTH = /^(\d{4})-(\d{2})$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** 13:30 UTC on the first NYSE session of the month after `month` ("YYYY-MM"), as an ISO time; null for a bad label. */
export function monthDeadline(month: string): string | null {
  const m = MONTH.exec(month);
  if (!m) return null;
  const first = new Date(Date.UTC(Number(m[1]), Number(m[2]), 1)).toISOString().slice(0, 10);
  const day = isSession(first) ? first : nextSession(first);
  return `${day}T13:30:00.000Z`;
}

/** 13:30 UTC on the NYSE session after `day` ("YYYY-MM-DD"); null for a bad label. */
export function sessionDeadline(day: string): string | null {
  if (!DAY.test(day) || !Number.isFinite(Date.parse(`${day}T12:00:00Z`))) return null;
  return `${nextSession(day)}T13:30:00.000Z`;
}

/** The deadline for a slot of either shape. */
export const deadlineOf = (slot: string): string | null => (MONTH.test(slot) ? monthDeadline(slot) : DAY.test(slot.slice(0, 10)) ? sessionDeadline(slot.slice(0, 10)) : null);

/**
 * The database's made_at as an instant. The read routes print it in UTC without a zone ("2026-12-02T19:33:21");
 * Postgres' ::text adds one ("2026-12-02 19:33:21.5+00"). Both are read as UTC.
 */
export function madeAtMs(madeAt: string | Date | null | undefined): number | null {
  if (madeAt == null) return null;
  if (madeAt instanceof Date) return Number.isFinite(madeAt.getTime()) ? madeAt.getTime() : null;
  let s = String(madeAt).trim().replace(" ", "T");
  if (/[+-]\d{2}$/.test(s)) s += ":00";
  if (!/(Z|[+-]\d{2}:\d{2})$/.test(s)) s += "Z";
  const t = Date.parse(s);
  return Number.isFinite(t) ? t : null;
}

export type OnTime = { slot: string; madeAt: string | null; deadline: string | null; onTime: boolean | null };

/** On time, late, or null when the slot or the write time cannot be read (counted as before: never dropped for that). */
export function onTime(slot: string, madeAt: string | Date | null | undefined): OnTime {
  const deadline = deadlineOf(slot);
  const t = madeAtMs(madeAt);
  const at = t == null ? null : new Date(t).toISOString();
  return { slot, madeAt: at, deadline, onTime: deadline == null || t == null ? null : t < Date.parse(deadline) };
}

/** Counted in a tally: on time, or unreadable (the rule only drops a row it can show was late). */
export const counted = (r: OnTime): boolean => r.onTime !== false;

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const monthWords = (m: string) => {
  const x = MONTH.exec(m);
  return x ? `${MONTHS[Number(x[2]) - 1]} ${x[1]}` : m;
};
const dayWords = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
const nextMonthOf = (m: string) => {
  const x = MONTH.exec(m)!;
  return new Date(Date.UTC(Number(x[1]), Number(x[2]), 1)).toISOString().slice(0, 7);
};

/**
 * One plain sentence about the month-end rows written late, or null when none was. Names each month, the day it was
 * written and the session it missed, and says it is shown but not counted.
 */
export function lateMonthsLine(late: readonly OnTime[]): string | null {
  const rows = late.filter((r) => r.onTime === false && MONTH.test(r.slot) && r.madeAt && r.deadline);
  if (!rows.length) return null;
  const parts = rows.map((r) => `${monthWords(r.slot)}'s were written on ${dayWords(r.madeAt!)}, later than the cut-off before ${monthWords(nextMonthOf(r.slot)).split(" ")[0]}'s first session (${dayWords(r.deadline!)})`);
  const one = rows.length === 1;
  return `${parts.join("; ")}, so ${one ? "that month is" : "those months are"} shown but not counted in the forward record.`;
}

/** One stored row of the Plays page's top-tenth record (estimates kind 'factor'). */
export type FactorRow = { slot: string; made_at: string | Date | null; hit: boolean | null; graded: boolean; top: number | null; all: number | null };

/**
 * The Plays record's tally (plays.functions.ts FactorRecord) with the on-time rule: a month written later than the
 * cut-off before the next month's first session is left out of every count and counted in `late` instead.
 * Before sig6 the same figures came from one SQL count over every row.
 */
export function factorTally(rows: readonly FactorRow[]): { months: number; beat: number; top: number | null; all: number | null; pending: number; late: number } {
  const kept = rows.filter((r) => counted(onTime(r.slot, r.made_at)));
  const scored = kept.filter((r) => r.graded && r.hit != null);
  const avg = (xs: Array<number | null>) => {
    const v = xs.filter((x): x is number => typeof x === "number" && Number.isFinite(x));
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
  };
  return {
    months: scored.length,
    beat: scored.filter((r) => r.hit === true).length,
    top: avg(scored.map((r) => r.top)),
    all: avg(scored.map((r) => r.all)),
    pending: kept.filter((r) => !r.graded).length,
    late: rows.length - kept.length,
  };
}

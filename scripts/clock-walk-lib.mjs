// cicd5 4 (2026-12-29): the calendar walk's rules. CI's time-bomb guard sets the clock 120 days ahead, so it cannot see
// tomorrow: on 2026-12-29 a test that counted from an early close failed main's nightly run, months after the guard had
// passed that date by at another hour. Each night the walk runs the tests that read the clock again
//   - on each of the next WALK_DAYS days, and
//   - on a share of the coming year's special days (the exchange's holidays and early closes, month ends, the two clock
//     changes), each with the day before it, the day after and the three sessions after, so the whole year is walked once
//     a week. (Three sessions: the test above looked two sessions back, so it failed days after the early close.)
// Two kinds of test. The light ones take seconds a date and walk every one of those dates each night. The ones that open
// their own database take about ten minutes a date (513 s on a busy Mac, 2026-12-29), so each night they walk four: the
// days 2, 6 and 10 ahead, so every date is met three times, at three different hours, before it comes, and one special day.
// The hour moves too: before the open, after an early close but before a full one, and the evening, when the UTC day has
// already turned. Pure; scripts/clock-walk.mjs runs it.
import { NYSE_HALF_DAYS, NYSE_HOLIDAYS, addDays, newYorkNow, nextSession } from "../src/lib/nyse-calendar.ts";

export const WALK_DAYS = 10;
export const NIGHTS = 7;
/** Days ahead the database tests walk; four apart, so the three nights fall on three different hours. */
export const HEAVY_DAYS = Object.freeze([2, 6, 10]);
/** Hours after the day's 00:00 UTC: 07:00, 14:00 and 21:00 (22:00 in summer) in New York. */
export const HOURS = Object.freeze([12, 19, 26]);
const DAY = 86_400_000;
const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);

/** Whether a test's own text reads the clock (comments left out). */
export const readsClock = (text) => /Date\.now\(\)|new Date\(\)/.test(String(text).replace(/^\s*(?:\/\/|\*|\/\*).*$/gm, ""));

/** Whether a test opens its own database. */
export const opensDatabase = (text) => /pglite/i.test(String(text));

/** The special days in the year after `today` (YYYY-MM-DD), each with why: Map day -> reason. */
export function specialDays(today) {
  const out = new Map();
  const offset = (day) => newYorkNow(Date.parse(`${day}T12:00:00Z`)).minute;
  for (let d = addDays(today, 1), i = 0; i < 365; i++, d = addDays(d, 1)) {
    const why = [];
    if (NYSE_HOLIDAYS.has(d)) why.push("holiday");
    if (NYSE_HALF_DAYS.has(d)) why.push("early close");
    if (addDays(d, 1).endsWith("-01")) why.push("month end");
    if (offset(d) !== offset(addDays(d, -1))) why.push("clock change");
    if (why.length) out.set(d, why.join(", "));
  }
  return out;
}

/** The special days, the day before each, the day after and the next three sessions, in order: [{ day, why }]. */
export function yearDays(today) {
  const out = new Map();
  for (const [d, why] of specialDays(today)) {
    const s1 = nextSession(d);
    const s2 = nextSession(s1);
    const near = [[addDays(d, -1), `day before ${why}`], ...[...new Set([addDays(d, 1), s1, s2, nextSession(s2)])].map((x) => [x, `after ${why} ${d}`])];
    out.set(d, why);
    for (const [day, text] of near) if (day > today && !out.has(day)) out.set(day, text);
  }
  return [...out].map(([day, why]) => ({ day, why })).sort((a, b) => (a.day < b.day ? -1 : 1));
}

/** Tonight's clock settings: [{ at (ms), day, why, heavy }], the light tests' dates first (heavy: the database tests). `all`: the whole year at every hour (a proof run). */
export function walkPlan(nowMs, { all = false } = {}) {
  const today = dayOf(nowMs);
  const night = Math.floor(nowMs / DAY);
  const at = (day, k) => Date.parse(`${day}T00:00:00Z`) + HOURS[k % HOURS.length] * 3_600_000;
  const year = yearDays(today);
  const both = (list) => [...list.map((d) => ({ ...d, heavy: false })), ...list.map((d) => ({ ...d, heavy: true }))];
  if (all) return both([...Array.from({ length: WALK_DAYS }, (_, i) => ({ day: addDays(today, i + 1), why: "next days" })), ...year].flatMap((d) => HOURS.map((_, k) => ({ ...d, at: at(d.day, k) }))));
  const near = Array.from({ length: WALK_DAYS }, (_, i) => ({ day: addDays(today, i + 1), why: "next days", at: at(addDays(today, i + 1), night) }));
  // The day's own number picks its night, so a day keeps its night as the year rolls on; the hour moves each week.
  const mine = year.filter((d) => (Date.parse(`${d.day}T00:00:00Z`) / DAY) % NIGHTS === night % NIGHTS).map((d) => ({ ...d, at: at(d.day, Math.floor(night / NIGHTS)) }));
  const special = year[night % year.length];
  const heavy = [...near.filter((_, i) => HEAVY_DAYS.includes(i + 1)), { ...special, at: at(special.day, Math.floor(night / year.length)) }];
  return [...[...near, ...mine].map((d) => ({ ...d, heavy: false })), ...heavy.map((d) => ({ ...d, heavy: true }))];
}

/** The names of the failed tests in a TAP or spec log; file-level lines left out. */
export function failedNames(text) {
  const names = [...String(text).matchAll(/^\s*not ok \d+ - (.+)$/gm), ...String(text).matchAll(/^\s*✖ (.+?) \([\d.]+m?s\)$/gm)].map((m) => m[1].trim());
  return [...new Set(names)].filter((n) => !/\.(?:ts|mjs)$/.test(n));
}

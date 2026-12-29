// tests2 (round 2 of the audit of all tests: "only what was known"). When does each kind of input become public, and is
// any input of a row later than the row's own moment? Pure: no network, no database, no clock.
//
// INDEPENDENT ON PURPOSE. Nothing here imports the code it checks: the New York clock, the half days and the holidays
// below are written again, by hand, so a mistake in the site's calendar would show as a difference and not be repeated.
// The rules are research/tests/round2-rule.md's: an input is a leak when the first time anyone could have had it is
// later than the row's moment. "Not known" is never "fine": an input whose time cannot be told is its own answer.

const HOUR = 3600_000;
const DAY = 24 * HOUR;

// ------------------------------------------------------------------ the New York clock

const PARTS = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
const asUtc = (ms: number): number => {
  const p = Object.fromEntries(PARTS.formatToParts(new Date(ms)).map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
};
/** New York clock time on a day, as a UTC moment. Right on the two days a year the clocks change. */
export function newYork(day: string, hour: number, minute = 0): number {
  const want = Date.parse(`${day}T00:00:00Z`) + hour * HOUR + minute * 60_000;
  let t = want + 5 * HOUR;
  for (let i = 0; i < 3; i++) t += want - asUtc(t);
  return t;
}

/** NYSE days with a 13:00 close, and days shut, typed from the exchange's published calendar. */
const HALF = new Set(["2024-07-03", "2024-11-29", "2024-12-24", "2025-07-03", "2025-11-28", "2025-12-24", "2026-11-27", "2026-12-24", "2027-11-26"]);
const SHUT = new Set([
  "2024-01-01", "2024-01-15", "2024-02-19", "2024-03-29", "2024-05-27", "2024-06-19", "2024-07-04", "2024-09-02", "2024-11-28", "2024-12-25",
  "2025-01-01", "2025-01-09", "2025-01-20", "2025-02-17", "2025-04-18", "2025-05-26", "2025-06-19", "2025-07-04", "2025-09-01", "2025-11-27", "2025-12-25",
  "2026-01-01", "2026-01-19", "2026-02-16", "2026-04-03", "2026-05-25", "2026-06-19", "2026-07-03", "2026-09-07", "2026-11-26", "2026-12-25",
  "2027-01-01", "2027-01-18", "2027-02-15", "2027-03-26", "2027-05-31", "2027-06-18", "2027-07-05", "2027-09-06", "2027-11-25", "2027-12-24",
]);
export const isTradingDay = (day: string): boolean => {
  const w = new Date(`${day}T12:00:00Z`).getUTCDay();
  return w > 0 && w < 6 && !SHUT.has(day);
};
export const addDay = (day: string, n = 1): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
export const nextTradingDay = (day: string): string => {
  let d = addDay(day);
  while (!isTradingDay(d)) d = addDay(d);
  return d;
};
/** `n` sessions after `day`. */
export const sessionsOn = (day: string, n: number): string => {
  let d = day;
  for (let i = 0; i < n; i++) d = nextTradingDay(d);
  return d;
};
export const stockOpen = (day: string): number => newYork(day, 9, 30);
export const stockClose = (day: string): number => (HALF.has(day) ? newYork(day, 13) : newYork(day, 16));

// ------------------------------------------------------------------ when each kind of input is public

/** A moment as the store keeps it: an ISO time, epoch milliseconds or seconds. A bare day is NOT a moment. */
export function momentOf(x: unknown): number | null {
  if (typeof x === "number" && Number.isFinite(x)) return x > 1e12 ? x : x > 1e9 ? x * 1000 : null;
  if (typeof x !== "string" || /^\d{4}-\d{2}-\d{2}$/.test(x)) return null;
  // A time with no zone would be read in this machine's own zone: it cannot be told.
  if (!/(Z|[+-]\d{2}:?\d{2})$/.test(x)) return null;
  const t = Date.parse(x);
  return Number.isFinite(t) ? t : null;
}
const isDay = (x: unknown): x is string => typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x) && Number.isFinite(Date.parse(`${x}T00:00:00Z`));

export type Input = {
  kind: InputKind;
  /** What it is, in the words a finding will use. */
  what: string;
  /** The day the figure is about, for kinds that are public a fixed time after a day. */
  day?: unknown;
  /** The source's own stamp, or when the site first saw it. */
  at?: unknown;
  /** The two stamps of a thing the source can back-date (news, calendars): published, and first seen by the site. */
  firstSeen?: unknown;
  /** Forecast runs: hours from the run's start to its publication. */
  delayHours?: number;
};

type KindRule = { publicIs: string; publicAt: (i: Input) => number | null };
const byDay = (f: (day: string) => number) => (i: Input): number | null => (isDay(i.day) ? f(i.day) : null);
const byStamp = (i: Input): number | null => momentOf(i.at);
const later = (a: number | null, b: number | null): number | null => (a == null || b == null ? null : Math.max(a, b));

export const KINDS = {
  close: { publicIs: "16:00 New York on its day, 13:00 on a half day", publicAt: byDay(stockClose) },
  open: { publicIs: "09:30 New York on its day", publicAt: byDay(stockOpen) },
  "commodity settle": { publicIs: "14:30 New York on its day (the latest of the pits' settlement times)", publicAt: byDay((d) => newYork(d, 14, 30)) },
  "vix close": { publicIs: "16:15 New York on its day, 13:15 on a half day", publicAt: byDay((d) => stockClose(d) + 15 * 60_000) },
  "coin day": { publicIs: "midnight UTC at the end of its day", publicAt: byDay((d) => Date.parse(`${d}T00:00:00Z`) + DAY) },
  filing: { publicIs: "the SEC's acceptance time; with only a filing day, 22:00 New York that day", publicAt: (i: Input) => byStamp(i) ?? byDay((d) => newYork(d, 22))(i) },
  restatement: { publicIs: "the acceptance time of the filing that carries the changed figure, never of the first one", publicAt: (i: Input) => byStamp(i) ?? byDay((d) => newYork(d, 22))(i) },
  "short interest": { publicIs: "when FINRA put the report out as the site first saw it; without that, seven sessions after the settlement day", publicAt: (i: Input) => byStamp(i) ?? byDay((d) => stockClose(sessionsOn(d, 7)))(i) },
  "short volume": { publicIs: "18:00 New York on its day", publicAt: byDay((d) => stockClose(d) + 2 * HOUR) },
  "futures positions": { publicIs: "Friday 15:30 New York for that week's Tuesday, a day or more later in a week with a holiday and weeks later in a government shutdown", publicAt: (i: Input) => byStamp(i) ?? byDay((d) => newYork(addDay(d, 3), 15, 30))(i) },
  "options volume": { publicIs: "after the close of its day (the clearing house's file is out that evening)", publicAt: (i: Input) => byStamp(i) ?? byDay((d) => stockClose(d) + 2 * HOUR)(i) },
  forecast: { publicIs: "the run's start plus the hours it takes to come out", publicAt: (i: Input) => { const t = byStamp(i); return t == null || !(Number(i.delayHours) >= 0) ? null : t + Number(i.delayHours) * HOUR; } },
  "station reading": { publicIs: "the reading's own stamp", publicAt: byStamp },
  "daily climate report": { publicIs: "the morning after its day, 06:00 New York at the earliest", publicAt: (i: Input) => byStamp(i) ?? byDay((d) => newYork(addDay(d), 6))(i) },
  quote: { publicIs: "the quote's own stamp", publicAt: byStamp },
  print: { publicIs: "the trade's own stamp", publicAt: byStamp },
  news: { publicIs: "the later of its published time and when the site first saw it", publicAt: (i: Input) => later(momentOf(i.at), momentOf(i.firstSeen)) },
  "game stats": { publicIs: "when the game is over: its start plus three hours at the least", publicAt: (i: Input) => { const t = byStamp(i); return t == null ? null : t + 3 * HOUR; } },
  "injury report": { publicIs: "the report's own stamp", publicAt: byStamp },
  calendar: { publicIs: "when the site first saw the date on the calendar, not the date itself", publicAt: (i: Input) => momentOf(i.firstSeen) },
  "company list": { publicIs: "the day the list was built", publicAt: byDay((d) => Date.parse(`${d}T00:00:00Z`)) },
  "index membership": { publicIs: "when the change was announced", publicAt: byStamp },
  settlement: { publicIs: "when the exchange wrote the result", publicAt: byStamp },
  "split-adjusted level": { publicIs: "a dollar line read on adjusted prices is known only once the last split in them has happened", publicAt: byDay(stockOpen) },
  "setting chosen": { publicIs: "the close of the last day used to choose it", publicAt: byDay(stockClose) },
  stored: { publicIs: "when the site stored it", publicAt: byStamp },
} satisfies Record<string, KindRule>;
export type InputKind = keyof typeof KINDS;

// ------------------------------------------------------------------ the check

export type Row = {
  id: string;
  /** When the row was written. */
  wroteAt: unknown;
  /** The moment it stands for when that is earlier: the price it is graded from, or the close of its session. */
  standsAt?: unknown;
  /** The first moment any part of its outcome could be known. A row written after it is a leak whatever it read. */
  outcomeFrom?: unknown;
  inputs: Input[];
};
export type Finding = { row: string; kind: InputKind | "row"; what: string; problem: "too late" | "time not known"; lateBySeconds: number | null; words: string };

const words = (s: number): string => (s >= 172_800 ? `${Math.round(s / 8640) / 10} days` : s >= 5400 ? `${Math.round(s / 360) / 10} hours` : `${Math.max(1, Math.round(s / 60))} minutes`);

/** Every input of a row that was not public at the row's moment, and every one whose time cannot be told. */
export function checkRow(row: Row): Finding[] {
  const out: Finding[] = [];
  const wrote = momentOf(row.wroteAt);
  const stands = row.standsAt == null ? wrote : momentOf(row.standsAt);
  if (wrote == null || stands == null) return [{ row: row.id, kind: "row", what: "the row's own moment", problem: "time not known", lateBySeconds: null, words: "the row's own moment cannot be told, so nothing in it can be checked" }];
  const moment = Math.min(wrote, stands);
  if (row.outcomeFrom != null) {
    const o = momentOf(row.outcomeFrom);
    if (o == null) out.push({ row: row.id, kind: "row", what: "when its outcome begins", problem: "time not known", lateBySeconds: null, words: "when its outcome begins cannot be told" });
    else if (wrote > o) out.push({ row: row.id, kind: "row", what: "when it was written", problem: "too late", lateBySeconds: (wrote - o) / 1000, words: `written ${words((wrote - o) / 1000)} after its outcome began` });
  }
  for (const i of row.inputs) {
    const rule: KindRule | undefined = KINDS[i.kind];
    const t = rule ? rule.publicAt(i) : null;
    if (t == null || !Number.isFinite(t)) out.push({ row: row.id, kind: i.kind, what: i.what, problem: "time not known", lateBySeconds: null, words: `${i.what}: when it became public cannot be told` });
    else if (t > moment) out.push({ row: row.id, kind: i.kind, what: i.what, problem: "too late", lateBySeconds: (t - moment) / 1000, words: `${i.what}: public ${words((t - moment) / 1000)} after the row's moment` });
  }
  return out;
}

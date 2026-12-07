// The Commodities tab's release strip (round 2, 2026-12-07): when the next weekly and monthly reports the tab shows
// come out, in US Eastern time. Pure: rules, not a read schedule, except WASDE, whose 2026 dates are copied in
// catalysts.ts from USDA's published table. Display only: a time, never a forecast of the figure.
//
// Rules used (each agency's usual schedule; holiday weeks can differ, and each line links the agency's own page):
//   EIA Weekly Petroleum Status Report: Wednesday 10:30 a.m.; Thursday 11:00 a.m. when a federal holiday falls on
//     the Monday, Tuesday or Wednesday of that week.
//   EIA Weekly Natural Gas Storage Report: Thursday 10:30 a.m.; Wednesday 12:00 p.m. when the Thursday is a federal
//     holiday; Thursday 12:00 p.m. when a holiday falls earlier in the week.
//   CFTC Commitments of Traders: Friday 3:30 p.m., positions as of that Tuesday; the next business day when the Friday
//     is a federal holiday.
//   USDA WASDE: 12:00 p.m. on the published dates (WASDE_TABLE); none listed after the last → "–".
import { easternToUtc } from "./outside/release-calendar.ts";
import { WASDE_TABLE } from "./catalysts.ts";

const DAY = 86400_000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const at = (y: number, m: number, d: number) => Date.UTC(y, m, d, 12);

/** The nth weekday (0 = Sunday) of a month; n = -1 for the last. */
function nthWeekday(y: number, m: number, wd: number, n: number): number {
  if (n > 0) {
    const first = at(y, m, 1);
    const off = (wd - new Date(first).getUTCDay() + 7) % 7;
    return first + (off + (n - 1) * 7) * DAY;
  }
  const last = at(y, m + 1, 0);
  const off = (new Date(last).getUTCDay() - wd + 7) % 7;
  return last - off * DAY;
}

/** A fixed-date holiday moved to Friday when it falls on Saturday and to Monday when it falls on Sunday. */
function observed(t: number): number {
  const wd = new Date(t).getUTCDay();
  return wd === 6 ? t - DAY : wd === 0 ? t + DAY : t;
}

/** US federal holidays observed in a year (5 U.S.C. 6103), as "YYYY-MM-DD". Pure. */
export function federalHolidays(year: number): Set<string> {
  const days = [
    observed(at(year, 0, 1)),
    nthWeekday(year, 0, 1, 3), // Martin Luther King Jr. Day
    nthWeekday(year, 1, 1, 3), // Washington's Birthday
    nthWeekday(year, 4, 1, -1), // Memorial Day
    observed(at(year, 5, 19)), // Juneteenth
    observed(at(year, 6, 4)),
    nthWeekday(year, 8, 1, 1), // Labor Day
    nthWeekday(year, 9, 1, 2), // Columbus Day
    observed(at(year, 10, 11)), // Veterans Day
    nthWeekday(year, 10, 4, 4), // Thanksgiving
    observed(at(year, 11, 25)),
  ];
  // New Year's Day of the next year observed on this year's December 31.
  const nextNy = observed(at(year + 1, 0, 1));
  if (new Date(nextNy).getUTCFullYear() === year) days.push(nextNy);
  return new Set(days.map(iso));
}

const isHoliday = (day: string) => federalHolidays(Number(day.slice(0, 4))).has(day);

/** The Monday (UTC noon) of the week holding `t`. */
const mondayOf = (t: number) => {
  const d = new Date(t);
  const noon = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 12);
  return noon - ((d.getUTCDay() + 6) % 7) * DAY;
};

export type Release = { id: "wpsr" | "wngsr" | "cot" | "wasde"; name: string; at: string | null; note: string; url: string };

export const EIA_WPSR_SCHEDULE = "https://www.eia.gov/petroleum/supply/weekly/schedule.php";
export const EIA_WNGSR_SCHEDULE = "https://ir.eia.gov/ngs/schedule.html";
export const CFTC_SCHEDULE = "https://www.cftc.gov/MarketReports/CommitmentsofTraders/ReleaseSchedule/index.htm";
export const USDA_WASDE_SCHEDULE = "https://www.usda.gov/oce/commodity/wasde";

/** The release time in a given week (Monday at UTC noon) by each rule, as UTC ms. */
function inWeek(id: "wpsr" | "wngsr" | "cot", monday: number): number {
  const day = (k: number) => iso(monday + k * DAY);
  if (id === "wpsr") {
    const late = [0, 1, 2].some((k) => isHoliday(day(k)));
    return late ? easternToUtc(day(3), 11, 0) : easternToUtc(day(2), 10, 30);
  }
  if (id === "wngsr") {
    if (isHoliday(day(3))) return easternToUtc(day(2), 12, 0);
    const late = [0, 1, 2].some((k) => isHoliday(day(k)));
    return easternToUtc(day(3), late ? 12 : 10, late ? 0 : 30);
  }
  let k = 4;
  while (isHoliday(day(k)) || [5, 6].includes(k % 7)) k++;
  return easternToUtc(day(k), 15, 30);
}

/** The next release of each report after `now`. Pure. */
export function nextReleases(now: number): Release[] {
  const next = (id: "wpsr" | "wngsr" | "cot") => {
    let mon = mondayOf(now);
    for (let i = 0; i < 3; i++, mon += 7 * DAY) {
      const t = inWeek(id, mon);
      if (t > now) return t;
    }
    return null;
  };
  const wpsr = next("wpsr");
  const wngsr = next("wngsr");
  const cot = next("cot");
  const wasdeDay = WASDE_TABLE.find((d) => easternToUtc(d, 12, 0) > now) ?? null;
  const tuesdayBefore = (t: number) => {
    const m = mondayOf(t);
    return iso(m + DAY);
  };
  return [
    { id: "wpsr", name: "EIA weekly petroleum (crude, gasoline, distillate stocks)", at: wpsr ? new Date(wpsr).toISOString() : null, note: "Wednesday 10:30 a.m. ET; Thursday 11:00 a.m. in a week with a federal holiday before it.", url: EIA_WPSR_SCHEDULE },
    { id: "wngsr", name: "EIA natural gas storage", at: wngsr ? new Date(wngsr).toISOString() : null, note: "Thursday 10:30 a.m. ET; moved in holiday weeks.", url: EIA_WNGSR_SCHEDULE },
    { id: "cot", name: "CFTC Commitments of Traders", at: cot ? new Date(cot).toISOString() : null, note: cot ? `Friday 3:30 p.m. ET, positions as of Tuesday ${tuesdayBefore(cot)}.` : "Friday 3:30 p.m. ET, positions as of Tuesday.", url: CFTC_SCHEDULE },
    { id: "wasde", name: "USDA WASDE (world crop supply and demand)", at: wasdeDay ? new Date(easternToUtc(wasdeDay, 12, 0)).toISOString() : null, note: wasdeDay ? "12:00 p.m. ET, from USDA's published dates." : "– (USDA's 2027 dates are not copied in yet; usda.gov refuses this site's reader, so the schedule is not read).", url: USDA_WASDE_SCHEDULE },
  ];
}

/** "Wed Dec 9, 10:30 AM ET" for a release time. */
export function easternWhen(isoTime: string | null): string {
  if (!isoTime) return "–";
  const t = Date.parse(isoTime);
  if (!Number.isFinite(t)) return "–";
  const s = new Date(t).toLocaleString("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  return `${s} ET`;
}

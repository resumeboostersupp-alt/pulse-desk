// The Bureau of Labor Statistics' release dates from FRED (sources round 3, 2026-12-08). www.bls.gov refused this
// site's reader, so its schedule pages and .ics file are never asked; FRED (api.stlouisfed.org, the owner's existing
// key) republishes each release's scheduled dates:
//   GET https://api.stlouisfed.org/fred/release/dates?release_id=<id>&api_key=…&file_type=json
//       &realtime_start=<today>&include_release_dates_with_no_data=true&sort_order=asc&limit=6
//     -> { release_dates: [{ release_id, date: "YYYY-MM-DD" }, …] }
// One request per release (five) every 12 hours. FRED gives the date only; the time shown is the release's standing
// time on BLS's published schedule (8:30 a.m. Eastern, JOLTS 10:00 a.m.), labelled as such. FRED's terms ask pages
// to say the product uses the FRED® API and is not endorsed by the St. Louis Fed; the panel says so.
import type { OutsideQuestion, OutsideRead } from "./types.ts";
import { easternToUtc } from "./release-calendar.ts";

export const FRED_RELEASE_DATES = "https://api.stlouisfed.org/fred/release/dates";
export const FRED_NOTICE = "This product uses the FRED® API but is not endorsed or certified by the Federal Reserve Bank of St. Louis.";

export type BlsRelease = { id: number; key: "cpi" | "jobs" | "ppi" | "jolts" | "eci"; name: string; time: string; page: string };
export const BLS_RELEASES: BlsRelease[] = [
  { id: 10, key: "cpi", name: "Consumer Price Index", time: "08:30", page: "https://fred.stlouisfed.org/release?rid=10" },
  { id: 50, key: "jobs", name: "Employment Situation (payrolls and the jobless rate)", time: "08:30", page: "https://fred.stlouisfed.org/release?rid=50" },
  { id: 46, key: "ppi", name: "Producer Price Index", time: "08:30", page: "https://fred.stlouisfed.org/release?rid=46" },
  { id: 192, key: "jolts", name: "Job Openings and Labor Turnover Survey", time: "10:00", page: "https://fred.stlouisfed.org/release?rid=192" },
  { id: 11, key: "eci", name: "Employment Cost Index", time: "08:30", page: "https://fred.stlouisfed.org/release?rid=11" },
];

/** The request without the key (the loader adds it inside the server's own request). */
export function fredDatesUrl(id: number, today: string): string {
  const q = new URLSearchParams({ release_id: String(id), file_type: "json", realtime_start: today, include_release_dates_with_no_data: "true", sort_order: "asc", limit: "6" });
  return `${FRED_RELEASE_DATES}?${q.toString()}`;
}

/** Whether FRED answered with a release-dates list at all (it may hold no date still to come). Pure. */
export function fredDatesAnswered(json: unknown): boolean {
  return Array.isArray((json as { release_dates?: unknown } | null)?.release_dates);
}

/** Scheduled dates on or after `today`, ascending. Pure. */
export function parseFredDates(json: unknown, id: number, today: string): string[] {
  const rows = (json as { release_dates?: unknown } | null)?.release_dates;
  if (!Array.isArray(rows)) return [];
  const out = new Set<string>();
  for (const r of rows as Array<Record<string, unknown>>) {
    if (Number(r?.release_id) !== id || typeof r.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(r.date) || r.date < today) continue;
    out.add(r.date);
  }
  return [...out].sort();
}

export type BlsDate = { key: BlsRelease["key"]; name: string; date: string; at: string; timeNote: string; page: string };

/** The next release of each, as a time in UTC from the Eastern standing time. Pure. */
export function nextBlsDates(dates: Partial<Record<BlsRelease["key"], string[]>>, now: number): BlsDate[] {
  const out: BlsDate[] = [];
  for (const r of BLS_RELEASES) {
    for (const d of dates[r.key] ?? []) {
      const [h, m] = r.time.split(":").map(Number);
      const ms = easternToUtc(d, h, m);
      if (!Number.isFinite(ms) || ms <= now) continue;
      const at = new Date(ms).toISOString();
      out.push({ key: r.key, name: r.name, date: d, at, timeNote: `${r.time === "10:00" ? "10:00" : "8:30"} a.m. Eastern is BLS's standing time for this release; the date is from FRED's copy of the schedule.`, page: r.page });
      break;
    }
  }
  return out.sort((a, b) => a.at.localeCompare(b.at));
}

/** Which release a question settles on: CPI or inflation, payrolls or the jobless rate, PPI, JOLTS. Pure. */
export function matchBlsRelease(q: Pick<OutsideQuestion, "title">): BlsRelease["key"] | null {
  const t = q.title ?? "";
  if (/\bppi\b|producer price/i.test(t)) return "ppi";
  if (/\bjolts\b|job openings/i.test(t)) return "jolts";
  if (/\bcpi(-u)?\b|consumer price|\binflation\b/i.test(t)) return "cpi";
  if (/\bunemployment rate\b|\bjobless rate\b|payrolls?\b|\bjobs report\b|\bjobs added\b|\bnfp\b/i.test(t)) return "jobs";
  return null;
}

export function blsDateRead(key: BlsRelease["key"], next: readonly BlsDate[], readAt: string): OutsideRead | null {
  const d = next.find((x) => x.key === key);
  if (!d) return null;
  const shown = new Date(d.at).toLocaleString("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  return {
    id: `bls-date-${key}`,
    source: "FRED (BLS release dates)",
    url: d.page,
    label: `Next ${d.name} release`,
    value: `${shown} ET`,
    detail: `${d.timeNote} When the figure comes out, not what it will be.`,
    asOf: readAt,
  };
}

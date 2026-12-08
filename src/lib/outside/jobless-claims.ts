// US weekly initial jobless claims from the Department of Labor's own claims database (oui.doleta.gov, the
// Employment and Training Administration's "Weekly Claims Data" page, no key): for each week, the seasonally adjusted
// count, its four-week average, the unadjusted count and the seasonal factor; the factors are published a year ahead.
// For Kalshi's "How many initial jobless claims will there be the week ending <date>?" (KXJOBLESSCLAIMS) and
// Polymarket's like questions: the latest figures in the database, the release day and time for the question's
// week, and the seasonal factor DOL will divide that week's raw count by.
//
// Context only. The questions settle on the "advance" seasonally adjusted figure in DOL's Thursday news release;
// this database holds the figures as later revised, and on 2026-12-02 it ran weeks behind the news release (its
// latest week was Oct 31 while the Nov 21 week had been released), which the read states whenever it is so.
// DOL's news release itself (www.dol.gov/ui/data.pdf) refused a script with HTTP 403 on 2026-12-02 and FRED did not
// answer; neither is read. One request (the database's XML output for this year and last), kept for 3 hours.
import { politeFetch } from "../polite-fetch.ts";
import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";
import { bandsHolding, STATES } from "./gas-prices.ts";

const REPORT = "https://oui.doleta.gov/unemploy/wkclaims/report.asp";
export const PAGE_URL = "https://oui.doleta.gov/unemploy/claims.asp";
const HEADERS = { "User-Agent": "PulseDesk/1.0", Accept: "application/xml, text/xml", "Content-Type": "application/x-www-form-urlencoded" };
const CACHE_MS = 3 * 3600_000;
const DAY = 86_400_000;

export type ClaimsWeek = { weekEnded: string; sa: number | null; sa4: number | null; nsa: number | null; factor: number | null };

const n = (s: string | undefined): number | null => {
  const t = (s ?? "").replace(/&#160;|&nbsp;/g, "").replace(/,/g, "").trim();
  if (!t) return null;
  const v = Number(t);
  return Number.isFinite(v) ? v : null;
};

/** Every week in the XML output, oldest first: initial claims only. Weeks still to come carry only the seasonal factor. */
export function parseClaimsXml(xml: string): ClaimsWeek[] {
  if (typeof xml !== "string" || !/<week>/.test(xml)) return [];
  const out: ClaimsWeek[] = [];
  for (const m of xml.matchAll(/<week>([\s\S]*?)<\/week>/g)) {
    const w = m[1];
    const d = w.match(/<weekEnded>(\d\d)\/(\d\d)\/(\d{4})<\/weekEnded>/);
    const ic = w.match(/<InitialClaims>([\s\S]*?)<\/InitialClaims>/)?.[1];
    if (!d || !ic) continue;
    const tag = (t: string) => n(ic.match(new RegExp(`<${t}>([^<]*)</${t}>`))?.[1]);
    out.push({ weekEnded: `${d[3]}-${d[1]}-${d[2]}`, sa: tag("SA"), sa4: tag("SA4WK"), nsa: tag("NSA"), factor: tag("SF") });
  }
  return out.sort((a, b) => a.weekEnded.localeCompare(b.weekEnded));
}

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

/** The Saturday a "week ending <Mon D, YYYY>" names, as YYYY-MM-DD; the year falls back to the question's closing year. */
export function weekEndingIn(text: string, fallbackYear: number): string | null {
  const m = (text ?? "").match(/week ending (?:on )?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? (\d{1,2})(?:st|nd|rd|th)?(?:,? (\d{4}))?/i);
  if (!m) return null;
  const y = m[3] ? Number(m[3]) : fallbackYear;
  const iso = `${y}-${String(MONTHS[m[1].toLowerCase()]).padStart(2, "0")}-${m[2].padStart(2, "0")}`;
  const t = Date.parse(`${iso}T00:00:00Z`);
  if (!Number.isFinite(t) || new Date(t).getUTCDay() !== 6) return null;
  return iso;
}

/** Federal holidays that move a Thursday release: Thanksgiving, Christmas, New Year's Day, Independence Day, Juneteenth. */
function isThursdayHoliday(iso: string): boolean {
  const d = new Date(`${iso}T12:00:00Z`);
  const mo = d.getUTCMonth() + 1;
  const day = d.getUTCDate();
  if (mo === 11 && day >= 22 && day <= 28) return true;
  return (mo === 12 && day === 25) || (mo === 1 && day === 1) || (mo === 7 && day === 4) || (mo === 6 && day === 19);
}

/** The usual release day of a week's advance figure: the Thursday five days after the Saturday, a day earlier when that Thursday is a federal holiday. */
export function releaseDay(weekEnded: string): string {
  const thu = new Date(Date.parse(`${weekEnded}T12:00:00Z`) + 5 * DAY).toISOString().slice(0, 10);
  return isThursdayHoliday(thu) ? new Date(Date.parse(`${thu}T12:00:00Z`) - DAY).toISOString().slice(0, 10) : thu;
}

/** The latest week whose advance figure should be out by `now` (released at 8:30 a.m. Eastern; taken as 13:30 UTC). */
export function latestReleasedWeek(now: number): string {
  const d = new Date(now);
  let sat = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - ((d.getUTCDay() + 1) % 7) * DAY;
  for (let i = 0; i < 3; i++) {
    const rel = Date.parse(`${releaseDay(new Date(sat).toISOString().slice(0, 10))}T13:30:00Z`);
    if (rel <= now) return new Date(sat).toISOString().slice(0, 10);
    sat -= 7 * DAY;
  }
  return new Date(sat).toISOString().slice(0, 10);
}

export type ClaimsQuestion = { week: string | null };

/**
 * Whether a question is about the US weekly count of initial jobless claims. Strict: the title names initial (or
 * jobless) claims; continuing claims, a state, other countries and anything but one week's count or the latest
 * release are refused.
 */
export function matchClaimsQuestion(q: Pick<OutsideQuestion, "title" | "rules" | "closesAt">, now: number): ClaimsQuestion | null {
  const title = q.title ?? "";
  if (!/\b(?:initial (?:jobless |unemployment )?claims|jobless claims|unemployment claims)\b/i.test(title)) return null;
  if (/continu(?:ing|ed)|insured unemployment|\bstate\b|canada|\buk\b|australia|average|4-week|four-week|by (?:end of|year)|in 20\d\d\??$|highest|lowest|\bhit\b|\breach\b/i.test(title) || STATES.test(title)) return null;
  const year = new Date(q.closesAt ?? now).getUTCFullYear();
  const week = weekEndingIn(title, year) ?? weekEndingIn(q.rules ?? "", year);
  if (!week && !/this week|next week|\bweekly\b|thursday/i.test(title)) return null;
  return { week };
}

const fmt = (v: number) => Math.round(v).toLocaleString("en-US");
const md = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/** The read for a matched question. Null when the database has no week with a figure. Pure. */
export function buildClaimsRead(q: OutsideQuestion, m: ClaimsQuestion, weeks: ClaimsWeek[], now: number): OutsideRead | null {
  const done = weeks.filter((w) => w.sa != null);
  const last = done[done.length - 1];
  if (!last) return null;
  const prev = done[done.length - 2] ?? null;
  const parts = [`${fmt(last.sa!)} for the week ending ${md(last.weekEnded)} (seasonally adjusted)`];
  if (last.sa4 != null) parts.push(`four-week average ${fmt(last.sa4)}`);
  if (prev) parts.push(`the week before ${fmt(prev.sa!)}`);
  const expected = latestReleasedWeek(now);
  const behind = Math.round((Date.parse(expected) - Date.parse(last.weekEnded)) / (7 * DAY));
  const stale = behind > 0 ? `This database runs ${behind} week${behind === 1 ? "" : "s"} behind DOL's weekly news release: the figure for the week ending ${md(expected)} is already out but not here. ` : "";
  let target = "";
  if (m.week) {
    const row = weeks.find((w) => w.weekEnded === m.week);
    const rel = releaseDay(m.week);
    target = `The question's week (ending ${md(m.week)}) is normally reported on ${md(rel)} at 8:30 a.m. Eastern. `;
    if (row?.sa != null) target += `This database already has it: ${fmt(row.sa)}, as later revised (the question takes the first, "advance" figure). `;
    else if (row?.factor != null) {
      target += `DOL's seasonal factor for that week is ${row.factor}: the raw count of claims filed is divided by ${(row.factor / 100).toFixed(3)} to give the adjusted figure, so a factor above 100 means more claims are normally filed that week than in an average one. `;
    }
  }
  const { parsed, holding } = bandsHolding(last.sa!, q.outcomes ?? []);
  const where = parsed ? (holding.length ? `The latest figure here is in "${holding.join('", "')}". ` : "The latest figure here is in none of this question's ranges as listed. ") : "";
  return {
    id: "dol-jobless-claims",
    source: "US Department of Labor (weekly claims data)",
    url: PAGE_URL,
    label: "US initial jobless claims: first-time applications for unemployment benefits, per week",
    value: parts.join("; "),
    detail:
      `${stale}${target}${where}` +
      `"Seasonally adjusted" means the raw count is scaled for the usual pattern of the year (holidays, school terms, year-end layoffs), and the four-week average smooths out one-off weeks. Last week's level is the best plain guide to the next, but a single week often moves by 10,000 or more.`,
    asOf: new Date(now).toISOString(),
  };
}

let cache: { at: number; weeks: ClaimsWeek[] } | null = null;

/** This year's and last year's national weeks, read at most once every 3 hours. Never throws: a failure gives []. */
export async function loadClaims(now: number): Promise<ClaimsWeek[]> {
  if (cache && now - cache.at < CACHE_MS) return cache.weeks;
  try {
    const y = new Date(now).getUTCFullYear();
    const body = new URLSearchParams({ level: "us", final_yr: String(y + 1), strtdate: String(y - 1), enddate: String(y), filetype: "xml" });
    const res = await politeFetch(REPORT, { method: "POST", headers: HEADERS, body: body.toString(), signal: AbortSignal.timeout(8000) });
    if (res.status !== 200 || !/xml/i.test(res.headers.get("content-type") ?? "")) return [];
    const weeks = parseClaimsXml(await res.text());
    if (weeks.some((w) => w.sa != null)) cache = { at: now, weeks };
    return weeks;
  } catch {
    return [];
  }
}

export const joblessClaimsReader: OutsideReader = async (question, now) => {
  try {
    const m = matchClaimsQuestion(question, now);
    if (!m) return [];
    const read = buildClaimsRead(question, m, await loadClaims(now), now);
    return read ? [read] : [];
  } catch {
    return [];
  }
};

export default joblessClaimsReader;

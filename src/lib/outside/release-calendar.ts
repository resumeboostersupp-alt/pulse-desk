// When the figure a US economic question settles on is published, from the agencies' own schedules:
//   - the Bureau of Economic Analysis's releases (GDP, personal income and outlays with PCE, international trade) from
//     FRED's copy of their dates, kept by the collector (src21/bea-fred.ts; BEA's own site asks programs to stay out);
//   - the Census Bureau's economic indicator calendar (https://www.census.gov/economic-indicators/calendar-listview.html,
//     and -2026.html for this year), which also names the period each release covers: retail sales, housing starts
//     and permits, new home sales, durable goods;
//   - the Federal Reserve's FOMC meeting calendar, held below as a table (the statement comes at 2:00 p.m. Eastern on
//     a meeting's last day).
// The Bureau of Labor Statistics' schedule pages (CPI, jobs, unemployment, PPI) refused this machine on 2026-12-01
// (www.bls.gov answered 403), so BLS releases are not covered; the question's own rules usually state that date.
// Context only, never a chance. Requests per question: at most 2 (one or two Census pages; BEA and FOMC none).

import { politeFetch } from "../polite-fetch.ts";
import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";
import { isFedDecisionQuestion, parseMeeting } from "./fed-futures.ts";
import { releasePage } from "../src21/bea-fred.ts";

const UA = { "User-Agent": "PulseDesk/1.0" };
// The Census Bureau's newest calendar lives at the yearless address (on 2026-12-01 that was already 2027's), and
// earlier years at "-YYYY.html" ("-2027.html" then answered with a page holding no calendar rows). Which year the
// yearless page holds is not fixed, so both are tried and a row must name the question's period.
const CENSUS_PAGES = (year: number) => [
  "https://www.census.gov/economic-indicators/calendar-listview.html",
  `https://www.census.gov/economic-indicators/calendar-listview-${year}.html`,
];
const FOMC_PAGE = "https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm";

// ---------------------------------------------------------------------------------------------------------------
// FOMC calendar.
// ---------------------------------------------------------------------------------------------------------------

/**
 * Scheduled FOMC meetings for 2026 and 2027, as published on https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm
 * (read 2026-12-01; "Last Update: November 18, 2026"). `decision` is the last day of the meeting, when the statement
 * is released at 2:00 p.m. Eastern. `projections` marks meetings with a Summary of Economic Projections (an asterisk
 * on the page). The Board notes each date is tentative until confirmed at the meeting before it. The October 2027
 * meeting carries the page's note "Monetary Policy Strategy Meeting".
 */
export const FOMC_MEETINGS: ReadonlyArray<{ start: string; decision: string; projections: boolean; note?: string }> = [
  { start: "2026-01-27", decision: "2026-01-28", projections: false },
  { start: "2026-03-17", decision: "2026-03-18", projections: true },
  { start: "2026-04-28", decision: "2026-04-29", projections: false },
  { start: "2026-06-16", decision: "2026-06-17", projections: true },
  { start: "2026-07-28", decision: "2026-07-29", projections: false },
  { start: "2026-09-15", decision: "2026-09-16", projections: true },
  { start: "2026-10-27", decision: "2026-10-28", projections: false },
  { start: "2026-12-08", decision: "2026-12-09", projections: true },
  { start: "2027-01-26", decision: "2027-01-27", projections: false },
  { start: "2027-03-16", decision: "2027-03-17", projections: false },
  { start: "2027-04-27", decision: "2027-04-28", projections: false },
  { start: "2027-06-08", decision: "2027-06-09", projections: false },
  { start: "2027-07-27", decision: "2027-07-28", projections: false },
  { start: "2027-09-14", decision: "2027-09-15", projections: false },
  { start: "2027-10-26", decision: "2027-10-27", projections: false, note: "Monetary Policy Strategy Meeting" },
  { start: "2027-11-16", decision: "2027-11-17", projections: false },
];

/** Converts a New York wall-clock time on a day to a UTC moment. */
export function easternToUtc(day: string, hour: number, minute: number): number {
  const guess = Date.parse(`${day}T00:00:00Z`) + (hour + 5) * 3600000 + minute * 60000;
  // New York is UTC-5 in winter and UTC-4 in summer: read the wall clock the guess gives and correct by the gap.
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(guess));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const shown = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"));
  const wanted = Date.parse(`${day}T00:00:00Z`) + hour * 3600000 + minute * 60000;
  return guess + (wanted - shown);
}

export type FomcDecision = { start: string; decision: string; statementAt: string; projections: boolean; note?: string };

function asDecision(m: (typeof FOMC_MEETINGS)[number]): FomcDecision {
  return { ...m, statementAt: new Date(easternToUtc(m.decision, 14, 0)).toISOString() };
}

/**
 * The next scheduled FOMC decision whose 2:00 p.m. Eastern statement is after `now`, or null beyond the table.
 * For fed-futures.ts, when a question's rules give no decision date: take the meeting in the question's month,
 * `fomcDecisionInMonth(year, month0)`, and use its `decision` day as the day `d` in the futures formula.
 */
export function nextFomcDecision(now: number): FomcDecision | null {
  for (const m of FOMC_MEETINGS) if (easternToUtc(m.decision, 14, 0) > now) return asDecision(m);
  return null;
}

/** The FOMC meeting whose decision falls in a month (month0 = 0 for January), or null. */
export function fomcDecisionInMonth(year: number, month0: number): FomcDecision | null {
  const key = `${year}-${String(month0 + 1).padStart(2, "0")}-`;
  const m = FOMC_MEETINGS.find((x) => x.decision.startsWith(key));
  return m ? asDecision(m) : null;
}

// ---------------------------------------------------------------------------------------------------------------
// Agency schedules.
// ---------------------------------------------------------------------------------------------------------------

/** BEA's release-dates file: release name -> release moments (ISO, UTC), sorted and de-duplicated. */
export function parseBeaDates(json: unknown): Map<string, string[]> | null {
  if (!json || typeof json !== "object" || Array.isArray(json)) return null;
  const out = new Map<string, string[]>();
  for (const [name, v] of Object.entries(json as Record<string, unknown>)) {
    const list = (v as { release_dates?: unknown })?.release_dates;
    if (!Array.isArray(list)) continue;
    const ms = [...new Set(list.filter((x): x is string => typeof x === "string").map((x) => Date.parse(x)).filter(Number.isFinite))].sort((a, b) => a - b);
    if (ms.length) out.set(name, ms.map((x) => new Date(x).toISOString()));
  }
  return out.size ? out : null;
}

export type CensusRow = { name: string; at: string; period: string };

/** Rows of a Census economic-indicator calendar page: indicator, release moment (UTC ISO) and period covered. */
export function parseCensusCalendar(html: string): CensusRow[] {
  const out: CensusRow[] = [];
  if (typeof html !== "string") return out;
  const strip = (s: string) => s.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#39;|&rsquo;/g, "'").replace(/\s+/g, " ").trim();
  for (const tr of html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
    const key = tr[1].match(/sorttable_customkey="(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})"/);
    if (!key) continue;
    const cells = [...tr[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((c) => strip(c[1]));
    if (cells.length < 4) continue;
    const day = `${key[1]}-${key[2]}-${key[3]}`;
    out.push({ name: cells[0], at: new Date(easternToUtc(day, Number(key[4]), Number(key[5]))).toISOString(), period: cells[3] });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Which release a question settles on.
// ---------------------------------------------------------------------------------------------------------------

export type Release =
  | { agency: "bea"; series: "Gross Domestic Product"; quarter: { year: number; q: number }; estimate: 1 | 2 | 3; what: string }
  | { agency: "bea"; series: "Personal Income and Outlays" | "U.S. International Trade in Goods and Services"; month: { year: number; m0: number }; what: string }
  | { agency: "census"; series: string; period: string; what: string }
  | { agency: "fomc"; meeting: FomcDecision; what: string };

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const MONTH_NAMES = MONTHS.map((m) => m[0].toUpperCase() + m.slice(1));
const QUARTER_WORDS = ["First", "Second", "Third", "Fourth"];
const OTHER_COUNTRY =
  /\bu\.k\.|\b(canada|canadian|uk|britain|british|england|euro ?zone|euro area|europe|eu|germany|german|france|french|italy|spain|japan|japanese|china|chinese|india|brazil|mexico|argentina|turkey|russia|korea|australia|switzerland|south africa)\b/i;
const NOT_US_RULES = /\b(statistics canada|office for national statistics|\bons\b|eurostat|destatis|cabinet office|national bureau of statistics|ibge|inegi|indec)\b/i;
const SPAN = /\bby (the )?(end|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)|\bbefore\b|\bany month\b|\bat any point\b|\bhow many\b|\bin a row\b|\bconsecutive\b/i;

/** "November 2026" in the text, as a month; null when none or more than one month-year is named. */
export function monthYearIn(text: string): { year: number; m0: number } | null {
  const found = new Set<string>();
  for (const m of text.matchAll(/\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+(20\d\d)\b/gi)) {
    const m0 = MONTHS.findIndex((x) => x.startsWith(m[1].toLowerCase().slice(0, 3)));
    found.add(`${m[2]}-${m0}`);
  }
  if (found.size !== 1) return null;
  const [y, m0] = [...found][0].split("-").map(Number);
  return { year: y, m0 };
}

/** "Q4 2026" / "fourth quarter of 2026" in the text, or null. */
export function quarterIn(text: string): { year: number; q: number } | null {
  const a = text.match(/\bQ([1-4])\s*(?:of\s+)?'?(20\d\d|\d\d)\b/i);
  if (a) return { q: Number(a[1]), year: a[2].length === 2 ? 2000 + Number(a[2]) : Number(a[2]) };
  const b = text.match(/\b(first|second|third|fourth)[- ]quarter(?: of)?,?\s+(20\d\d)\b/i);
  if (b) return { q: QUARTER_WORDS.findIndex((w) => w.toLowerCase() === b[1].toLowerCase()) + 1, year: Number(b[2]) };
  return null;
}

/** The scheduled release a US economic question settles on, or null when it is not plainly one. */
export function matchRelease(q: OutsideQuestion, now: number): Release | null {
  const title = q.title ?? "";
  const rules = q.rules ?? "";
  const both = `${title} ${rules}`;
  if (isFedDecisionQuestion(q)) {
    const meeting = parseMeeting(q, now);
    const m = meeting ? fomcDecisionInMonth(meeting.year, meeting.month) : null;
    return m ? { agency: "fomc", meeting: m, what: "the Federal Reserve's rate decision" } : null;
  }
  if (OTHER_COUNTRY.test(title) || NOT_US_RULES.test(rules)) return null;
  if (SPAN.test(title)) return null;
  // Annual figures and "recession" questions span many releases.
  if (/\bannual\b|\brecession\b|\bin 20\d\d\??$/i.test(title)) return null;
  if (/\b(gdp|gross domestic product)\b/i.test(title)) {
    const quarter = quarterIn(title) ?? quarterIn(rules);
    if (!quarter) return null;
    const estimate = /\bthird estimate\b/i.test(both) ? 3 : /\bsecond estimate\b/i.test(both) ? 2 : 1;
    return { agency: "bea", series: "Gross Domestic Product", quarter, estimate, what: `GDP for ${QUARTER_WORDS[quarter.q - 1].toLowerCase()} quarter ${quarter.year} (${["advance", "second", "third"][estimate - 1]} estimate)` };
  }
  const month = monthYearIn(title) ?? monthYearIn(rules);
  if (!month) return null;
  const monthName = `${MONTH_NAMES[month.m0]} ${month.year}`;
  if (/\b(pce|personal consumption expenditures?|personal income|personal spending|consumer spending)\b/i.test(title)) {
    return { agency: "bea", series: "Personal Income and Outlays", month, what: `personal income and outlays (including the PCE price index) for ${monthName}` };
  }
  if (/\b(trade (deficit|balance|gap)|exports|imports)\b/i.test(title)) {
    return { agency: "bea", series: "U.S. International Trade in Goods and Services", month, what: `international trade in goods and services for ${monthName}` };
  }
  const census: Array<[RegExp, string, string]> = [
    [/\bretail sales\b/i, "Advance Monthly Sales for Retail and Food Services", "retail sales"],
    [/\b(housing starts|building permits)\b/i, "New Residential Construction", "housing starts and building permits"],
    [/\bnew home sales\b/i, "New Residential Sales", "new home sales"],
    [/\bdurable goods\b/i, "Advance Report on Durable Goods", "durable goods orders"],
  ];
  for (const [re, series, label] of census) {
    if (re.test(title)) return { agency: "census", series, period: monthName, what: `${label} for ${monthName}` };
  }
  return null;
}

/** The release moment for a BEA release: the rules' named day when the series has a release that day, else by lag. */
export function pickBeaRelease(dates: string[], r: Extract<Release, { agency: "bea" }>, rulesDays: string[]): { at: string; byRules: boolean } | null {
  for (const d of rulesDays) {
    const hit = dates.find((x) => x.slice(0, 10) === d || new Date(Date.parse(x)).toLocaleDateString("en-CA", { timeZone: "America/New_York" }) === d);
    if (hit) return { at: hit, byRules: true };
  }
  let after: number;
  let nth = 1;
  if ("quarter" in r) {
    after = Date.UTC(r.quarter.year, r.quarter.q * 3, 0) + 20 * 86400000;
    nth = r.estimate;
  } else {
    const end = Date.UTC(r.month.year, r.month.m0 + 1, 0);
    after = end + (r.series === "Personal Income and Outlays" ? 20 : 28) * 86400000;
  }
  const later = dates.filter((x) => Date.parse(x) > after);
  const at = later[nth - 1];
  return at ? { at, byRules: false } : null;
}

/** Days named in the rules, as "YYYY-MM-DD" (only with a year: "December 23, 2026"). */
export function rulesDays(rules: string): string[] {
  const out: string[] = [];
  for (const m of (rules ?? "").matchAll(/\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(20\d\d)\b/gi)) {
    const m0 = MONTHS.findIndex((x) => x.startsWith(m[1].toLowerCase().slice(0, 3)));
    out.push(`${m[3]}-${String(m0 + 1).padStart(2, "0")}-${String(Number(m[2])).padStart(2, "0")}`);
  }
  return out;
}

/** "Wednesday, December 23, 2026 at 8:30 a.m. Eastern" for a UTC moment. */
export function easternText(iso: string): string {
  const d = new Date(iso);
  const day = d.toLocaleDateString("en-US", { timeZone: "America/New_York", weekday: "long", month: "long", day: "numeric", year: "numeric" });
  const time = d.toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" }).replace("AM", "a.m.").replace("PM", "p.m.");
  return `${day} at ${time} Eastern`;
}

function easternDay(iso: string): string {
  return new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
}

export function buildReleaseRead(args: { release: Release; at: string; url: string; source: string; byRules: boolean | null; rules: string; now: number }): OutsideRead | null {
  const { release, at, url, source, byRules, rules, now } = args;
  if (Date.parse(at) <= now) return null;
  const days = rulesDays(rules);
  const clash = days.length > 0 && !days.includes(easternDay(at)) && byRules === false;
  const how =
    release.agency === "bea"
      ? byRules
        ? "FRED's copy of BEA's schedule has this release on the day the question's rules name."
        : "FRED's copy of BEA's schedule does not say which period each date covers, so this is matched by the usual gap between a period's end and its release."
      : release.agency === "census"
        ? "The Census Bureau's calendar names the period each release covers."
        : `The Federal Reserve's calendar has this meeting on ${release.meeting.start} and ${release.meeting.decision}; the statement comes at 2:00 p.m. Eastern on the last day${release.meeting.projections ? ", with the committee's economic projections" : ""}. The Fed notes each date is tentative until confirmed at the meeting before.`;
  const clashText = clash ? ` The question's rules name a different day (${days.map((d) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" })).join(", ")}): check both.` : "";
  return {
    id: "release-calendar",
    source,
    url,
    label: release.agency === "fomc" ? "When the Fed announces this decision" : "When this figure is published",
    value: easternText(at),
    detail: `${release.agency === "fomc" ? "The decision" : `The figure (${release.what})`} is scheduled for ${easternText(at)}. ${how}${clashText}${release.agency === "bea" ? " FRED gives the day; 8:30 a.m. is BEA's standing time." : ""} Schedules can move, for example during a government shutdown; this says when, not what.`,
    asOf: new Date(now).toISOString(),
  };
}

// Schedules change rarely: each page is kept in memory for six hours, and questions read at once share a request.
const pages = new Map<string, { at: number; text: Promise<string | null> }>();
const KEEP_MS = 6 * 3600000;

async function getText(url: string): Promise<string | null> {
  const hit = pages.get(url);
  if (hit && Date.now() - hit.at < KEEP_MS) return hit.text;
  const text = (async () => {
    try {
      const res = await politeFetch(url, { headers: UA, signal: AbortSignal.timeout(8000) });
      if (res.status !== 200) return null;
      return await res.text();
    } catch {
      return null;
    }
  })();
  pages.set(url, { at: Date.now(), text });
  // A failure is not kept: the next question may try again.
  void text.then((t) => {
    if (t === null && pages.get(url)?.text === text) pages.delete(url);
  });
  return text;
}

export const readReleaseCalendar: OutsideReader = async (question, now) => {
  try {
    const closes = question.closesAt ? Date.parse(question.closesAt) : NaN;
    if (Number.isFinite(closes) && closes <= now) return [];
    const release = matchRelease(question, now);
    if (!release) return [];
    if (release.agency === "fomc") {
      const read = buildReleaseRead({ release, at: release.meeting.statementAt, url: FOMC_PAGE, source: "Federal Reserve (FOMC calendar)", byRules: null, rules: "", now });
      return read ? [read] : [];
    }
    if (release.agency === "bea") {
      const { keptBeaMoments } = await import("../src21/feeds.server.ts");
      const dates = (await keptBeaMoments({ now }))?.[release.series];
      if (!dates) return [];
      const pick = pickBeaRelease(dates, release, rulesDays(question.rules));
      if (!pick) return [];
      const read = buildReleaseRead({ release, at: pick.at, url: releasePage(release.series), source: "FRED (BEA release dates)", byRules: pick.byRules, rules: question.rules, now });
      return read ? [read] : [];
    }
    // Census: these releases come out within about two months of the period, so a December period is released the
    // next year and any other month the same year. At most two pages.
    const m = release.period.match(/^(\w+) (\d{4})$/);
    if (!m) return [];
    const releaseYear = Number(m[2]) + (m[1] === "December" ? 1 : 0);
    for (const url of CENSUS_PAGES(releaseYear)) {
      const html = await getText(url);
      if (!html) continue;
      const row = parseCensusCalendar(html).find((r) => r.name.startsWith(release.series) && r.period === release.period);
      if (!row) continue;
      const read = buildReleaseRead({ release, at: row.at, url, source: "US Census Bureau (economic indicator calendar)", byRules: null, rules: question.rules, now });
      return read ? [read] : [];
    }
    return [];
  } catch {
    return [];
  }
};

export default readReleaseCalendar;

// When the next figure comes out, for the published figures shown on the Macro tab. No new host: everything here is
// asked of readers the site already has.
//   - Weekly jobless claims: the Labor Department's usual rule, from jobless-claims.ts (the Thursday after the week
//     ends at 8:30 a.m. Eastern, a day earlier when that Thursday is a federal holiday). A rule, not a read schedule.
//   - Bureau of Economic Analysis (personal income and spending with the PCE price index, and GDP): its own schedule
//     file, through release-calendar.ts's reader. That reader answers per question, so it is asked with a plain
//     question naming the period; it matches a date to a period by the usual gap between the two, and says so.
//   - Bureau of Labor Statistics (CPI, unemployment, payrolls): release-calendar.ts holds no BLS schedule (the BLS
//     schedule page refused the site's reader), so no time is given for those. NO_BLS_SCHEDULE says so in plain words.
// Display only: a time, never a forecast of the figure.

import type { OutsideQuestion, OutsideReader } from "./types.ts";
import { latestReleasedWeek, releaseDay } from "./jobless-claims.ts";
import { easternToUtc } from "./release-calendar.ts";

const DAY = 86_400_000;
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const QUARTER_WORDS = ["first", "second", "third", "fourth"];

export const NO_BLS_SCHEDULE = "The Bureau of Labor Statistics' release schedule is not read by this site (its schedule page refuses automated readers), so the next release time is not shown.";

export type ClaimsRelease = { /** The Saturday the week ends. */ weekEnded: string; /** The release moment (ISO, UTC). */ at: string };

/** The next weekly claims release still to come: which week it covers and when, by the Labor Department's usual rule. */
export function nextClaimsRelease(now: number): ClaimsRelease | null {
  if (!Number.isFinite(now)) return null;
  let week = Date.parse(`${latestReleasedWeek(now)}T00:00:00Z`) + 7 * DAY;
  for (let i = 0; i < 3; i++) {
    const weekEnded = new Date(week).toISOString().slice(0, 10);
    const at = easternToUtc(releaseDay(weekEnded), 8, 30);
    if (Number.isFinite(at) && at > now) return { weekEnded, at: new Date(at).toISOString() };
    week += 7 * DAY;
  }
  return null;
}

export type ReleaseLine = {
  id: "pce" | "gdp";
  /** What is released, in plain words. */
  name: string;
  /** The period the release most likely covers, e.g. "November 2026". */
  period: string;
  /** The day and time as the schedule reader writes it: "Wednesday, December 23, 2026 at 8:30 a.m. Eastern". */
  when: string;
  /** The same moment as an ISO time, when the words could be read back; lets a kept line be dropped once it has passed. */
  at: string | null;
  source: string;
  url: string;
};

/** Reads "Wednesday, December 23, 2026 at 8:30 a.m. Eastern" back into a moment (ISO, UTC). Null when it is not in that form. */
export function parseEasternText(text: string): string | null {
  const m = (text ?? "").match(/\b([A-Z][a-z]+) (\d{1,2}), (\d{4}) at (\d{1,2}):(\d{2})\s*([ap])\.?m\.? Eastern/);
  if (!m) return null;
  const month = MONTH_NAMES.indexOf(m[1]);
  const hour12 = Number(m[4]);
  if (month < 0 || hour12 < 1 || hour12 > 12 || Number(m[5]) > 59) return null;
  const hour = (hour12 % 12) + (m[6] === "p" ? 12 : 0);
  const day = `${m[3]}-${String(month + 1).padStart(2, "0")}-${m[2].padStart(2, "0")}`;
  if (!Number.isFinite(Date.parse(`${day}T00:00:00Z`))) return null;
  const at = easternToUtc(day, hour, Number(m[5]));
  return Number.isFinite(at) ? new Date(at).toISOString() : null;
}

const ask = (title: string, rules = ""): OutsideQuestion => ({ venue: "pulse-desk", title, category: "economics", closesAt: null, rules, outcomes: [] });

/** From this day of a month on, last month's personal-income release is the one usually still ahead or just out. */
export const PCE_LATE_DAY = 20;

/**
 * The months whose personal-income release may still be ahead, earliest first, two of them (so a schedule that was not
 * read costs at most two questions). Before the 20th: two months back, then last month (a late release is still
 * found). From the 20th: last month, then this month. e2e5: the release for month M comes out late in month M+1
 * (2026-12-23 for November), and from then until the month ended both months asked about were past, so the Macro
 * tab showed no BEA release time at all and GDP was never asked (live 12-25: the section 2 days late, 0% of the day).
 */
export function pceCandidates(now: number): Array<{ period: string; question: OutsideQuestion }> {
  const d = new Date(now);
  const backs = d.getUTCDate() >= PCE_LATE_DAY ? [1, 0] : [2, 1];
  return backs.map((back) => {
    const m = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - back, 1));
    const period = `${MONTH_NAMES[m.getUTCMonth()]} ${m.getUTCFullYear()}`;
    return { period, question: ask(`PCE price index for ${period}`) };
  });
}

/** GDP releases that may still be ahead, earliest first: the three estimates of each of the last two quarters, then the first of this one. */
export function gdpCandidates(now: number): Array<{ period: string; question: OutsideQuestion }> {
  const d = new Date(now);
  const out: Array<{ period: string; question: OutsideQuestion }> = [];
  const thisQuarter = d.getUTCFullYear() * 4 + Math.floor(d.getUTCMonth() / 3);
  for (const back of [2, 1, 0]) {
    const index = thisQuarter - back;
    const year = Math.floor(index / 4);
    const q = (index % 4) + 1;
    for (const [n, word] of [[1, "advance"], [2, "second"], [3, "third"]] as Array<[number, string]>) {
      if (back === 0 && n > 1) continue;
      out.push({ period: `${QUARTER_WORDS[q - 1]} quarter ${year}, ${word} estimate`, question: ask(`GDP for Q${q} ${year}`, n === 1 ? "" : `Settles on the ${word} estimate.`) });
    }
  }
  return out;
}

/**
 * The next scheduled BEA releases, from the site's existing schedule reader. Never throws; an empty list when the
 * schedule was not read. The reader keeps BEA's file in memory, so this is one request to BEA when it answers, and
 * at most two when it does not (GDP is not asked for when the first two questions came back empty).
 */
export async function nextBeaReleases(now: number, reader: OutsideReader): Promise<ReleaseLine[]> {
  const first = async (candidates: Array<{ period: string; question: OutsideQuestion }>, id: ReleaseLine["id"], name: string): Promise<ReleaseLine | null> => {
    for (const c of candidates) {
      let reads: Awaited<ReturnType<OutsideReader>> = [];
      try {
        reads = await reader(c.question, now);
      } catch {
        reads = [];
      }
      const read = reads.find((r) => r && typeof r.value === "string" && r.value.trim());
      if (read) return { id, name, period: c.period, when: read.value.trim(), at: parseEasternText(read.value), source: read.source || "Bureau of Economic Analysis (release schedule)", url: read.url || "https://www.bea.gov/news/schedule" };
    }
    return null;
  };
  const out: ReleaseLine[] = [];
  const pce = await first(pceCandidates(now), "pce", "Personal income and spending, with the PCE price index");
  // An empty answer to both means the schedule was not read, or its file lists no date that far ahead.
  if (!pce) return out;
  out.push(pce);
  const gdp = await first(gdpCandidates(now), "gdp", "GDP (the size of the economy)");
  if (gdp) out.push(gdp);
  return out;
}

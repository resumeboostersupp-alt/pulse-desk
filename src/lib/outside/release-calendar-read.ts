// The reader over release-calendar.ts: when the figure or decision a question asks about is published. It is its own file
// because pages in the browser use release-calendar.ts's dates, and this one reads the server's store (src21, 2026-12-28).
// Requests per question: at most 2 (one or two Census pages); the Fed's dates are a table and BEA's come from FRED's kept
// copy (src21/feeds.server.ts).
import { politeFetch } from "../polite-fetch.ts";
import { releasePage } from "../src21/bea-fred.ts";
import type { OutsideReader } from "./types.ts";
import { buildReleaseRead, matchRelease, parseCensusCalendar, pickBeaRelease, rulesDays } from "./release-calendar.ts";

const UA = { "User-Agent": "PulseDesk/1.0" };
// The Census Bureau's newest calendar lives at the yearless address (on 2026-12-01 that was already 2027's), and
// earlier years at "-YYYY.html" ("-2027.html" then answered with a page holding no calendar rows). Which year the
// yearless page holds is not fixed, so both are tried and a row must name the question's period.
const CENSUS_PAGES = (year: number) => [
  "https://www.census.gov/economic-indicators/calendar-listview.html",
  `https://www.census.gov/economic-indicators/calendar-listview-${year}.html`,
];
const FOMC_PAGE = "https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm";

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

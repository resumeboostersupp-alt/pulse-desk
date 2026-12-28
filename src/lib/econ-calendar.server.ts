// Loaders for the Economy tab's calendar and Fed path. Both are kept in kv (feed-cache.server.ts): a page view reads
// the store and asks the outside host only when the kept copy is older than the feed's refresh time; a host that
// refuses (403/418/429/451) is left alone for a day. No new host: Census, the New York Fed and Yahoo are already
// read by release-calendar.ts and fed-futures.ts.
//   feed:econ-calendar  the Census calendar for this year and the next (2 requests); BEA's dates are laid beside it from
//                       FRED's kept copy (src21/feeds.server.ts, src21 2026-12-28), with no request here
//   feed:fed-path       New York Fed effective rate (1) + one Yahoo fed funds contract per month to the 4th meeting (≤6)
// Display only. Nothing here is a forecast or feeds a score.
import { loadFeed, safeFeed, type FeedDeps, type FeedView } from "./feed-cache.server.ts";
import { FOMC_MEETINGS, easternToUtc, parseCensusCalendar, type CensusRow } from "./outside/release-calendar.ts";
import { parseEffr, parseYahooPrice } from "./outside/fed-futures.ts";
import { nextClaimsRelease } from "./outside/release-times.ts";
import { fedPath, zqSymbol, type FedPathRow } from "./econ-calendar.ts";

const HOUR = 3600_000;
const MIN_MS = 60_000;
const SCHEDULE_SOURCE = "The Census economic indicator calendar";
const EFFR_URL = "https://markets.newyorkfed.org/api/rates/unsecured/effr/last/1.json";
const yahooUrl = (sym: string) => `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=5d&interval=1d`;

export type AgencySchedules = { bea: Record<string, string[]> | null; census: CensusRow[] };

export function loadAgencySchedules(deps: FeedDeps = {}): Promise<FeedView<AgencySchedules>> {
  const year = new Date(deps.now ?? Date.now()).getUTCFullYear();
  return loadFeed<AgencySchedules>({
    key: "feed:econ-calendar", source: SCHEDULE_SOURCE, refreshMs: 12 * HOUR,
    read: async (get) => {
      const [c0, c1] = await Promise.all([
        get("https://www.census.gov/economic-indicators/calendar-listview.html", { as: "text" }),
        get(`https://www.census.gov/economic-indicators/calendar-listview-${year}.html`, { as: "text" }),
      ]);
      const seen = new Set<string>();
      const census: CensusRow[] = [];
      for (const html of [c1, c0]) for (const r of typeof html === "string" ? parseCensusCalendar(html) : []) {
        const k = `${r.name}|${r.at}`;
        if (!seen.has(k)) {
          seen.add(k);
          census.push(r);
        }
      }
      return census.length ? { bea: null, census } : null;
    },
  }, deps);
}

export type FedPathView = { effr: number; effrDate: string; upper: number | null; prices: Record<string, number>; quotedAt: string | null; rows: FedPathRow[] };

/** The next FOMC decisions after `now`, at most `n`. */
export function upcomingMeetings(now: number, n = 4) {
  return FOMC_MEETINGS.filter((m) => easternToUtc(m.decision, 14, 0) > now).slice(0, n).map((m) => ({ ...m, statementAt: new Date(easternToUtc(m.decision, 14, 0)).toISOString() }));
}

/** The months whose contracts the path needs: each meeting's month and the month after. */
export function contractsFor(meetings: Array<{ decision: string }>): string[] {
  const out = new Set<string>();
  for (const m of meetings) {
    const [y, mo] = m.decision.split("-").map(Number);
    out.add(zqSymbol(y, mo - 1));
    out.add(zqSymbol(mo === 12 ? y + 1 : y, mo % 12));
  }
  return [...out];
}

export function loadFedPath(deps: FeedDeps = {}): Promise<FeedView<FedPathView>> {
  const now = deps.now ?? Date.now();
  return loadFeed<FedPathView>({
    key: "feed:fed-path", source: "Fed funds futures (CME, via Yahoo Finance) and the New York Fed", refreshMs: 30 * MIN_MS,
    budgetMs: 12000,
    read: async (get) => {
      const effr = parseEffr(await get(EFFR_URL));
      if (!effr) return null;
      const meetings = upcomingMeetings(now, 4);
      const syms = contractsFor(meetings).slice(0, 6);
      const prices: Record<string, number> = {};
      let quoted = 0;
      // One at a time: Yahoo is asked gently.
      for (const s of syms) {
        const q = parseYahooPrice(await get(yahooUrl(s)));
        if (!q) continue;
        prices[s] = q.price;
        if (Number.isFinite(q.time)) quoted = Math.max(quoted, q.time);
      }
      const rows = fedPath(effr.rate, meetings, prices);
      if (!rows.length) return null;
      return { effr: effr.rate, effrDate: effr.date, upper: effr.to, prices, quotedAt: quoted ? new Date(quoted).toISOString() : null, rows };
    },
  }, deps);
}

/** The weekly claims releases in the next `days` days, by the Labor Department's usual rule. */
export function claimsReleases(now: number, days = 14): Array<{ weekEnded: string; at: string }> {
  const out: Array<{ weekEnded: string; at: string }> = [];
  let t = now;
  for (let i = 0; i < 4; i++) {
    const r = nextClaimsRelease(t);
    if (!r || Date.parse(r.at) > now + days * 86_400_000) break;
    out.push(r);
    t = Date.parse(r.at) + 60_000;
  }
  return out;
}

export type EconCalendarData = {
  schedules: FeedView<AgencySchedules>;
  fed: FeedView<FedPathView>;
  fomc: Array<{ decision: string; statementAt: string; projections: boolean }>;
  claims: Array<{ weekEnded: string; at: string }>;
  at: string;
};

export async function loadEconCalendarData(deps: FeedDeps = {}): Promise<EconCalendarData> {
  const now = deps.now ?? Date.now();
  const { keptBeaMoments } = await import("./src21/feeds.server.ts");
  const [kept, bea, fed] = await Promise.all([
    safeFeed(loadAgencySchedules(deps), SCHEDULE_SOURCE),
    keptBeaMoments({ sql: deps.sql, now }),
    safeFeed(loadFedPath(deps), "Fed funds futures (CME, via Yahoo Finance) and the New York Fed"),
  ]);
  // A copy kept before the stop may still hold BEA's own list: only FRED's is shown.
  const schedules = { ...kept, data: kept.data || bea ? { census: kept.data?.census ?? [], bea } : null };
  return { schedules, fed, fomc: upcomingMeetings(now, 6), claims: claimsReleases(now), at: new Date(now).toISOString() };
}

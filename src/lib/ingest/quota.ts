// Quotas counted in the database for every instance and lane (backend plan phase 3, apiaudit OD1, owner D5/D7). Pure:
// the limits and the rules; quota.server.ts keeps the counts in api_quota and api_quota_provider (migration 0052).
//
// A request is taken from the quota BEFORE it is made (an insert-or-increment that only succeeds under the cap), so two
// instances can never both spend the last one. A provider that reports its own use (The Odds API's x-requests-used and
// x-requests-remaining) is believed over our count: past STOP_SHARE of its limit, no keyed reader asks it again until
// the period turns (owner D7: "stop at 80%").

/** perMinute (sources round 4): a provider that limits by the minute (balldontlie: 5 a minute) is counted per UTC minute. */
export type QuotaRule = { id: string; name: string; perMinute?: number; perDay?: number; perMonth?: number; providerLimit?: number; /** The provider's own count stops the reader at this share of its limit (default STOP_SHARE). */ stopShare?: number };
export const STOP_SHARE = 0.8;

export const QUOTA_RULES: Readonly<Record<string, QuotaRule>> = {
  "the-odds-api": { id: "the-odds-api", name: "The Odds API", perDay: 15, perMonth: 400, providerLimit: 500 },
  "alpha-vantage": { id: "alpha-vantage", name: "Alpha Vantage", perDay: 20, providerLimit: 25 },
  // Unlock round (2026-12-09): the per-question record reader's share of those 20, so six a day are always left for
  // the collector's one earnings-calendar request and its retries.
  "alpha-vantage-reader": { id: "alpha-vantage-reader", name: "Alpha Vantage (record reader)", perDay: 14 },
  // sentiment4 a0 (2026-12-14): every GNews caller takes from this one count (outside/gnews-quota.ts): the plan's 100 a
  // day minus a margin of 10. Before, two callers counted apart and one per server instance (185 asks in a day).
  gnews: { id: "gnews", name: "GNews", perDay: 90 },
  // media5 (2026-12-14): the site's one Google News reader (outside/google-news.server.ts) takes from this count, its
  // hour and five-minute slot and each caller's share, all in this table, before every search. Not taken by takeQuota:
  // the reader's own taking also fails CLOSED when the database does not answer. Listed here for the budgets view.
  "google-news": { id: "google-news", name: "Google News search", perDay: 48 },
  "coingecko-demo": { id: "coingecko-demo", name: "CoinGecko demo key", perMonth: 8000 },
  // Sources round 4 (2026-12-08): each cap is 80% of the provider's stated free limit (research/sources4-verdicts.md).
  balldontlie: { id: "balldontlie", name: "BALLDONTLIE", perMinute: 4, perDay: 200, providerLimit: 5 },
  synoptic: { id: "synoptic", name: "Synoptic Data", perDay: 100, perMonth: 3000 },
  // CollegeFootballData: the older calendar-lines-poll reader (keyed-sources.server.ts) spends about 180 a month outside
  // this count, so this round's reader may take 600: 780 of the 1,000 in all.
  cfbd: { id: "cfbd", name: "CollegeFootballData", perDay: 40, perMonth: 600, providerLimit: 1000 },
  // bp15 (2026-12-28): basketball draws on football's free pool of 1,000 a month. 180 (the older football reader, not
  // counted here) + 600 + 124 stays under it, so football keeps every call; bp15/cbb.ts mayAsk stops basketball earlier.
  cbbd: { id: "cbbd", name: "CollegeBasketballData", perDay: 4, perMonth: 124, providerLimit: 1000 },
  openweathermap: { id: "openweathermap", name: "OpenWeatherMap", perMinute: 48, perDay: 40 },
  weatherapi: { id: "weatherapi", name: "WeatherAPI.com", perDay: 40, perMonth: 80_000, providerLimit: 100_000 },
  "visual-crossing": { id: "visual-crossing", name: "Visual Crossing", perDay: 40 },
  // Marketstack, the owner's Professional plan (marketstack2, 2026-12-09): 100,000 a month, billed past that, so the
  // site stops at 97,000 (marketstack3, 2026-12-14, owner: use all of it; was 80,000). The count itself is taken by
  // marketstack.server.ts takeUnits (one statement that cannot pass the stop); these figures are the same caps, for
  // the health page's lines. perDay is the floor: the day's cap spreads what is left of the month over the days left.
  marketstack: { id: "marketstack", name: "Marketstack", perDay: 3333, perMonth: 97_000, providerLimit: 100_000, stopShare: 0.97 },
  // sources3 (2026-12-20): 400 a day (was 120) for the on-view spot backup while Pyth Pro refuses (spot-metals.server.ts:
  // two a read, five minutes apart per server); the provider states no daily cap and allows several a second.
  "gold-api": { id: "gold-api", name: "Gold-API", perMinute: 8, perDay: 400 },
  // Unlock round (2026-12-09; research/unlock-verdicts.md): 80% of each stated free limit or less.
  // Tomorrow.io publishes no free numbers on the pages that could be read (second-hand: 500 a day, 25 an hour): the
  // reader needs 18 a day, 9 in one run.
  "tomorrow-io": { id: "tomorrow-io", name: "Tomorrow.io", perDay: 40, perMonth: 1200 },
  xweather: { id: "xweather", name: "Xweather", perMinute: 60, perDay: 40, perMonth: 1200, providerLimit: 15_000 },
  // MySportsFeeds publishes no request limit; the site's own cap.
  mysportsfeeds: { id: "mysportsfeeds", name: "MySportsFeeds", perMinute: 6, perDay: 24, perMonth: 600 },
  // GridIron Data: 250 a month on its pages, 50 by a reported change log: 40 is 80% of the smaller figure.
  gridiron: { id: "gridiron", name: "GridIron Data", perMinute: 8, perDay: 2, perMonth: 40, providerLimit: 50 },
  massive: { id: "massive", name: "Massive", perMinute: 4, perDay: 16, providerLimit: 5 },
  eodhd: { id: "eodhd", name: "EODHD", perMinute: 16, perDay: 16, providerLimit: 20 },
  "api-ninjas": { id: "api-ninjas", name: "API-Ninjas", perDay: 8, perMonth: 2400, providerLimit: 3000 },
  thesportsdb: { id: "thesportsdb", name: "TheSportsDB", perMinute: 24, perDay: 8 },
  // Sources round 5 (2026-12-20; research/sources5/audit.md): under each provider's own figure, read on its page.
  // OpenFIGI: 25 a minute without a key (250 with one); the reader makes 3 a run every 6 hours.
  openfigi: { id: "openfigi", name: "OpenFIGI", perMinute: 20, perDay: 60, providerLimit: 25 },
  // NASA FIRMS: 5,000 transactions in 10 minutes; one a read every 3 hours.
  "nasa-firms": { id: "nasa-firms", name: "NASA FIRMS", perMinute: 10, perDay: 24 },
  // OpenAQ: 60 a minute, 2,000 an hour; at most 14 a read every 3 hours.
  openaq: { id: "openaq", name: "OpenAQ", perMinute: 48, perDay: 400, providerLimit: 60 },
  // CourtListener: 5 a minute, 50 an hour, 125 a day; 2 a read every 2 hours (24 a day), stopped at 96.
  courtlistener: { id: "courtlistener", name: "CourtListener", perMinute: 4, perDay: 96, providerLimit: 125 },
  // Free sources round 1 (2026-12-24; research/src1/audit.md): none publishes a number but Sleeper ("stay under 1000
  // API calls per minute"); each cap is about twice the reader's own use and far under any published figure.
  cflmi: { id: "cflmi", name: "Chicago Fed Labor Market Indicators", perMinute: 2, perDay: 4 },
  sleeper: { id: "sleeper", name: "Sleeper", perMinute: 10, perDay: 40, providerLimit: 1000 },
  rocketlaunch: { id: "rocketlaunch", name: "RocketLaunch.Live", perMinute: 2, perDay: 12 },
  // Free sources round 2 (2026-12-25): api.weather.gov publishes no number; the MOS reader asks one station at a time,
  // 11 stations every 6 hours (44 a day), under its own cap so it can never crowd the weather readers on the host.
  nwsmos: { id: "nwsmos", name: "NWS GFS MOS bulletins", perMinute: 12, perDay: 60 },
  // etherscan1 (2026-12-20): free plan 3 a second (180 a minute) and 100,000 a day; the site's cap is 60% of each
  // (100 a minute, 60,000 a day). The reader makes 2 requests every 30 minutes and 5 every 3 hours (136 a day).
  etherscan: { id: "etherscan", name: "Etherscan", perMinute: 100, perDay: 60_000, providerLimit: 100_000 },
};

/** The UTC day and month a time falls in. */
export const periods = (now: number) => ({ minute: new Date(now).toISOString().slice(0, 16), day: new Date(now).toISOString().slice(0, 10), month: new Date(now).toISOString().slice(0, 7) });

/** Whether the provider's own report stops the readers: used at or past STOP_SHARE of its limit, this period. */
export function providerStops(rule: QuotaRule, report: { used: number | null; limit: number | null; remaining: number | null; reportedAt: number } | null, now: number): boolean {
  if (!report) return false;
  if (periods(report.reportedAt).month !== periods(now).month) return false;
  const limit = report.limit ?? rule.providerLimit ?? null;
  const used = report.used ?? (limit != null && report.remaining != null ? limit - report.remaining : null);
  return limit != null && used != null && used >= (rule.stopShare ?? STOP_SHARE) * limit;
}

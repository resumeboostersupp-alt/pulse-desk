// The quota line for every keyed outside source (apiaudit 2026-12-08), judged from the request tally (net-meter.ts,
// table api_tally). Each source lists the hosts its key is sent to, the env name the key is read from, and the
// provider's published limit for that key's plan, as the provider's own documentation states it (recorded here on
// 2026-12-08; a limit the provider does not publish is null and shown as such, never guessed).
//
// Judging: the requests the tally counted to the source's hosts in the limit's window (the last hour, the last 24
// hours, or the calendar month in UTC) against the limit. Per-minute limits are judged per hour (limit × 60), so a
// burst inside one minute cannot be seen here; the readers keep their own per-minute pacing. A source whose provider
// reports its own use in its answers (The Odds API) is judged from that report when it is fresher than a day.
// Past 80% of a limit is a watch. Counts are a floor (net-meter.ts), so a watch is never a false alarm about volume.
// Pure; api-quotas.test.ts covers it.

export type QuotaWindow = "hour" | "day" | "month";

export type KeyedSource = {
  id: string;
  name: string;
  /** Env names the key may be read from (only whether one is set is looked at, never its value). */
  env: readonly string[];
  hosts: readonly string[];
  /** Requests allowed per window on the key's plan; null when the provider publishes no request limit. */
  limit: number | null;
  window: QuotaWindow;
  /** Where the figure comes from, in a few words. */
  basis: string;
};

export const KEYED_SOURCES: readonly KeyedSource[] = [
  { id: "alpha-vantage", name: "Alpha Vantage", env: ["ALPHA_VANTAGE_API_KEY"], hosts: ["www.alphavantage.co"], limit: 25, window: "day", basis: "free key: 25 requests a day" },
  { id: "gnews", name: "GNews", env: ["GNEWS_API_KEY"], hosts: ["gnews.io"], limit: 100, window: "day", basis: "free plan: 100 requests a day; the site stops at 90, one shared count for every caller (outside/gnews-quota.ts)" },
  { id: "coingecko", name: "CoinGecko (demo key)", env: ["COINGECKO_DEMO_API_KEY"], hosts: ["api.coingecko.com"], limit: 10_000, window: "month", basis: "demo plan: 10,000 calls a month, 30 a minute" },
  { id: "the-odds-api", name: "The Odds API", env: ["THE_ODDS_API_KEY"], hosts: ["api.the-odds-api.com"], limit: 500, window: "month", basis: "free plan: 500 credits a month (one market, one region = 1 credit); the API's own x-requests-used/remaining when seen" },
  { id: "nass", name: "USDA NASS Quick Stats", env: ["NASS_API_KEY"], hosts: ["quickstats.nass.usda.gov"], limit: null, window: "day", basis: "no published request limit (50,000 rows per query)" },
  { id: "eia", name: "EIA", env: ["EIA_API_KEY"], hosts: ["api.eia.gov"], limit: null, window: "hour", basis: "no published number; EIA throttles keys that send too many requests" },
  { id: "fred", name: "FRED", env: ["FRED_API_KEY"], hosts: ["api.stlouisfed.org"], limit: 120 * 60, window: "hour", basis: "120 requests a minute" },
  { id: "bea", name: "BEA", env: ["BEA_API_KEY"], hosts: ["apps.bea.gov"], limit: 100 * 60, window: "hour", basis: "100 requests a minute (host also serves the keyless release schedule)" },
  { id: "bls", name: "BLS", env: ["BLS_API_KEY", "BLS_DATA_KEY"], hosts: ["api.bls.gov"], limit: 500, window: "day", basis: "registered (v2) key: 500 queries a day; 25 without a key" },
  { id: "tmdb", name: "TMDB", env: ["TMDB_API_KEY"], hosts: ["api.themoviedb.org"], limit: null, window: "day", basis: "no daily limit; about 50 requests a second" },
  { id: "cfbd", name: "CollegeFootballData", env: ["CFBD_API_KEY"], hosts: ["api.collegefootballdata.com", "api.collegebasketballdata.com"], limit: 1_000, window: "month", basis: "free tier: 1,000 calls a month, one pool with CollegeBasketballData (switched off)" },
  { id: "data-gov", name: "api.data.gov key (GovInfo, Congress.gov, OpenFEC)", env: ["DATA_GOV_API_KEY"], hosts: ["api.govinfo.gov", "api.congress.gov", "api.open.fec.gov", "api.data.gov"], limit: 1_000, window: "hour", basis: "api.data.gov: 1,000 requests an hour per key, shared by every service the key opens" },
  { id: "guardian", name: "The Guardian", env: ["GUARDIAN_API_KEY"], hosts: ["content.guardianapis.com"], limit: 500, window: "day", basis: "developer key: 500 calls a day" },
  { id: "nyt", name: "New York Times", env: ["NYT_API_KEY"], hosts: ["api.nytimes.com"], limit: 500, window: "day", basis: "500 requests a day, 5 a minute" },
  { id: "finnhub", name: "Finnhub", env: ["FINNHUB_API_KEY"], hosts: ["finnhub.io"], limit: 60 * 60, window: "hour", basis: "free key: 60 calls a minute" },
  { id: "alpaca", name: "Alpaca market data", env: ["ALPACA_KEY_ID"], hosts: ["data.alpaca.markets"], limit: 200 * 60, window: "hour", basis: "basic plan: 200 calls a minute" },
  // Sources round 5 (2026-12-20): limits as each provider's own page states them (research/sources5/audit.md).
  { id: "openfigi", name: "OpenFIGI", env: ["OPENFIGI_API_KEY"], hosts: ["api.openfigi.com"], limit: 25 * 60, window: "hour", basis: "no key: 25 requests a minute, 10 tickers each (read without a key); a key: 250 a minute, 100 each" },
  { id: "nasa-firms", name: "NASA FIRMS", env: ["NASA_FIRMS_MAP_KEY"], hosts: ["firms.modaps.eosdis.nasa.gov"], limit: 30_000, window: "hour", basis: "map key: 5,000 transactions in 10 minutes" },
  { id: "openaq", name: "OpenAQ", env: ["OPENAQ_API_KEY"], hosts: ["api.openaq.org"], limit: 2_000, window: "hour", basis: "free key: 60 a minute, 2,000 an hour" },
  { id: "courtlistener", name: "CourtListener", env: ["COURTLISTENER_API_TOKEN"], hosts: ["www.courtlistener.com"], limit: 125, window: "day", basis: "token: 5 a minute, 50 an hour, 125 a day" },
  // etherscan1 (2026-12-20): the free plan's figures from docs.etherscan.io's rate-limits page (research/etherscan1/audit.md).
  { id: "etherscan", name: "Etherscan", env: ["ETHERSCAN_API_KEY"], hosts: ["api.etherscan.io"], limit: 100_000, window: "day", basis: "free plan: 3 calls a second, up to 100,000 a day; the site stops at 60,000 and reads about 136" },
  { id: "metaculus", name: "Metaculus", env: ["METACULUS_API_TOKEN"], hosts: ["www.metaculus.com"], limit: null, window: "day", basis: "no published limit; the reader keeps itself to 100 a day" },
];

/** Past this share of a limit the source is on watch. */
export const WATCH_SHARE = 0.8;

/** Requests counted per host in each window. */
export type WindowCounts = Record<QuotaWindow, Record<string, number>>;
export type ProviderReport = { remaining: number | null; used: number | null; at: number };

export type QuotaLine = {
  id: string;
  name: string;
  keySet: boolean;
  window: QuotaWindow;
  limit: number | null;
  used: number;
  /** Share of the limit used, 0..1+, null when there is no limit. */
  share: number | null;
  level: "green" | "amber";
  basis: string;
  text: string;
};

const WINDOW_WORD: Record<QuotaWindow, string> = { hour: "in the last hour", day: "in the last 24 hours", month: "this month (UTC)" };
const fmt = (n: number) => n.toLocaleString("en-US");

export function judgeQuotas(counts: WindowCounts, keysSet: (env: readonly string[]) => boolean, reports: ReadonlyMap<string, ProviderReport> = new Map(), now = Date.now()): QuotaLine[] {
  return KEYED_SOURCES.map((s) => {
    const keySet = keysSet(s.env);
    let used = s.hosts.reduce((a, h) => a + (counts[s.window][h] ?? 0), 0);
    let limit = s.limit;
    let from = `${fmt(used)} requests counted ${WINDOW_WORD[s.window]}`;
    const report = s.hosts.map((h) => reports.get(h)).find((r) => r && now - r.at < 86400_000);
    if (report && report.used != null && report.remaining != null) {
      used = report.used;
      limit = report.used + report.remaining;
      from = `${fmt(report.used)} credits used of ${fmt(limit)} this period, as the provider reported ${Math.round((now - report.at) / 60_000)} min ago`;
    }
    const share = limit ? used / limit : null;
    const level = share != null && share >= WATCH_SHARE ? "amber" : "green";
    const text = !keySet
      ? `${s.name}: no key set, so no keyed requests are made.`
      : limit == null
        ? `${s.name}: ${from}; the provider publishes no request limit (${s.basis}).`
        : `${s.name}: ${from} of ${fmt(limit)} (${Math.round((share ?? 0) * 100)}%)${share != null && share > 1 ? " — over the limit: the provider may refuse further requests until the window rolls" : level === "amber" ? " — past 80% of the limit, watch" : ""}.`;
    return { id: s.id, name: s.name, keySet, window: s.window, limit, used, share, level, basis: s.basis, text };
  });
}

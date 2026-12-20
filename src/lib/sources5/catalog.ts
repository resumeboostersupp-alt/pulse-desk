// Sources round 5 (owner 2026-12-20: "Yes, build them"): eight free-key sources, one row each, with the verdict reached
// after reading the provider's OWN terms and limits pages on 2026-12-20 (one polite read per host, no account, no key,
// no terms accepted). Quotes and page addresses: research/sources5/audit.md.
//
// Pure: no request, no clock, and no key value anywhere. keyHealth5() reads only WHETHER a name is set.
//
// Verdicts:
//   keyless   a reader runs now without a key, at a low cap; a saved key raises the cap
//   off       a reader exists and stays off until a key is found under one of `env`: no request, no database read
//   dropped   nothing is built: the terms bar public display, the API serves nothing current, or the site already
//             reads the same data from the same host without a key
export type Verdict5 = "keyless" | "off" | "dropped";

export type S5Source = {
  id: string;
  name: string;
  /** The one API host the reader asks (null when dropped). */
  host: string | null;
  verdict: Verdict5;
  /** Environment names looked for, the proper one first. */
  env: readonly string[];
  signup: string;
  /** The provider's published limit, in its own words (from its page, 2026-12-20). */
  limit: string;
  /** The site's own cap (ingest/quota.ts id), under the provider's limit. */
  quota?: string;
  /** How often the reader asks, in words. */
  cadence?: string;
  terms: string;
  display: "with-credit" | "no" | "n/a";
  credit?: string;
  /** What it feeds. */
  feeds: string;
  /** Kept copies (kv) this round writes for it. */
  keys?: readonly string[];
  why?: string;
};

export const S5_FAMILY = "sources5-2026-12-20";

export const S5_SOURCES: readonly S5Source[] = [
  {
    id: "openfigi", name: "OpenFIGI (ticker to FIGI mapping)", host: "api.openfigi.com", verdict: "keyless", env: ["OPENFIGI_API_KEY"], signup: "openfigi.com/api",
    limit: "No key: 25 requests a minute, 10 tickers a request. With a free key: 250 a minute, 100 tickers a request",
    quota: "openfigi", cadence: "every 6 hours: 3 requests (30 tickers without a key, 300 with one)",
    terms: "\"The API is free and open to the public, though unauthenticated traffic will be subject to a lower rate-limit\"; FIGIs are open identifiers (research/free-data-sources-2026-12.md: public domain)", display: "with-credit", credit: "Identifiers: OpenFIGI",
    feeds: "Explains each US symbol the price stores hold but the Screener leaves out (no close in 30 days, or a unit, warrant or right): still trading under the same FIGI, a different security type, or no identifier at all (gone). Shown on the Sources page",
    keys: ["feed:s5-openfigi"],
  },
  {
    id: "nasa-firms", name: "NASA FIRMS (satellite fire detections)", host: "firms.modaps.eosdis.nasa.gov", verdict: "off", env: ["NASA_FIRMS_MAP_KEY", "FIRMS_MAP_KEY"], signup: "firms.modaps.eosdis.nasa.gov/api/map_key",
    limit: "\"MAP_KEY limit is 5000 transactions / 10-minute interval\"; 1 to 5 days a request",
    quota: "nasa-firms", cadence: "every 3 hours: 1 request (the lower 48 states, the last day)",
    terms: "NASA open data; no use or display limit on the page read", display: "with-credit", credit: "NASA FIRMS (LANCE, VIIRS S-NPP near real time)",
    feeds: "Fire detections over the lower 48 states in the last day, and within 100 km of each city the weather desk follows: the Hazards block, for wildfire questions",
    keys: ["feed:s5-firms"],
  },
  {
    id: "openaq", name: "OpenAQ v3 (air quality, PM2.5)", host: "api.openaq.org", verdict: "off", env: ["OPENAQ_API_KEY"], signup: "explore.openaq.org/register",
    limit: "Free key: \"60 / minute\" and \"2,000 / hour\"",
    quota: "openaq", cadence: "every 3 hours: 1 request a city (2 the first time, to find its nearest monitor)",
    terms: "\"Adherence to OpenAQ Terms of Use is required, including source attribution\"; each station's data keeps its own provider's licence (US monitors come from the EPA's AirNow)",
    display: "with-credit", credit: "OpenAQ, with each monitor's original provider",
    feeds: "The newest PM2.5 reading at the monitor nearest each city the weather desk follows: the Hazards block",
    keys: ["feed:s5-openaq"],
  },
  {
    id: "courtlistener", name: "CourtListener (federal court dockets)", host: "www.courtlistener.com", verdict: "off", env: ["COURTLISTENER_API_TOKEN", "COURTLISTENER_TOKEN"], signup: "www.courtlistener.com/sign-in (then the API token page in the profile)",
    limit: "\"5 requests per minute, 50 requests per hour, and 125 requests per day\"",
    quota: "courtlistener", cadence: "every 2 hours: 2 requests, 12 company names each (the 120 largest listed companies every 10 hours)",
    terms: "The API is free and open source; the page sets no display or credit rule. Court records are public", display: "with-credit", credit: "CourtListener, Free Law Project (RECAP archive)",
    feeds: "New federal dockets in the last 3 days whose case name carries a followed company's exact legal name (\"Apple Inc.\", never \"Apple\"): the Catalysts tab, as context only",
    keys: ["feed:s5-courtlistener"],
  },
  {
    id: "ncei-cdo", name: "NOAA NCEI Climate Data Online v2", host: null, verdict: "dropped", env: ["NCEI_CDO_TOKEN"], signup: "www.ncdc.noaa.gov/cdo-web/token",
    limit: "5 requests a second, 10,000 a day", terms: "US government work", display: "n/a",
    feeds: "Station daily history for the weather-bet cities",
    why: "Nothing to add: its daily station history is GHCN-Daily, which the site already reads WITHOUT a key from the same host (www.ncei.noaa.gov, the Access Data Service: climate-days.server.ts, weather-live.server.ts). A second client on that host breaks the one-reader-per-host rule. A deeper backfill, if wanted, is a change to the existing keyless reader",
  },
  {
    id: "airnow", name: "AirNow (EPA air quality)", host: null, verdict: "dropped", env: ["AIRNOW_API_KEY"], signup: "docs.airnowapi.org/account/request",
    limit: "Its FAQ gives no number: \"limit web service calls ... to the maximum permitted for the web service\"", terms: "Its Data Use Guidelines PDF could not be read as text here, so its display rules are unknown", display: "n/a",
    feeds: "Air quality for the followed cities",
    why: "OpenAQ already carries the same US monitors (its US stations come from AirNow), so a second reader adds no reading; and the guidelines that set AirNow's display rules could not be read",
  },
  {
    // etherscan1 (owner 2026-12-20, verbatim: "for etherscan - this is for personal use so please add"): built after
    // all, under its personal-use terms, and off at once if the site is marked commercial (site-terms.ts).
    id: "etherscan", name: "Etherscan (Ethereum gas, supply, burn and stablecoin mints)", host: "api.etherscan.io", verdict: "off", env: ["ETHERSCAN_API_KEY"], signup: "etherscan.io/apis",
    limit: "Free plan: 3 calls a second, up to 100,000 a day; PRO endpoints not available (docs.etherscan.io rate limits)",
    quota: "etherscan", cadence: "gas and supply every 30 minutes (2 requests); USDT and USDC mints and burns every 3 hours (5 requests): 136 a day",
    terms: "\"The Free, Lite and Standard Plans are licensed for Personal & Research use only\"; \"Powered by Etherscan.io APIs\" with a link to etherscan.io wherever data is shown. Read under the owner's personal-use answer of 2026-12-20",
    display: "with-credit", credit: "Powered by Etherscan.io APIs",
    feeds: "Ethereum gas (safe, standard, fast, base fee), supply and the last day's burn, and the last day's USDT and USDC mints and burns on Ethereum with the large ones listed: the Crypto tab and the ETH coin page, as context only",
    keys: ["feed:s5-etherscan-chain", "feed:s5-etherscan-stables"],
  },
  {
    id: "delphi-epidata", name: "CMU Delphi Epidata (FluView and others)", host: null, verdict: "dropped", env: ["DELPHI_EPIDATA_KEY"], signup: "api.delphi.cmu.edu/epidata/admin/registration_form",
    limit: "\"rate-limited to 60 requests per hour\" without a key; \"no rate limit\" with one", terms: "Delphi's own data CC BY; mirrored data keep their source's licence (FluView is not on the CC BY list)", display: "n/a",
    feeds: "Flu and illness rates beside the CDC feeds",
    why: "The API \"no longer produces or serves data with a time value after 2026-09-22\" (its own page; the site saw the same answer on 2026-12-05), so a key opens nothing current. The CDC's NHSN respiratory file and wastewater feed already carry the current figures",
  },
];

export const s5ById = (id: string) => S5_SOURCES.find((s) => s.id === id) ?? null;
/** The readers built this round (keyless or off until a key). */
export const S5_BUILT = S5_SOURCES.filter((s) => s.verdict !== "dropped");

export type KeyHealth5 = { id: string; name: string; verdict: Verdict5; lookedFor: readonly string[]; keyFound: boolean; line: string };
/** Per source, whether a key is set and the names looked for. Names only: a value is tested for being non-blank and nothing else. */
export function keyHealth5(env: Record<string, string | undefined>, sources: readonly S5Source[] = S5_SOURCES): KeyHealth5[] {
  const set = new Set(Object.keys(env).filter((k) => (env[k] ?? "").trim() !== "").map((k) => k.toLowerCase()));
  return sources.map((s) => {
    const found = s.env.some((n) => set.has(n.toLowerCase()));
    const line = s.verdict === "dropped"
      ? `dropped (no reader): ${s.why}`
      : found
        ? `key set (${s.env.join(", ")})`
        : s.verdict === "keyless"
          ? `no key set: reads without one at the low cap; save ${s.env[0]} to raise it`
          : `no key set: save ${s.env[0]} to switch it on`;
    return { id: s.id, name: s.name, verdict: s.verdict, lookedFor: s.env, keyFound: found, line };
  });
}

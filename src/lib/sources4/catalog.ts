// Sources round 4 (owner 2026-12-08: "add more data sources that will help us predict accurately", then five
// screenshots of a list of free APIs: "add all of these"). One row per provider named in the brief, with the verdict
// reached after reading the provider's OWN terms (quotes and page addresses: research/sources4-verdicts.md).
//
// Pure: no request, no clock, and no key value anywhere. keyHealth() reads only WHETHER a name is set.
//
// Verdicts:
//   built     a reader exists and runs (keyless, or its key was said to be saved already)
//   off       a reader exists and stays off until a key is found under one of `env`
//   hold      nothing is built: the provider's terms (or a refusal) need an owner decision first
//   skipped   nothing is built, and nothing is waiting: another source covers it or it adds nothing
//   already   the site read it before this round; anything added is named in `adds`
export type Verdict = "built" | "off" | "hold" | "skipped" | "already";

export type S4Source = {
  id: string;
  name: string;
  /** The API host a reader asks (none for holds). */
  host: string | null;
  verdict: Verdict;
  /** Environment names looked for, the proper one first. Empty = no key needed. */
  env: readonly string[];
  /**
   * The licence depends on the site being personal and non-commercial (site-terms.ts SITE_NONCOMMERCIAL, owner
   * 2026-12-09). With SITE_NONCOMMERCIAL=0 on the host, every reader of such a source is off.
   */
  personal?: boolean;
  /** A storage limit the provider's terms still set, in plain words (enforced: sources4/unlock.ts KEEP_LIMIT_HOURS). */
  keep?: string;
  /** A second credential needed with the first (Xweather's secret). */
  envAlso?: readonly string[];
  signup?: string;
  /** The provider's stated free limit, in its own units. */
  limit: string;
  /** What the site allows itself (ingest/quota.ts id), 80% of the stated limit or less. */
  quota?: string;
  /** Commercial use and display, in one plain line from the provider's page. */
  terms: string;
  /** May figures from it be shown to visitors? "internal" = kept for research only, never on a page. */
  display: "yes" | "with-credit" | "internal" | "no" | "n/a";
  credit?: string;
  adds: string;
  /** Kept copies (kv) and store series this round writes for it. */
  feeds?: readonly string[];
  series?: readonly string[];
  /** The registered test that must pass before it feeds a model. */
  test?: string;
  why?: string;
};

const T = {
  ref: "2026-12-08-s4-weather-observed-in-reference",
  nbp: "2026-12-08-s4-nbm-percentiles",
  extra: "2026-12-08-s4-extra-forecasts",
  gas: "2026-12-08-s4-eia-retail-gasoline",
  gtemp: "2026-12-08-s4-global-temperature",
  cfb: "2026-12-08-s4-cfb-reference",
} as const;
export const S4_TESTS = T;
/** The unlock round's one test (2026-12-09): Tomorrow.io as a fourth forecast. The 2026-12-08 entry names three providers and is not widened. */
export const UNLOCK_TEST = "2026-12-09-unlock-tomorrow-forecast";
export const UNLOCK_FAMILY = "unlock-2026-12-09";
/** The sentence the Sources page shows, as the owner's brief words it. */
export const PERSONAL_SENTENCE = "This site is personal and non-commercial; these sources are used under their personal-use terms";
/** The sources read (or waiting for a key) under personal-use terms. Pure. */
export const personalSources = (sources: readonly S4Source[] = S4_SOURCES) => sources.filter((s) => s.personal && s.verdict !== "hold" && s.verdict !== "skipped");
export const S4_FAMILY = "sources4-2026-12-08";

export const S4_SOURCES: readonly S4Source[] = [
  // ---- keys the owner said are saved
  { id: "balldontlie", name: "BALLDONTLIE (NBA and NFL games)", host: "api.balldontlie.io", verdict: "built", env: ["BALLDONTLIE_API_KEY", "BALLDONTLIE_KEY", "BDL_API_KEY", "BALLDONTLIE_DATA", "BASKETBALL_DATA", "BASKETBALL_API_KEY"], signup: "app.balldontlie.io", limit: "Free: 5 requests a minute; teams, players and games only. Injuries, standings and stats need ALL-STAR ($9.99 a month per league); box scores and odds need GOAT ($39.99)", quota: "balldontlie", terms: "Commercial use and display allowed, no credit required; may not be rebuilt into a competing data feed", display: "yes", adds: "Schedules, live state and final scores for NBA and NFL from a source whose terms allow a public site; the tier check records which paid endpoints the key returns", feeds: ["feed:s4-bdl-games", "feed:s4-bdl-tier"], why: "On the free tier it is NOT a box-score or injury source: those endpoints need a paid tier" },
  { id: "synoptic", name: "Synoptic Data (5-minute airport observations)", host: "api.synopticdata.com", verdict: "built", env: ["SYNOPTIC_TOKEN", "SYNOPTIC_API_TOKEN", "SYNOPTIC_API_KEY", "SYNOPTIC_DATA", "AIRPORTWEATHER_DATA", "AIRPORT_WEATHER_DATA", "AIRPORT_WEATHER_API_KEY"], signup: "synopticdata.com", limit: "Open Access is now for accredited US educational institutions; no request count is published", quota: "synoptic", terms: "Its terms limit public data to internal purposes unless Synoptic gives written consent; commercial use without consent ends the account", display: "internal", credit: "Data Aggregated by Synoptic", adds: "The running high and low between hourly reports at the nine settlement stations, kept for research only", feeds: ["feed:s4-synoptic-obs"], series: ["synoptic:<station>:tmax-1d", "synoptic:<station>:tmin-1d"], test: T.ref, why: "Kept in the store and never shown on a page until the owner confirms the account's terms allow display" },
  { id: "cfbd", name: "CollegeFootballData (ratings, every book's line, win chance)", host: "api.collegefootballdata.com", verdict: "built", env: ["CFBD_API_KEY", "COLLEGESPORTS_DATA"], signup: "collegefootballdata.com/key", limit: "Free: 1,000 calls a month. Game weather needs a paid tier", quota: "cfbd", terms: "Commercial use is permitted on every tier; reasonable portions may be displayed inside a larger product; credit appreciated, not required", display: "yes", adds: "SP+, Elo and FPI ratings, each bookmaker's line with its opening line, and the provider's pregame win chance: a college football reference chance per game", feeds: ["feed:s4-cfbd-ref"], series: ["cfbd:<team>:elo-1w", "cfbd:<team>:sp-1w", "cfbd:<team>:fpi-1w"], test: T.cfb },
  { id: "tmdb", name: "TMDB (films)", host: "api.themoviedb.org", verdict: "already", personal: true, env: ["TMDB_API_KEY", "MOVIEDB_DATA"], signup: "themoviedb.org/settings/api", limit: "About 40 requests a second", terms: "Free for non-commercial use with credit; its logo and notice are required; nothing may be kept longer than 6 months", display: "with-credit", credit: "This product uses the TMDB API but is not endorsed or certified by TMDB.", adds: "Nothing new: TMDB alone cannot price box-office or review-score questions (it carries no weekend grosses and no critics' scores), and the 6-month limit rules out a long history", keep: "6 months: the kept copy is dropped once it is older than that", why: "Read under its non-commercial terms (owner 2026-12-09: the site is personal and non-commercial)" },
  // ---- keyless, built
  { id: "gold-api", name: "Gold-API (spot gold, silver, platinum, palladium)", host: "api.gold-api.com", verdict: "built", env: [], limit: "No key; its page allows several requests a second", quota: "gold-api", terms: "Commercial use always permitted; no credit clause. The operator and its price sources are not named and it gives no accuracy guarantee", display: "yes", adds: "Spot metals where the site had only futures; shown as a cross-check, labelled with its source", feeds: ["feed:s4-gold-api"], series: ["goldapi:XAU:spot-1d", "goldapi:XAG:spot-1d", "goldapi:XPT:spot-1d", "goldapi:XPD:spot-1d"] },
  { id: "gistemp", name: "NASA GISTEMP (global monthly temperature)", host: "data.giss.nasa.gov", verdict: "built", env: [], limit: "One small file", terms: "US government work; credit NASA GISS/GISTEMP", display: "with-credit", credit: "NASA GISS / GISTEMP v4", adds: "The file global-temperature questions settle on, kept with every revision from now (NASA rewrites past months and keeps no vintages)", feeds: ["feed:s4-gistemp"], series: ["gistemp:global:anomaly-1mo"], test: T.gtemp },
  { id: "era5", name: "Copernicus Climate Pulse (ERA5 daily global mean)", host: "sites.ecmwf.int", verdict: "built", env: [], limit: "One 1.2 MB file", terms: "Copernicus products are free to use with visible credit to the Copernicus programme", display: "with-credit", credit: "Generated using Copernicus Climate Change Service information", adds: "A daily read on the month in progress, two days behind, for the same questions", feeds: ["feed:s4-era5-daily"], series: ["era5:global:t2m-1d", "era5:global:t2m-anomaly-1d"], test: T.gtemp },
  { id: "eia-retail", name: "EIA weekly retail gasoline and diesel", host: "api.eia.gov", verdict: "built", env: ["EIA_API_KEY", "EIA_API_Key"], signup: "eia.gov/opendata/register.php", limit: "Free key, already held", terms: "Public domain; EIA named as the source", display: "with-credit", credit: "Source: U.S. Energy Information Administration", adds: "Regular gasoline and diesel US averages each Monday, stored with their release time (before: read through FRED and not stored)", feeds: ["feed:s4-eia-retail"], series: ["eia:gasoline-regular-us:retail-1w", "eia:diesel-us:retail-1w"], test: T.gas },
  { id: "funding-history", name: "Deribit, Hyperliquid and Kraken Futures funding history", host: "www.deribit.com", verdict: "built", env: [], limit: "Public endpoints; one request at a time per venue", terms: "The venues' public market-data endpoints, already read by the site", display: "yes", adds: "Daily funding back to each venue's start for BTC and ETH, so the carry tests already registered (sig-04) have history", feeds: ["feed:s4-funding-deribit", "feed:s4-funding-hyperliquid", "feed:s4-funding-kraken"], series: ["deribit:<coin>-PERPETUAL:funding-8h-1d", "hyperliquid:<coin>:funding-1h-1d", "kraken:PF_<coin>USD:funding-1h-1d"] },
  { id: "nbm-nbp", name: "NOAA National Blend of Models, probabilistic bulletin (NBP)", host: "noaa-nbm-grib2-pds.s3.amazonaws.com", verdict: "built", env: [], limit: "NOAA open data; small byte ranges of a 20-35 MB file", terms: "US government work, free for any use", display: "yes", adds: "The 10th, 50th and 90th percentile of each station's daily high and low, beside the blend's single figure", feeds: ["feed:s4-nbm-nbp"], series: ["nbp:<station>:<high|low>-<p10|p50|p90>-d1-1d"], test: T.nbp },
  { id: "pink-sheet", name: "World Bank Pink Sheet (monthly commodity prices)", host: "thedocs.worldbank.org", verdict: "already", env: [], limit: "One workbook a month", terms: "CC BY 4.0, commercial use included, credit required", display: "with-credit", credit: "World Bank Commodity Price Data (The Pink Sheet)", adds: "Already read by the Commodities tab since 2026-12-07 (fertilisers and minerals included); nothing new to build" },
  // ---- keyed, built OFF
  { id: "openweathermap", name: "OpenWeatherMap (5-day forecast)", host: "api.openweathermap.org", verdict: "off", env: ["OPENWEATHERMAP_API_KEY", "OPENWEATHER_API_KEY"], signup: "home.openweathermap.org/users/sign_up", limit: "Free: 60 calls a minute, 1,000,000 a month", quota: "openweathermap", terms: "Open licence (ODbL), commercial use permitted, credit required", display: "with-credit", credit: "Weather data provided by OpenWeather", adds: "A third forecast of each settlement station's daily high and low, as a candidate model input only", feeds: ["feed:s4-owm-forecast"], test: T.extra },
  { id: "weatherapi", name: "WeatherAPI.com (3-day forecast)", host: "api.weatherapi.com", verdict: "off", env: ["WEATHERAPI_KEY", "WEATHERAPI_API_KEY"], signup: "weatherapi.com/signup.aspx", limit: "Free: 100,000 calls a month, 3 forecast days", quota: "weatherapi", terms: "Free for commercial use; free users credit WeatherAPI.com by name; forecasts kept at most 24 hours", display: "with-credit", credit: "Powered by WeatherAPI.com", adds: "Another forecast of the stations' daily high and low, candidate input only", feeds: ["feed:s4-weatherapi-forecast"], test: T.extra, why: "Its 24-hour limit on keeping forecasts means only the forecast error, not the forecast, is kept for the test" },
  { id: "visual-crossing", name: "Visual Crossing (timeline forecast)", host: "weather.visualcrossing.com", verdict: "off", env: ["VISUALCROSSING_API_KEY", "VISUAL_CROSSING_API_KEY"], signup: "visualcrossing.com/sign-up", limit: "Free: 1,000 records a day", quota: "visual-crossing", terms: "Commercial use allowed on the free plan with credit; raw data may be shown to the public only where it is not readily exportable. Keyless use is not defined on its pages, so a key is required", display: "with-credit", credit: "Weather data by Visual Crossing", adds: "Another forecast of the stations' daily high and low, candidate input only", feeds: ["feed:s4-vc-forecast"], test: T.extra },
  { id: "marketstack", name: "Marketstack (end-of-day prices, US and world exchanges)", host: "api.marketstack.com", verdict: "off", env: ["MARKETSTACK_API_KEY", "MARKETSTACK_ACCESS_KEY", "MARKETSTACK_DATA"], signup: "marketstack.com/pricing", limit: "Professional plan ($49.99 a month, bought by the owner 2026-12-09): 100,000 requests a month, 15+ years of history; each request past 100,000 is billed", quota: "marketstack", terms: "Its pricing page labels the plan \"Commercial Use\"; the subscription agreement grants use and has no clause on showing, storing or crediting the data, and none that grants passing it on (research/marketstack-terms.md)", display: "with-credit", credit: "Marketstack, end of day", adds: "An end-of-day price and 15 years of daily history for US listings the site's own scan does not cover, foreign listings, dividends and splits. Shown only after its closes, splits and dividends have been compared with Yahoo and Alpaca", feeds: ["feed:s4-marketstack-eod"], why: "Read by its own collector step (marketstack.server.ts), which stops at 97,000 requests a month; switched on with /api/jobs?mode=marketstack-on" },
  // ---- read under personal-use terms since the owner's answer of 2026-12-09, and the holds that remain
  { id: "open-meteo", name: "Open-Meteo", host: "api.open-meteo.com", verdict: "already", personal: true, env: [], limit: "Free: under 10,000 calls a day, 5,000 an hour, 600 a minute", terms: "\"You may only use the free API services for non-commercial purposes\"; sites with subscriptions or advertisements count as commercial", display: "with-credit", credit: "Weather data by Open-Meteo.com (CC BY 4.0)", adds: "Already read, under its non-commercial terms (owner 2026-12-09: the site is personal and non-commercial)" },
  { id: "alpha-vantage", name: "Alpha Vantage", host: "www.alphavantage.co", verdict: "already", personal: true, env: ["ALPHA_VANTAGE_API_KEY", "ALPHAVANTAGE_API_KEY", "Alphaadvantage_API_Key"], limit: "Free: 25 requests a day", quota: "alpha-vantage", terms: "Free keys are for personal, non-commercial use unless agreed in writing", display: "with-credit", credit: "Alpha Vantage", adds: "Already read for the earnings calendar (one request a day) and a company's long record against the forecast, under its personal-use terms (owner 2026-12-09)" },
  { id: "tomorrow-io", name: "Tomorrow.io (5-day hourly forecast)", host: "api.tomorrow.io", verdict: "built", personal: true, env: ["TOMORROW_API_KEY", "TOMORROWIO_API_KEY", "Tomorrow_DATA"], signup: "tomorrow.io/weather-api", limit: "Free limits are not on the pages that could be read (second-hand: 500 requests a day, 25 an hour, 3 a second)", quota: "tomorrow-io", terms: "Commercial use is barred for accounts made on its website; the unaltered feed may not be stored; \"Powered by Tomorrow.io\" must stand beside any data shown. Its terms do not say what a free account may show in public", display: "internal", credit: "Powered by Tomorrow.io", adds: "A fourth outside forecast of each settlement station's daily high and low, as a candidate model input only", feeds: ["feed:s4-tomorrow-forecast"], test: UNLOCK_TEST, keep: "24 hours: the forecast is a working copy only and nothing goes to the long store", why: "Read with the owner's key since 2026-12-09 and shown on no page: its terms neither allow nor bar public display for a free account" },
  { id: "xweather", name: "Xweather (daily forecast)", host: "data.api.xweather.com", verdict: "off", personal: true, env: ["XWEATHER_CLIENT_ID"], envAlso: ["XWEATHER_CLIENT_SECRET"], signup: "xweather.com/pricing/weather-api-pay-as-you-go", limit: "Free developer tier: 15,000 accesses a month, 100 a minute", quota: "xweather", terms: "The developer tier is for non-commercial use only; every product needs the credit \"Powered by Vaisala Xweather\" with a link; caching may not outlast the answer's own cache headers", display: "with-credit", credit: "Powered by Vaisala Xweather", adds: "One more forecast of the stations' daily high and low, candidate input only", feeds: ["feed:s4-xweather-forecast"], keep: "24 hours: a working copy only", why: "Allowed since the owner's answer of 2026-12-09; waits for its two credentials. It joins no registered test yet" },
  { id: "oilpriceapi", name: "OilPriceAPI", host: null, verdict: "hold", env: ["OILPRICEAPI_KEY", "OIL_PRICE_API_KEY"], limit: "Free: 50 requests a day, latest prices only", terms: "Third-party prices are for internal use only; no plan allows showing them publicly. Only its EIA series are public domain, and the site reads EIA directly", display: "no", adds: "Nothing that may be shown; no EU carbon code was found in its list" },
  { id: "metals-api", name: "Metals-API and Commodities-API", host: null, verdict: "skipped", env: ["METALS_API_KEY", "COMMODITIES_API_KEY"], limit: "50 calls once, then paid from $19.99 a month", terms: "The free plan may not be used for any commercial or public use", display: "no", adds: "Spot metals, which Gold-API covers without a key" },
  { id: "massive", name: "Massive (formerly Polygon.io): minute bars for research", host: "api.massive.com", verdict: "off", personal: true, env: ["MASSIVE_API_KEY", "POLYGON_API_KEY"], signup: "massive.com/pricing", limit: "Free Stocks Basic: end of day, 2 years of history, about 5 calls a minute (the count is second-hand)", quota: "massive", terms: "Individual plans are \"solely for your own personal, non-commercial, and non-business purposes\"; data may be stored and used for one's own research and may not be shared or published; it must be deleted within 30 days of the plan ending", display: "internal", adds: "One-minute bars for twelve heavily traded names, kept as one summary a session (range, volume, realized volatility) for the site's own research", feeds: ["feed:s4-massive-minutes"], keep: "30 days after the last read (its terms: delete within 30 days of the plan ending)", why: "Research only, shown on no page: its licence does not permit sharing the data with anyone else" },
  { id: "siftingio", name: "SiftingIO", host: null, verdict: "hold", env: ["SIFTING_API_KEY", "SIFTINGIO_API_KEY"], limit: "Free: 10,000 calls a month per market, 5 symbols", terms: "Its terms page did not serve; its data sources are not named", display: "no", adds: "A price cross-check of unknown accuracy" },
  { id: "tradier", name: "Tradier (option chains)", host: null, verdict: "hold", env: ["TRADIER_API_TOKEN", "TRADIER_SANDBOX_TOKEN"], limit: "Needs a Tradier brokerage account; sandbox data is 15 minutes delayed", terms: "Market data may not be passed on to anyone without their own Tradier account; its API pages could not be read (404)", display: "no", adds: "Option chains, for a research-only implied-move test if the owner opens an account and accepts those terms" },
  { id: "eodhd", name: "EODHD (end-of-day spot checks)", host: "eodhd.com", verdict: "off", personal: true, env: ["EODHD_API_KEY"], signup: "eodhd.com/pricing", limit: "Free: 20 calls a day, 1 year of history", quota: "eodhd", terms: "Personal users may \"store, manipulate, and analyze the data for private, non-commercial purposes\"; displaying or redistributing it is prohibited", display: "internal", adds: "The latest close of twelve foreign listings, to check the site's other end-of-day reads", feeds: ["feed:s4-eodhd-eod"], why: "Research only, shown on no page: its terms prohibit display" },
  { id: "usda-fas", name: "USDA FAS export sales", host: null, verdict: "hold", env: ["USDA_FAS_API_KEY", "API_DATA_GOV_KEY"], limit: "Free api.data.gov key", terms: "Not read: usda.gov answered 403 to an earlier builder, so its pages were not asked again", display: "n/a", adds: "Weekly export sales for grains and oilseeds; the owner or the deployed server would have to read the documentation first" },
  { id: "imf-pcp", name: "IMF Primary Commodity Prices", host: null, verdict: "hold", env: [], limit: "Monthly", terms: "Not read: www.imf.org refused the site earlier, and the site does not go around a refusal by another IMF address", display: "n/a", adds: "Monthly indices the World Bank Pink Sheet largely covers" },
  { id: "thesportsdb", name: "TheSportsDB (last results per league)", host: "www.thesportsdb.com", verdict: "off", personal: true, env: ["THESPORTSDB_KEY"], signup: "thesportsdb.com/pricing", limit: "Free key: 30 requests a minute, 1 to 15 rows an answer", quota: "thesportsdb", terms: "The free key is for looking data up \"while developing and testing\"; commercial apps and services need the $20-a-month plan; data may be stored locally; no credit required", display: "internal", adds: "The last final score in each of four leagues, as a cross-check only: the free key's one-row answers cannot carry a schedule", feeds: ["feed:s4-thesportsdb-events"], why: "Kept as an internal cross-check and shown on no page: its free terms speak of developing and testing, not of a public site" },
  { id: "api-sports", name: "API-Sports", host: null, verdict: "hold", env: ["API_SPORTS_KEY"], limit: "Not read", terms: "Its site answered 403 to the builder's reading of its documentation, so nothing was read and nothing is built", display: "n/a", adds: "Unknown: nothing about it could be read" },
  { id: "api-ninjas", name: "API-Ninjas (NFL games)", host: "api.api-ninjas.com", verdict: "off", personal: true, env: ["API_NINJAS_KEY"], signup: "api-ninjas.com/pricing", limit: "Free: 3,000 calls a month, 100 an hour", quota: "api-ninjas", terms: "Free plan: \"solely for personal, non-commercial purposes\"; its output may not be made available to any third party", display: "internal", adds: "NFL final scores for the day and the day before, as a cross-check of the scores the site already has; no injuries or odds endpoint", feeds: ["feed:s4-apininjas-nfl"], why: "Research only, shown on no page: its free terms bar passing the output to anyone else" },
  { id: "gridiron", name: "GridIron Data (NFL players' injury status)", host: "api.gridirondata.com", verdict: "off", personal: true, env: ["GRIDIRON_API_KEY"], signup: "gridirondata.com", limit: "Free: 250 requests a month on its pages (its change log is reported to say 50), 10 a minute", quota: "gridiron", terms: "Data may not be used in a product that earns money without its commercial licence, and may not be resold or redistributed", display: "internal", adds: "Each player's injury status once a day, a second source beside the injury reports the site already reads", feeds: ["feed:s4-gridiron-players"], why: "Kept for the site's own NFL models and shown on no page: its terms bar redistributing the data" },
  { id: "mysportsfeeds", name: "MySportsFeeds (NFL box scores and injuries)", host: "api.mysportsfeeds.com", verdict: "off", personal: true, env: ["MYSPORTSFEEDS_API_KEY"], signup: "mysportsfeeds.com/contact-us (personal access is given on request)", limit: "No request limit is published; personal access is by request, free or from $5 a month, two most recent seasons", quota: "mysportsfeeds", terms: "\"It's even free for limited personal/private use\"; its pages have no licence text on showing the data in public, on credit or on storage", display: "internal", adds: "NFL games with final scores, each finished game's box score (team totals and the passing, rushing and receiving lines) and the injury list: the NFL desk's missing box-score source", feeds: ["feed:s4-msf-games", "feed:s4-msf-injuries"], why: "Kept for the site's own NFL models and shown on no page until MySportsFeeds says in writing that personal access may be shown in public. Its API documentation sits behind a sign-in, so the reader is built from general knowledge of its v2.1 API and must be checked on its first read" },
  { id: "sportsdataio", name: "SportsDataIO", host: null, verdict: "hold", env: ["SPORTSDATAIO_API_KEY"], limit: "30-day trial", terms: "Trial data is scrambled and may not be used for analysis or display", display: "no", adds: "Nothing usable" },
  { id: "benzinga", name: "Benzinga APIs", host: null, verdict: "hold", env: ["BENZINGA_API_KEY"], limit: "Trial keys", terms: "Its API page answered 403; a trial key would go dark. Alpaca's news (owner key) already carries Benzinga headlines", display: "n/a", adds: "Analyst ratings and calendars would need a paid plan" },
  { id: "fmp", name: "Financial Modeling Prep", host: null, verdict: "hold", env: [], limit: "Not read", terms: "Refused host: never contacted", display: "n/a", adds: "Nothing until the owner clears the refusal" },
  { id: "nasdaq-data-link", name: "Nasdaq Data Link", host: null, verdict: "hold", env: ["NASDAQ_DATA_LINK_API_KEY"], limit: "Not read", terms: "Nasdaq's own service; api.nasdaq.com refused the site on 2026-12-08 and the site does not go around a refusal", display: "n/a", adds: "Open macro and futures datasets" },
  { id: "philly-spf", name: "Philadelphia Fed Survey of Professional Forecasters", host: null, verdict: "skipped", env: [], limit: "Quarterly workbooks", terms: "No reuse wording; \"Copyright 2026. All rights reserved.\"; cite and link", display: "with-credit", adds: "Vintage macro references. Not built this round: the files are Excel workbooks only and the reader is left for the next round" },
];

export const s4ById = (id: string) => S4_SOURCES.find((s) => s.id === id) ?? null;

/**
 * The hosts read under personal-use terms (Open-Meteo by its parent domain: it serves several API hosts). The one
 * place every server request passes (net-meter.ts) stops them all while the site is marked commercial. Pure.
 */
export const PERSONAL_HOSTS: readonly string[] = [...new Set(S4_SOURCES.filter((x) => x.personal && x.host).map((x) => (x.id === "open-meteo" ? "open-meteo.com" : (x.host as string))))];
export function personalHost(host: string): boolean {
  const h = String(host ?? "").toLowerCase();
  return !!h && PERSONAL_HOSTS.some((p) => h === p || h.endsWith(`.${p}`));
}

export type KeyHealth = { id: string; name: string; verdict: Verdict; lookedFor: string[]; keyFound: boolean | null; line: string };

/**
 * The health block: per source, whether a key was found and which names were looked for. Names only: a value is
 * tested for being non-blank and nothing about it (not its length, not a character) is returned.
 */
export function keyHealth(env: Record<string, string | undefined>, sources: readonly S4Source[] = S4_SOURCES): KeyHealth[] {
  const lower = new Set(Object.keys(env).filter((k) => (env[k] ?? "").trim() !== "").map((k) => k.toLowerCase()));
  const has = (names: readonly string[]) => names.some((n) => lower.has(n.toLowerCase()));
  return sources.map((s) => {
    const lookedFor = [...s.env, ...(s.envAlso ?? [])];
    if (!lookedFor.length) return { id: s.id, name: s.name, verdict: s.verdict, lookedFor, keyFound: null, line: "no key needed" };
    const found = has(s.env) && (!s.envAlso || has(s.envAlso));
    const state = s.verdict === "hold" || s.verdict === "skipped" ? " (no reader: on hold)" : "";
    return { id: s.id, name: s.name, verdict: s.verdict, lookedFor, keyFound: found, line: `key found: ${found ? "yes" : "no"}; looked for ${lookedFor.join(", ")}${state}` };
  });
}

// ------------------------------------------------------------------ "Data use": who reads each stored series
export type DataUse = { prefix: string; usedBy: string[]; contextOnly?: string; candidateFor?: string };
/** Longest matching prefix wins. usedBy names models, registered tests and pages that READ the series today. */
export const DATA_USE: readonly DataUse[] = [
  { prefix: "ofr:fsi", usedBy: ["feature store: stress z (features_daily)", "Macro tab, market-wide card"] },
  { prefix: "bis:", usedBy: ["feature store: FX carry (features_daily)"] },
  { prefix: "cftc:", usedBy: ["feature store: hedging pressure (features_daily)", "Commodities tab"] },
  { prefix: "coingecko:", usedBy: ["feature store: coin momentum universe"] },
  { prefix: "yahoo:", usedBy: ["feature store: sector, country and FX momentum, vol-managed weight"] },
  { prefix: "deribit:", usedBy: ["feature store: funding percentile"], candidateFor: "sig-04 crypto carry and crash odds (history from this round's backfill)" },
  { prefix: "hyperliquid:", usedBy: [], candidateFor: "sig-04 crypto carry and crash odds, cross-venue mean" },
  { prefix: "kraken:", usedBy: [], candidateFor: "sig-04 crypto carry and crash odds, cross-venue mean" },
  { prefix: "alfred:", usedBy: ["models4 macro vintages"] },
  { prefix: "fred:", usedBy: ["models4 macro vintages"] },
  { prefix: "synoptic:", usedBy: [], candidateFor: `weather reference, must-also-report arm of ${T.ref}`, contextOnly: "research only: the provider's terms limit it to internal use" },
  { prefix: "cfbd:", usedBy: ["college football reference chance (kept copy feed:s4-cfbd-ref)"], candidateFor: T.cfb },
  { prefix: "goldapi:", usedBy: [], contextOnly: "a spot cross-check beside the futures price; the operator is unnamed, so it feeds no model" },
  { prefix: "gistemp:", usedBy: [], candidateFor: T.gtemp },
  { prefix: "era5:", usedBy: [], candidateFor: T.gtemp },
  { prefix: "eia:", usedBy: [], candidateFor: T.gas },
  { prefix: "nbp:", usedBy: [], candidateFor: T.nbp },
  { prefix: "nbs:", usedBy: [], candidateFor: T.nbp },
  { prefix: "owm:", usedBy: [], candidateFor: T.extra },
  { prefix: "vc:", usedBy: [], candidateFor: T.extra },
];

export function dataUseFor(seriesId: string): DataUse | null {
  let best: DataUse | null = null;
  for (const d of DATA_USE) if (seriesId.startsWith(d.prefix) && (!best || d.prefix.length > best.prefix.length)) best = d;
  return best;
}

export type DataUseRow = { seriesId: string; since: string | null; last: string | null; rows: number; revised: number; lastKnownAt: string | null; ageDays: number | null; usedBy: string[]; state: "used" | "candidate" | "context only" | "collected but unused"; note: string | null };

/** The Sources page's "Data use" table from the store's coverage. Pure. */
export function dataUseRows(series: ReadonlyArray<{ seriesId: string; rows: number; first: string | null; last: string | null; revised: number; lastKnownAt: string | null }>, now: number): { rows: DataUseRow[]; unused: number; total: number } {
  const rows = series.map((s): DataUseRow => {
    const u = dataUseFor(s.seriesId);
    const state: DataUseRow["state"] = u?.usedBy.length ? "used" : u?.candidateFor ? "candidate" : u?.contextOnly ? "context only" : "collected but unused";
    const note = u?.candidateFor ? `candidate input, waits for its test: ${u.candidateFor}${u.contextOnly ? `; ${u.contextOnly}` : ""}` : u?.contextOnly ?? null;
    const at = s.lastKnownAt ? Date.parse(s.lastKnownAt) : NaN;
    return { seriesId: s.seriesId, since: s.first, last: s.last, rows: s.rows, revised: s.revised, lastKnownAt: s.lastKnownAt, ageDays: Number.isFinite(at) ? Math.max(0, Math.round(((now - at) / 86_400_000) * 10) / 10) : null, usedBy: u?.usedBy ?? [], state, note };
  });
  return { rows, unused: rows.filter((r) => r.state === "collected but unused").length, total: rows.length };
}

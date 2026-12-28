// The feature catalogue for the owner's list of free market-data sources (2026-12-07 late: "Please incorporate all of
// these sources into our predictive modelling"). Every candidate feature from those sources, with its source, its
// release lag (point-in-time: a figure is usable only from its publication time), its frequency, and the models it
// could feed. A feature family may feed a combined model only after its registered test passed; until then it is
// context, and a failure is shown as a failure.
//
// Also the pure signal code of the yearly families (World Bank, Our World in Data), shared by
// scripts/backtest-model-sources.mjs and the page, so a signal means the same thing when it is scored and when shown.
// Pure: no host, no store.

export type ModelName = "stock picks" | "Drivers" | "sector" | "FX" | "commodities" | "crypto";
export type SourceStatus = "read" | "read on the server" | "owner decision" | "refused" | "skipped";

export type SourceEntry = {
  id: string;
  name: string;
  host: string | null;
  status: SourceStatus;
  /** How often the site reads it, in plain words. */
  cadence: string;
  /** For the source watch: hours a stored copy may go without new figures, or null when nothing is stored. */
  maxAgeHours: number | null;
  /** Terms or licence as checked, in plain words. */
  terms: string;
  feeds: ModelName[];
  /** What it gives the models now, or what it would add (owner decisions). */
  gives: string;
};

export type FeatureEntry = {
  id: string;
  family: string;
  source: string;
  label: string;
  frequency: "daily" | "weekly" | "monthly" | "quarterly" | "yearly";
  /** Plain words for when a figure becomes usable. */
  releaseLag: string;
  feeds: ModelName[];
  /** The register entry that tests it, or null when none (context only). */
  registerId: string | null;
};

export const WB_FX_ID = "2026-12-07-sources-worldbank-fx";
export const OWID_ID = "2026-12-07-sources-owid-commodities";
/** The SEC history test's sample is today's Under $10 list: a company that delisted or was bought earlier is missing (dataaudit10 B2). */
export const SURVIVORS_ONLY = "Companies on today's Under $10 list only: those that delisted or were bought earlier are missing, which flatters rules that flag weak companies.";
export const SEC_HISTORY_ID = "2026-12-07-sec-fundamentals-history";

/** Every source on the owner's list, in the list's order, with what was done. */
export const SOURCES: readonly SourceEntry[] = [
  { id: "fred", name: "FRED (St. Louis Fed)", host: "api.stlouisfed.org", status: "read", cadence: "on page load, kept half an hour", maxAgeHours: null, terms: "Free API; the FRED CSV download is refused from this site and not used.", feeds: ["sector", "Drivers"], gives: "Yield curve, 10-year yield, credit spread, VIX, jobless claims and the broad dollar. Their market states were scored against every sector before (Macro tab, macro-results.ts); on the Drivers card they are market-wide context, never counted." },
  { id: "sec", name: "SEC EDGAR (company filings)", host: "data.sec.gov", status: "read on the server", cadence: "8 companies a collector run, each again after 30 days", maxAgeHours: 24 * 40, terms: "Public; the SEC asks for at most 10 requests a second and a contact in the User-Agent. sec.gov refuses the machine this was built on, so only the server reads it.", feeds: ["Drivers", "stock picks"], gives: "Every filed quarter of revenue, cash, operating cash flow and shares outstanding, with the day it was filed, for the Under $10 stocks: the history test of four Drivers readings." },
  { id: "yahoo", name: "Yahoo Finance", host: "query1.finance.yahoo.com", status: "read", cadence: "the site's main price source", maxAgeHours: null, terms: "Already the price source. Its robots.txt disallows every path (read 2026-12-14); keeping it is an open owner decision.", feeds: ["stock picks", "Drivers", "sector", "FX", "commodities", "crypto"], gives: "Prices for every test here." },
  { id: "stooq", name: "Stooq", host: null, status: "refused", cadence: "not read", maxAgeHours: null, terms: "On the site's refused list; not contacted.", feeds: [], gives: "Nothing: Yahoo already gives the same daily prices." },
  { id: "alpha-vantage", name: "Alpha Vantage", host: "www.alphavantage.co", status: "owner decision", cadence: "not read (no key)", maxAgeHours: null, terms: "Free key needs a sign-up; 25 requests a day.", feeds: ["stock picks"], gives: "Would add: earnings-call transcripts sentiment and company overview fields for about 25 stocks a day. The reader exists (outside/alpha-vantage.ts) and waits for ALPHA_VANTAGE_API_KEY. Little the SEC and Yahoo do not already give." },
  { id: "worldbank", name: "World Bank", host: "api.worldbank.org", status: "read", cadence: "once a month (yearly figures)", maxAgeHours: 24 * 40, terms: "Open data, CC BY 4.0.", feeds: ["FX", "commodities"], gives: "Yearly GDP growth and inflation for the US and seven currency areas: the growth gap and inflation gap features for the currency models." },
  { id: "imf", name: "IMF", host: null, status: "refused", cadence: "not read", maxAgeHours: null, terms: "www.imf.org answered 403 (2026-12-01); not asked again. PortWatch (a different IMF service) is read for the Commodities tab.", feeds: [], gives: "Nothing new: the World Bank gives the same yearly figures." },
  { id: "dukascopy", name: "Dukascopy tick data", host: null, status: "skipped", cadence: "not read", maxAgeHours: null, terms: "Its documented bulk route is a requester-pays Amazon S3 bucket (needs an account and payment); datafeed.dukascopy.com gave no robots file (503) and no stated permission for automated download. Skipped until the owner decides.", feeds: [], gives: "Would add: minute and tick history for currencies, metals and indexes (intraday volatility, realised spread)." },
  { id: "census", name: "US Census Bureau (economic indicators)", host: "www.census.gov", status: "read", cadence: "every 12 hours (monthly releases)", maxAgeHours: null, terms: "Public domain; no key. Read from the Census Bureau's public \"Download all data\" files (Time Series / Trend Charts) since 2026-12-08; the api.census.gov route needs a key and is not used.", feeds: ["sector", "commodities"], gives: "Shown on the Macro tab as context: retail sales, housing starts, building permits and new-home sales, latest month and changes. No feature is tested yet; a surprise-against-trend feature for the sector models would need its own registered test first." },
  { id: "comtrade", name: "UN Comtrade", host: null, status: "owner decision", cadence: "not read", maxAgeHours: null, terms: "Its API needs a free subscription key; not signed up.", feeds: ["commodities"], gives: "Would add: monthly trade flows by commodity and country (who buys how much oil, copper, grain)." },
  { id: "owid", name: "Our World in Data", host: "ourworldindata.org", status: "read", cadence: "once a week (yearly figures)", maxAgeHours: 24 * 40, terms: "CC BY 4.0; robots.txt allows all. Oil and gas figures are the Energy Institute's, cited with them.", feeds: ["commodities"], gives: "Yearly world oil and gas production: the supply-growth features for the oil and gas models." },
  { id: "google-trends", name: "Google Trends", host: null, status: "refused", cadence: "not read", maxAgeHours: null, terms: "Refused earlier; not contacted.", feeds: [], gives: "Nothing." },
  { id: "pew", name: "Pew Research", host: null, status: "owner decision", cadence: "not read", maxAgeHours: null, terms: "Datasets need an account login.", feeds: [], gives: "Would add: survey attitudes (slow, yearly); unlikely to help a price model." },
  { id: "statista", name: "Statista", host: null, status: "owner decision", cadence: "not read", maxAgeHours: null, terms: "Paid.", feeds: [], gives: "Would add: compiled industry statistics, mostly copies of public sources already listed." },
];

/** Every candidate feature from those sources. */
export const FEATURES: readonly FeatureEntry[] = [
  { id: "sec-revenue-growth", family: "SEC company figures", source: "sec", label: "Revenue up on a year before, rising most quarters", frequency: "quarterly", releaseLag: "from the day the 10-Q or 10-K is filed (its filing date)", feeds: ["Drivers", "stock picks"], registerId: SEC_HISTORY_ID },
  { id: "sec-revenue-fall", family: "SEC company figures", source: "sec", label: "Revenue down 10% or more on a year before", frequency: "quarterly", releaseLag: "from the filing date", feeds: ["Drivers", "stock picks"], registerId: SEC_HISTORY_ID },
  { id: "sec-no-burn", family: "SEC company figures", source: "sec", label: "Operations brought cash in last quarter (no cash burn)", frequency: "quarterly", releaseLag: "from the filing date", feeds: ["Drivers", "stock picks"], registerId: SEC_HISTORY_ID },
  { id: "sec-short-runway", family: "SEC company figures", source: "sec", label: "Cash lasts under 4 quarters at the latest burn", frequency: "quarterly", releaseLag: "from the filing date", feeds: ["Drivers", "stock picks"], registerId: SEC_HISTORY_ID },
  { id: "sec-share-growth", family: "SEC company figures", source: "sec", label: "Shares outstanding up 20% or more in a year", frequency: "quarterly", releaseLag: "from the filing date", feeds: ["Drivers", "stock picks"], registerId: SEC_HISTORY_ID },
  { id: "wb-growth-gap", family: "World Bank country figures", source: "worldbank", label: "Country's GDP growth above the US's (last full year)", frequency: "yearly", releaseLag: "year Y from 1 July of Y+1", feeds: ["FX"], registerId: WB_FX_ID },
  { id: "wb-inflation-gap", family: "World Bank country figures", source: "worldbank", label: "Country's inflation below the US's (last full year)", frequency: "yearly", releaseLag: "year Y from 1 July of Y+1", feeds: ["FX"], registerId: WB_FX_ID },
  { id: "owid-oil-supply", family: "Our World in Data energy", source: "owid", label: "World oil production growing slower than its 5-year pace", frequency: "yearly", releaseLag: "year Y from 1 July of Y+1 (Statistical Review in late June)", feeds: ["commodities"], registerId: OWID_ID },
  { id: "owid-gas-supply", family: "Our World in Data energy", source: "owid", label: "World gas production growing slower than its 5-year pace", frequency: "yearly", releaseLag: "year Y from 1 July of Y+1", feeds: ["commodities"], registerId: OWID_ID },
  { id: "fred-curve", family: "FRED market states", source: "fred", label: "Yield curve, credit spread, VIX, claims and dollar states", frequency: "daily", releaseLag: "1 to 6 days, per series (macro.ts lagDays)", feeds: ["sector"], registerId: null },
];

// ------------------------------------------------------------------ point-in-time

/** The day a yearly figure for `year` may first be used (World Bank WDI and the Statistical Review: 1 July next year). */
export const yearlyUsableFrom = (year: number): string => `${year + 1}-07-01`;

/** The newest year whose figure is usable on `day` (point-in-time). */
export const latestUsableYear = (day: string): number => {
  const y = Number(day.slice(0, 4));
  return day >= `${y}-07-01` ? y - 1 : y - 2;
};

// ------------------------------------------------------------------ World Bank features

export type CountryYears = Record<string, Record<number, number>>;
/** Currency pair -> World Bank country id, and whether the Yahoo quote is USD per foreign unit. */
export const FX_PAIRS: ReadonlyArray<{ pair: string; country: string; usdPerForeign: boolean }> = [
  { pair: "EURUSD=X", country: "EMU", usdPerForeign: true },
  { pair: "GBPUSD=X", country: "GB", usdPerForeign: true },
  { pair: "AUDUSD=X", country: "AU", usdPerForeign: true },
  { pair: "NZDUSD=X", country: "NZ", usdPerForeign: true },
  { pair: "JPY=X", country: "JP", usdPerForeign: false },
  { pair: "USDCAD=X", country: "CA", usdPerForeign: false },
  { pair: "USDCHF=X", country: "CH", usdPerForeign: false },
];

/** +1 = favour the foreign currency, -1 = favour the dollar, null = a figure missing. Uses only year latestUsableYear(day). */
export function growthGapSignal(growth: CountryYears, country: string, day: string): 1 | -1 | null {
  const y = latestUsableYear(day);
  const f = growth[country]?.[y];
  const u = growth.US?.[y];
  if (f == null || u == null) return null;
  return f > u ? 1 : -1;
}
export function inflationGapSignal(inflation: CountryYears, country: string, day: string): 1 | -1 | null {
  const y = latestUsableYear(day);
  const f = inflation[country]?.[y];
  const u = inflation.US?.[y];
  if (f == null || u == null) return null;
  return f < u ? 1 : -1;
}

// ------------------------------------------------------------------ Our World in Data features

/** +1 = favour the commodity (supply growing slower than its 5-year pace), -1 = the opposite, null = too little data. */
export function supplySignal(byYear: Record<number, number>, day: string): 1 | -1 | null {
  const y = latestUsableYear(day);
  const g = (k: number) => (byYear[k] != null && byYear[k - 1] != null && byYear[k - 1] > 0 ? byYear[k] / byYear[k - 1] - 1 : null);
  const now = g(y);
  const base = [1, 2, 3, 4, 5].map((k) => g(y - k));
  if (now == null || base.some((x) => x == null)) return null;
  const pace = (base as number[]).reduce((a, x) => a + x, 0) / 5;
  return now < pace ? 1 : now > pace ? -1 : null;
}

// ------------------------------------------------------------------ yearly returns on closes

export type Closes = { days: string[]; close: number[] };
/** Index of the first session on or after `day`, or -1. */
export function sessionOnOrAfter(c: Closes, day: string): number {
  let lo = 0, hi = c.days.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (c.days[m] < day) lo = m + 1;
    else hi = m;
  }
  return lo < c.days.length ? lo : -1;
}
/** Return from the first session on or after 1 July T to the first on or after 1 July T+1 (or the last close if >= 200 sessions later). */
export function yearReturn(c: Closes, year: number, usdPerForeign = true): { from: string; to: string; r: number } | null {
  const i = sessionOnOrAfter(c, `${year}-07-01`);
  if (i < 0) return null;
  let j = sessionOnOrAfter(c, `${year + 1}-07-01`);
  if (j < 0) j = c.days.length - 1 - i >= 200 ? c.days.length - 1 : -1;
  if (j < 0) return null;
  const a = usdPerForeign ? c.close[i] : 1 / c.close[i];
  const b = usdPerForeign ? c.close[j] : 1 / c.close[j];
  return { from: c.days[i], to: c.days[j], r: b / a - 1 };
}

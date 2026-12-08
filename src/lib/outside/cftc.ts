// CFTC Commitments of Traders: who holds the futures behind a fund. Not an OutsideReader; a plain data function the
// fund and stock cards can show. Source: the CFTC's open-data (Socrata) API, no key. One request returns about three
// years of weekly rows for one market.
//
// Datasets on publicreporting.cftc.gov (confirmed 2026-12-01):
//   6dca-aqww  Legacy - Futures Only            (used here: "non-commercial" = large speculators)
//   72hh-3qpy  Disaggregated - Futures Only     (commodities split into producers, swap dealers, managed money)
//   gpe5-46if  TFF - Futures Only               (financial futures split into dealers, asset managers, leveraged funds)
import { politeFetch } from "../polite-fetch.ts";

export const CFTC_LEGACY_DATASET = "6dca-aqww";
export const CFTC_DISAGGREGATED_DATASET = "72hh-3qpy";
export const CFTC_TFF_DATASET = "gpe5-46if";

/** A page a person can open: the CFTC's Commitments of Traders home, with links to every weekly report. */
export const CFTC_PAGE = "https://www.cftc.gov/MarketReports/CommitmentsofTraders/index.htm";

export type CftcMarket = {
  /** The CFTC's contract market code, which stays the same when the market's display name is reworded. */
  code: string;
  /** The market's name as the CFTC prints it. */
  name: string;
  /** Plain words for the card, e.g. "S&P 500 futures". */
  plain: string;
};

const ES: CftcMarket = { code: "13874A", name: "E-MINI S&P 500 - CHICAGO MERCANTILE EXCHANGE", plain: "S&P 500 futures" };
const RTY: CftcMarket = { code: "239742", name: "RUSSELL E-MINI - CHICAGO MERCANTILE EXCHANGE", plain: "Russell 2000 small-company futures" };
const NQ: CftcMarket = { code: "209742", name: "NASDAQ MINI - CHICAGO MERCANTILE EXCHANGE", plain: "Nasdaq 100 futures" };
const YM: CftcMarket = { code: "124603", name: "DJIA x $5 - CHICAGO BOARD OF TRADE", plain: "Dow futures" };
const ZB: CftcMarket = { code: "020601", name: "UST BOND - CHICAGO BOARD OF TRADE", plain: "long-term US Treasury bond futures" };
const ZN: CftcMarket = { code: "043602", name: "UST 10Y NOTE - CHICAGO BOARD OF TRADE", plain: "10-year US Treasury note futures" };
const GC: CftcMarket = { code: "088691", name: "GOLD - COMMODITY EXCHANGE INC.", plain: "gold futures" };
const SI: CftcMarket = { code: "084691", name: "SILVER - COMMODITY EXCHANGE INC.", plain: "silver futures" };
const CL: CftcMarket = { code: "067651", name: "WTI-PHYSICAL - NEW YORK MERCANTILE EXCHANGE", plain: "US crude oil (WTI) futures" };
const NG: CftcMarket = { code: "023651", name: "NAT GAS NYME - NEW YORK MERCANTILE EXCHANGE", plain: "natural gas futures" };
const BTC: CftcMarket = { code: "133741", name: "BITCOIN - CHICAGO MERCANTILE EXCHANGE", plain: "CME bitcoin futures" };
const ETH: CftcMarket = { code: "146021", name: "ETHER CASH SETTLED - CHICAGO MERCANTILE EXCHANGE", plain: "CME ether futures" };
const EUR: CftcMarket = { code: "099741", name: "EURO FX - CHICAGO MERCANTILE EXCHANGE", plain: "euro futures" };
const JPY: CftcMarket = { code: "097741", name: "JAPANESE YEN - CHICAGO MERCANTILE EXCHANGE", plain: "Japanese yen futures" };
const EAFE: CftcMarket = { code: "244041", name: "MSCI EAFE - ICE FUTURES U.S.", plain: "developed-markets (MSCI EAFE) futures" };
const EM: CftcMarket = { code: "244042", name: "MSCI EM INDEX - ICE FUTURES U.S.", plain: "emerging-markets (MSCI EM) futures" };

/**
 * Symbol (a fund the site shows, a futures root, or a plain name) to the CFTC market that best stands for it. null
 * means there is no single matching futures market (DBC is a basket of many commodities; VNQ's real-estate future is
 * too thinly traded to say anything).
 */
export const CFTC_MARKETS: Record<string, CftcMarket | null> = {
  // The site's nine portfolio funds
  SPY: ES, IWM: RTY, EFA: EAFE, EEM: EM, VNQ: null, TLT: ZB, IEF: ZN, GLD: GC, DBC: null,
  // Other funds on the desk with a clear futures twin
  QQQ: NQ, DIA: YM, SLV: SI, USO: CL, UNG: NG,
  // Futures roots and plain names
  ES, RTY, NQ, YM, ZB, ZN, GC, SI, CL, NG,
  BTC, "BTC-USD": BTC, BITCOIN: BTC, ETH, "ETH-USD": ETH,
  "6E": EUR, EUR, EURO: EUR, "6J": JPY, JPY, YEN: JPY,
  CRUDE: CL, OIL: CL, WTI: CL, GOLD: GC,
};

export function marketFor(symbol: string): CftcMarket | null {
  const key = String(symbol ?? "").trim().toUpperCase();
  return Object.prototype.hasOwnProperty.call(CFTC_MARKETS, key) ? CFTC_MARKETS[key] : null;
}

export type CotWeek = {
  /** Report date (the Tuesday the positions are counted), YYYY-MM-DD. */
  date: string;
  /** Large speculators (CFTC "non-commercial"): long contracts minus short contracts. */
  largeSpecNet: number;
  /** Commercial traders (hedgers, and for financial futures the dealers and asset managers): long minus short. */
  commercialNet: number;
  /** Contracts still open. */
  openInterest: number;
  /** largeSpecNet as a share of open interest, e.g. 0.12 for net long 12%. */
  netShareOfOpenInterest: number;
};

function num(v: unknown): number | null {
  if (typeof v !== "string" && typeof v !== "number") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** Rows as the Socrata API returns them (any order) to weeks, oldest first. Rows with a missing figure are skipped. */
export function parseCotRows(rows: unknown): CotWeek[] {
  if (!Array.isArray(rows)) return [];
  const out = new Map<string, CotWeek>();
  for (const r of rows) {
    if (!r || typeof r !== "object") continue;
    const row = r as Record<string, unknown>;
    const date = typeof row.report_date_as_yyyy_mm_dd === "string" ? row.report_date_as_yyyy_mm_dd.slice(0, 10) : "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const oi = num(row.open_interest_all);
    const ncL = num(row.noncomm_positions_long_all);
    const ncS = num(row.noncomm_positions_short_all);
    const cL = num(row.comm_positions_long_all);
    const cS = num(row.comm_positions_short_all);
    if (oi === null || ncL === null || ncS === null || cL === null || cS === null || oi <= 0) continue;
    const largeSpecNet = ncL - ncS;
    out.set(date, { date, largeSpecNet, commercialNet: cL - cS, openInterest: oi, netShareOfOpenInterest: largeSpecNet / oi });
  }
  return [...out.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/**
 * Where the latest week's net share of open interest stands among the weeks of the past `years` years before it:
 * the share of those earlier weeks with a lower figure (0 to 1). Uses the share of open interest, not raw contracts,
 * so a market that has grown is compared fairly. null when fewer than 52 earlier weeks are available.
 */
export function netPercentile(weeks: CotWeek[], years = 3): number | null {
  if (weeks.length < 2) return null;
  const latest = weeks[weeks.length - 1];
  const from = Date.parse(latest.date) - years * 365.25 * 86400000;
  const earlier = weeks.slice(0, -1).filter((w) => Date.parse(w.date) >= from);
  if (earlier.length < 52) return null;
  const below = earlier.filter((w) => w.netShareOfOpenInterest < latest.netShareOfOpenInterest).length;
  return below / earlier.length;
}

/** "Large speculators are net long 12% of open interest, higher than in 80% of weeks over the past three years." */
export function positioningSentence(latest: CotWeek, percentile: number | null): string {
  const r = Math.round(Math.abs(latest.netShareOfOpenInterest) * 100);
  const pct = r === 0 ? "less than 1" : String(r);
  const side = latest.largeSpecNet > 0 ? `net long ${pct}%` : latest.largeSpecNet < 0 ? `net short ${pct}%` : "exactly flat";
  const head = `Large speculators are ${side}${latest.largeSpecNet === 0 ? "" : " of open interest"}`;
  if (percentile === null) return `${head}; there is too little history here to compare it with past weeks.`;
  const p = Math.round(percentile * 100);
  // percentile counts weeks with a LOWER (more short) figure. For a net short position "higher" would read as "more
  // short", the opposite of what it means, so say "less short" instead.
  const compare = latest.largeSpecNet < 0 ? "less short" : "higher";
  return `${head}, ${compare} than in ${p}% of weeks over the past three years.`;
}

/** The one Socrata request: about three years of weekly rows for one market, newest first. */
export function cotRequestUrl(code: string, now: number, years = 3): string {
  const from = new Date(now - (years * 365.25 + 21) * 86400000).toISOString().slice(0, 10);
  const params = new URLSearchParams({
    $select: [
      "report_date_as_yyyy_mm_dd", "market_and_exchange_names", "open_interest_all",
      "noncomm_positions_long_all", "noncomm_positions_short_all", "comm_positions_long_all", "comm_positions_short_all",
    ].join(","),
    $where: `cftc_contract_market_code='${code.replace(/'/g, "")}' AND report_date_as_yyyy_mm_dd>='${from}'`,
    $order: "report_date_as_yyyy_mm_dd DESC",
    $limit: String(Math.ceil(years * 53) + 10),
  });
  return `https://publicreporting.cftc.gov/resource/${CFTC_LEGACY_DATASET}.json?${params.toString()}`;
}

export type Positioning = {
  symbol: string;
  market: CftcMarket;
  /** The Tuesday the positions were counted (published the following Friday), YYYY-MM-DD. */
  reportDate: string;
  latest: CotWeek;
  /** Share of the past three years' weeks with a lower net share of open interest (0 to 1), or null. */
  percentile: number | null;
  sentence: string;
  /** What the figures are and their limits, in plain words. */
  note: string;
  url: string;
  source: string;
};

export const POSITIONING_NOTE =
  "Large speculators are traders the CFTC counts as non-commercial, mostly funds betting on price; open interest is all contracts still open. " +
  "Positions are counted on Tuesday and published the following Friday, and this has not been tested here as a signal.";

/** Latest CFTC positioning for a symbol, or null when there is no matching market or anything fails. Never throws. */
export async function positioning(symbol: string, now: number = Date.now()): Promise<Positioning | null> {
  try {
    const market = marketFor(symbol);
    if (!market) return null;
    const res = await politeFetch(cotRequestUrl(market.code, now), {
      headers: { "User-Agent": "PulseDesk/1.0", Accept: "application/json" },
      signal: AbortSignal.timeout(8000),
    });
    if (res.status !== 200) return null;
    const weeks = parseCotRows(await res.json());
    if (weeks.length === 0) return null;
    const latest = weeks[weeks.length - 1];
    // A figure more than five weeks old means the market stopped reporting or the code changed: say nothing.
    if (now - Date.parse(latest.date) > 35 * 86400000) return null;
    const percentile = netPercentile(weeks);
    return {
      symbol: String(symbol).trim().toUpperCase(),
      market,
      reportDate: latest.date,
      latest,
      percentile,
      sentence: `${positioningSentence(latest, percentile)} (${market.plain}, CFTC report of ${latest.date}.)`,
      note: POSITIONING_NOTE,
      url: CFTC_PAGE,
      source: "CFTC Commitments of Traders",
    };
  } catch {
    return null;
  }
}

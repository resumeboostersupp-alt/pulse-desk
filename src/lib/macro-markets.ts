// Futures, Currencies and Commodities tabs, 2026-12-07 upgrade: the pure pieces. No request is made here and nothing
// here imports a server module, so the browser bundle and the tests share it. macro-markets.server.ts reads the hosts.
//
// Sources, each shape confirmed with a live read on 2026-12-06 (fixtures in src/lib/__fixtures__/macro-markets/):
//   CFTC Traders in Financial Futures, futures only (publicreporting.cftc.gov dataset gpe5-46if, no key): one request
//     for three years of weekly rows of the 24 financial markets below (about 1.3 MB, 158 weeks each).
//   Yahoo Finance spark (query1.finance.yahoo.com, the host the price board reads): the front and next listed contract
//     of each financial future by its exchange symbol ("ESH27.CME", "ZNH27.CBT", "6EH27.CME"); all 20 asked answered.
//   US Treasury daily par yield curve CSV (home.treasury.gov, the file the Futures tab already reads), "3 Mo", "2 Yr"
//     and "10 Yr" columns, this year's and last year's files.
//   Policy rates from each bank's own key-less service: the New York Fed (markets.newyorkfed.org, the fed funds target
//     range published with the effective rate), the Swiss National Bank (data.snb.ch cube snbgwdzid, series LZ),
//     Norges Bank (data.norges-bank.no, IR B.KPRA.SD.R), the Riksbank (api.riksbank.se, SECBREPOEFF) and the Reserve
//     Bank of Australia (www.rba.gov.au table F1, "Cash Rate Target").
// Everything here describes what has been published. None of it is a forecast and none of it is used in any score.
import { INDEX_SESSIONS, indexTradingNow, tradingNow, type PriceKind } from "./feed-freshness.ts";
import type { Close } from "./tab-extras.ts";
import { signedMinus } from "./signed-text.ts";

const DAY = 86400_000;
const finite = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const round = (x: number, d = 4) => Math.round(x * 10 ** d) / 10 ** d;
const num = (v: unknown): number | null => {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string" || !v.trim()) return null;
  const n = Number(v.trim());
  return Number.isFinite(n) ? n : null;
};

export const UNTESTED = "Untested — shown as context, not used in any score.";
export const DASH = "–";

// ------------------------------------------------------------------ sessions

const NY_WHEN = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "numeric", minute: "2-digit" });
const NY_DAYKEY = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" });

/** Whether a board market is in its session at `ms`: its own exchange hours when INDEX_SESSIONS lists it, else its kind's. */
export function inSession(kind: PriceKind, symbol: string | null | undefined, ms: number): boolean {
  const s = kind === "futures" && symbol ? INDEX_SESSIONS[symbol] : undefined;
  return s ? indexTradingNow(s, ms) : tradingNow(kind, ms);
}

export type SessionState = { open: boolean; text: string; nextOpen: number | null };

/** "6 PM ET" on the same New York day, "Sun 6 PM ET" otherwise. */
export function nyOpenText(ms: number, now: number): string {
  const parts = Object.fromEntries(NY_WHEN.formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
  const clock = `${parts.hour}${parts.minute === "00" ? "" : `:${parts.minute}`} ${parts.dayPeriod}`;
  return NY_DAYKEY.format(new Date(ms)) === NY_DAYKEY.format(new Date(now)) ? `${clock} ET` : `${parts.weekday} ${clock} ET`;
}

/**
 * "open", or "closed · reopens Sun 6 PM ET". The next open is found by stepping forward five minutes at a time (at most
 * five days). Exchange holidays are not known here, so on a holiday the reopening time shown can be a day early.
 */
export function sessionState(kind: PriceKind, symbol: string | null | undefined, now: number): SessionState {
  if (kind === "crypto") return { open: true, text: "open (trades all week)", nextOpen: null };
  if (inSession(kind, symbol, now)) return { open: true, text: "open", nextOpen: null };
  let t = Math.ceil(now / 300_000) * 300_000;
  for (let i = 0; i < 5 * 288; i++, t += 300_000) {
    if (inSession(kind, symbol, t)) return { open: false, text: `closed · reopens ${nyOpenText(t, now)}`, nextOpen: t };
  }
  return { open: false, text: "closed", nextOpen: null };
}

// ------------------------------------------------------------------ the financial futures the site carries

export type FinFuture = {
  root: string;
  /** CFTC contract market code in the Traders in Financial Futures report. */
  cftc: string;
  /** Exchange suffix and listed months for the second-contract quote. */
  exch: "CME" | "CBT";
  months: string;
  plain: string;
};

const Q = "HMUZ";
const ALL = "FGHJKMNQUVXZ";
/** Codes and listed months checked against the CFTC's 2025-12-02 TFF rows and Yahoo's 2026-12-06 answers. */
export const FIN_FUTURES: FinFuture[] = [
  { root: "ES", cftc: "13874A", exch: "CME", months: Q, plain: "E-mini S&P 500" },
  { root: "NQ", cftc: "209742", exch: "CME", months: Q, plain: "E-mini Nasdaq-100" },
  { root: "YM", cftc: "124603", exch: "CBT", months: Q, plain: "E-mini Dow ($5)" },
  { root: "RTY", cftc: "239742", exch: "CME", months: Q, plain: "E-mini Russell 2000" },
  { root: "ZT", cftc: "042601", exch: "CBT", months: Q, plain: "2-year Treasury note" },
  { root: "ZF", cftc: "044601", exch: "CBT", months: Q, plain: "5-year Treasury note" },
  { root: "ZN", cftc: "043602", exch: "CBT", months: Q, plain: "10-year Treasury note" },
  { root: "ZB", cftc: "020601", exch: "CBT", months: Q, plain: "Treasury bond" },
  { root: "UB", cftc: "020604", exch: "CBT", months: Q, plain: "Ultra Treasury bond" },
  { root: "ZQ", cftc: "045601", exch: "CBT", months: ALL, plain: "30-day fed funds" },
  { root: "SR3", cftc: "134741", exch: "CME", months: Q, plain: "Three-month SOFR" },
  { root: "6E", cftc: "099741", exch: "CME", months: Q, plain: "Euro" },
  { root: "6J", cftc: "097741", exch: "CME", months: Q, plain: "Japanese yen" },
  { root: "6B", cftc: "096742", exch: "CME", months: Q, plain: "British pound" },
  { root: "6A", cftc: "232741", exch: "CME", months: Q, plain: "Australian dollar" },
  { root: "6C", cftc: "090741", exch: "CME", months: Q, plain: "Canadian dollar" },
  { root: "6S", cftc: "092741", exch: "CME", months: Q, plain: "Swiss franc" },
  { root: "6M", cftc: "095741", exch: "CME", months: Q, plain: "Mexican peso" },
  { root: "6N", cftc: "112741", exch: "CME", months: Q, plain: "New Zealand dollar" },
  { root: "BTC", cftc: "133741", exch: "CME", months: ALL, plain: "CME bitcoin" },
  { root: "ETH", cftc: "146021", exch: "CME", months: ALL, plain: "CME ether" },
];
/** TFF markets read for the currencies only (no future of theirs is on the board). */
export const FX_ONLY_TFF: Array<{ ccy: string; cftc: string; plain: string }> = [
  { ccy: "DXY", cftc: "098662", plain: "US dollar index (ICE)" },
  { ccy: "BRL", cftc: "102741", plain: "Brazilian real" },
  { ccy: "ZAR", cftc: "122741", plain: "South African rand" },
];
/** Currency → the CME future priced in dollars per unit of it. */
export const CCY_FUTURE: Record<string, string> = { EUR: "6E", JPY: "6J", GBP: "6B", AUD: "6A", CAD: "6C", CHF: "6S", MXN: "6M", NZD: "6N" };

export const finFuture = (root: string): FinFuture | undefined => FIN_FUTURES.find((f) => f.root === root);
export const TFF_CODES = [...FIN_FUTURES.map((f) => f.cftc), ...FX_ONLY_TFF.map((f) => f.cftc)];

/** The futures root of a board id: "ES=F" is ES; anything else (an index, a yield) is null. */
export const rootOf = (id: string): string | null => (/^([A-Z0-9]{1,4})=F$/.exec(String(id ?? "").toUpperCase())?.[1] ?? null);

// ------------------------------------------------------------------ CFTC Traders in Financial Futures

export const CFTC_TFF_DATASET = "gpe5-46if";
export const CFTC_TFF_PAGE = "https://www.cftc.gov/MarketReports/CommitmentsofTraders/index.htm";

/** One request: every financial market's weekly rows since `from` (YYYY-MM-DD), newest first. */
export function tffUrl(from: string): string {
  const p = new URLSearchParams({
    $select: [
      "report_date_as_yyyy_mm_dd", "cftc_contract_market_code", "open_interest_all",
      "dealer_positions_long_all", "dealer_positions_short_all", "asset_mgr_positions_long", "asset_mgr_positions_short",
      "lev_money_positions_long", "lev_money_positions_short",
    ].join(","),
    $where: `report_date_as_yyyy_mm_dd>='${from}' AND cftc_contract_market_code in(${TFF_CODES.map((c) => `'${c}'`).join(",")})`,
    $order: "report_date_as_yyyy_mm_dd DESC",
    $limit: "5000",
  });
  return `https://publicreporting.cftc.gov/resource/${CFTC_TFF_DATASET}.json?${p.toString()}`;
}

export type TffRead = {
  code: string;
  /** The Tuesday the positions were counted (published the following Friday). */
  date: string;
  openInterest: number | null;
  /** Leveraged funds (hedge funds, CTAs) long minus short, contracts. */
  levNet: number;
  levShare: number | null;
  levChange: number | null;
  /** Share of the other weeks read with a lower leveraged-funds net (0 = lowest in the span, 1 = highest). */
  levPercentile: number | null;
  /** Asset managers (pension funds, mutual funds) long minus short. */
  amNet: number | null;
  amChange: number | null;
  dealerNet: number | null;
  weeks: number;
  firstDate: string;
};

/** Each financial market's newest week, its change on the week and the place of leveraged funds' net in the weeks read. Pure. */
export function parseTff(json: unknown): TffRead[] | null {
  if (!Array.isArray(json)) return null;
  type W = { date: string; lev: number; oi: number | null; am: number | null; dealer: number | null };
  const by = new Map<string, W[]>();
  for (const r of json as Array<Record<string, unknown>>) {
    const code = typeof r?.cftc_contract_market_code === "string" ? r.cftc_contract_market_code.trim() : "";
    const date = typeof r?.report_date_as_yyyy_mm_dd === "string" ? r.report_date_as_yyyy_mm_dd.slice(0, 10) : "";
    const l = num(r?.lev_money_positions_long);
    const s = num(r?.lev_money_positions_short);
    if (!code || !/^\d{4}-\d{2}-\d{2}$/.test(date) || l == null || s == null) continue;
    const al = num(r?.asset_mgr_positions_long);
    const as = num(r?.asset_mgr_positions_short);
    const dl = num(r?.dealer_positions_long_all);
    const ds = num(r?.dealer_positions_short_all);
    const list = by.get(code) ?? [];
    if (!list.some((w) => w.date === date)) list.push({ date, lev: l - s, oi: num(r?.open_interest_all), am: al != null && as != null ? al - as : null, dealer: dl != null && ds != null ? dl - ds : null });
    by.set(code, list);
  }
  const out: TffRead[] = [];
  for (const [code, xs] of by) {
    xs.sort((a, b) => b.date.localeCompare(a.date));
    const [a, b0] = xs;
    // "The week before" only when it is within three weeks.
    const b = b0 && Date.parse(`${a.date}T00:00:00Z`) - Date.parse(`${b0.date}T00:00:00Z`) <= 21 * DAY ? b0 : undefined;
    const below = xs.slice(1).filter((x) => x.lev < a.lev).length;
    out.push({
      code,
      date: a.date,
      openInterest: a.oi,
      levNet: a.lev,
      levShare: a.oi ? round(a.lev / a.oi, 3) : null,
      levChange: b ? a.lev - b.lev : null,
      levPercentile: xs.length >= 52 ? round(below / (xs.length - 1), 3) : null,
      amNet: a.am,
      amChange: b && a.am != null && b.am != null ? a.am - b.am : null,
      dealerNet: a.dealer,
      weeks: xs.length,
      firstDate: xs[xs.length - 1].date,
    });
  }
  return out.length ? out.sort((x, y) => x.code.localeCompare(y.code)) : null;
}

/** One row's positioning in the words the tables use: who, net, change, 3-year place, report date. */
export type Positioning = {
  who: "Leveraged funds" | "Managed money";
  net: number;
  change: number | null;
  share: number | null;
  percentile: number | null;
  weeks: number;
  date: string;
  report: "Traders in Financial Futures" | "Disaggregated";
};

/** A report more than five weeks old means the market stopped reporting or its code changed: say nothing. */
export const cotFresh = (date: string, now: number): boolean => now - Date.parse(`${date}T00:00:00Z`) <= 35 * DAY;

export function fromTff(t: TffRead | undefined | null, now: number): Positioning | null {
  if (!t || !cotFresh(t.date, now)) return null;
  return { who: "Leveraged funds", net: t.levNet, change: t.levChange, share: t.levShare, percentile: t.levPercentile, weeks: t.weeks, date: t.date, report: "Traders in Financial Futures" };
}

/** The Commodities tab's disaggregated read (outside/commodities.ts CotRead) in the same shape. */
export function fromDisagg(c: { date: string; mmNet: number; mmChange: number | null; mmNetShare: number | null; mmPercentile: number | null; weeks: number } | undefined | null, now: number): Positioning | null {
  if (!c || !cotFresh(c.date, now)) return null;
  return { who: "Managed money", net: c.mmNet, change: c.mmChange, share: c.mmNetShare, percentile: c.mmPercentile, weeks: c.weeks, date: c.date, report: "Disaggregated" };
}

/**
 * Why a board future has no positioning cell (backlog, from tabs3: plain words, not a dash). code: the CFTC contract
 * the future maps to (null: none); rows: the week's report as read (null: not read).
 */
export function positioningGap(code: string | null, rows: ReadonlyArray<{ code: string; date: string }> | null | undefined, now: number): { words: string; title: string } {
  if (!code) return { words: "not in the CFTC report", title: "The CFTC publishes no weekly positions for this market (an index level, a yield, a coin or a contract it does not cover)." };
  if (!rows) return { words: "report not read", title: "The CFTC report could not be read just now; the cell fills on the next read." };
  const row = rows.find((r) => r.code === code);
  if (!row) return { words: "not in the report read", title: `The CFTC report read does not carry contract ${code}.` };
  if (!cotFresh(row.date, now)) return { words: `report of ${row.date}, too old`, title: `The newest CFTC report read for contract ${code} is from ${row.date}, more than 35 days ago, so it is not shown as current.` };
  return { words: "not read", title: "The positions could not be read." };
}

// ------------------------------------------------------------------ front vs next contract

const MONTH_NAME = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Listed contract symbols from this month on (at most `n`, within 15 months): "ESZ26.CME", "ESH27.CME". */
export function finCurveSymbols(f: Pick<FinFuture, "root" | "exch" | "months">, now: number, n = 3): Array<{ symbol: string; label: string }> {
  const d = new Date(now);
  const out: Array<{ symbol: string; label: string }> = [];
  for (let k = 0; k < 15 && out.length < n; k++) {
    const y = d.getUTCFullYear() + Math.floor((d.getUTCMonth() + k) / 12);
    const m = (d.getUTCMonth() + k) % 12;
    const letter = ALL[m];
    if (!f.months.includes(letter)) continue;
    out.push({ symbol: `${f.root}${letter}${String(y % 100).padStart(2, "0")}.${f.exch}`, label: `${MONTH_NAME[m]} ${y}` });
  }
  return out;
}

export type FrontNext = {
  front: { symbol: string; label: string; price: number; date: string };
  next: { symbol: string; label: string; price: number; date: string };
  /** (next / front) − 1. */
  spread: number;
  shape: "contango" | "backwardation" | "flat";
};

/**
 * The first two listed contracts that answered, each priced within six days of the other. Yahoo leaves expired months
 * out, so asking from this month on and keeping what answered gives the live front. Pure.
 */
export function frontNext(f: Pick<FinFuture, "root" | "exch" | "months">, closes: Map<string, Close[]>, now: number): FrontNext | null {
  const got = finCurveSymbols(f, now)
    .map((w) => {
      const bars = closes.get(w.symbol);
      const last = bars?.[bars.length - 1];
      return last && finite(last.c) && last.c > 0 ? { ...w, price: last.c, t: last.t } : null;
    })
    .filter((x): x is { symbol: string; label: string; price: number; t: number } => x != null);
  if (got.length < 2) return null;
  const [a, b] = got;
  if (Math.abs(a.t - b.t) > 6 * DAY) return null;
  const spread = round(b.price / a.price - 1, 5);
  const day = (t: number) => new Date(t).toISOString().slice(0, 10);
  return {
    front: { symbol: a.symbol, label: a.label, price: a.price, date: day(a.t) },
    next: { symbol: b.symbol, label: b.label, price: b.price, date: day(b.t) },
    spread,
    shape: Math.abs(spread) < 0.0005 ? "flat" : spread > 0 ? "contango" : "backwardation",
  };
}

/** What a front-to-next gap mostly reflects, by kind of future. */
export function curveNote(root: string): string {
  if (["ES", "NQ", "YM", "RTY"].includes(root)) return "For stock-index futures the gap mostly reflects interest on the money less the index's dividends, not demand.";
  if (["ZT", "ZF", "ZN", "ZB", "UB"].includes(root)) return "For Treasury futures the gap mostly reflects the bond's coupon against the cost of financing it.";
  if (["ZQ", "SR3"].includes(root)) return "For rate futures the price is 100 less the rate the market expects for that month or quarter, so a lower next contract means a higher rate expected.";
  if (/^6[A-Z]$/.test(root)) return "For currency futures the gap mostly reflects the interest-rate difference between the two currencies.";
  return "Next contract above the front is contango, below is backwardation.";
}

// ------------------------------------------------------------------ the Treasury curve

export type CurveRow = { date: string; m3: number | null; y2: number | null; y10: number | null };

/** The 3-month, 2-year and 10-year columns of a Treasury par-yield CSV, oldest first; null when it is not that file. */
export function parseCurveCsv(csv: unknown): CurveRow[] | null {
  if (typeof csv !== "string" || /^\s*</.test(csv)) return null;
  const lines = csv.replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return null;
  const head = lines[0].split(",").map((h) => h.replace(/"/g, "").trim());
  if (head[0] !== "Date") return null;
  const i3 = head.indexOf("3 Mo");
  const i2 = head.indexOf("2 Yr");
  const i10 = head.indexOf("10 Yr");
  if (i10 < 0 || (i2 < 0 && i3 < 0)) return null;
  const cell = (cells: string[], i: number) => {
    if (i < 0) return null;
    const n = num(cells[i]);
    return n != null && n > 0 && n < 30 ? n : null;
  };
  const rows: CurveRow[] = [];
  for (const line of lines.slice(1)) {
    const cells = line.split(",").map((c) => c.replace(/"/g, "").trim());
    const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(cells[0] ?? "");
    if (!m) continue;
    rows.push({ date: `${m[3]}-${m[1]}-${m[2]}`, m3: cell(cells, i3), y2: cell(cells, i2), y10: cell(cells, i10) });
  }
  return rows.length ? rows.sort((a, b) => a.date.localeCompare(b.date)) : null;
}

/** e2e5: y10 (the day's 10-year) is kept on each point too, so the FRED agreement check can compare FRED's date, which is a day or two behind the newest. Absent on copies read before. */
export type SpreadPoint = { date: string; s2s10: number | null; s3m10: number | null; y10?: number | null };
export type CurveSpreads = {
  date: string;
  m3: number | null;
  y2: number | null;
  y10: number | null;
  /** 10-year less 2-year, percentage points. */
  s2s10: number | null;
  /** 10-year less 3-month, percentage points. */
  s3m10: number | null;
  /** The same spreads about a month (21 published days) and a year (the last row on or before 365 days back) ago. */
  s2s10Month: number | null;
  s2s10Year: number | null;
  s3m10Month: number | null;
  s3m10Year: number | null;
  /** Days in the past year each spread was below zero (inverted), of the days with a figure. */
  inverted2s10Days: number;
  inverted3m10Days: number;
  days: number;
  /** The past year, one point per published day, oldest first. */
  history: SpreadPoint[];
};

const diff = (a: number | null, b: number | null) => (a != null && b != null ? round(a - b, 3) : null);

/** The two spreads now, a month and a year ago, and their past year. Rows from parseCurveCsv (any order, years joined). Pure. */
export function curveSpreads(rows: CurveRow[]): CurveSpreads | null {
  const by = new Map<string, CurveRow>();
  for (const r of rows) if (r && /^\d{4}-\d{2}-\d{2}$/.test(r.date)) by.set(r.date, r);
  const all = [...by.values()].sort((a, b) => a.date.localeCompare(b.date)).filter((r) => r.y10 != null);
  if (!all.length) return null;
  const last = all[all.length - 1];
  const lastT = Date.parse(`${last.date}T00:00:00Z`);
  const year = all.filter((r) => Date.parse(`${r.date}T00:00:00Z`) > lastT - 365 * DAY);
  const history = year.map((r) => ({ date: r.date, s2s10: diff(r.y10, r.y2), s3m10: diff(r.y10, r.m3), y10: r.y10 }));
  const month = all.length > 21 ? all[all.length - 22] : null;
  const ago = [...all].reverse().find((r) => Date.parse(`${r.date}T00:00:00Z`) <= lastT - 365 * DAY);
  const yearAgo = ago && lastT - Date.parse(`${ago.date}T00:00:00Z`) <= 372 * DAY ? ago : null;
  return {
    date: last.date,
    m3: last.m3,
    y2: last.y2,
    y10: last.y10,
    s2s10: diff(last.y10, last.y2),
    s3m10: diff(last.y10, last.m3),
    s2s10Month: month ? diff(month.y10, month.y2) : null,
    s2s10Year: yearAgo ? diff(yearAgo.y10, yearAgo.y2) : null,
    s3m10Month: month ? diff(month.y10, month.m3) : null,
    s3m10Year: yearAgo ? diff(yearAgo.y10, yearAgo.m3) : null,
    inverted2s10Days: history.filter((h) => h.s2s10 != null && h.s2s10 < 0).length,
    inverted3m10Days: history.filter((h) => h.s3m10 != null && h.s3m10 < 0).length,
    days: history.length,
    history,
  };
}

// ------------------------------------------------------------------ realized volatility

/**
 * Annualised standard deviation of the last `n` daily log changes (× √252, a currency × √260). Null when fewer than n + 1 closes. Pure.
 * Describes how much the price has moved, not how much it will.
 */
export function realizedVol(input: Close[], n: number, kind: string = "futures"): number | null {
  const bars = (input ?? []).filter((b) => b && finite(b.c) && b.c > 0 && finite(b.t)).sort((a, b) => a.t - b.t);
  if (bars.length < n + 1) return null;
  const tail = bars.slice(-(n + 1));
  const r: number[] = [];
  for (let i = 1; i < tail.length; i++) r.push(Math.log(tail[i].c / tail[i - 1].c));
  const mean = r.reduce((s, x) => s + x, 0) / r.length;
  const v = r.reduce((s, x) => s + (x - mean) ** 2, 0) / (r.length - 1);
  // A currency trades about 260 days a year, as indicators.ts annualises it (dataaudit3 B4).
  return round(Math.sqrt(v) * Math.sqrt(kind === "fx" ? 260 : 252), 4);
}

// ------------------------------------------------------------------ policy rates

export type RateRead = { date: string; rate: number; lo?: number; hi?: number };

/** New York Fed effective fed funds answer → the target range (its middle as the rate). */
export function parseNyFed(json: unknown): RateRead | null {
  const r = (json as { refRates?: Array<Record<string, unknown>> } | null)?.refRates?.[0];
  const lo = num(r?.targetRateFrom);
  const hi = num(r?.targetRateTo);
  const date = typeof r?.effectiveDate === "string" ? r.effectiveDate.slice(0, 10) : "";
  if (lo == null || hi == null || hi < lo || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  return { date, rate: round((lo + hi) / 2, 3), lo, hi };
}

/** SNB data portal cube snbgwdzid (semicolon CSV, "Date";"D0";"Value"): the newest "LZ" (SNB policy rate) with a value. */
export function parseSnb(csv: unknown): RateRead | null {
  if (typeof csv !== "string") return null;
  let best: RateRead | null = null;
  for (const line of csv.split(/\r?\n/)) {
    const cells = line.split(";").map((c) => c.replace(/"/g, "").trim());
    if (cells[1] !== "LZ" || !/^\d{4}-\d{2}-\d{2}$/.test(cells[0] ?? "")) continue;
    const v = num(cells[2]);
    if (v == null) continue;
    if (!best || cells[0] > best.date) best = { date: cells[0], rate: v };
  }
  return best;
}

/** Norges Bank SDMX CSV (semicolon; TIME_PERIOD and OBS_VALUE columns): the newest key policy rate. */
export function parseNorges(csv: unknown): RateRead | null {
  if (typeof csv !== "string") return null;
  const lines = csv.replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return null;
  const head = lines[0].split(";");
  const ti = head.indexOf("TIME_PERIOD");
  const vi = head.indexOf("OBS_VALUE");
  if (ti < 0 || vi < 0) return null;
  let best: RateRead | null = null;
  for (const line of lines.slice(1)) {
    const c = line.split(";");
    const v = num(c[vi]);
    if (v == null || !/^\d{4}-\d{2}-\d{2}$/.test(c[ti] ?? "")) continue;
    if (!best || c[ti] > best.date) best = { date: c[ti], rate: v };
  }
  return best;
}

/** Riksbank SWEA "Observations/Latest" answer: {"date":"2026-12-04","value":2}. */
export function parseRiksbank(json: unknown): RateRead | null {
  const r = json as { date?: unknown; value?: unknown } | null;
  const v = num(r?.value);
  const date = typeof r?.date === "string" ? r.date.slice(0, 10) : "";
  return v != null && /^\d{4}-\d{2}-\d{2}$/.test(date) ? { date, rate: v } : null;
}

const MON: Record<string, string> = { Jan: "01", Feb: "02", Mar: "03", Apr: "04", May: "05", Jun: "06", Jul: "07", Aug: "08", Sep: "09", Oct: "10", Nov: "11", Dec: "12" };

/** RBA table F1 CSV: the newest row with a "Cash Rate Target" figure (dates "03-Dec-2026"). */
export function parseRba(csv: unknown): RateRead | null {
  if (typeof csv !== "string") return null;
  const lines = csv.replace(/^\uFEFF/, "").split(/\r?\n/);
  const title = lines.find((l) => l.startsWith("Title,"));
  if (!title) return null;
  const col = title.split(",").indexOf("Cash Rate Target");
  if (col < 0) return null;
  let best: RateRead | null = null;
  for (const line of lines) {
    const c = line.split(",");
    const m = /^(\d{2})-([A-Z][a-z]{2})-(\d{4})$/.exec(c[0] ?? "");
    if (!m || !MON[m[2]]) continue;
    const v = num(c[col]);
    if (v == null) continue;
    const date = `${m[3]}-${MON[m[2]]}-${m[1]}`;
    if (!best || date > best.date) best = { date, rate: v };
  }
  return best;
}

// ------------------------------------------------------------------ central-bank meetings (cited hand table)

export type BankMeetings = {
  ccy: string;
  bank: string;
  /** The bank's own calendar page the dates were copied from. */
  source: string;
  /** When the page was read. */
  checked: string;
  /** Announcement days (YYYY-MM-DD), oldest first. */
  decisions: string[];
  /** The last day the read covered: past it, "–" (not yet published, or not read). */
  through: string | null;
  /** Why there are no dates, when there are none. */
  missing?: string;
};

/**
 * Policy announcement days copied by hand from each bank's own published calendar, read on 2026-12-06. Only the days
 * the page showed are listed; past `through` the table says "–". Two-day meetings list the announcement (second) day.
 */
export const CB_MEETINGS: BankMeetings[] = [
  {
    ccy: "USD", bank: "Federal Reserve (FOMC)", source: "https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm", checked: "2026-12-06",
    decisions: ["2026-12-09", "2027-01-27", "2027-03-17", "2027-04-28", "2027-06-09", "2027-07-28", "2027-09-15", "2027-10-27", "2027-11-17"],
    through: "2027-12-31",
  },
  {
    ccy: "EUR", bank: "European Central Bank", source: "https://www.ecb.europa.eu/press/calendars/mgcgc/html/index.en.html", checked: "2026-12-06",
    decisions: ["2026-12-17", "2027-02-04", "2027-03-18", "2027-04-29", "2027-06-10", "2027-07-22", "2027-09-09", "2027-10-28", "2027-12-16", "2028-02-03", "2028-03-23", "2028-05-04", "2028-06-08", "2028-07-20", "2028-09-07", "2028-10-12", "2028-12-07"],
    through: "2028-12-31",
  },
  {
    ccy: "GBP", bank: "Bank of England (MPC)", source: "https://www.bankofengland.co.uk/monetary-policy/upcoming-mpc-dates", checked: "2026-12-06",
    decisions: ["2026-12-17", "2027-02-04", "2027-03-18", "2027-04-29", "2027-06-17", "2027-07-29", "2027-09-16", "2027-11-04", "2027-12-16"],
    through: "2027-12-31",
  },
  {
    ccy: "JPY", bank: "Bank of Japan", source: "https://www.boj.or.jp/en/mopo/mpmsche_minu/index.htm", checked: "2026-12-06",
    decisions: ["2026-12-18", "2027-01-22", "2027-03-18", "2027-04-28", "2027-06-11", "2027-07-22", "2027-09-22", "2027-10-29", "2027-12-17"],
    through: "2027-12-31",
  },
  {
    ccy: "CHF", bank: "Swiss National Bank", source: "https://www.snb.ch/en/services-events/digital-services/event-schedule", checked: "2026-12-06",
    decisions: ["2026-12-10", "2027-03-18", "2027-06-24", "2027-09-23", "2027-12-16", "2028-03-23", "2028-06-15", "2028-09-21", "2028-12-14"],
    through: "2028-12-31",
  },
  {
    ccy: "AUD", bank: "Reserve Bank of Australia", source: "https://www.rba.gov.au/schedules-events/board-meeting-schedules.html", checked: "2026-12-06",
    decisions: ["2026-12-08", "2027-02-09", "2027-03-23", "2027-05-04", "2027-06-22", "2027-08-10", "2027-09-28", "2027-11-02", "2027-12-14"],
    through: "2027-12-31",
  },
  {
    // The calendar page lists the next ten events only; it showed decisions up to March 2027.
    ccy: "NOK", bank: "Norges Bank", source: "https://www.norges-bank.no/en/news-events/calendar/", checked: "2026-12-06",
    decisions: ["2026-12-17", "2027-01-21", "2027-03-18"],
    through: "2027-03-18",
  },
  {
    // The calendar page showed the December 2026 decision only.
    ccy: "SEK", bank: "Sveriges Riksbank", source: "https://www.riksbank.se/en-gb/press-and-published/calendar/", checked: "2026-12-06",
    decisions: ["2026-12-16"],
    through: "2026-12-16",
  },
  { ccy: "CAD", bank: "Bank of Canada", source: "https://www.bankofcanada.ca/", checked: "2026-12-06", decisions: [], through: null, missing: "the bank's site refused the read on 2026-12-06 (answer 403), so no dates are shown" },
  { ccy: "NZD", bank: "Reserve Bank of New Zealand", source: "https://www.rbnz.govt.nz/", checked: "2026-12-06", decisions: [], through: null, missing: "the bank's site refused the read on 2026-12-06 (answer 403), so no dates are shown" },
];

export const meetingsFor = (ccy: string): BankMeetings | undefined => CB_MEETINGS.find((b) => b.ccy === ccy);

export type NextMeeting = { date: string | null; bank: string; source: string; note: string | null };

/** The next announcement day on or after today (New York), or "–" with the reason. */
export function nextMeeting(ccy: string, now: number): NextMeeting | null {
  const b = meetingsFor(ccy);
  if (!b) return null;
  const today = NY_DAYKEY.format(new Date(now));
  if (b.missing) return { date: null, bank: b.bank, source: b.source, note: b.missing };
  const next = b.decisions.find((d) => d >= today) ?? null;
  if (next) return { date: next, bank: b.bank, source: b.source, note: null };
  return { date: null, bank: b.bank, source: b.source, note: b.through && today > b.through ? `the bank's calendar as read on ${b.checked} went only to ${b.through}` : "no later date was published when read" };
}

/** The last announcement day before or on today, when the table has one. */
export function lastMeeting(ccy: string, now: number): string | null {
  const b = meetingsFor(ccy);
  const today = NY_DAYKEY.format(new Date(now));
  return b ? [...b.decisions].reverse().find((d) => d <= today) ?? null : null;
}

// ------------------------------------------------------------------ carry

export type CarryRow = { ccy: string; bank: string; rate: number | null; date: string | null; vsUsd: number | null; rank: number | null; stale: string | null };

/**
 * Each currency's policy rate less the dollar's, ranked highest first. A rate whose date is older than the bank's last
 * announcement day in the table may be out of date: it is shown but left out of the ranking, with the reason. Pure.
 */
export function carryTable(rates: Partial<Record<string, { rate: number; date: string; bank: string }>>, now: number): CarryRow[] {
  const usd = rates.USD;
  const usdLast = lastMeeting("USD", now);
  const usdStale = usd && usdLast && usd.date < usdLast ? `the dollar's rate is dated ${usd.date}, before the ${usdLast} Fed announcement` : null;
  const rows: CarryRow[] = Object.entries(rates)
    .filter(([c, r]) => c !== "USD" && r != null)
    .map(([ccy, r]) => {
      const last = lastMeeting(ccy, now);
      const stale = last && r!.date < last ? `the figure is dated ${r!.date}, before the ${last} announcement` : usdStale;
      return { ccy, bank: r!.bank, rate: r!.rate, date: r!.date, vsUsd: usd && !stale ? round(r!.rate - usd.rate, 3) : null, rank: null, stale };
    });
  const ranked = rows.filter((r) => r.vsUsd != null).sort((a, b) => b.vsUsd! - a.vsUsd!);
  ranked.forEach((r, i) => (r.rank = i + 1));
  return rows.sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99) || a.ccy.localeCompare(b.ccy));
}

/** "+1.25 pts", "–". */
export const ptsText = (x: number | null | undefined, d = 2): string => (finite(x) ? `${signedMinus(x, d)} pts` : DASH);
/** "above 83% of 157 weeks", "–". */
export const percentileText = (p: number | null | undefined, weeks: number): string => (finite(p) ? `above ${Math.round(p * 100)}% of ${weeks - 1} earlier weeks` : DASH);
/** "+12,345", "−3", "–". */
export const signedCount = (x: number | null | undefined): string => (finite(x) ? signedMinus(x, 0, { group: true }) : DASH);

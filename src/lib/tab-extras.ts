// Pure arithmetic and labels for the Futures and Currencies tabs' extra sections (tab-extras.server.ts reads the
// data). No imports at load time, so the browser bundle and the tests can use it freely.
// Everything here describes prices and positions already published; none of it is a forecast, and none of it has
// been tested here as a signal.

export type Close = { t: number; c: number };

export type Changes = {
  price: number | null;
  /** When the last close was printed, ms. */
  lastAt: number | null;
  d1: number | null;
  w1: number | null;
  m1: number | null;
  y1: number | null;
  lo52: number | null;
  hi52: number | null;
  /** Where the price sits between the 52-week low (0) and high (1). */
  place52: number | null;
  /** Number of daily closes the figures rest on. */
  closes: number;
  /** The newest daily bar is more than BAR_OFF_LIMIT from the live price: the bars are wrong for this market and no change is given. */
  barOff?: boolean;
  /**
   * The bars jump at their last step (a contract roll in a continuous future, or a currency's daily history at another
   * level than its live quote): d1 is the board's own day change for the same print and the bar-based periods are not
   * given (dataaudit4 M14).
   */
  d1From?: "board";
  /**
   * The continuous future rolled to the next contract at its newest bar and the older closes were joined to it
   * (joinLastRoll): every earlier close scaled by 1 + gap, the day it happened. Week, month, year and 52-week figures
   * span the roll (commodities3).
   */
  rollJoin?: RollJoin;
  /** e2e14: the session is over and the settlement before it is not known yet, so no day change is given (d1 is null). */
  d1Unknown?: true;
};

/** The words where d1Unknown leaves the day change out. */
export const D1_UNKNOWN = {
  text: "day change: settlement not known yet",
  title: "The session is over and the settlement before it has not been read yet. The daily bars' own step can span two contracts, so it is not shown as the day's change.",
} as const;

/** A roll joined at the newest bar: the gap from the old contract's last close to the new one's previous close. */
export type RollJoin = { gap: number; day: string };

/** How far the newest daily bar may sit from the live price before the bars are not believed (a fraction). */
export const BAR_OFF_LIMIT = 0.02;

/**
 * One basis per row (dataaudit W6). The table's close and its changes all come from the daily bars, so the 1-day
 * change is the bars' own: the live list's change is never laid beside a bar's close (ALL read a bar close of 82.89
 * with the list's −1.19% when the bar's own day was +3.7%). A market whose newest bar is more than BAR_OFF_LIMIT from
 * the live price (BND 1.2507 against 1.2962) is marked and shows no change at all, because every change on the row
 * would rest on that bar.
 */
/** The board's print for a row: its price and its own day change (against the exchange's previous close). */
export type BoardPrint = { price: number; change: number | null | undefined };

/** How close the board's price must be to the newest bar for the two to be the same print. */
export const SAME_PRINT = 0.003;
/** How far the bars' own day change may sit from the board's for the same print (half a point). */
export const STEP_LIMIT = 0.005;

export function barBasis(changes: Changes, live: number | BoardPrint | null | undefined): Changes {
  const livePrice = typeof live === "number" ? live : (live?.price ?? null);
  const liveChange = typeof live === "number" ? null : (live?.change ?? null);
  // dataaudit4 M14: the same print, two day changes more than half a point apart. The board's is measured against the
  // exchange's previous close of the SAME contract or quote; the bars' against the bar before, which on 12-14 was the
  // expired December corn contract (ZC=F +3.86% against the board's -0.06%) or a currency history 3% off its peg
  // (USD/BZD +3.18% at 2.0002). Every bar-based period rests on that step, so only the board's day change is given.
  if (changes.price != null && changes.price > 0 && changes.d1 != null && livePrice != null && livePrice > 0 && finite(liveChange) && liveChange > -1 && Math.abs(changes.price / livePrice - 1) <= SAME_PRINT && Math.abs(changes.d1 - liveChange) > STEP_LIMIT) {
    return { ...changes, d1: liveChange, w1: null, m1: null, y1: null, lo52: null, hi52: null, place52: null, d1From: "board" };
  }
  if (changes.price == null || !(changes.price > 0) || livePrice == null || !Number.isFinite(livePrice) || !(livePrice > 0)) return changes;
  if (Math.abs(changes.price / livePrice - 1) <= BAR_OFF_LIMIT) return changes;
  return { ...changes, d1: null, w1: null, m1: null, y1: null, barOff: true };
}

/** The row's note for a joined roll: "rolled to the next contract 2026-12-14; earlier closes joined at the roll (gap +3.92%)". */
export function rollJoinText(join: RollJoin | null | undefined): string | null {
  if (!join || !finite(join.gap)) return null;
  const pct = `${join.gap >= 0 ? "+" : "−"}${Math.abs(join.gap * 100).toFixed(2)}%`;
  return `rolled to the next contract ${join.day}; earlier closes joined at the roll (gap ${pct})`;
}

/** Widest gap between two contracts that is still taken for a roll (grains spread up to ~5%, natural gas winter months more). */
export const ROLL_JOIN_LIMIT = 0.15;

/**
 * commodities3 (dataaudit8: 26 of 60 Futures-in-context rows blank on week, month and year). Yahoo's continuous future
 * moves to the next contract at some bar, and the bar before it is the old contract's close: on 2026-12-14 corn's
 * Friday bar was December's 427.25 and Monday's March's 446, so the bars said +4.39% on a day the exchange had +0.45%
 * against March's 444. When the newest bar is the board's print (within SAME_PRINT) and its step disagrees with the
 * board's day change by more than STEP_LIMIT, the board's previous close (price / (1 + change)) is the new contract's
 * close before today, and every older bar is scaled onto it (ratio back-adjustment, the usual way a continuous future
 * is joined). A gap wider than ROLL_JOIN_LIMIT is not taken for a roll: the bars are left and barBasis holds them back.
 */
export function joinLastRoll(input: readonly Close[], print: BoardPrint | null | undefined): { bars: Close[]; join: RollJoin | null } {
  const bars = input.filter((b) => b && finite(b.t) && finite(b.c) && b.c > 0).sort((a, b) => a.t - b.t);
  const none = { bars, join: null };
  const n = bars.length;
  if (n < 3 || !print || !finite(print.price) || !(print.price > 0) || !finite(print.change) || !(print.change > -1)) return none;
  const last = bars[n - 1];
  const before = bars[n - 2];
  if (Math.abs(last.c / print.price - 1) > SAME_PRINT) return none;
  if (Math.abs(last.c / before.c - 1 - print.change) <= STEP_LIMIT) return none;
  const prev = print.price / (1 + print.change);
  const factor = prev / before.c;
  if (!finite(factor) || !(factor > 0) || Math.abs(factor - 1) > ROLL_JOIN_LIMIT) return none;
  const joined = bars.map((b, i) => (i === n - 1 ? b : { t: b.t, c: b.c * factor }));
  return { bars: joined, join: { gap: factor - 1, day: new Date(last.t).toISOString().slice(0, 10) } };
}

const DAY = 86400_000;
function finite(x: unknown): x is number {
  return typeof x === "number" && Number.isFinite(x);
}

/**
 * Every row of a Futures or Currencies table measured against the board's print for it (barBasis). A row whose bars
 * jump also loses its last-full-day figures (`closed`), which rest on the same history.
 */
export function withBoardBasis<R extends { id: string; changes: Changes; closed?: Changes | null }>(rows: readonly R[], board: ReadonlyArray<{ id: string; price: number; change: number; sinceLastTrade?: true }> | null | undefined): R[] {
  const unknown = new Set((board ?? []).filter((q) => q.sinceLastTrade).map((q) => q.id));
  const live = new Map((board ?? []).filter((q) => finite(q.price) && q.price > 0).map((q) => [q.id, { price: q.price, change: q.change }]));
  return rows.map((r) => {
    // e2e14: a board row marked "since last trade" carries no day change (about 0%): its price still checks the bars.
    const changes = unknown.has(r.id) ? { ...barBasis(r.changes, live.get(r.id)?.price), d1: null, d1Unknown: true as const } : barBasis(r.changes, live.get(r.id));
    if (changes === r.changes) return r;
    return { ...r, changes, ...(changes.d1From === "board" && "closed" in r ? { closed: null } : {}) };
  });
}

/**
 * Changes over a day (the previous close), a week, a month and a year (the last close on or before that many
 * calendar days back), and the place in the range of the last 52 weeks' daily closes. A period the history does not
 * reach is null, never a guess.
 */
export function changesFrom(input: Close[]): Changes {
  const bars = input.filter((b) => b && finite(b.t) && finite(b.c) && b.c > 0).sort((a, b) => a.t - b.t);
  const blank: Changes = { price: null, lastAt: null, d1: null, w1: null, m1: null, y1: null, lo52: null, hi52: null, place52: null, closes: bars.length };
  if (!bars.length) return blank;
  const last = bars[bars.length - 1];
  const back = (days: number): number | null => {
    const cut = last.t - days * DAY;
    // Must reach at least that far back: the first close has to be on or before the cut.
    if (bars[0].t > cut + DAY / 2) return null;
    let at: Close | null = null;
    for (const b of bars) {
      if (b.t <= cut + DAY / 2) at = b;
      else break;
    }
    return at ? last.c / at.c - 1 : null;
  };
  const year = bars.filter((b) => b.t >= last.t - 365 * DAY);
  const lo = Math.min(...year.map((b) => b.c));
  const hi = Math.max(...year.map((b) => b.c));
  const span = year.length >= 2 && year[0].t <= last.t - 300 * DAY;
  return {
    price: last.c,
    lastAt: last.t,
    d1: bars.length >= 2 ? last.c / bars[bars.length - 2].c - 1 : null,
    w1: back(7),
    m1: back(30),
    y1: back(365),
    lo52: span ? lo : null,
    hi52: span ? hi : null,
    place52: span && hi > lo ? (last.c - lo) / (hi - lo) : null,
    closes: bars.length,
  };
}

/** The futures root of a Yahoo symbol: "GC=F" is GC. */
export const futuresRoot = (feed: string): string => String(feed ?? "").toUpperCase().replace(/=F$/, "");

const GROUPS: Array<[string, string[]]> = [
  ["Stock indexes", ["ES", "NQ", "YM", "RTY", "MES", "MNQ", "MYM", "M2K", "NKD"]],
  ["Interest rates", ["ZN", "ZB", "ZF", "ZT", "UB", "TN", "SR3", "ZQ"]],
  ["Energy", ["CL", "BZ", "NG", "RB", "HO", "QM", "MCL"]],
  ["Metals", ["GC", "SI", "HG", "PL", "PA", "MGC", "SIL", "ALI"]],
  ["Grains and oilseeds", ["ZC", "ZW", "ZS", "ZL", "ZM", "ZO", "ZR", "KE"]],
  ["Softs and livestock", ["KC", "SB", "CC", "CT", "OJ", "LE", "HE", "GF", "LBS", "LBR"]],
  ["Currencies", ["6E", "6J", "6B", "6A", "6C", "6S", "6N", "6M", "DX"]],
  ["Crypto", ["BTC", "MBT", "ETH", "MET"]],
];
export const FUTURES_GROUP_ORDER = [...GROUPS.map(([g]) => g), "Other"];

/** The kind of market a future is, by its root. One not in the table is "Other". */
export function futuresGroup(feed: string): string {
  const root = futuresRoot(feed);
  for (const [group, roots] of GROUPS) if (roots.includes(root)) return group;
  return "Other";
}

/** The key the CFTC table (outside/cftc.ts marketFor) knows a board market by: "GC=F" is GC, "EURUSD=X" EUR, "JPY=X" JPY; a cross maps to nothing. */
export function cftcKey(feed: string, kind: "futures" | "fx"): string {
  const s = String(feed ?? "").toUpperCase();
  if (kind === "futures") return futuresRoot(s);
  // The CFTC's currency futures are each priced against the dollar, so only the dollar pairs map: a cross such as
  // EUR/JPY has no single future behind it.
  const pair = s.replace(/=X$/, "");
  if (pair === "EURUSD" || pair === "EUR") return "EUR";
  if (pair === "JPY" || pair === "USDJPY") return "JPY";
  return pair;
}

export type CotWeekLite = { date: string; largeSpecNet: number; openInterest: number; netShareOfOpenInterest: number };
export type CotLine = {
  plain: string;
  reportDate: string;
  /** Large speculators' net contracts (long minus short). */
  net: number;
  /** Net as a share of open interest. */
  share: number;
  /** Net contracts against the week before; null when that week is missing. */
  change: number | null;
  /** The previous report's date, when there is one. */
  prevDate: string | null;
};

/** The latest week and its change against the report before it. Weeks oldest first. */
export function cotLine(plain: string, weeks: CotWeekLite[]): CotLine | null {
  const ok = weeks.filter((w) => w && /^\d{4}-\d{2}-\d{2}$/.test(w.date) && finite(w.largeSpecNet) && finite(w.netShareOfOpenInterest));
  if (!ok.length) return null;
  const last = ok[ok.length - 1];
  const prev = ok.length >= 2 ? ok[ok.length - 2] : null;
  // A previous report more than three weeks before is not "last week".
  const near = prev && Date.parse(`${last.date}T00:00:00Z`) - Date.parse(`${prev.date}T00:00:00Z`) <= 21 * DAY ? prev : null;
  return { plain, reportDate: last.date, net: last.largeSpecNet, share: last.netShareOfOpenInterest, change: near ? last.largeSpecNet - near.largeSpecNet : null, prevDate: near?.date ?? null };
}

/** Currencies whose policy rate the site reads (central-banks.ts for CAD, EUR, GBP; macro-markets.server.ts for USD from the New York Fed, and CHF, NOK, SEK, AUD; tabs27: JPY and NZD from the stored copy of the BIS policy-rate table, market-wide.server.ts). */
export type RateCcy = "USD" | "EUR" | "GBP" | "CAD" | "CHF" | "NOK" | "SEK" | "AUD" | "JPY" | "NZD";
export type PolicyRate = {
  ccy: RateCcy;
  bank: string;
  rate: number;
  label: string;
  /** The newest observation's date: for a daily level series (the ECB's, the Bank of Canada's) a day the rate was in force, not the day it was set. */
  date: string;
  source: string;
  url: string;
  /** The day the rate last changed, where the series shows it. */
  since?: string | null;
};

/** The banks whose rate comes from the BIS table: area code, currency, name. */
const BIS_BANKS = [["JP", "JPY", "Bank of Japan"], ["NZ", "NZD", "Reserve Bank of New Zealand"]] as const;
export const BIS_SOURCE = "Bank for International Settlements (central bank policy rates, updated weekly)";
/**
 * tabs27: the yen's and the New Zealand dollar's policy rates out of the BIS table the collector already keeps (the
 * Macro tab shows it). The BIS updates it weekly, so a figure can be dated before the bank's latest announcement.
 */
export function bisRates(rows: ReadonlyArray<{ area: string; rate: number; asOf: string }> | null | undefined): Partial<Record<string, PolicyRate>> {
  const out: Partial<Record<string, PolicyRate>> = {};
  for (const [area, ccy, bank] of BIS_BANKS) {
    const r = rows?.find((x) => x.area === area);
    if (r && Number.isFinite(r.rate) && r.asOf) out[ccy] = { ccy, bank, rate: r.rate, label: "policy rate as the BIS lists it", date: r.asOf, source: BIS_SOURCE, url: "https://data.bis.org/topics/CBPOL" };
  }
  return out;
}

/** Why a BIS rate may be out of date: it is dated before the bank's last announcement day. Null for the banks' own services and when no date is known. */
export function overtaken(r: Pick<PolicyRate, "date" | "source"> | null | undefined, lastAnnounced: string | null): string | null {
  return r && r.source === BIS_SOURCE && lastAnnounced && r.date < lastAnnounced ? lastAnnounced : null;
}

/**
 * Where a policy rate's date comes from, in words. A daily level series repeats the rate every day, so its newest
 * date is the read day ("EUR policy rate … as of Dec 12, 2026", a Saturday; dataaudit M31): the day it was set is
 * the date that belongs to the rate.
 */
export function rateDateWords(r: Pick<PolicyRate, "bank" | "date" | "since">, day: (d: string) => string): string {
  return r.since ? `${r.bank}, set ${day(r.since)}; in force ${day(r.date)}` : `${r.bank}, as of ${day(r.date)}`;
}

/**
 * Why a context row is all dashes, or null when it has figures. SR3=F and MCL=F read "–" in every column while the
 * live list above priced them, with no reason given (dataaudit M17).
 */
export function emptyRowNote(c: Pick<Changes, "price" | "closes" | "d1" | "w1" | "m1" | "y1"> & { barOff?: boolean }, source?: Pick<SourceCheck, "feed" | "at" | "none"> | null): string | null {
  if (c.barOff) return null;
  if (c.price == null && c.closes === 0 && source?.none) return `no daily history at the source (Yahoo had none for ${source.feed} when asked on ${source.at.slice(0, 10)})`;
  if (c.price == null) return c.closes > 0 ? "daily closes stored but none usable" : "no daily closes stored for this market yet (the live list prices it)";
  if (c.d1 == null && c.w1 == null && c.m1 == null && c.y1 == null) return `only ${c.closes} daily close${c.closes === 1 ? "" : "s"} stored, too few for a change`;
  return null;
}

/** The two currencies of a board pair from its Yahoo symbol: "EURUSD=X" is EUR/USD, "JPY=X" is USD/JPY. */
export function pairOf(feed: string): { base: string; quote: string } | null {
  const s = String(feed ?? "").toUpperCase().replace(/=X$/, "");
  if (/^[A-Z]{6}$/.test(s)) return { base: s.slice(0, 3), quote: s.slice(3) };
  if (/^[A-Z]{3}$/.test(s)) return { base: "USD", quote: s };
  return null;
}

export type RateGap = { base: string; quote: string; baseRate: number | null; quoteRate: number | null; gap: number | null; missing: string[] };

/** The first currency's policy rate less the second's, in percentage points; the currencies with no rate are named. */
export function rateGap(feed: string, rates: Partial<Record<string, PolicyRate>>): RateGap | null {
  const pair = pairOf(feed);
  if (!pair) return null;
  const b = rates[pair.base]?.rate ?? null;
  const q = rates[pair.quote]?.rate ?? null;
  const missing = [pair.base, pair.quote].filter((c) => rates[c] == null);
  return { base: pair.base, quote: pair.quote, baseRate: b, quoteRate: q, gap: b != null && q != null ? Math.round((b - q) * 1000) / 1000 : null, missing };
}

export const RATE_GAP_NOTE =
  "A higher policy rate tends to attract money to that currency, but buying the currencies that pay more was tested here on 1999 to 2025 and did not pass.";

/** A Cboe history CSV ("DATE,OPEN,HIGH,LOW,CLOSE", dates MM/DD/YYYY) as daily closes, oldest first. */
export function parseCboeCloses(csv: string): Close[] {
  const lines = String(csv ?? "").trim().split(/\r?\n/);
  if (lines.length < 2 || !/^date,/i.test(lines[0].trim())) return [];
  const head = lines[0].split(",").map((h) => h.trim().toUpperCase());
  const ci = head.indexOf("CLOSE");
  if (ci < 0) return [];
  const out: Close[] = [];
  for (const line of lines.slice(1)) {
    const cells = line.split(",");
    const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec((cells[0] ?? "").trim());
    const c = Number(cells[ci]);
    if (m && Number.isFinite(c) && c > 0) out.push({ t: Date.parse(`${m[3]}-${m[1]}-${m[2]}T21:00:00Z`), c });
  }
  return out.sort((a, b) => a.t - b.t);
}

export type YieldRowLite = { date: string; values: Partial<Record<"2" | "5" | "10" | "30", number>> };
export type YieldCard = { tenor: "2" | "5" | "10" | "30"; value: number; date: string; week: number | null; month: number | null };

/** The latest published yield per tenor, and its change in percentage points over five and twenty-one published days. */
export function yieldCards(rows: YieldRowLite[]): YieldCard[] {
  const sorted = [...rows].filter((r) => r && /^\d{4}-\d{2}-\d{2}$/.test(r.date)).sort((a, b) => a.date.localeCompare(b.date));
  const out: YieldCard[] = [];
  for (const tenor of ["2", "5", "10", "30"] as const) {
    const have = sorted.filter((r) => finite(r.values?.[tenor]));
    if (!have.length) continue;
    const last = have[have.length - 1];
    const v = last.values[tenor] as number;
    const ago = (n: number) => (have.length > n ? Math.round((v - (have[have.length - 1 - n].values[tenor] as number)) * 100) / 100 : null);
    out.push({ tenor, value: v, date: last.date, week: ago(5), month: ago(21) });
  }
  return out;
}

/** Signed percent with two places, "–" when missing. */
export const pctText = (x: number | null | undefined, d = 2): string => (finite(x) ? signedText(x * 100, d, "%") : "–");
/** Percentage points, signed, "–" when missing. */
export const ptsText = (x: number | null | undefined, d = 2): string => (finite(x) ? signedText(x, d, " pts") : "–");
/** A signed figure with the true minus; a figure that rounds to zero carries no sign (no "+0.00%", "-0.00%"; math audit 3). */
function signedText(v: number, d: number, unit: string): string {
  const t = Math.abs(v).toFixed(d);
  return Number(t) === 0 ? `${t}${unit}` : `${v > 0 ? "+" : "−"}${t}${unit}`;
}
/** A whole number with separators, signed when asked, "–" when missing. */
export const countText = (x: number | null | undefined, signed = false): string =>
  finite(x) ? `${signed && x > 0 ? "+" : ""}${Math.round(x).toLocaleString("en-US")}` : "–";
/** A price at a sensible number of places, "–" when missing. */
export function levelText(x: number | null | undefined): string {
  if (!finite(x)) return "–";
  const d = x >= 1000 ? 2 : x >= 10 ? 2 : x >= 1 ? 4 : 5;
  return x.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
}

/**
 * Whether the source has any daily history for a market (infra-a, 2026-12-14): one Yahoo chart answer, read on the
 * deployed server by /api/jobs?infra=fx-check. "none" only when Yahoo answered and had fewer than two closes (or said
 * Not Found); a refusal or no answer says nothing about the source. Facts only: counts and a day, no price.
 */
export type SourceCheck = { feed: string; at: string; status: number | null; closes: number; newest: string | null; none: boolean; refused: boolean };
export function sourceCheckOf(feed: string, status: number | null, json: unknown, at: string): SourceCheck {
  const result = (json as { chart?: { result?: Array<{ timestamp?: unknown; indicators?: { quote?: Array<{ close?: unknown }> } }> | null } } | null)?.chart?.result?.[0];
  const ts = Array.isArray(result?.timestamp) ? (result!.timestamp as unknown[]) : [];
  const cl = Array.isArray(result?.indicators?.quote?.[0]?.close) ? (result!.indicators!.quote![0].close as unknown[]) : [];
  let closes = 0;
  let newest: number | null = null;
  for (let i = 0; i < ts.length; i++) {
    const t = Number(ts[i]);
    const c = cl[i];
    if (!Number.isFinite(t) || typeof c !== "number" || !Number.isFinite(c) || c <= 0) continue;
    closes++;
    if (newest == null || t > newest) newest = t;
  }
  const refused = status === 403 || status === 418 || status === 429 || status === 451;
  const none = !refused && (status === 404 || (status === 200 && closes < 2));
  return { feed, at, status, closes, newest: newest == null ? null : new Date(newest * 1000).toISOString().slice(0, 10), none, refused };
}

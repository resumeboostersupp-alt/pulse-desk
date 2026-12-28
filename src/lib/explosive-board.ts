// "Explosive stocks & assets" (owner 2026-12-06: "not only stocks under 10 can explode but stocks at any price - make
// this its own tab and make it really robust"; "I want to see financial health plus sentiment ... determine when any
// stocks or assets will explode - lets factor in assets too - look at supply and demand for that also as a variable").
// Pure: the listing parser, the universe and price bands, the shortlist, each row's readings and ingredients, the
// asset supply-and-demand reads, and the arithmetic of the forward test registered as
// 2026-12-08-explosive-board-forward-v2 (board-v2: the same rules as the paused 2026-12-06-explosive-board-forward,
// on a listing and an earnings calendar that do not come from api.nasdaq.com). No network, no database, no clock.
// The collector, grader and loader are in explosive-board.server.ts; the listing is built in day-listing.ts.
//
// Nothing here is a forecast or advice. The ingredients (fuel, spark, confirmation) are descriptions with fixed
// thresholds, untested as a set; the only tested signals named are the options calls-heavy top fifth (passed on
// history, 20 sessions, on the site's list of US stocks worth $100 million or more) and the high tight flag (passed on
// stocks in the breakout history test). The forward test registered before any outcome was read asks whether rows
// with all three parts present explode more often than their price band does.
import type { CashPile } from "./cash-pile.ts";
import { INGREDIENT_LINES, ingredientsOf, partsPresent, type Ingredient } from "./explosion-ingredients.ts";
import { radarRows, readMarket, type Extras, type RadarRow } from "./breakout-forward.ts";
import { readDay, type BreakoutBars } from "./breakout-rules.ts";
import { explode1d, LABEL } from "./explosive-rules.ts";
import { addDays, nextSession, previousSession } from "./nyse-calendar.ts";
import { above20At, above20BySession, rvol2BySession, rvol2Within5, sessionsMissed, up5At, up5BySession } from "./squeeze.ts";
import { brk20At, gap10At, up3At } from "./squeeze-v2.ts";
import { signedMinus } from "./signed-text.ts";

export type { Ingredient } from "./explosion-ingredients.ts";

/** The fixed numbers of the board and of its registered forward test. Any change to a test number is a new entry. */
export const BOARD = Object.freeze({
  registerId: "2026-12-08-explosive-board-forward-v2",
  version: "board-v2",
  /** The first version (board-v1, Nasdaq's listing feed) wrote one session, 2026-12-07, and is paused. */
  pausedRegisterId: "2026-12-06-explosive-board-forward",
  firstSession: "2026-12-09",
  endDay: "2027-12-31",
  /** Eligible: last sale at least $1 and that session's dollar volume at least $1 million. */
  minPrice: 1,
  minDollarVolume: 1e6,
  /** Shortlist: the 50 highest pre-scores in each price band get a daily chart read. */
  perBand: 50,
  /** Rows kept for the page: the shortlist, then other rows with two or more parts present. */
  maxRows: 200,
  /** Earnings counted as a spark: a report dated within the next 5 sessions, or on the session or the one before. */
  earningsAhead: 5,
  earningsBehind: 1,
  /** A gap of 4% or more at the open counts as confirmation (the H5 gap line). */
  gap: 0.04,
  /** Stored listing volumes: at least 10 earlier sessions to give a relative volume; at most 20 averaged; 25 kept. */
  volMin: 10,
  volAvg: 20,
  volKeep: 25,
  /** The forward test. */
  horizon: 5,
  panelMod: 8,
  panelSalt: "explosive-board:",
  minArmStockSessions: 300,
  minSessions: 60,
  minArmAssetDays: 60,
  nwLags: 5,
  passT: 2,
  placeboDraws: 200,
  placeboSeed: 20261206,
  placeboVoid: 0.1,
  /** A session counts when its listing read and at least 80% of its shortlist charts were read, and 80% of its panel has outcomes. */
  countShare: 0.8,
  /** Daily charts read per graded session's members: Yahoo's spark feed, 20 symbols a request. */
  sparkChunk: 20,
});

export const UNTESTED = "Untested — shown as context, not used in any score.";
export const NOT_ADVICE = "Not a forecast and not advice: no buy or sell, no sizing, no orders.";
export const dash = "–";

// ------------------------------------------------------------------ bands

export type Band = "under10" | "10to50" | "50plus";
export const BANDS: readonly Band[] = ["under10", "10to50", "50plus"];
export const BAND_WORDS: Record<Band, string> = { under10: "Under $10", "10to50": "$10 to $50", "50plus": "$50 and up" };

export function bandOf(price: number): Band | null {
  if (!Number.isFinite(price) || price < BOARD.minPrice) return null;
  return price < 10 ? "under10" : price < 50 ? "10to50" : "50plus";
}

// ------------------------------------------------------------------ the listing feed

/**
 * One stock on the day's listing. Until 2026-12-08 a row of Nasdaq's listing feed (api.nasdaq.com/api/screener/stocks);
 * that host refused the site and is gated, so the rows are now built by day-listing.ts (listing master + the nightly
 * Yahoo scans' regular-session close and all-exchange volume + the site's stock lists for sector and market value).
 */
export type ListingRow = { s: string; price: number; chg: number | null; vol: number | null; cap: number | null; sec: string; ind: string; name: string; /** Where the previous close came from, or why there is no day change (prev-close.ts). */ chgNote?: string };

const money = (x: unknown): number | null => {
  const v = Number(String(x ?? "").replace(/[$,%\s]/g, ""));
  return String(x ?? "").trim() !== "" && Number.isFinite(v) ? v : null;
};

/** The site's spelling: a share class with a dash (BRK-B); Nasdaq's feed writes BRK/B. */
export const siteSymbol = (raw: string) => raw.trim().toUpperCase().replace(/[/. ]/g, "-");

/**
 * Nasdaq's listing feed rows by site symbol. Null when the answer is not that shape or has too few rows to be whole.
 * NOT CALLED by any collector since 2026-12-08 (the host is gated): kept for the parser tests and the parity report
 * of the old listing against the new one (research/movers-parity.md).
 */
export function parseListing(json: unknown, minRows = 3000): Map<string, ListingRow> | null {
  const rows = (json as { data?: { rows?: unknown } } | null)?.data?.rows;
  if (!Array.isArray(rows) || rows.length < minRows) return null;
  const out = new Map<string, ListingRow>();
  for (const r of rows as Array<Record<string, unknown>>) {
    const raw = typeof r?.symbol === "string" ? r.symbol : "";
    if (!/^[A-Z]{1,5}([/.][A-Z])?$/.test(raw.trim())) continue;
    const price = money(r.lastsale);
    if (price == null || !(price > 0)) continue;
    const pct = money(r.pctchange);
    const vol = money(r.volume);
    const cap = money(r.marketCap);
    out.set(siteSymbol(raw), {
      s: siteSymbol(raw),
      price,
      chg: pct == null ? null : pct / 100,
      vol: vol != null && vol >= 0 ? vol : null,
      cap: cap != null && cap > 0 ? cap : null,
      sec: typeof r.sector === "string" ? r.sector : "",
      ind: typeof r.industry === "string" ? r.industry : "",
      name: typeof r.name === "string" ? r.name : "",
    });
  }
  return out.size >= minRows ? out : null;
}

/** Symbols on a Nasdaq earnings-calendar answer (data.rows[].symbol), spelled the site's way. Null when not that shape. */
export function calendarSymbols(json: unknown): string[] | null {
  const rows = (json as { data?: { rows?: Array<{ symbol?: unknown }> | null } } | null)?.data?.rows;
  if (rows === null) return [];
  if (!Array.isArray(rows)) return null;
  return rows.map((r) => siteSymbol(String(r?.symbol ?? ""))).filter(Boolean);
}

/** The calendar days to read for session D: D's previous session, D, and every weekday up to the 5th session after D. */
export function earningsDays(day: string): string[] {
  const out = [previousSession(day), day];
  let d = day;
  for (let k = 0; k < BOARD.earningsAhead; k++) {
    d = nextSession(d);
    out.push(d);
  }
  return out;
}

/** "ahead" when the report is after D and within the window; "just reported" on D or the session before. */
export function earningsWhen(date: string, day: string): "ahead" | "just reported" | null {
  const days = earningsDays(day);
  if (date > day && date <= days[days.length - 1]) return "ahead";
  if (date === day || date === previousSession(day)) return "just reported";
  return null;
}

// ------------------------------------------------------------------ the universe

export type UniverseMarket = { s: string; n: string; sec: string; ind: string; cap: number };

/** The site's two stock lists together: US common stocks worth $100 million or more (any price) and the $1 billion list. */
export function universeOf(lists: ReadonlyArray<ReadonlyArray<UniverseMarket>>): Map<string, UniverseMarket> {
  const out = new Map<string, UniverseMarket>();
  for (const list of lists) for (const m of list) if (!out.has(siteSymbol(m.s))) out.set(siteSymbol(m.s), { ...m, s: siteSymbol(m.s) });
  return out;
}

/** Listing names that are not a company's common shares: warrants, units, rights, preferreds, notes. */
const NOT_COMMON = /\b(warrants?|units?|rights?|preferred|preference|notes due|debentures?|subordinated)\b|\d% /i;

/**
 * Owner 2026-12-06: "all US-listed common stocks with a price of $1 or more and $1 million of dollar volume". Every
 * eligible row of the listing feed that neither of the site's two lists holds, as a market of its own (name, sector
 * and industry from the feed, size in millions as the lists keep it). Display rows only: the registered forward panel
 * still draws from the two lists.
 */
export function listingMarkets(listing: ReadonlyMap<string, ListingRow>, have: ReadonlyMap<string, unknown>): UniverseMarket[] {
  const out: UniverseMarket[] = [];
  for (const [s, r] of listing) {
    if (have.has(s) || !eligible(r) || NOT_COMMON.test(r.name)) continue;
    out.push({ s, n: r.name, sec: r.sec, ind: r.ind, cap: r.cap != null ? r.cap / 1e6 : 0 });
  }
  return out;
}

export const eligible = (r: Pick<ListingRow, "price" | "vol"> | null | undefined): boolean => !!r && r.price >= BOARD.minPrice && r.vol != null && r.price * r.vol >= BOARD.minDollarVolume;

// ------------------------------------------------------------------ stored listing volumes

/** The listing's volumes for the last sessions, aligned to `days` (oldest first). */
export type VolStore = { days: string[]; v: Record<string, Array<number | null>> };

export function addVolumes(store: VolStore | null | undefined, day: string, vols: ReadonlyMap<string, number | null>): VolStore {
  const prev: VolStore = store && Array.isArray(store.days) ? store : { days: [], v: {} };
  if (prev.days.includes(day)) return prev;
  const days = [...prev.days, day];
  const drop = Math.max(0, days.length - BOARD.volKeep);
  const v: VolStore["v"] = {};
  const symbols = new Set([...Object.keys(prev.v), ...vols.keys()]);
  for (const s of symbols) {
    const old = prev.v[s] ?? new Array(prev.days.length).fill(null);
    const row = [...old, vols.get(s) ?? null].slice(drop);
    if (row.some((x) => x != null)) v[s] = row;
  }
  return { days: days.slice(drop), v };
}

/** Today's volume over the mean of up to 20 earlier stored sessions (at least 10 needed). */
export function storedRelVol(store: VolStore | null | undefined, s: string, day: string): number | null {
  if (!store) return null;
  const i = store.days.indexOf(day);
  const row = store.v[s];
  if (i < 0 || !row) return null;
  const today = row[i];
  const before = row.slice(0, i).filter((x): x is number => x != null && x >= 0).slice(-BOARD.volAvg);
  if (today == null || before.length < BOARD.volMin) return null;
  const m = before.reduce((a, x) => a + x, 0) / before.length;
  return m > 0 ? today / m : null;
}

// ------------------------------------------------------------------ the shortlist

/** What is known about every eligible stock before any chart is read. */
export type PreRead = {
  s: string;
  band: Band;
  price: number;
  chg: number | null;
  dollarVol: number;
  dtc: number | null;
  regSho: boolean;
  earnings: "ahead" | "just reported" | null;
  callsTopFifth: boolean;
  storedRvol: number | null;
};

/** One point per ingredient that can be seen without a chart. Ties: dollar volume, then the symbol. */
export function preScore(p: PreRead): number {
  let n = 0;
  if (p.dtc != null && p.dtc >= INGREDIENT_LINES.daysToCover) n++;
  if (p.regSho) n++;
  if (p.earnings) n++;
  if (p.callsTopFifth) n++;
  if (p.storedRvol != null && p.storedRvol >= INGREDIENT_LINES.rvol) n++;
  if (p.chg != null && p.chg >= 0.05) n++;
  return n;
}

const byPre = (a: PreRead, b: PreRead) => preScore(b) - preScore(a) || b.dollarVol - a.dollarVol || (a.s < b.s ? -1 : a.s > b.s ? 1 : 0);

/** The 50 highest pre-scores in each band, in reading order: bands interleaved, so a short pass covers every band. */
export function shortlist(reads: readonly PreRead[], perBand: number = BOARD.perBand): string[] {
  const lists = BANDS.map((b) => reads.filter((r) => r.band === b).sort(byPre).slice(0, perBand).map((r) => r.s));
  const out: string[] = [];
  for (let k = 0; k < perBand; k++) for (const l of lists) if (l[k]) out.push(l[k]);
  return out;
}

// ------------------------------------------------------------------ one stock's chart

export type BarRead = {
  day: string;
  close: number;
  chg: number | null;
  gap: number | null;
  /** Volume over its 50-session average (the radar's measure). */
  rvol: number | null;
  high252: number | null;
  fromHigh: number | null;
  ret20: number | null;
  /** Mean dollar volume over 20 sessions. */
  adv20: number | null;
  /** EXPLODE_1D on the session itself. */
  ex1d: boolean | null;
  bars: number;
  /** The radar's reading of the stock (setups, breakouts, accumulation), when at least 300 bars were read. */
  radar: RadarRow | null;
  /** The squeeze watch's chart parts (squeeze.ts; display only, never used by the board's lists). */
  sq?: SqueezeChart;
  /** Explosive round 4's bar features at the last bar (explosive4.ts stockBarFeatures; scored by explosive4.server.ts). */
  x4?: number[] | null;
};

/** Chart parts of the squeeze setup (2026-12-07-squeeze-setup-history) and the shorts' VWAP scenarios. */
export type SqueezeChart = {
  above20: boolean | null;
  rvol2in5: boolean | null;
  up5: boolean | null;
  vwap: [number | null, number | null, number | null];
  /** Squeeze-v2 ignition parts (2026-12-07-squeeze-v2-history): [close above the 20-session closing high on 2x volume, gap up 10%+, three up closes]. Absent on boards built before v2. */
  v2?: [boolean | null, boolean | null, boolean | null];
  /** The last 21 closes (t-20..t), for squeeze-v3's 5- and 20-session returns (2026-12-08-squeeze-v3-direction-history). Absent on boards built before v3. */
  c21?: number[];
  /** e2e4 (2026-12-25-e2e4-squeeze-chart-by-session): [above20, up5] counted by NYSE session (null across a missing session). Recorded beside squeeze-v1 only. Absent on boards built before e2e4. */
  ss?: [boolean | null, boolean | null];
  /** e2e6 (2026-12-25-e2e6-squeeze-rvol2-by-session): [RVOL2_S, NYSE sessions of the last 55 the chart does not hold]. Recorded beside v1 only. Absent on boards built before e2e6. */
  sr?: [boolean | null, number | null];
};

/** A volume-weighted average of daily CLOSES over the last `w` sessions: the price the window's shares traded at, on
 * average, as daily bars allow (true VWAP needs every trade; the close stands in for each day's trades). */
function vwapOf(bars: BreakoutBars, t: number, w: number): number | null {
  if (!bars.volume || t - w + 1 < 0) return null;
  let pv = 0;
  let v = 0;
  for (let k = t - w + 1; k <= t; k++) {
    pv += bars.close[k] * bars.volume[k];
    v += bars.volume[k];
  }
  return v > 0 ? Math.round((pv / v) * 1e4) / 1e4 : null;
}

export function squeezeChart(bars: BreakoutBars, t: number): SqueezeChart {
  return { above20: above20At(bars.close, t), rvol2in5: rvol2Within5(bars.volume, t), up5: up5At(bars.close, t), vwap: [vwapOf(bars, t, 20), vwapOf(bars, t, 50), vwapOf(bars, t, 100)], v2: [brk20At(bars.close, bars.volume, t), gap10At(bars.open, bars.close, t), up3At(bars.close, t)], c21: t >= 20 ? bars.close.slice(t - 20, t + 1).map((x) => Math.round(x * 1e4) / 1e4) : undefined, ss: [above20BySession(bars.days, bars.close, t), up5BySession(bars.days, bars.close, t)], sr: [rvol2BySession(bars.days, bars.volume, t), sessionsMissed(bars.days, t)] };
}

/** Reads one stock's daily chart for session `day`. Null when the chart has no bar on that day. */
export function barRead(symbol: string, name: string, bars: BreakoutBars, day: string, extras: Extras | null): BarRead | null {
  const t = bars.days.lastIndexOf(day);
  if (t < 1) return null;
  const cut: BreakoutBars = t === bars.days.length - 1 ? bars : { days: bars.days.slice(0, t + 1), open: bars.open.slice(0, t + 1), high: bars.high.slice(0, t + 1), low: bars.low.slice(0, t + 1), close: bars.close.slice(0, t + 1), volume: bars.volume ? bars.volume.slice(0, t + 1) : null };
  const c = cut.close[t];
  // pipeline9: the bar before counts only when it is the session before (a chart can lack one): no two-session move or gap.
  const prev = cut.days[t - 1] === previousSession(day) ? cut.close[t - 1] : 0;
  const raw = readDay(cut, t, "equity", null);
  let adv: number | null = null;
  if (cut.volume && t >= 20) {
    let s = 0;
    for (let k = t - 19; k <= t; k++) s += cut.close[k] * cut.volume[k];
    adv = s / 20;
  }
  let radar: RadarRow | null = null;
  const read = readMarket(symbol, name, "equity", cut);
  if (read) {
    const rows = radarRows([read], new Map(extras ? [[symbol, extras]] : []));
    // A strength rank among a handful of stocks says nothing; the any-price list does not use one.
    radar = rows[0] ? { ...rows[0], rsPercentile: null } : null;
  }
  return {
    day,
    close: c,
    chg: prev > 0 ? c / prev - 1 : null,
    gap: prev > 0 && cut.open[t] > 0 ? cut.open[t] / prev - 1 : null,
    rvol: raw.rvol,
    high252: raw.high252,
    fromHigh: raw.high252 != null && raw.high252 > 0 ? c / raw.high252 - 1 : null,
    ret20: t >= 20 && cut.close[t - 20] > 0 ? c / cut.close[t - 20] - 1 : null,
    adv20: adv,
    ex1d: explode1d(cut.close)[t] ?? null,
    bars: cut.close.length,
    radar,
    sq: squeezeChart(cut, t),
  };
}

// ------------------------------------------------------------------ the cells

export type OptionsCell = { label: "calls-heavy" | "balanced" | "puts-heavy" | "–"; pct: number | null; share: number | null; calls: number | null; puts: number | null; topFifth: boolean; day: string | null };
export type MediaCell = { tone: "leaning good" | "mixed" | "leaning bad" | "–"; count: number | null; net: number | null; attention: string; n24: number | null; usual24: number | null; readAt: string | null };
export type HealthCell = {
  status: string;
  /** Latest quarter's revenue in dollars and its end. */
  revenue: number | null;
  quarterEnd: string | null;
  yoy: number | null;
  rises: number | null;
  steps: number | null;
  ttm: number | null;
  cash: number | null;
  burn: number | null;
  runway: number | null;
  noBurn: boolean | null;
  ageDays: number | null;
  /** The plain-words sentence (revenue, then cash), as the Under $10 page writes it. */
  note: string;
  cautions: string[];
  readAt: string | null;
  /** Which reader's store the figures came from. */
  from: "under-10" | "any-price" | "sec-filings" | null;
  /** Cash plus short-term investments now against the quarter before and a year ago, net cash, runway (cash-pile.ts). */
  pile?: CashPile | null;
  /** The date of a report newer than the quarter shown, not yet in the source (financials-fresh.ts); null when current. */
  newerReported?: string | null;
};

export type BoardRow = {
  s: string;
  n: string;
  sec: string;
  ind: string;
  /** Market value in dollars, from the listing feed. */
  cap: number | null;
  band: Band;
  price: number;
  chg: number | null;
  /** Where the listing's previous close came from, or why there is no day change. */
  chgNote?: string;
  gap: number | null;
  rvol: number | null;
  /** "50d": from the daily chart against its 50-session average; "stored": the listing's volume against the stored sessions. */
  rvolBasis: "50d" | "stored" | null;
  dollarVol: number | null;
  fromHigh: number | null;
  ret20: number | null;
  ex1d: boolean | null;
  dtc: number | null;
  siDate: string | null;
  siChange: number | null;
  regSho: boolean | null;
  earnings: { date: string; when: "ahead" | "just reported" } | null;
  options: OptionsCell | null;
  media: MediaCell | null;
  health: HealthCell | null;
  ingredients: Ingredient[];
  parts: number;
  /** Tested signals present: "callsTopFifth" (options, passed on history), "highTightFlag" (passed on stocks). */
  tested: Array<"callsTopFifth" | "highTightFlag">;
  /** All three parts present: the registered arm, when the row was on the shortlist and its chart was read. */
  lined: boolean;
  charted: boolean;
  /** The squeeze watch's chart parts, when the chart was read (display only). */
  sq?: SqueezeChart;
};

export type RowInput = {
  s: string;
  name: string;
  sec: string;
  ind: string;
  listing: ListingRow;
  band: Band;
  day: string;
  bar: BarRead | null;
  storedRvol: number | null;
  dtc: number | null;
  siDate: string | null;
  siChange: number | null;
  regSho: boolean | null;
  earningsDate: string | null;
  options: OptionsCell | null;
  media: MediaCell | null;
  health: HealthCell | null;
};

const pct = (x: number) => `${Math.round(x * 100)}%`;

/**
 * Fuel, spark and confirmation for one row. From the chart (when read): the radar's own reading (explosion-ingredients.ts).
 * Added here: Reg SHO threshold list (fuel), an earnings report in the window (spark), a gap of 4% or more and the
 * options calls-heavy top fifth (confirmation). Rows without a chart use the stored listing volumes for relative volume.
 */
export function boardIngredients(r: RowInput): Ingredient[] {
  const out: Ingredient[] = [];
  if (r.bar?.radar) out.push(...ingredientsOf({ ...r.bar.radar, extras: { growth: null, daysToCover: r.dtc, shortShare: null, shortDate: r.siDate } }));
  else {
    if (r.dtc != null && r.dtc >= INGREDIENT_LINES.daysToCover) out.push({ part: "fuel", text: `${r.dtc.toFixed(1)} days to cover` });
    if (r.bar?.high252 != null && r.bar.high252 > 0 && r.bar.close >= r.bar.high252 * INGREDIENT_LINES.nearHigh) out.push({ part: "spark", text: r.bar.close >= r.bar.high252 ? "at a 52-week high" : "within 5% of its 52-week high" });
    const rv = r.bar?.rvol ?? r.storedRvol;
    if (rv != null && rv >= INGREDIENT_LINES.rvol) out.push({ part: "confirmation", text: `volume ${rv.toFixed(1)}x usual` });
  }
  if (r.regSho) out.push({ part: "fuel", text: "on the Reg SHO threshold list" });
  if (r.earningsDate) {
    const when = earningsWhen(r.earningsDate, r.day);
    if (when === "ahead") out.push({ part: "spark", text: `earnings expected ${r.earningsDate}` });
    else if (when === "just reported") out.push({ part: "spark", text: `reported earnings ${r.earningsDate}` });
  }
  if (r.bar?.gap != null && r.bar.gap >= BOARD.gap) out.push({ part: "confirmation", text: `opened ${pct(r.bar.gap)} above the last close` });
  if (r.options?.topFifth) out.push({ part: "confirmation", text: "options calls-heavy (top fifth)" });
  return out;
}

export function boardRow(r: RowInput): BoardRow {
  const ingredients = boardIngredients(r);
  const parts = partsPresent(ingredients);
  const tested: BoardRow["tested"] = [];
  if (r.options?.topFifth) tested.push("callsTopFifth");
  if (r.bar?.radar?.setups?.highTightFlag === true || r.bar?.radar?.fires?.highTightFlag) tested.push("highTightFlag");
  const useBar = r.bar != null && r.bar.day === r.day;
  const barChg = useBar ? r.bar!.chg : null;
  return {
    s: r.s,
    n: r.name,
    sec: r.sec,
    ind: r.ind,
    cap: r.listing.cap,
    band: r.band,
    price: useBar ? r.bar!.close : r.listing.price,
    chg: barChg ?? r.listing.chg,
    ...(barChg == null && r.listing.chgNote ? { chgNote: r.listing.chgNote } : {}),
    gap: r.bar?.gap ?? null,
    rvol: r.bar?.rvol ?? r.storedRvol,
    rvolBasis: r.bar?.rvol != null ? "50d" : r.storedRvol != null ? "stored" : null,
    dollarVol: r.bar?.adv20 ?? (r.listing.vol != null ? r.listing.vol * r.listing.price : null),
    fromHigh: r.bar?.fromHigh ?? null,
    ret20: r.bar?.ret20 ?? null,
    ex1d: r.bar?.ex1d ?? null,
    dtc: r.dtc,
    siDate: r.siDate,
    siChange: r.siChange,
    regSho: r.regSho,
    earnings: r.earningsDate && earningsWhen(r.earningsDate, r.day) ? { date: r.earningsDate, when: earningsWhen(r.earningsDate, r.day)! } : null,
    options: r.options,
    media: r.media,
    health: r.health,
    ingredients,
    parts,
    tested,
    lined: r.bar != null && parts === 3,
    charted: r.bar != null,
    ...(useBar && r.bar!.sq ? { sq: r.bar!.sq } : {}),
  };
}

// ------------------------------------------------------------------ order and filters

export type SortKey = "lined" | "tested" | "move" | "growth";

export function sortRows(rows: readonly BoardRow[], key: SortKey): BoardRow[] {
  const tie = (a: BoardRow, b: BoardRow) => (b.dollarVol ?? 0) - (a.dollarVol ?? 0) || (a.s < b.s ? -1 : 1);
  const n = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? -Infinity : x);
  const cmp: Record<SortKey, (a: BoardRow, b: BoardRow) => number> = {
    lined: (a, b) => b.parts - a.parts || b.ingredients.length - a.ingredients.length || b.tested.length - a.tested.length || tie(a, b),
    tested: (a, b) => b.tested.length - a.tested.length || b.parts - a.parts || b.ingredients.length - a.ingredients.length || tie(a, b),
    move: (a, b) => n(b.chg) - n(a.chg) || tie(a, b),
    growth: (a, b) => n(b.health?.yoy) - n(a.health?.yoy) || tie(a, b),
  };
  return [...rows].sort(cmp[key]);
}

export function filterRows(rows: readonly BoardRow[], band: Band | "all", sector: string | "all"): BoardRow[] {
  return rows.filter((r) => (band === "all" || r.band === band) && (sector === "all" || r.sec === sector));
}

/** The rows kept for the page: every charted row, then the rest with two or more parts, most parts first. */
export function keepRows(rows: readonly BoardRow[], max: number = BOARD.maxRows): BoardRow[] {
  const charted = rows.filter((r) => r.charted);
  const rest = sortRows(rows.filter((r) => !r.charted && r.parts >= 2), "lined");
  return [...sortRows(charted, "lined"), ...rest].slice(0, max);
}

// ------------------------------------------------------------------ assets: supply and demand

export type AssetClass = "coin" | "commodity" | "currency";
export const CLASS_WORDS: Record<AssetClass, string> = { coin: "Coins", commodity: "Commodities (futures)", currency: "Currencies (futures)" };

/** A reading with its exact number, unit, date and source; `lean` +1 says demand building or supply tightening, -1 the opposite, 0 context. */
export type AssetReading = { label: string; value: string; date: string | null; source: string; lean: -1 | 0 | 1; why: string };
export type AssetRead = { id: string; name: string; cls: AssetClass; chart: string; readings: AssetReading[]; tilt: number; tight: boolean };

/** The assets read, with the futures symbol whose daily chart grades the forward test. Fixed. */
export const ASSETS: ReadonlyArray<{ id: string; name: string; cls: AssetClass; chart: string; code?: string; coin?: string }> = [
  { id: "BTC", name: "Bitcoin", cls: "coin", chart: "BTC-USD", coin: "BTC" },
  { id: "ETH", name: "Ether", cls: "coin", chart: "ETH-USD", coin: "ETH" },
  { id: "CL", name: "Crude oil (WTI)", cls: "commodity", chart: "CL=F", code: "067651" },
  { id: "NG", name: "Natural gas", cls: "commodity", chart: "NG=F", code: "023651" },
  { id: "GC", name: "Gold", cls: "commodity", chart: "GC=F", code: "088691" },
  { id: "SI", name: "Silver", cls: "commodity", chart: "SI=F", code: "084691" },
  { id: "HG", name: "Copper", cls: "commodity", chart: "HG=F", code: "085692" },
  { id: "ZC", name: "Corn", cls: "commodity", chart: "ZC=F", code: "002602" },
  { id: "ZS", name: "Soybeans", cls: "commodity", chart: "ZS=F", code: "005602" },
  { id: "ZW", name: "Wheat (soft red winter)", cls: "commodity", chart: "ZW=F", code: "001602" },
  { id: "6E", name: "Euro", cls: "currency", chart: "6E=F", code: "099741" },
  { id: "6J", name: "Japanese yen", cls: "currency", chart: "6J=F", code: "097741" },
  { id: "6B", name: "British pound", cls: "currency", chart: "6B=F", code: "096742" },
  { id: "6C", name: "Canadian dollar", cls: "currency", chart: "6C=F", code: "090741" },
  { id: "6A", name: "Australian dollar", cls: "currency", chart: "6A=F", code: "232741" },
  { id: "6M", name: "Mexican peso", cls: "currency", chart: "6M=F", code: "095741" },
  { id: "6S", name: "Swiss franc", cls: "currency", chart: "6S=F", code: "092741" },
];

/** The fixed lines of the supply-and-demand reads (registered with the forward test; untested). */
export const ASSET_LINES = Object.freeze({
  oiBuild: 0.1,
  liqRatio: 2,
  rangeHigh: 0.8,
  rangeLow: 0.2,
  crowdedFunding: 0.0001,
  tightTilt: 2,
});

type Stamped<T> = { data: T | null; at: string | null };
/** The Lower 48 total of EIA's weekly gas storage report as the Commodities feed keeps it (ir.eia.gov). */
type WngsrTotal = { week: string; total: { value: number; netChange: number | null; yearAgo: number | null } };
type StorageRead = { latest: { period: string; value: number }; yearAgo: { period: string; value: number } | null; change: number | null };
/**
 * The storage reading from the newer of the two EIA copies: api.eia.gov's series (feed:eia-weekly) or the same report
 * from ir.eia.gov (feed:commod-eia-gas), which still answers while api.eia.gov refuses (sources3, 2026-12-20). Pure.
 */
export function gasStorageRead(api: StorageRead | null | undefined, wngsr: WngsrTotal | null | undefined): StorageRead | null {
  const week = typeof wngsr?.week === "string" && /^\d{4}-\d{2}-\d{2}/.test(wngsr.week) ? wngsr.week.slice(0, 10) : null;
  const v = wngsr?.total?.value;
  const fromIr: StorageRead | null =
    week && typeof v === "number" && Number.isFinite(v) && v > 0
      ? { latest: { period: week, value: v }, change: Number.isFinite(wngsr!.total.netChange) ? wngsr!.total.netChange : null, yearAgo: Number.isFinite(wngsr!.total.yearAgo) ? { period: `${Number(week.slice(0, 4)) - 1}${week.slice(4)}`, value: wngsr!.total.yearAgo as number } : null }
      : null;
  if (!api) return fromIr;
  if (!fromIr) return api;
  return fromIr.latest.period > api.latest.period ? fromIr : api;
}

export type AssetInputs = {
  eiaGas?: Stamped<WngsrTotal>;
  mm?: Stamped<{ date: string; rows: Array<{ code: string; date: string; net: number; netShare: number | null; change: number | null; inRange: number | null; weeks: number; producerNet: number | null }> }>;
  tff?: Stamped<{ date: string; rows: Array<{ code: string; date: string; levNet: number; levChange: number | null; levInRange: number | null; assetMgrNet: number; assetMgrChange: number | null; assetMgrInRange: number | null; openInterest: number }> }>;
  krakenOi?: Stamped<Array<{ coin: string; latest: { date: string; close: number }; change7d: number | null; change30d: number | null }>>;
  kraken?: Stamped<{ btcFundingDay: number | null; btcFundingWeek: number | null }>;
  etf?: Stamped<{ updatedThrough: string | null; sum5: number | null; sum20: number | null }>;
  stables?: Stamped<{ total: number; change7d: number | null; change30d: number | null }>;
  liq?: Stamped<Array<{ coin: string; count: number; minutes: number; newest: string; longUsd: number; shortUsd: number }>>;
  basis?: Stamped<Array<{ coin: string; perpPremium: number | null; curve: Array<{ name: string; expiry: string; days: number; annualised: number | null }> }>>;
  funding?: Stamped<{ focus: Array<{ coin: string; venues: Array<{ venue: string; rate8h: number }> }> }>;
  drought?: Stamped<{ latest: { date: string; d1: number }; monthAgo: { date: string; d1: number } | null }>;
  nino?: Stamped<{ latest: { week: string; n34: number } }>;
  eia?: Stamped<Array<{ id: string; latest: { period: string; value: number }; weekAgo: { period: string; value: number } | null; yearAgo: { period: string; value: number } | null; change: number | null }>>;
  crops?: Stamped<Array<{ crop: string; weekEnding: string | null; goodExcellent: number | null; poorVeryPoor: number | null }>>;
};

const signed = (x: number, digits = 1) => `${signedMinus(x, digits)}`;
const usd = (x: number) => {
  const a = Math.abs(x);
  const s = x < 0 ? "−" : "";
  return a >= 1e9 ? `${s}$${(a / 1e9).toFixed(2)} billion` : a >= 1e6 ? `${s}$${(a / 1e6).toFixed(1)} million` : `${s}$${Math.round(a).toLocaleString("en-US")}`;
};
const contracts = (x: number) => `${x < 0 ? "−" : x > 0 ? "+" : ""}${Math.abs(Math.round(x)).toLocaleString("en-US")} contracts`;
const day10 = (s: string | null | undefined) => (s ? s.slice(0, 10) : null);

/** Managed money (commodities) or leveraged funds / asset managers (currencies): adding near a one-year high in net longs = +1. */
function positioning(label: string, net: number, change: number | null, inRange: number | null, date: string, source: string): AssetReading {
  const L = ASSET_LINES;
  const lean: -1 | 0 | 1 = change != null && inRange != null ? (change > 0 && inRange >= L.rangeHigh ? 1 : change < 0 && inRange <= L.rangeLow ? -1 : 0) : 0;
  const place = inRange == null ? "" : `, ${Math.round(inRange * 100)}% of the way from its one-year low to its high`;
  return {
    label,
    value: `net ${contracts(net)}${change != null ? ` (${contracts(change)} on the week)` : ""}${place}`,
    date,
    source,
    lean,
    why: lean === 1 ? "adding to net longs near the top of the year's range: demand building" : lean === -1 ? "cutting net longs near the bottom of the year's range: demand fading" : "not at an edge of the year's range, or no weekly change",
  };
}

/** Every asset's supply-and-demand readings from data the site already keeps. Readings missing their source are left out. */
export function buildAssets(inp: AssetInputs): AssetRead[] {
  const L = ASSET_LINES;
  const out: AssetRead[] = [];
  for (const a of ASSETS) {
    const readings: AssetReading[] = [];
    if (a.cls === "coin") {
      const oi = inp.krakenOi?.data?.find((x) => x.coin === a.coin);
      if (oi && oi.change7d != null) {
        // Kraken's reader keeps changes in percent (12.5 = +12.5%).
        const ch = oi.change7d / 100;
        readings.push({ label: "Open interest, Kraken perpetual (7 days)", value: `${signed(oi.change7d)}% to ${oi.latest.close.toLocaleString("en-US", { maximumFractionDigits: 0 })} ${a.coin} (${oi.change30d != null ? `${signed(oi.change30d)}% over 30 days` : "30 days –"})`, date: oi.latest.date, source: "Kraken Futures", lean: ch >= L.oiBuild ? 1 : ch <= -L.oiBuild ? -1 : 0, why: ch >= L.oiBuild ? "new futures bets opening fast: demand for exposure building" : ch <= -L.oiBuild ? "futures bets closing fast" : "open interest within ±10% on the week" });
      }
      if (a.coin === "BTC" && inp.kraken?.data?.btcFundingWeek != null) {
        const f = inp.kraken.data.btcFundingWeek;
        readings.push({ label: "Funding, Kraken BTC perpetual (7-day average, 8-hour footing)", value: `${(f * 100).toFixed(4)}% per 8 hours`, date: day10(inp.kraken.at), source: "Kraken Futures", lean: 0, why: f > L.crowdedFunding ? "longs paying above 0.01% per 8 hours: crowded longs (the H8 flush test is inconclusive: 22 onsets)" : "longs not paying a crowded rate" });
      }
      const fc = inp.funding?.data?.focus?.find((x) => x.coin === a.coin);
      if (fc && fc.venues.length) {
        const m = fc.venues.reduce((s, v) => s + v.rate8h, 0) / fc.venues.length;
        readings.push({ label: "Next funding across venues (Hyperliquid, Binance, Bybit as Hyperliquid reports them)", value: `${Number((m * 100).toFixed(4)) === 0 ? "0.0000" : (m * 100).toFixed(4)}% per 8 hours on average over ${fc.venues.length} venue${fc.venues.length === 1 ? "" : "s"}`, date: day10(inp.funding?.at), source: "Hyperliquid", lean: 0, why: m > 0 ? "longs pay shorts: more demand for longs than shorts" : "shorts pay longs" });
      }
      const lq = inp.liq?.data?.find((x) => x.coin === a.coin);
      if (lq && lq.longUsd + lq.shortUsd > 0) {
        const lean: -1 | 0 | 1 = lq.shortUsd >= L.liqRatio * lq.longUsd && lq.shortUsd > 0 ? 1 : lq.longUsd >= L.liqRatio * lq.shortUsd && lq.longUsd > 0 ? -1 : 0;
        readings.push({ label: `Forced closes, OKX ${a.coin}-USDT perpetual (last ${lq.count} over ${lq.minutes} minutes)`, value: `shorts ${usd(lq.shortUsd)}, longs ${usd(lq.longUsd)}`, date: day10(lq.newest), source: "OKX", lean, why: lean === 1 ? "shorts forced out at twice the longs: buying pressure" : lean === -1 ? "longs forced out at twice the shorts: selling pressure" : "neither side forced out at twice the other" });
      }
      const bs = inp.basis?.data?.find((x) => x.coin === a.coin);
      const near = bs?.curve.find((c) => c.annualised != null);
      if (near && near.annualised != null) readings.push({ label: `Futures premium, Deribit ${near.name}`, value: `${near.annualised.toFixed(2)}% a year (${near.days} days to ${near.expiry})`, date: day10(inp.basis?.at), source: "Deribit", lean: 0, why: "what buyers pay to hold the coin later instead of now; context" });
      if (a.coin === "BTC" && inp.etf?.data?.sum5 != null) {
        const s5 = inp.etf.data.sum5;
        readings.push({ label: "US spot bitcoin ETF flows (5 days)", value: `${usd(s5)}${inp.etf.data.sum20 != null ? ` (20 days ${usd(inp.etf.data.sum20)})` : ""}`, date: inp.etf.data.updatedThrough, source: "TFTC ETF tracker", lean: s5 > 0 ? 1 : s5 < 0 ? -1 : 0, why: s5 > 0 ? "funds taking in money to buy coins" : s5 < 0 ? "funds paying out" : "flat" });
      }
      if (inp.stables?.data?.change7d != null) {
        const c7 = inp.stables.data.change7d;
        readings.push({ label: "Dollar stablecoin supply (7 days)", value: `${signed(c7)}% to ${usd(inp.stables.data.total)}`, date: day10(inp.stables.at), source: "DefiLlama", lean: c7 > 0 ? 1 : c7 < 0 ? -1 : 0, why: c7 > 0 ? "more dollars parked on-chain, ready to buy" : c7 < 0 ? "dollars leaving the chain" : "flat" });
      }
    } else if (a.cls === "commodity") {
      const r = inp.mm?.data?.rows.find((x) => x.code === a.code);
      if (r) readings.push(positioning("Managed money (hedge funds, CTAs), CFTC", r.net, r.change, r.inRange, r.date, "CFTC Commitments of Traders"));
      if (r?.producerNet != null) readings.push({ label: "Producers and merchants (commercial hedgers), CFTC", value: `net ${contracts(r.producerNet)}`, date: r.date, source: "CFTC Commitments of Traders", lean: 0, why: "the hedgers' side; context" });
      if (a.id === "NG") {
        const st = gasStorageRead(inp.eia?.data?.find((x) => x.id === "storage"), inp.eiaGas?.data);
        if (st) {
          const vsYear = st.yearAgo ? st.latest.value - st.yearAgo.value : null;
          readings.push({ label: "Working gas in storage, Lower 48 (EIA)", value: `${st.latest.value.toLocaleString("en-US")} Bcf${st.change != null ? ` (${signed(st.change, 0)} Bcf on the week)` : ""}${vsYear != null ? `, ${signed(vsYear, 0)} Bcf against a year earlier` : ""}`, date: st.latest.period, source: "US Energy Information Administration", lean: vsYear != null && st.change != null ? (vsYear < 0 && st.change < 0 ? 1 : vsYear > 0 && st.change > 0 ? -1 : 0) : 0, why: "less gas held than a year ago and drawing down: supply tightening; more and building: loosening" });
        }
      }
      if (a.id === "ZC" || a.id === "ZS" || a.id === "ZW") {
        const crop = inp.crops?.data?.find((x) => (a.id === "ZC" ? /corn/i : a.id === "ZS" ? /soy/i : /wheat/i).test(x.crop));
        if (crop && crop.goodExcellent != null) readings.push({ label: `${crop.crop} condition, good or excellent (USDA NASS)`, value: `${crop.goodExcellent}%${crop.poorVeryPoor != null ? `, poor or very poor ${crop.poorVeryPoor}%` : ""}`, date: crop.weekEnding, source: "USDA NASS", lean: 0, why: "crop condition; context (out of season the latest week can be months old)" });
        const dr = inp.drought?.data;
        if (dr?.latest && dr.monthAgo) {
          const ch = dr.latest.d1 - dr.monthAgo.d1;
          readings.push({ label: "US area in drought, D1 or worse (Drought Monitor)", value: `${dr.latest.d1.toFixed(1)}% (${signed(ch)} points on a month)`, date: dr.latest.date, source: "US Drought Monitor", lean: ch >= 5 ? 1 : ch <= -5 ? -1 : 0, why: ch >= 5 ? "drought spreading by 5 points or more in a month: crop supply risk" : ch <= -5 ? "drought receding" : "drought area moved less than 5 points" });
        }
        const ni = inp.nino?.data?.latest;
        if (ni) readings.push({ label: "Niño 3.4 weekly anomaly (NOAA CPC)", value: `${signed(ni.n34)} °C`, date: ni.week, source: "NOAA Climate Prediction Center", lean: 0, why: "El Niño / La Niña state shifts growing weather; context" });
      }
    } else {
      const r = inp.tff?.data?.rows.find((x) => x.code === a.code);
      if (r) {
        readings.push(positioning("Leveraged funds, CFTC Traders in Financial Futures", r.levNet, r.levChange, r.levInRange, r.date, "CFTC Traders in Financial Futures"));
        readings.push(positioning("Asset managers, CFTC Traders in Financial Futures", r.assetMgrNet, r.assetMgrChange, r.assetMgrInRange, r.date, "CFTC Traders in Financial Futures"));
      }
    }
    const tilt = readings.reduce((s, x) => s + x.lean, 0);
    out.push({ id: a.id, name: a.name, cls: a.cls, chart: a.chart, readings, tilt, tight: tilt >= L.tightTilt });
  }
  return out;
}

/** "Demand building / supply tightening" style words for an asset's tilt. */
export function tiltWords(a: Pick<AssetRead, "tilt" | "readings" | "cls">): string {
  if (!a.readings.length) return "No supply-and-demand reading is stored for this asset yet.";
  const up = a.readings.filter((r) => r.lean === 1).length;
  const down = a.readings.filter((r) => r.lean === -1).length;
  const what = a.cls === "coin" ? "demand building" : "demand building or supply tightening";
  if (a.tilt >= ASSET_LINES.tightTilt) return `${up} reading${up === 1 ? "" : "s"} point to ${what}${down ? `, ${down} the other way` : ""}.`;
  if (a.tilt <= -ASSET_LINES.tightTilt) return `${down} reading${down === 1 ? "" : "s"} point to demand fading or supply loosening${up ? `, ${up} the other way` : ""}.`;
  return up || down ? `Mixed: ${up} toward ${what}, ${down} the other way.` : "No reading at an edge today.";
}

// ------------------------------------------------------------------ the forward test

/** FNV-1a, 32-bit. Deterministic panel membership: a stock is in the base panel when hash(salt + symbol) % 8 == 0. */
export function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}
export const inPanel = (s: string) => fnv1a(BOARD.panelSalt + s) % BOARD.panelMod === 0;

/** The session record written once, after D's close and before the next open, before any outcome exists. */
export type BoardDay = {
  day: string;
  version: string;
  writtenAt: string;
  /** Every eligible stock that day by band, and the panel (the graded base sample) and arm members. */
  eligible: Record<Band, number>;
  panel: Array<[string, Band, number]>;
  arm: Array<[string, Band, number]>;
  shortlist: number;
  charted: number;
  /** models4: shortlisted stocks tried whose chart did not come back (from 2026-12-26; absent on older records). */
  failed?: number;
  /** models4: why the charts ended before the shortlist did ("charts paused: ...", "charts stopped: ..."), or null. */
  chartsNote?: string | null;
  listingOk: boolean;
  assets: Array<[string, AssetClass, 0 | 1, number]>;
};

/** EXPLODE_1D on any of the `h` sessions after D, and EXPLODE_RUN (a close 50% above D's within them). Null when the bars do not reach. */
export function labelsAfter(days: readonly string[], closes: readonly number[], day: string, h: number = BOARD.horizon): { ex1d: boolean | null; run: boolean } | null {
  const i = days.indexOf(day);
  if (i < 0 || i + h > days.length - 1) return null;
  const ex = explode1d(closes);
  let any: boolean | null = false;
  let unknown = false;
  let run = false;
  for (let k = i + 1; k <= i + h; k++) {
    if (ex[k] === true) any = true;
    else if (ex[k] == null) unknown = true;
    if (closes[i] > 0 && closes[k] >= (1 + LABEL.runGain) * closes[i]) run = true;
  }
  return { ex1d: any ? true : unknown ? null : false, run };
}

/** One graded session: per band, the arm and panel members' labels (1 / 0; missing members are left out). */
export type DayOutcome = {
  gradedAt: string;
  arm: Array<[string, Band, 0 | 1, 0 | 1]>;
  panel: Array<[string, Band, 0 | 1, 0 | 1]>;
  missingArm: number;
  missingPanel: number;
  assets: Array<[string, AssetClass, 0 | 1, 0 | 1, 0 | 1]>;
};

export type SessionObs = { day: string; counts: boolean; why: string | null; nArm: number; armHits: number; nPanel: number; panelHits: number; diff: number | null };

/** A session's daily difference: the mean over arm stocks of (hit - its band's panel rate). */
export function sessionObs(rec: BoardDay, out: DayOutcome): SessionObs {
  const base: Partial<Record<Band, number>> = {};
  for (const b of BANDS) {
    const xs = out.panel.filter((p) => p[1] === b);
    if (xs.length) base[b] = xs.reduce((s, p) => s + p[2], 0) / xs.length;
  }
  const arm = out.arm.filter((a) => base[a[1]] != null);
  const nPanel = out.panel.length;
  const why = !rec.listingOk ? "the listing feed was not read" : rec.shortlist > 0 && rec.charted < BOARD.countShare * rec.shortlist ? "fewer than 80% of the shortlist's charts were read" : rec.panel.length > 0 && nPanel < BOARD.countShare * rec.panel.length ? "fewer than 80% of the panel had outcomes" : null;
  const diff = arm.length ? arm.reduce((s, a) => s + (a[2] - (base[a[1]] as number)), 0) / arm.length : null;
  return { day: rec.day, counts: why == null && arm.length > 0, why: why ?? (arm.length ? null : "no arm stock with an outcome"), nArm: arm.length, armHits: arm.reduce((s, a) => s + a[2], 0), nPanel, panelHits: out.panel.reduce((s, p) => s + p[2], 0), diff };
}

/** Newey-West (Bartlett) standard error of a mean. */
export function nwSe(xs: readonly number[], lags: number): number | null {
  const n = xs.length;
  if (n < 2) return null;
  const m = xs.reduce((a, x) => a + x, 0) / n;
  const e = xs.map((x) => x - m);
  let v = e.reduce((a, x) => a + x * x, 0) / n;
  for (let l = 1; l <= Math.min(lags, n - 1); l++) {
    let c = 0;
    for (let t = l; t < n; t++) c += e[t] * e[t - l];
    v += 2 * (1 - l / (lags + 1)) * (c / n);
  }
  return v > 0 ? Math.sqrt(v / n) : null;
}

export type Judged = { n: number; mean: number | null; se: number | null; t: number | null; firstMean: number | null; secondMean: number | null; pass: boolean };

export function judgeSeries(xs: readonly number[]): Judged {
  const n = xs.length;
  if (!n) return { n, mean: null, se: null, t: null, firstMean: null, secondMean: null, pass: false };
  const mean = xs.reduce((a, x) => a + x, 0) / n;
  const se = nwSe(xs, BOARD.nwLags);
  const t = se ? mean / se : null;
  const h = Math.floor(n / 2);
  const avg = (ys: readonly number[]) => (ys.length ? ys.reduce((a, x) => a + x, 0) / ys.length : null);
  const firstMean = avg(xs.slice(0, h));
  const secondMean = avg(xs.slice(h));
  return { n, mean, se, t, firstMean, secondMean, pass: t != null && t >= BOARD.passT && mean > 0 && (firstMean ?? 0) > 0 && (secondMean ?? 0) > 0 };
}

/** mulberry32: the house's seeded generator. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Placebo: within each counted session the arm marks are shuffled among that session's arm and panel stocks of the same band (counts kept). */
export function placebo(sessions: ReadonlyArray<{ rec: BoardDay; out: DayOutcome }>, draws: number = BOARD.placeboDraws, seed: number = BOARD.placeboSeed): { draws: number; passed: number; void: boolean } {
  const rnd = mulberry32(seed);
  let passed = 0;
  for (let d = 0; d < draws; d++) {
    const series: number[] = [];
    for (const { rec, out } of sessions) {
      if (!sessionObs(rec, out).counts) continue;
      const fakeArm: DayOutcome["arm"] = [];
      const fakePanel: DayOutcome["panel"] = [];
      for (const b of BANDS) {
        const pool = [...out.arm.filter((a) => a[1] === b), ...out.panel.filter((p) => p[1] === b)];
        const k = out.arm.filter((a) => a[1] === b).length;
        for (let i = pool.length - 1; i > 0; i--) {
          const j = Math.floor(rnd() * (i + 1));
          [pool[i], pool[j]] = [pool[j], pool[i]];
        }
        fakeArm.push(...pool.slice(0, k));
        fakePanel.push(...pool.slice(k));
      }
      const o = sessionObs(rec, { ...out, arm: fakeArm, panel: fakePanel });
      if (o.diff != null) series.push(o.diff);
    }
    if (judgeSeries(series).pass) passed++;
  }
  return { draws, passed, void: draws > 0 && passed / draws > BOARD.placeboVoid };
}

export type ClassRate = { n: number; hits: number; runs: number };
export type BoardTally = {
  registerId: string;
  asOf: string;
  written: number;
  graded: number;
  counted: number;
  armStockSessions: number;
  /** Raw rates by band: arm and panel, EXPLODE_1D within 5 sessions and EXPLODE_RUN. */
  bands: Record<Band, { arm: ClassRate; panel: ClassRate }>;
  assets: Record<AssetClass, { tight: ClassRate; all: ClassRate }>;
  judged: Judged;
  verdict: "COLLECTING" | "PASS" | "NO EDGE" | "TOO FEW TO TELL" | "VOID";
  note: string;
  skipped: Array<{ day: string; why: string }>;
  /**
   * ratings3: graded sessions whose outcome was read before the site filled the sessions Yahoo's batched daily answer
   * leaves out (DROPPED_DAYS_FILLED_AT). Their 5-session window could be one session long; they stay graded as stored.
   * Absent on a tally stored before this field existed.
   */
  gradedBeforeFill?: string[];
};

/**
 * When the sessions Yahoo's batched daily answer (v7 spark) leaves out began to be filled from stored closes at every
 * reader, and the scan rows were measured again: research/pipeline10/audit.md, amendment 2026-12-21-pipeline10-dropped-days
 * (1,363 scan rows re-measured at 2026-12-21 14:03 UTC).
 */
export const DROPPED_DAYS_FILLED_AT = "2026-12-21T14:03:00.000Z";
export const DROPPED_DAYS_ID = "2026-12-21-pipeline10-dropped-days";

/** The graded sessions read before the fill, oldest first. */
export const gradedBeforeFill = (days: ReadonlyArray<{ rec: BoardDay; out: DayOutcome | null }>): string[] =>
  days.filter((d) => d.out != null && Date.parse(d.out.gradedAt) < Date.parse(DROPPED_DAYS_FILLED_AT)).map((d) => d.rec.day).sort();

/** One sentence for the record's table, or null when every graded session was read after the fill. */
export function beforeFillNote(t: Pick<BoardTally, "gradedBeforeFill">): string | null {
  const xs = t.gradedBeforeFill ?? [];
  if (!xs.length) return null;
  return `${xs.length === 1 ? "Session" : "Sessions"} ${xs.join(", ")} ${xs.length === 1 ? "was" : "were"} graded before ${DROPPED_DAYS_FILLED_AT.slice(0, 10)} ${DROPPED_DAYS_FILLED_AT.slice(11, 16)} UTC, from Yahoo's daily answer before the site filled the days it leaves out, so a 5-session window there may have run one session long. ${xs.length === 1 ? "It is" : "They are"} kept as graded (${DROPPED_DAYS_ID}).`;
}

const emptyRate = (): ClassRate => ({ n: 0, hits: 0, runs: 0 });

export function boardTally(days: ReadonlyArray<{ rec: BoardDay; out: DayOutcome | null }>, today: string, withPlacebo = true): BoardTally {
  const bands = Object.fromEntries(BANDS.map((b) => [b, { arm: emptyRate(), panel: emptyRate() }])) as BoardTally["bands"];
  const assets = { coin: { tight: emptyRate(), all: emptyRate() }, commodity: { tight: emptyRate(), all: emptyRate() }, currency: { tight: emptyRate(), all: emptyRate() } } as BoardTally["assets"];
  const series: number[] = [];
  const skipped: BoardTally["skipped"] = [];
  let armStockSessions = 0;
  let armAssetDays = 0;
  const graded = days.filter((d) => d.out != null) as Array<{ rec: BoardDay; out: DayOutcome }>;
  for (const { rec, out } of graded) {
    const o = sessionObs(rec, out);
    for (const a of out.assets) {
      const cell = assets[a[1]];
      cell.all.n++;
      cell.all.hits += a[3];
      cell.all.runs += a[4];
      if (a[2]) {
        cell.tight.n++;
        cell.tight.hits += a[3];
        cell.tight.runs += a[4];
        armAssetDays++;
      }
    }
    if (!o.counts) {
      skipped.push({ day: rec.day, why: o.why ?? "not counted" });
      continue;
    }
    if (o.diff != null) series.push(o.diff);
    armStockSessions += o.nArm;
    for (const a of out.arm) {
      bands[a[1]].arm.n++;
      bands[a[1]].arm.hits += a[2];
      bands[a[1]].arm.runs += a[3];
    }
    for (const p of out.panel) {
      bands[p[1]].panel.n++;
      bands[p[1]].panel.hits += p[2];
      bands[p[1]].panel.runs += p[3];
    }
  }
  const judged = judgeSeries(series);
  const barMet = armStockSessions >= BOARD.minArmStockSessions && series.length >= BOARD.minSessions;
  const due = barMet || today >= BOARD.endDay;
  let verdict: BoardTally["verdict"] = "COLLECTING";
  let note = `Still collecting: ${armStockSessions.toLocaleString("en-US")} arm stock-sessions of ${BOARD.minArmStockSessions} and ${series.length} counted sessions of ${BOARD.minSessions} needed; judged then or on ${BOARD.endDay}.`;
  if (due) {
    const p = withPlacebo ? placebo(graded) : { draws: 0, passed: 0, void: false };
    // algo12: too few comes first, as the entry words its end date; a placebo over too few sessions decides nothing.
    if (!barMet) {
      verdict = "TOO FEW TO TELL";
      note = `Too few to tell on ${BOARD.endDay}: ${armStockSessions} arm stock-sessions over ${series.length} counted sessions.`;
    } else if (p.void) {
      verdict = "VOID";
      note = `Void: ${p.passed} of ${p.draws} placebo draws passed (more than 10%).`;
    } else {
      verdict = judged.pass ? "PASS" : "NO EDGE";
      note = judged.pass ? "Passed forward (one period, today's listings): stocks with all three parts exploded more often than their price band." : "No edge: stocks with all three parts did not explode more often than their price band by the registered margin.";
    }
  }
  void armAssetDays;
  return { registerId: BOARD.registerId, asOf: today, written: days.length, graded: graded.length, counted: series.length, armStockSessions, bands, assets, judged, verdict, note, skipped: skipped.slice(-20), gradedBeforeFill: gradedBeforeFill(days) };
}

/** The due time of a session record: after the 5th session's close, with a day's slack for the feed. */
export function dueAt(day: string): string {
  let d = day;
  for (let k = 0; k < BOARD.horizon + 1; k++) d = nextSession(d);
  return `${d}T21:30:00.000Z`;
}

/** A record that still cannot be graded this long after D is closed without outcomes. */
export const giveUpAt = (day: string) => `${addDays(day, 40)}T00:00:00.000Z`;

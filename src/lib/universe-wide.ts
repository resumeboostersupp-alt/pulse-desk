// Every stock (marketstack3 stage b, 2026-12-14; owner, verbatim: "Add all stocks. Non negotiable."). Pure: which
// listings make the site's whole universe, how each is spelled for Yahoo, how a Yahoo daily answer becomes a stored
// close, how fresh a stored price is in words, and the query the Stocks tab's wider directory runs. The server half is
// universe-wide.server.ts.
//
// WHO IS IN IT. Every ticker Marketstack's directory lists (marketstack_tickers) that Marketstack says has end-of-day
// rows (has_eod not false): US exchanges (Nasdaq, NYSE, NYSE American, Arca, Cboe, IEX), US OTC markets (OTCQX, OTCQB,
// Pink, Expert Market), and every foreign exchange it covers; plus every listing in the site's own directory of US
// listings (Nasdaq Trader's files), so nothing the site already shows drops out.
//
// WHERE EACH PRICE COMES FROM, cheapest first, and said on every row:
//  1. The nightly Yahoo scans' closes the site already keeps (kv "day-quotes"): every US-listed common stock and ADR.
//     No extra request.
//  2. Yahoo's batched daily read (query1.finance.yahoo.com/v7/finance/spark, 20 symbols a request, range 5d, interval
//     1d; the host and request shape the nightly scans use), for every other listing Yahoo carries: OTC names and
//     foreign listings whose exchange suffix Yahoo shares. A sample of 20 OTC names asked through the deployed site on
//     2026-12-14 came back with 15 prices (large ADRs to sub-penny Pink names).
//  3. Marketstack, in rotation, for a listing Yahoo has answered nothing for three times: the step's catch-up lane
//     asks only those (and the accuracy cross-check's most traded names), so its budget goes to history first.
// A Marketstack figure is shown only once Marketstack's closes have passed their comparison with Yahoo (marketstack.ts
// gate); until then the row says so instead of showing a number.

import { WORLD_SUFFIX } from "./marketstack.ts";
import { prevFrom, type DayClose, type PrevNote } from "./prev-close.ts";

/** US venues where a listing trades on an exchange (Marketstack's MIC codes). Every other US venue is an OTC market. */
export const LISTED_MICS: ReadonlySet<string> = new Set(["XNAS", "XNYS", "ARCX", "XASE", "BATS", "IEXG", "XNGS", "XNCM", "XNMS", "XCBO", "BATY", "EDGA", "EDGX"]);
export type Venue = "listed" | "otc" | "foreign";
export const VENUE_LABEL: Record<Venue, string> = { listed: "US exchange", otc: "US OTC market", foreign: "Outside the US" };
/** Yahoo's suffix for a foreign exchange, where it is the same as Marketstack's version-2 suffix (WORLD_SUFFIX). Hong Kong is left out: Yahoo pads its numbers to four digits. */
export const YAHOO_SUFFIX: Readonly<Record<string, string>> = Object.fromEntries(Object.entries(WORLD_SUFFIX).filter(([, s]) => s !== "HK"));
const VERSION2_SUFFIXES = new Set(Object.values(WORLD_SUFFIX));
/**
 * Yahoo's suffix by the exchange's MIC code (stocks6, 2026-12-14). The live store had 45,577 of its 45,942 foreign
 * listings with no Yahoo spelling: only the 19 exchanges in WORLD_SUFFIX had one, so every other exchange's listings
 * waited on Marketstack's slow rotation. These are Yahoo's own published exchange suffixes. A wrong or uncarried one
 * costs three misses (one a session), after which the listing goes to Marketstack's rotation as before.
 * Hong Kong: Yahoo writes the number with four digits ("0700.HK"), see yahooSpelling.
 */
export const YAHOO_BY_MIC: Readonly<Record<string, string>> = {
  // Europe
  XLON: "L", XETR: "DE", XETRA: "DE", XFRA: "F", XSTU: "SG", XBER: "BE", XMUN: "MU", XDUS: "DU", XHAM: "HM", XHAN: "HA",
  XPAR: "PA", XAMS: "AS", XBRU: "BR", XLIS: "LS", XMSM: "IR", XDUB: "IR", XSWX: "SW", XVTX: "SW", XMIL: "MI", XMAD: "MC",
  XSTO: "ST", XCSE: "CO", XOSL: "OL", XHEL: "HE", XICE: "IC", XWBO: "VI", XWAR: "WA", XPRA: "PR", XBUD: "BD", XATH: "AT",
  XIST: "IS", XTAL: "TL", XRIS: "RG", XLIT: "VS",
  // Americas
  XTSE: "TO", XTSX: "V", XCNQ: "CN", BVMF: "SA", XMEX: "MX", XBUE: "BA", XSGO: "SN", XLIM: "LM",
  // Asia and the Pacific
  XTKS: "T", XJPX: "T", XHKG: "HK", XSHG: "SS", XSHE: "SZ", XKRX: "KS", XKOS: "KQ", XTAI: "TW", ROCO: "TWO", XNSE: "NS",
  XBOM: "BO", XASX: "AX", XNZE: "NZ", XSES: "SI", XKLS: "KL", XBKK: "BK", XIDX: "JK", XPHS: "PS",
  // Middle East and Africa
  XTAE: "TA", XSAU: "SR", XJSE: "JO", XCAI: "CA", DSMD: "QA",
};
/** A foreign listing's Yahoo spelling from its base symbol and Yahoo's suffix; Hong Kong numbers padded to four digits. */
export function yahooSpelling(base: string, suffix: string): string | null {
  if (!base || !/^[A-Z0-9][A-Z0-9\-]*$/.test(base)) return null;
  if (suffix === "HK") {
    if (!/^\d+$/.test(base)) return null;
    const digits = base.replace(/^0+/, "") || "0";
    return `${digits.padStart(4, "0")}.HK`;
  }
  return `${base}.${suffix}`;
}

export type DirTickerRow = { symbol: string; mic: string; name: string; countryCode: string | null; us: boolean; hasEod: boolean | null };
export type UniverseRow = { symbol: string; msSymbol: string; name: string; mic: string; country: string | null; venue: Venue; yahoo: string | null };

const clean = (s: string) => String(s ?? "").trim().toUpperCase();
const PLAIN = /^[A-Z0-9][A-Z0-9.\-]{0,23}$/;

/**
 * One directory ticker as a universe row, or null when it is not one (no end-of-day rows, or not a plain symbol).
 * US: the site's spelling has a hyphen for a class share ("BRK.B" is "BRK-B"), which is Yahoo's spelling too. Foreign:
 * the version-2 spelling ("SHEL.L"); a ticker listed in the older "SYMBOL.MIC" form is turned into it where the suffix
 * is known. Yahoo is asked only where its suffix is the same one.
 */
export function universeRow(t: DirTickerRow): UniverseRow | null {
  if (t.hasEod === false) return null;
  const raw = clean(t.symbol);
  const mic = clean(t.mic);
  if (!PLAIN.test(raw)) return null;
  const name = String(t.name ?? "").slice(0, 160);
  if (t.us) {
    const symbol = raw.replace(/\./g, "-");
    return { symbol, msSymbol: raw, name, mic, country: "US", venue: LISTED_MICS.has(mic) ? "listed" : "otc", yahoo: symbol };
  }
  const dot = raw.lastIndexOf(".");
  const base = dot > 0 ? raw.slice(0, dot) : raw;
  const tail = dot > 0 ? raw.slice(dot + 1) : "";
  const suffix = VERSION2_SUFFIXES.has(tail) ? tail : (WORLD_SUFFIX[tail] ?? WORLD_SUFFIX[mic] ?? null);
  const symbol = suffix ? `${base}.${suffix}` : raw;
  // Yahoo's suffix: by the exchange's MIC first, else the version-2 suffix where Yahoo shares it.
  const yahooSuffix = YAHOO_BY_MIC[mic] ?? (suffix && Object.values(YAHOO_SUFFIX).includes(suffix) ? suffix : null);
  return { symbol, msSymbol: raw, name, mic, country: t.countryCode ? clean(t.countryCode) : null, venue: "foreign", yahoo: yahooSuffix ? yahooSpelling(base, yahooSuffix) : null };
}

/** The whole universe: the site's own US directory first (its rows win a tie), then Marketstack's directory, one row a symbol. */
export function buildUniverse(listed: ReadonlyArray<{ symbol: string; name: string }>, directory: readonly DirTickerRow[]): UniverseRow[] {
  const out = new Map<string, UniverseRow>();
  for (const l of listed) {
    const symbol = clean(l.symbol);
    if (!PLAIN.test(symbol)) continue;
    out.set(symbol, { symbol, msSymbol: symbol, name: String(l.name ?? "").slice(0, 160), mic: "", country: "US", venue: "listed", yahoo: symbol });
  }
  for (const t of directory) {
    const r = universeRow(t);
    if (!r) continue;
    const had = out.get(r.symbol);
    if (had) {
      // The site's own row keeps its name; Marketstack's venue code and spelling are added.
      if (!had.mic) out.set(r.symbol, { ...had, mic: r.mic, msSymbol: r.msSymbol, venue: had.venue === "listed" && r.venue === "otc" ? "listed" : had.venue });
      continue;
    }
    out.set(r.symbol, r);
  }
  return [...out.values()];
}

/** Counts by venue, for the hand-back and the health page. */
export function venueCounts(rows: ReadonlyArray<{ venue: Venue; yahoo: string | null }>): Record<Venue, number> & { yahooAskable: number; total: number } {
  const c = { listed: 0, otc: 0, foreign: 0, yahooAskable: 0, total: rows.length };
  for (const r of rows) {
    c[r.venue]++;
    if (r.yahoo) c.yahooAskable++;
  }
  return c;
}

// ------------------------------------------------------------------ Yahoo's daily answer
export const YAHOO_BATCH = 20;
/** Requests a day the wider read may make of Yahoo (80,000 names at 20 a request). A refusal ends the day's reading. */
export const YAHOO_DAILY_MAX = 4_000;
/** A listing Yahoo has answered nothing for this many times is priced by Marketstack's rotation instead. */
export const YAHOO_TRIES = 3;
export type DailyClose = { close: number; prev: number | null; day: string; /** Why `prev` is not the answer's own bar of the session before (prev-close.ts). */ note?: PrevNote };
/**
 * pipeline7 (formulas1 L4): a Yahoo daily bar is stamped at its session's open, so its day is the exchange's own. Tokyo
 * opens at 00:00 UTC and Sydney at 23:00 UTC the evening before: on New York's calendar every Asia-Pacific close was
 * dated a day early. By Yahoo suffix: hours ahead of UTC (standard time; an hour of summer time never moves an open
 * across midnight) and the local hour by which the day's close is in. A suffix not listed keeps New York's calendar,
 * which is right from Riyadh west (every open there is after 05:00 UTC).
 */
const EASTERN_CLOCK: Readonly<Record<string, readonly [ahead: number, closed: number]>> = {
  T: [9, 16], KS: [9, 16], KQ: [9, 16], TW: [8, 14.25], TWO: [8, 14.25], HK: [8, 16.75], SS: [8, 15.75], SZ: [8, 15.75], SI: [8, 17.75], KL: [8, 17.5],
  JK: [7, 16.75], BK: [7, 17], VN: [7, 15.5], PS: [8, 15.75], NS: [5.5, 16.25], BO: [5.5, 16.25], AX: [10, 16.75], NZ: [12, 17.5],
};
/** The exchange's calendar day of a daily bar, and whether that day's session is over at `nowMs`. */
export function barDay(yahooSymbol: string, stampSec: number, nowMs: number): { day: string; closed: boolean } {
  const dot = yahooSymbol.lastIndexOf(".");
  const clock = dot > 0 ? EASTERN_CLOCK[yahooSymbol.slice(dot + 1).toUpperCase()] : undefined;
  if (!clock) return { day: new Date(stampSec * 1000 - 5 * 3600_000).toISOString().slice(0, 10), closed: true };
  const day = new Date((stampSec + clock[0] * 3600) * 1000).toISOString().slice(0, 10);
  return { day, closed: nowMs >= Date.parse(`${day}T00:00:00Z`) + (clock[1] - clock[0]) * 3600_000 };
}
/**
 * Yahoo's spark answer (interval 1d) to each symbol's newest close, the one before it, and the session's day. An
 * Asia-Pacific bar whose session is still open at `nowMs` is a price in progress, not a close: it is left out.
 * pipeline9: the close before counts only when it is the NYSE session before (US listings); a listing outside the US has
 * no session calendar here, so its previous close is left out when the answer lists a day in between with no close.
 */
export function parseSparkDaily(json: unknown, nowMs: number = Date.now()): Map<string, DailyClose> {
  const out = new Map<string, DailyClose>();
  const rows = (json as { spark?: { result?: Array<{ symbol?: string; response?: Array<{ timestamp?: number[]; indicators?: { quote?: Array<{ close?: Array<number | null> }> } }> }> } } | null)?.spark?.result;
  for (const row of Array.isArray(rows) ? rows : []) {
    const r = row?.response?.[0];
    const stamps = r?.timestamp ?? [];
    const closes = r?.indicators?.quote?.[0]?.close ?? [];
    const got: DayClose[] = [];
    const blank: string[] = [];
    const foreign = String(row?.symbol ?? "").includes(".");
    for (let i = 0; i < stamps.length; i++) {
      const c = closes[i];
      if (!Number.isFinite(stamps[i])) continue;
      if (!(typeof c === "number" && Number.isFinite(c) && c > 0)) {
        blank.push(barDay(String(row?.symbol ?? ""), stamps[i], nowMs).day);
        continue;
      }
      const b = barDay(String(row?.symbol ?? ""), stamps[i], nowMs);
      if (b.closed) got.push({ day: b.day, close: c });
    }
    if (!row?.symbol || !got.length) continue;
    const last = got[got.length - 1];
    const before = got.length > 1 ? got[got.length - 2] : null;
    const missed = foreign && before ? blank.filter((d) => d > before.day && d < last.day).pop() : undefined;
    const p = missed ? { prev: null, note: `outside:${missed}` } : foreign ? { prev: before?.close ?? null, note: null } : prevFrom(last.day, before);
    out.set(String(row.symbol).toUpperCase(), { close: last.close, prev: p.prev, day: last.day, ...(p.note ? { note: p.note } : {}) });
  }
  return out;
}

// ------------------------------------------------------------------ placeholder closes (audit15)
/**
 * A stored close at or under this many dollars is kept out of every listing figure (audit15). The standing check
 * universe-impossible counted 2,207 listings, nearly all Marketstack OTC rows at $0.0001: at that level the source's
 * placeholder and a real sub-tenth-of-a-cent print cannot be told apart, and one such close turned a day change into
 * thousands of percent and filled the bottom of the price filter. The stored row is not changed; pages leave it out.
 */
export const PLACEHOLDER_CLOSE = 0.001;
export const isPlaceholderClose = (p: number | null | undefined): boolean => p != null && Number.isFinite(Number(p)) && Number(p) <= PLACEHOLDER_CLOSE;
export const PLACEHOLDER_NOTE = "Its stored close is $0.001 or less, which this site does not show: at that level the source's placeholder and a real trade cannot be told apart.";

// ------------------------------------------------------------------ a price's age in words
export type PriceSource = "yahoo-scan" | "yahoo-wide" | "marketstack";
export const SOURCE_LABEL: Record<PriceSource, string> = { "yahoo-scan": "Yahoo, nightly scan", "yahoo-wide": "Yahoo, daily read", marketstack: "Marketstack, end of day" };
/**
 * Sessions between a stored close's day and the last closed session (0: it is that session's close). `between` counts
 * the sessions after the first day up to and including the second (nyse-calendar sessionsBetween), which is the age
 * itself: until formulas1 (2026-12-21) one was taken off, so a close one session old read as the last session's.
 */
export function sessionsOld(day: string, lastSession: string, between: (a: string, b: string) => number): number {
  return day >= lastSession ? 0 : Math.max(0, between(day, lastSession));
}
/** The plain line for a row's price: what it is, from where, and how old. */
export function freshnessText(a: { day: string | null; source: PriceSource | null; sessionsOld: number | null; noFree: boolean; shown: boolean; checked?: boolean; everySessions: number | null }): string {
  if (!a.day || !a.source) {
    if (a.noFree) return `No price yet: no free source carries it daily; Marketstack reads it in rotation${a.everySessions ? ` (about every ${a.everySessions} sessions)` : ""}.`;
    return "No price yet: waiting for its first daily read.";
  }
  if (a.source === "marketstack" && !a.shown) return `Marketstack holds a close of ${a.day}; not shown until Marketstack's closes pass their comparison with Yahoo.`;
  const age = a.sessionsOld == null ? "" : a.sessionsOld === 0 ? "the last session's close" : `${a.sessionsOld} session${a.sessionsOld === 1 ? "" : "s"} old`;
  const label = a.source === "marketstack" && a.checked === false ? "Marketstack, not yet cross-checked" : SOURCE_LABEL[a.source];
  return `Close of ${a.day} (${label}${age ? `; ${age}` : ""}).`;
}

/**
 * A listing's stored close as text (stocks6): a US listing in dollars; a foreign listing in its own exchange's currency,
 * which the store does not record, so it carries no "$" (a London close of 25.10 is pence or pounds, never dollars).
 */
export function listingPriceText(price: number, venue: Venue): string {
  const digits = price >= 1 ? 2 : 4;
  const n = price.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return venue === "foreign" ? `${n} (local currency)` : `$${n}`;
}

// ------------------------------------------------------------------ the wider directory's query
export type WideQuery = { q: string; venue: Venue | ""; country: string; minPrice: number | null; maxPrice: number | null; page: number; pageSize: number };
export function cleanWideQuery(input: Partial<Record<keyof WideQuery, unknown>> | null | undefined): WideQuery {
  const num = (v: unknown) => (v === "" || v == null || !Number.isFinite(Number(v)) || Number(v) < 0 ? null : Number(v));
  const venue = input?.venue === "listed" || input?.venue === "otc" || input?.venue === "foreign" ? input.venue : "";
  const country = typeof input?.country === "string" && /^[A-Za-z]{2}$/.test(input.country) ? input.country.toUpperCase() : "";
  const page = Number.isFinite(Number(input?.page)) ? Math.max(1, Math.floor(Number(input?.page))) : 1;
  const size = Number.isFinite(Number(input?.pageSize)) ? Math.floor(Number(input?.pageSize)) : 50;
  return { q: typeof input?.q === "string" ? input.q.trim().slice(0, 40) : "", venue, country, minPrice: num(input?.minPrice), maxPrice: num(input?.maxPrice), page, pageSize: Math.min(100, Math.max(10, size)) };
}

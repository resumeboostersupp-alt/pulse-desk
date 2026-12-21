// The day's listing (movers round, 2026-12-08): every US-listed stock's regular-session close, day change and volume
// for one session, built WITHOUT api.nasdaq.com. That host refused the site on 2026-12-08 and is gated
// (ingest/refused-hosts.ts), so the Explosive board could not start a session ("listing not read"). Pure: parsers,
// the merge and the checks. No network, no database, no clock. The reads are in day-listing.server.ts.
//
// WHERE EACH FIELD COMES FROM (the Nasdaq screener row it replaces is in brackets):
//   symbol, name          the listing master (symbol-master.ts: Nasdaq Trader's two symbol files, common stocks and
//                         ADRs, test issues left out) joined with the site's two stock lists      [symbol, name]
//   last sale, % change   the regular-session close and the close before it from Yahoo's spark feed, as the nightly
//                         scan (ledger.server.ts collectScreen) and the wider scan (symbol-master.server.ts) already
//                         read it: the same answers, kept instead of thrown away, so no extra request  [lastsale, pctchange]
//   volume                `regularMarketVolume` in the same answer's header: the session's volume on every US
//                         exchange (consolidated), the same basis as Nasdaq's listing volume. Kept only when the
//                         header's own time stamp is on session D                                  [volume]
//   market cap, sector,   the site's stored stock lists (universe-data.ts, cheap-universe-data.ts), as of the day
//   industry              each list was built; empty for a listed stock outside both lists         [marketCap, sector, industry]
//   country, IPO year     not carried: no reader of the listing used them
//
// WHY NOT ALPACA'S VOLUME. Alpaca's free plan is the IEX exchange only, a few percent of a stock's trading and a
// different share for every stock, so "last sale x volume >= $1 million" on IEX volume would be a different universe.
// Alpaca's IEX snapshots are read once a session as a CROSS-CHECK only (iexCheck below): how far the IEX last trade
// sits from the listing's close, and the distribution of IEX volume over the listing's volume. Nothing reads IEX
// volume for a rule. The measured distribution is kept with the listing and shown on health.
import type { ListingRow, UniverseMarket } from "./explosive-board.ts";
import { prevFrom, prevNoteText, type DayClose, type PrevNote } from "./prev-close.ts";

/**
 * One stock's session: [regular-session close, the close of the session before, the session's volume on every exchange],
 * and, only when the previous close is not the answer's own bar of that session, where it came from or why there is none
 * (prev-close.ts PrevNote).
 */
export type DayQuote = [close: number, prev: number | null, vol: number | null, note?: PrevNote];
export type DayQuotes = { day: string; rows: Record<string, DayQuote>; at?: string };

export const DAY_QUOTES_KEY = "day-quotes";
export const LISTING_SOURCE = "listing master + nightly Yahoo scans";
/** At least this share of the site's two lists must have a close for D, or the listing is not whole and is not used. */
export const MIN_LIST_COVER = 0.9;
/** With this share of the lists read, the listing is built without waiting for the rest of the listing master. */
export const EARLY_COVER = 0.97;
/** Symbols in a list that neither scan reads (funds, preferreds, notes on the $100M list): read by the listing step itself, at most this many. */
export const GAP_MAX = 300;
export const GAP_BATCH = 20;
/** Alpaca snapshots: symbols a request, requests at once, and the most requests in one session's check. */
export const IEX_BATCH = 100;
export const IEX_PARALLEL = 4;
export const IEX_MAX_REQUESTS = 80;

const fin = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/**
 * A one-day change no ordinary session makes: the price is five times the close before it or more, or a fifth of it or
 * less. That is the mark of a share split (1-for-20 reads as +1,900%) or a bad prior close, not of a day's trading, so
 * no change, flag or ranking is drawn from it (dataaudit W1: HPAI's 1-for-20 on 2026-12-11 read "+1995.2%").
 */
export function splitLikeMove(change: number | null | undefined): boolean {
  return typeof change === "number" && Number.isFinite(change) && (change >= 4 || change <= -0.8);
}

/** The session's change against the close before it; null with no prior close or when the move is split-like. */
export function dayChange(price: number, prev: number | null): number | null {
  if (prev == null || !(prev > 0) || !(price > 0)) return null;
  const change = price / prev - 1;
  return splitLikeMove(change) ? null : change;
}
const utcDay = (sec: number) => new Date(sec * 1000).toISOString().slice(0, 10);

/** The site's spelling of a symbol (BRK-B), from Yahoo's (BRK-B), Nasdaq Trader's (BRK.B) or Alpaca's (BRK.B). */
export const listingSymbol = (raw: string) => raw.trim().toUpperCase().replace(/[/. ]/g, "-");

type SparkRow = { symbol?: string; response?: Array<{ meta?: { regularMarketTime?: unknown; regularMarketVolume?: unknown }; timestamp?: number[]; indicators?: { quote?: Array<{ close?: Array<number | null> }> } }> };

/**
 * Each symbol's quote for session `day` from one Yahoo spark answer (interval 1d). A symbol whose newest daily bar on
 * or before `day` is not `day` itself (it did not trade, or the answer is older) is left out. The volume is the
 * header's regularMarketVolume, kept only when the header's regularMarketTime falls on `day`: read later, after the
 * next session has opened, the header describes that session and the volume is left null (never a wrong day's figure).
 * The previous close is the bar of the NYSE session just before `day`. When the answer has no close for it the quote
 * carries a "gap" note instead of an older close, which noteDayQuotes settles from the stored closes (prev-close.ts).
 */
export function sparkDayQuotes(json: unknown, day: string): Map<string, DayQuote> {
  const out = new Map<string, DayQuote>();
  const rows = (json as { spark?: { result?: SparkRow[] } } | null)?.spark?.result;
  if (!Array.isArray(rows)) return out;
  for (const row of rows) {
    const r = row?.response?.[0];
    const stamps = r?.timestamp ?? [];
    const raw = r?.indicators?.quote?.[0]?.close ?? [];
    if (typeof row?.symbol !== "string" || !Array.isArray(stamps) || !Array.isArray(raw)) continue;
    let close: number | null = null;
    let before: DayClose | null = null;
    for (let k = raw.length - 1; k >= 0; k--) {
      const c = raw[k];
      if (c == null || !Number.isFinite(c) || !(c > 0) || !stamps[k]) continue;
      const d = utcDay(stamps[k]);
      if (d > day) continue;
      if (close == null) {
        if (d !== day) break;
        close = c;
      } else {
        before = { day: d, close: c };
        break;
      }
    }
    if (close == null) continue;
    const at = fin(r?.meta?.regularMarketTime);
    const v = fin(r?.meta?.regularMarketVolume);
    const { prev, note } = prevFrom(day, before);
    const vol = at != null && utcDay(at) === day && v != null && v >= 0 ? v : null;
    out.set(listingSymbol(row.symbol), note ? [close, prev, vol, note] : [close, prev, vol]);
  }
  return out;
}

/** A stored quotes row for `day`, or null when it is another day's or not that shape. */
export function storedQuotes(value: unknown, day: string): DayQuotes | null {
  const v = value as DayQuotes | null;
  if (!v || typeof v !== "object" || v.day !== day || !v.rows || typeof v.rows !== "object") return null;
  return v;
}

export type ListingName = { name: string; kind: string; etf: boolean };

/**
 * The listing for one session in the shape the Nasdaq row had. A row is made for every quoted symbol that is on one
 * of the site's lists, or is a common stock or ADR on the listing master (funds, preferreds, warrants, units, rights
 * and notes outside the lists are left out, as the Nasdaq stock screener left funds out).
 */
export function buildDayListing(quotes: DayQuotes, names: ReadonlyMap<string, ListingName>, markets: ReadonlyMap<string, UniverseMarket>): Map<string, ListingRow> {
  const out = new Map<string, ListingRow>();
  for (const [s, q] of Object.entries(quotes.rows)) {
    if (!Array.isArray(q)) continue;
    const price = fin(q[0]);
    if (price == null || !(price > 0)) continue;
    const m = markets.get(s);
    const n = names.get(s);
    if (!m && !(n && !n.etf && (n.kind === "s" || n.kind === "a"))) continue;
    const prev = fin(q[1]);
    const vol = fin(q[2]);
    const chg = dayChange(price, prev);
    // No note when the change is left out for its size (a split), not for its previous close.
    const chgNote = chg == null && prev != null ? null : prevNoteText(q[3]);
    out.set(s, {
      s,
      price,
      chg,
      vol: vol != null && vol >= 0 ? vol : null,
      // The lists keep market value in $ millions as of their build; the Nasdaq row carried dollars.
      cap: m && m.cap > 0 ? m.cap * 1e6 : null,
      sec: m?.sec ?? "",
      ind: m?.ind ?? "",
      name: m?.n ?? n?.name ?? "",
      ...(chgNote ? { chgNote } : {}),
    });
  }
  return out;
}

export type Readiness = { ready: boolean; ok: boolean; whole: boolean; cover: number; have: number; want: number; note: string | null };

/**
 * Whether session D's listing can be built now. The wider scan reads the site's list stocks first and then pages
 * through the rest of the listing master over several collector runs, so:
 *  - as soon as EARLY_COVER of the site's two lists have a close AND a volume for D, the listing is built (every rule
 *    and the forward record read list stocks only); stocks outside the lists are added when the wider scan finishes;
 *  - otherwise it waits for the wider scan to finish (or pause) or for the deadline, and is then used only when at
 *    least MIN_LIST_COVER of the lists are covered. Below that it is "not whole" and not used (the last good board stays).
 * `whole` says nothing more will be added.
 */
export function readiness(args: { have: number; want: number; wideDone: boolean; widePaused: string | null; pastDeadline: boolean }): Readiness {
  const cover = args.want > 0 ? args.have / args.want : 0;
  const settled = args.wideDone || args.pastDeadline || !!args.widePaused;
  const base = { cover, have: args.have, want: args.want, whole: settled };
  if (!settled && cover >= EARLY_COVER) return { ...base, ready: true, ok: true, note: "the site's list stocks are read; stocks outside the lists are added when the wider scan finishes" };
  if (!settled) return { ...base, ready: false, ok: false, note: `the listing waits for the nightly scans (${args.have.toLocaleString("en-US")} of ${args.want.toLocaleString("en-US")} list stocks read so far)` };
  if (cover < MIN_LIST_COVER) {
    const why = args.widePaused ? `the wider scan is paused (${args.widePaused})` : args.wideDone ? "the scans finished" : "the scans did not finish in time";
    return { ...base, ready: true, ok: false, note: `the listing is not whole: ${why} with ${args.have.toLocaleString("en-US")} of ${args.want.toLocaleString("en-US")} list stocks read (${Math.round(cover * 100)}%, ${Math.round(MIN_LIST_COVER * 100)}% needed)` };
  }
  return { ...base, ready: true, ok: true, note: args.wideDone ? null : args.widePaused ? `built with the wider scan paused (${Math.round(cover * 100)}% of the site's lists read)` : `built before the wider scan finished (${Math.round(cover * 100)}% of the site's lists read)` };
}

// ------------------------------------------------------------------ the Alpaca (IEX) cross-check

/** One symbol on Alpaca's snapshots answer: the IEX daily bar's day, close and volume, and the bar before it. */
export type IexDay = { day: string | null; close: number; prevClose: number | null; vol: number | null };

/** GET /v2/stocks/snapshots (feed=iex): { SYMBOL: { dailyBar: { t, c, v }, prevDailyBar: { c } } }. Symbols without a daily bar are left out. */
export function parseDailySnapshots(json: unknown): Map<string, IexDay> {
  const out = new Map<string, IexDay>();
  if (!json || typeof json !== "object" || Array.isArray(json)) return out;
  for (const [id, raw] of Object.entries(json as Record<string, unknown>)) {
    const s = raw as { dailyBar?: { t?: unknown; c?: unknown; v?: unknown }; prevDailyBar?: { c?: unknown } } | null;
    const close = fin(s?.dailyBar?.c);
    if (close == null || !(close > 0)) continue;
    const t = typeof s?.dailyBar?.t === "string" ? s.dailyBar.t.slice(0, 10) : null;
    const prev = fin(s?.prevDailyBar?.c);
    const vol = fin(s?.dailyBar?.v);
    out.set(listingSymbol(id), { day: t && /^\d{4}-\d{2}-\d{2}$/.test(t) ? t : null, close, prevClose: prev != null && prev > 0 ? prev : null, vol: vol != null && vol >= 0 ? vol : null });
  }
  return out;
}

/** Alpaca writes a share class with a dot (BRK.B); a symbol it cannot take (anything but letters and one class letter) is left out. */
export function alpacaSymbol(site: string): string | null {
  const s = site.toUpperCase().replace(/-/g, ".");
  return /^[A-Z]{1,5}(\.[A-Z])?$/.test(s) ? s : null;
}

const quantile = (sorted: readonly number[], q: number): number | null => {
  if (!sorted.length) return null;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
};

export type IexCheck = {
  day: string;
  at: string;
  /** Listing rows asked, and rows Alpaca answered with an IEX daily bar dated D. */
  asked: number;
  answered: number;
  /** IEX last trade against the listing's close: rows compared, the share within 0.5% and 1%, and the median gap. */
  price: { n: number; within05: number | null; within1: number | null; medianAbs: number | null };
  /** IEX volume over the listing's (consolidated) volume, rows where both are above zero: the spread of that share. */
  volShare: { n: number; p5: number | null; p25: number | null; median: number | null; p75: number | null; p95: number | null; withinDoubleOfMedian: number | null };
  /** Listing rows that pass the $1 million line on consolidated volume, and how many of those would pass on IEX volume alone. */
  eligible: { listing: number; onIexAlone: number };
  note: string | null;
};

/**
 * The scale test of IEX volume against the listing's consolidated volume, and of the IEX last trade against the
 * close. A description only: no rule reads it. `minDollar` is the board's eligibility line.
 */
export function iexCheck(listing: ReadonlyMap<string, ListingRow>, iex: ReadonlyMap<string, IexDay>, day: string, at: string, asked: number, minDollar = 1e6, note: string | null = null): IexCheck {
  const gaps: number[] = [];
  const shares: number[] = [];
  let answered = 0;
  let elig = 0;
  let eligIex = 0;
  for (const [s, l] of listing) {
    const dollar = l.vol != null ? l.vol * l.price : null;
    const x = iex.get(s);
    const sameDay = !!x && x.day === day;
    if (dollar != null && l.price >= 1 && dollar >= minDollar) {
      elig++;
      if (sameDay && x!.vol != null && x!.vol * x!.close >= minDollar) eligIex++;
    }
    if (!sameDay) continue;
    answered++;
    gaps.push(Math.abs(x!.close / l.price - 1));
    if (l.vol != null && l.vol > 0 && x!.vol != null && x!.vol > 0) shares.push(x!.vol / l.vol);
  }
  gaps.sort((a, b) => a - b);
  shares.sort((a, b) => a - b);
  const med = quantile(shares, 0.5);
  const share = (n: number, of: number) => (of > 0 ? n / of : null);
  return {
    day,
    at,
    asked,
    answered,
    price: { n: gaps.length, within05: share(gaps.filter((g) => g <= 0.005).length, gaps.length), within1: share(gaps.filter((g) => g <= 0.01).length, gaps.length), medianAbs: quantile(gaps, 0.5) },
    volShare: {
      n: shares.length,
      p5: quantile(shares, 0.05),
      p25: quantile(shares, 0.25),
      median: med,
      p75: quantile(shares, 0.75),
      p95: quantile(shares, 0.95),
      withinDoubleOfMedian: med != null && med > 0 ? share(shares.filter((x) => x >= med / 2 && x <= med * 2).length, shares.length) : null,
    },
    eligible: { listing: elig, onIexAlone: eligIex },
    note,
  };
}

const pc = (x: number | null, d = 1) => (x == null ? "–" : `${(x * 100).toFixed(d)}%`);

/** The check in one plain sentence, for the board's source line and the run log. */
export function iexCheckText(c: IexCheck | null | undefined): string {
  if (!c) return "IEX cross-check not run yet";
  if (!c.answered) return `IEX cross-check: ${c.note ?? "Alpaca answered no daily bar for the session"}`;
  const v = c.volShare;
  return `IEX cross-check on ${c.answered.toLocaleString("en-US")} stocks: last trade within 1% of the close for ${pc(c.price.within1, 0)}; IEX volume is ${pc(v.median)} of all-exchange volume at the median (${pc(v.p5)} to ${pc(v.p95)} for nine stocks in ten), so it is not used for any volume rule`;
}

// ------------------------------------------------------------------ the earnings calendar kept for the board

/** Symbols by report day, kept by the board from the site's stored earnings calendar; days are kept after they pass. */
export type EarningsKept = { days: Record<string, string[]>; source: string | null; at: string };
export const EARNINGS_KEEP_DAYS = 12;

/**
 * Adds the stored calendar's days to the kept copy. The calendar store only holds today onward (it is rebuilt from
 * Alpha Vantage's upcoming list), and the board needs the session before D too, so each day is kept as it was last
 * seen while still in the store. Days older than EARNINGS_KEEP_DAYS calendar days are dropped.
 */
export function keepEarnings(kept: EarningsKept | null | undefined, store: { days?: Record<string, { ok?: boolean; rows?: unknown[] }>; source?: string } | null | undefined, today: string, at: string): EarningsKept {
  const days: Record<string, string[]> = {};
  const floor = new Date(Date.parse(`${today}T00:00:00Z`) - EARNINGS_KEEP_DAYS * 86400_000).toISOString().slice(0, 10);
  for (const [d, syms] of Object.entries(kept?.days ?? {})) if (d >= floor && Array.isArray(syms)) days[d] = syms;
  for (const [d, e] of Object.entries(store?.days ?? {})) {
    if (d < floor || !e?.ok || !Array.isArray(e.rows)) continue;
    days[d] = e.rows.map((r) => listingSymbol(String((r as unknown[])?.[0] ?? ""))).filter(Boolean);
  }
  return { days, source: store?.source ?? kept?.source ?? null, at };
}

/** The nearest report day to `day` for each symbol over `want`, and which of those days the kept copy does not hold. */
export function earningsFromKept(kept: EarningsKept | null | undefined, want: readonly string[], day: string): { dates: Record<string, string>; missing: string[]; have: number } {
  const dates: Record<string, string> = {};
  const missing: string[] = [];
  let have = 0;
  const dist = (d: string) => Math.abs(Date.parse(d) - Date.parse(day));
  for (const d of want) {
    const syms = kept?.days?.[d];
    if (!syms) {
      missing.push(d);
      continue;
    }
    have++;
    for (const s of syms) if (!dates[s] || dist(d) < dist(dates[s])) dates[s] = d;
  }
  return { dates, missing, have };
}

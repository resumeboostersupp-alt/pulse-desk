// Pure parts of the Live tab's second round (owner 2026-12-06: "keep upgrading the live tab also"): which lead the
// session calls for, the "what changed in the last 15 / 60 minutes" timeline, market internals (breadth, VIX term
// structure, put/call from the chains already read, sector rotation), the intraday SPY/QQQ chart with VWAP, the
// explosive + Under $10 live strip and the crypto derivatives line. Nothing here reads a host or the database, so every
// rule is tested with fixtures (src/lib/live-now.test.ts). Display only: nothing here feeds a score or a registered list.
import { STORE_WORDS, type Closes } from "./pipeline10/dropped.ts";
import { marketClock } from "./live-top.ts";
import { easternToUtc } from "./outside/release-calendar.ts";
import { newYorkNow, nextSession, previousSession } from "./nyse-calendar.ts";
import { STAGE_IDS, STAGE_WORDS } from "./squeeze.ts";

// ------------------------------------------------------------------ the session lead

export type Lead = "pre" | "regular" | "after" | "closed";

/**
 * Which lead block the moment calls for. Pre-market 4:00-9:30 ET, regular hours to the close (1:00 PM on a half day),
 * after hours to 8:00 PM; overnight, weekends and holidays get the closed lead (next-session catalysts, crypto,
 * prediction markets). The day the closed lead looks ahead to is the next trading session.
 */
export function leadOf(ms: number): { lead: Lead; day: string; nextDay: string } {
  const c = marketClock(ms);
  const lead: Lead = c.session === "pre" || c.session === "regular" || c.session === "after" ? c.session : "closed";
  // The next session to open: today before the open, else the day of the next open.
  const nextDay = c.next.what === "opens" ? new Date(c.next.at).toLocaleDateString("en-CA", { timeZone: "America/New_York" }) : nextSession(c.day);
  return { lead, day: c.day, nextDay };
}

/** A catalyst time ("8:30 AM ET", "before the open", "after the close") on a day, as ms; null when untimed. */
export function catalystAt(date: string, time: string | null): number | null {
  if (!time) return null;
  const m = time.match(/^(\d{1,2}):(\d{2}) (AM|PM) ET$/);
  if (m) return easternToUtc(date, (Number(m[1]) % 12) + (m[3] === "PM" ? 12 : 0), Number(m[2]));
  if (time === "before the open") return easternToUtc(date, 9, 30);
  if (time === "after the close") return easternToUtc(date, 16, 0);
  return null;
}

/** Tonight's and the next session's earnings, in the order they report: today after the close, then next day before the open. */
export function eveningEarnings<T extends { who: string; date: string; time: string | null }>(rows: readonly T[], day: string, next: string): T[] {
  const rank = (r: T) => (r.date === day && r.time === "after the close" ? 0 : r.date === next && r.time === "before the open" ? 1 : r.date === next ? 2 : 9);
  return rows.filter((r) => rank(r) < 9).sort((a, b) => rank(a) - rank(b) || a.who.localeCompare(b.who));
}

// ------------------------------------------------------------------ movers from the monitor's live prices

export type Px = { id: string; price: number; change: number | null; status: "live" | "delayed" | "closed" | "waiting"; asOf: number | null };

/** The biggest movers among stocks with a price, by size of day change. Waiting rows and missing changes are left out. */
export function biggestMovers(rows: readonly Px[], n = 12): Px[] {
  return rows.filter((r) => r.status !== "waiting" && r.change != null && Number.isFinite(r.change)).sort((a, b) => Math.abs(b.change!) - Math.abs(a.change!) || a.id.localeCompare(b.id)).slice(0, n);
}

/** Live breadth over the stocks the monitor carries: up, down, flat and the share up (null with no prices). */
export function liveBreadth(rows: readonly Px[]): { up: number; down: number; flat: number; counted: number; shareUp: number | null } {
  let up = 0, down = 0, flat = 0;
  for (const r of rows) {
    if (r.status === "waiting" || r.change == null || !Number.isFinite(r.change)) continue;
    if (r.change > 0) up++;
    else if (r.change < 0) down++;
    else flat++;
  }
  const counted = up + down + flat;
  return { up, down, flat, counted, shareUp: counted ? up / counted : null };
}

// ------------------------------------------------------------------ minute snapshots for the timeline

export type Snapshot = { at: number; prices: ReadonlyMap<string, number> };

/** Keeps one snapshot a minute for the last 61 minutes. Returns the same list when less than a minute has passed. */
export function addSnapshot(list: readonly Snapshot[], snap: Snapshot, keepMs = 61 * 60_000): Snapshot[] {
  const last = list[list.length - 1];
  if (last && snap.at - last.at < 60_000) return list as Snapshot[];
  return [...list.filter((s) => snap.at - s.at <= keepMs), snap];
}

/**
 * The biggest moves over the last `minutes`: each id's price now against the oldest snapshot at least that old (or,
 * when the page has not been open that long, the oldest one held; `since` says which). Moves under `min` are dropped.
 */
export function windowMoves(list: readonly Snapshot[], now: ReadonlyMap<string, number>, atMs: number, minutes: number, n = 8, min = 0.005): { since: number | null; full: boolean; moves: Array<{ id: string; from: number; to: number; move: number }> } {
  if (!list.length) return { since: null, full: false, moves: [] };
  const want = atMs - minutes * 60_000;
  const older = list.filter((s) => s.at <= want);
  const base = older.length ? older[older.length - 1] : list[0];
  const moves: Array<{ id: string; from: number; to: number; move: number }> = [];
  for (const [id, to] of now) {
    const from = base.prices.get(id);
    if (from == null || !(from > 0) || !(to > 0)) continue;
    const move = to / from - 1;
    if (Math.abs(move) >= min) moves.push({ id, from, to, move });
  }
  moves.sort((a, b) => Math.abs(b.move) - Math.abs(a.move) || a.id.localeCompare(b.id));
  return { since: base.at, full: older.length > 0, moves: moves.slice(0, n) };
}

// ------------------------------------------------------------------ the timeline

export type TimelineKind = "move" | "halt" | "flow" | "squeeze" | "release" | "alert";
export type TimelineItem = { at: number; kind: TimelineKind; symbol: string | null; text: string; tone: "up" | "down" | "muted" };

export const TIMELINE_WORD: Record<TimelineKind, string> = { move: "Move", halt: "Halt", flow: "Big call", squeeze: "Squeeze watch", release: "Release", alert: "Alert" };

/** Everything that happened in the window, newest first. Items with no time inside the window are left out. */
export function timeline(groups: ReadonlyArray<readonly TimelineItem[]>, nowMs: number, minutes: number): TimelineItem[] {
  const from = nowMs - minutes * 60_000;
  return groups.flat().filter((i) => Number.isFinite(i.at) && i.at >= from && i.at <= nowMs + 60_000).sort((a, b) => b.at - a.at || a.kind.localeCompare(b.kind));
}

/** An economic release as it prints: actual against consensus and the sign of the surprise, "–" where not read. */
export function releaseText(title: string, actual: number | null, consensus: number | null): { text: string; tone: TimelineItem["tone"] } {
  if (actual == null || consensus == null) return { text: `${title} out · actual ${actual == null ? "–" : actual} vs consensus ${consensus == null ? "–" : consensus} · surprise –`, tone: "muted" };
  const s = actual - consensus;
  // A higher unemployment rate or claims count than expected is bad news, not "up" (dataaudit3 B3).
  const good = /unemploy|jobless|claims/i.test(title) ? -s : s;
  return { text: `${title} out · actual ${actual} vs consensus ${consensus} · surprise ${s > 0 ? "+" : s < 0 ? "−" : "0"}`, tone: good > 0 ? "up" : good < 0 ? "down" : "muted" };
}

// ------------------------------------------------------------------ internals

/** VIX against VIX3M: below 1 is the usual upward slope (contango), above 1 near-term fear over the 3-month (backwardation). */
export function termStructure(vix: number | null | undefined, vix3m: number | null | undefined): { ratio: number; words: string } | null {
  if (vix == null || vix3m == null || !(vix > 0) || !(vix3m > 0)) return null;
  const ratio = vix / vix3m;
  return { ratio, words: ratio >= 1 ? "inverted: 30-day fear above 3-month (backwardation)" : ratio >= 0.95 ? "nearly flat" : "normal upward slope (contango)" };
}

type ChainDay = { callPremium: number; putPremium: number; callVolume: number; putVolume: number; day: string };

/** Put/call from the option chains already read today: by premium and by volume, over the chains summed. */
export function putCallOf(entries: readonly ChainDay[], day: string): { chains: number; byPremium: number | null; byVolume: number | null } {
  let cp = 0, pp = 0, cv = 0, pv = 0, chains = 0;
  for (const e of entries) {
    if (e.day !== day) continue;
    chains++;
    cp += Number.isFinite(e.callPremium) ? e.callPremium : 0;
    pp += Number.isFinite(e.putPremium) ? e.putPremium : 0;
    cv += Number.isFinite(e.callVolume) ? e.callVolume : 0;
    pv += Number.isFinite(e.putVolume) ? e.putVolume : 0;
  }
  return { chains, byPremium: cp > 0 ? pp / cp : null, byVolume: cv > 0 ? pv / cv : null };
}

/** Each sector fund against SPY: today's change minus SPY's, and the 5-session change minus SPY's. Null parts stay null. */
export function rotation(sectors: ReadonlyArray<{ id: string; label: string; today: number | null; five: number | null }>, spy: { today: number | null; five: number | null }): Array<{ id: string; label: string; today: number | null; five: number | null }> {
  const rel = (x: number | null, b: number | null) => (x == null || b == null ? null : x - b);
  return sectors
    .map((s) => ({ id: s.id, label: s.label, today: rel(s.today, spy.today), five: rel(s.five, spy.five) }))
    .sort((a, b) => (b.today ?? -Infinity) - (a.today ?? -Infinity));
}

/** One stock's last stored sessions, newest first in `closes`, for the stored breadth. */
export type BreadthInput = { symbol: string; ret1: number | null; close: number; ma50: number | null; n50: number; hi: number | null; lo: number | null; n: number };
export type StoredBreadth = { day: string; stocks: number; up: number; down: number; flat: number; above50: number | null; counted50: number; highs: number; lows: number; counted52: number; /** "252" = a year of stored closes; "63" = the scan's 63-session flags. */ highWindow?: "252" | "63"; /** Share of the session's stocks up over the scan's 20 sessions (its stored ret20), and how many had one. */ up20?: number | null; counted20?: number };

/**
 * The share of stocks up over the last 20 sessions, from the scan's stored 20-session change (screen_days.ret20).
 * screen_days keeps only a few sessions per stock, so the share above a 50-session average cannot be worked out there
 * (tabs upgrade 2026-12-07: that cell had said "–" since it was added); this is the breadth figure the store can give.
 */
export function up20Of(ret20: ReadonlyArray<number | null>): { up20: number | null; counted20: number } {
  const ok = ret20.filter((x): x is number => x != null && Number.isFinite(x));
  return { up20: ok.length ? ok.filter((x) => x > 0).length / ok.length : null, counted20: ok.length };
}

/**
 * Breadth on the site's stored universe for the last stored session: advancers and decliners by that day's return, the
 * share above its 50-session average (stocks with all 50 sessions only), and new 52-week closing highs and lows (stocks
 * with at least 240 earlier sessions; a close above every earlier close in the window is a new high).
 */
export function storedBreadth(day: string, rows: readonly BreadthInput[]): StoredBreadth {
  let up = 0, down = 0, flat = 0, above = 0, counted50 = 0, highs = 0, lows = 0, counted52 = 0;
  for (const r of rows) {
    if (r.ret1 != null && Number.isFinite(r.ret1)) {
      if (r.ret1 > 0) up++;
      else if (r.ret1 < 0) down++;
      else flat++;
    }
    if (r.ma50 != null && r.n50 >= 50) {
      counted50++;
      if (r.close > r.ma50) above++;
    }
    if (r.hi != null && r.lo != null && r.n >= 241) {
      counted52++;
      if (r.close > r.hi) highs++;
      if (r.close < r.lo) lows++;
    }
  }
  return { day, stocks: rows.length, up, down, flat, above50: counted50 ? above / counted50 : null, counted50, highs, lows, counted52 };
}

// ------------------------------------------------------------------ intraday chart

export type IntradayBar = { t: number; o: number | null; h: number | null; l: number | null; c: number; v: number | null };
export type Intraday = { symbol: string; prevClose: number | null; bars: IntradayBar[]; regular: { start: number; end: number } | null };

/** Yahoo's v8 chart answer (5-minute bars, one day) to bars. Null when it carries no usable bar. */
export function parseIntraday(json: unknown, symbol: string): Intraday | null {
  const r = (json as { chart?: { result?: Array<{ meta?: Record<string, unknown>; timestamp?: unknown; indicators?: { quote?: Array<Record<string, unknown>> } }> } } | null)?.chart?.result?.[0];
  if (!r || !Array.isArray(r.timestamp)) return null;
  const q = r.indicators?.quote?.[0] ?? {};
  const arr = (k: string) => (Array.isArray(q[k]) ? (q[k] as unknown[]) : []);
  const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : null);
  const o = arr("open"), h = arr("high"), l = arr("low"), c = arr("close"), v = arr("volume");
  const bars: IntradayBar[] = [];
  (r.timestamp as unknown[]).forEach((t, i) => {
    const close = num(c[i]);
    if (typeof t !== "number" || close == null || close <= 0) return;
    bars.push({ t: t * 1000, o: num(o[i]), h: num(h[i]), l: num(l[i]), c: close, v: num(v[i]) });
  });
  if (!bars.length) return null;
  const meta = r.meta ?? {};
  const prev = num(meta.chartPreviousClose) ?? num(meta.previousClose);
  const reg = (meta.currentTradingPeriod as { regular?: { start?: unknown; end?: unknown } } | undefined)?.regular;
  const start = num(reg?.start), end = num(reg?.end);
  return { symbol, prevClose: prev, bars, regular: start != null && end != null ? { start: start * 1000, end: end * 1000 } : null };
}

/**
 * Volume-weighted average price through each bar, from each bar's typical price ((high + low + close) / 3, or the close
 * when high or low is missing). Bars with no volume carry the running value; null until some volume has traded.
 */
export function vwapSeries(bars: readonly IntradayBar[]): Array<number | null> {
  let pv = 0, vol = 0;
  return bars.map((b) => {
    if (b.v != null && b.v > 0) {
      const tp = b.h != null && b.l != null ? (b.h + b.l + b.c) / 3 : b.c;
      pv += tp * b.v;
      vol += b.v;
    }
    return vol > 0 ? pv / vol : null;
  });
}

/** A sector fund's changes. `stored`: a change measured from a close Yahoo's answer left out, with its day and the store it came from. */
export type SectorMove = { last: number; today: number | null; five: number | null; at: number | null; stored?: { today?: string; five?: string } };

/**
 * Yahoo's v7 spark answer (daily closes) to today's and the 5-session change per symbol, from closes alone. `filled`
 * (pipeline10): per symbol, the closes of sessions the answer left out, from the site's own stores.
 */
export function parseSpark(json: unknown, filled?: ReadonlyMap<string, Closes>): Map<string, SectorMove> {
  const out = new Map<string, SectorMove>();
  const list = (json as { spark?: { result?: Array<{ symbol?: string; response?: Array<{ meta?: Record<string, unknown>; timestamp?: unknown; indicators?: { quote?: Array<{ close?: unknown }> } }> }> } } | null)?.spark?.result ?? [];
  for (const row of list) {
    const resp = row.response?.[0];
    const ts = Array.isArray(resp?.timestamp) ? (resp!.timestamp as number[]) : [];
    const closes = new Map<string, number>();
    let last: number | null = null;
    let at: number | null = null;
    const raw = Array.isArray(resp?.indicators?.quote?.[0]?.close) ? (resp!.indicators!.quote![0].close as unknown[]) : [];
    for (let k = 0; k < raw.length; k++) {
      const x = raw[k];
      if (!(typeof x === "number" && Number.isFinite(x) && x > 0 && Number.isFinite(ts[k]))) continue;
      last = x;
      at = ts[k] * 1000;
      closes.set(newYorkNow(at).day, x);
    }
    if (!row.symbol || last == null || at == null) continue;
    // pipeline9: counted in sessions, never in bars: a session missing from the answer gives no change, not a longer one.
    const newest: number = last;
    const day = newYorkNow(at).day;
    const own = filled?.get(row.symbol);
    const stored: NonNullable<SectorMove["stored"]> = {};
    const back = (n: number, name: "today" | "five"): number | null => {
      let d = day;
      for (let k = 0; k < n; k++) d = previousSession(d);
      let c = closes.get(d);
      if (c == null && own?.filled?.[d]) {
        c = own.closes[own.days.indexOf(d)];
        stored[name] = `${d} close from ${STORE_WORDS[own.filled[d]]}`;
      }
      return c == null ? null : newest / c - 1;
    };
    const today = back(1, "today");
    const five = back(5, "five");
    out.set(row.symbol, { last, today, five, at, ...(Object.keys(stored).length ? { stored } : {}) });
  }
  return out;
}

// ------------------------------------------------------------------ explosive + Under $10 strip

export type StripSource = { symbol: string; list: "Explosive" | "Under $10"; rvol: number | null; rvolBasis: string | null; listPrice: number | null };
export type StripRow = StripSource & { price: number | null; change: number | null; status: Px["status"]; squeeze: string | null };

/**
 * One row per symbol from both lists (a symbol on both keeps the explosive row's figures and says both), priced live,
 * the biggest live movers first. Rows with no live change go last, in list order.
 */
export function liveStrip(sources: readonly StripSource[], prices: ReadonlyMap<string, Px>, squeeze: ReadonlyMap<string, string> = new Map(), n = 10): Array<StripRow & { lists: string }> {
  const by = new Map<string, StripSource & { lists: Set<string>; order: number }>();
  sources.forEach((s, i) => {
    const k = s.symbol.toUpperCase();
    const cur = by.get(k);
    if (cur) cur.lists.add(s.list);
    else by.set(k, { ...s, symbol: k, lists: new Set([s.list]), order: i });
  });
  return [...by.values()]
    .map((s) => {
      const p = prices.get(s.symbol);
      return { symbol: s.symbol, list: s.list, rvol: s.rvol, rvolBasis: s.rvolBasis, listPrice: s.listPrice, price: p?.price ?? null, change: p && p.status !== "waiting" ? p.change : null, status: p?.status ?? "waiting", squeeze: squeeze.get(s.symbol) ?? null, lists: [...s.lists].join(" + "), order: s.order };
    })
    .sort((a, b) => (a.change == null ? 1 : 0) - (b.change == null ? 1 : 0) || Math.abs(b.change ?? 0) - Math.abs(a.change ?? 0) || a.order - b.order)
    .slice(0, n)
    .map(({ order: _order, ...r }) => r);
}

/**
 * The short-squeeze watch's stage in a few words, from its stored five stage chips: how many are on, the furthest one
 * on (in the watch's own order), and whether the stock is on the watch. Null when no chip was read.
 */
export function squeezeStage(stages: ReadonlyArray<{ id: string; on: boolean | null }> | null | undefined, watch: boolean): string | null {
  if (!stages?.length || stages.every((s) => s.on == null)) return watch ? "On watch" : null;
  const on = STAGE_IDS.filter((id) => stages.some((s) => s.id === id && s.on === true));
  const last = on[on.length - 1];
  return `${watch ? "On watch · " : ""}${on.length}/5${last ? ` · ${STAGE_WORDS[last]}` : ""}`;
}

// ------------------------------------------------------------------ crypto

export type CryptoLine = { coin: "BTC" | "ETH"; funding: Array<{ venue: string; rate8h: number }>; oiUsd: number | null; oiVenue?: "Kraken" | "OKX" | null; oiChangeWeek: number | null; liq: { minutes: number; longUsd: number; shortUsd: number; largestUsd: number | null; largestSide: string | null; newest: string | null } | null; big: boolean };

/** A forced close of at least this many dollars, or this total in the window read, marks a liquidation-sized move. Display only. */
export const LIQ_BIG_SINGLE = 1_000_000;
export const LIQ_BIG_TOTAL = 10_000_000;

type FundingIn = { focus?: Array<{ coin: string; venues: Array<{ venue: string; rate8h: number }> }> } | null | undefined;
type OkxIn = Array<{ coin: string; openInterest: number | null; openInterestWeekAgo: number | null }> | null | undefined;
type KrakenIn = { perps?: Array<{ coin: string; openInterestUsd: number | null; funding8h: number | null }> } | null | undefined;
type LiqIn = Array<{ coin: string; minutes: number; longUsd: number; shortUsd: number; newest: string; largest: { side: string; usd: number } | null }> | null | undefined;

/** BTC and ETH: funding by venue (Hyperliquid's cross-venue read, plus Kraken), open interest and its week change, forced closes. */
export function cryptoLines(funding: FundingIn, okx: OkxIn, kraken: KrakenIn, liq: LiqIn): CryptoLine[] {
  return (["BTC", "ETH"] as const).map((coin) => {
    const f = (funding?.focus ?? []).find((x) => x.coin.toUpperCase() === coin);
    const k = (kraken?.perps ?? []).find((x) => x.coin.toUpperCase() === coin);
    const rates = [...(f?.venues ?? []).filter((v) => Number.isFinite(v.rate8h)).map((v) => ({ venue: v.venue, rate8h: v.rate8h })), ...(k?.funding8h != null ? [{ venue: "Kraken", rate8h: k.funding8h }] : [])];
    const o = (okx ?? []).find((x) => x.coin.toUpperCase() === coin);
    const oiChangeWeek = o?.openInterest != null && o.openInterestWeekAgo != null && o.openInterestWeekAgo > 0 ? o.openInterest / o.openInterestWeekAgo - 1 : null;
    const l = (liq ?? []).find((x) => x.coin.toUpperCase() === coin);
    const big = !!l && ((l.largest?.usd ?? 0) >= LIQ_BIG_SINGLE || l.longUsd + l.shortUsd >= LIQ_BIG_TOTAL);
    return {
      coin,
      funding: rates,
      oiUsd: k?.openInterestUsd ?? o?.openInterest ?? null,
      // Which exchange each figure is from: the dollar figure is Kraken's when it has one, the week's change is OKX's
      // (dataaudit3 B6: the two sat side by side unlabelled).
      oiVenue: k?.openInterestUsd != null ? "Kraken" : o?.openInterest != null ? "OKX" : null,
      oiChangeWeek,
      liq: l ? { minutes: l.minutes, longUsd: l.longUsd, shortUsd: l.shortUsd, largestUsd: l.largest?.usd ?? null, largestSide: l.largest?.side ?? null, newest: l.newest } : null,
      big,
    };
  });
}

/** "$12.3M", "$840k", "$950". */
export function usd(x: number | null | undefined): string {
  if (x == null || !Number.isFinite(x)) return "–";
  const a = Math.abs(x);
  const s = x < 0 ? "−" : "";
  if (a >= 1e9) return `${s}$${(a / 1e9).toFixed(1)}B`;
  if (a >= 1e6) return `${s}$${(a / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `${s}$${Math.round(a / 1e3)}k`;
  return `${s}$${Math.round(a)}`;
}

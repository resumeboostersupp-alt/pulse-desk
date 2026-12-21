// What the S&P 500 options market expects: Cboe's volatility gauges (VIX1D, VIX9D, VIX) turned into the typical
// move the index makes by the question's close, and, where the question's leading outcome is a level or a range
// of the index, a bell-curve chance for it. The level parsing and bell-curve arithmetic here are also used by the
// crypto readers in this folder.

import { closeMinuteOf } from "../nyse-calendar.ts";
import { politeFetch } from "../polite-fetch.ts";
import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";

// ---------------------------------------------------------------------------------------------------------------
// Pure helpers shared by the price-level readers.
// ---------------------------------------------------------------------------------------------------------------

/** A price level an outcome names: at or above one number, below one number, or between two. */
export type Level = { kind: "above"; lo: number } | { kind: "below"; hi: number } | { kind: "between"; lo: number; hi: number };

/** Whether the question is settled by the price at one moment ("close") or by the price ever reaching a level ("touch"). */
export type Mode = "close" | "touch";

const NUM = String.raw`\$?\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?\s*([km]\b)?`;

/** Reads "$6,850.99", "100k", "1.2m" or "60000" as a number; null for anything else. */
export function parseNumber(text: string): number | null {
  const m = new RegExp(`^\\s*${NUM}\\s*$`, "i").exec(text);
  if (!m) return null;
  return numberFrom(m);
}

function numberFrom(m: RegExpExecArray, at = 1): number | null {
  const whole = m[at].replace(/,/g, "");
  const frac = m[at + 1] ?? "";
  const n = Number(frac ? `${whole}.${frac}` : whole);
  if (!Number.isFinite(n)) return null;
  const suffix = (m[at + 2] ?? "").toLowerCase();
  return suffix === "k" ? n * 1e3 : suffix === "m" ? n * 1e6 : n;
}

function normalise(text: string): string {
  return text
    .toLowerCase()
    .replace(/[–—−]/g, "-")
    .replace(/≥/g, ">=")
    .replace(/≤/g, "<=")
    .replace(/\s+/g, " ")
    .trim();
}

/** "above" or "below" when the title names a blank level, e.g. "Bitcoin above ___ on December 5?". */
export function titleDirection(title: string): "above" | "below" | null {
  const t = normalise(title);
  const up = /\b(above|over|at least|greater than|higher than)\b/.test(t);
  const down = /\b(below|under|less than|lower than)\b/.test(t);
  return up === down ? null : up ? "above" : "below";
}

/**
 * The level an outcome label names, e.g. "6,900 or above", "$95,000 to $95,499.99", "Below 6,800", "↑ 120,000",
 * "Will the S&P 500 close above 7,000 on Dec 5?". A bare number ("$100,000") is read with the title's direction.
 * Anything with a percent sign, or that reads two ways, gives null.
 */
export function parseLevel(label: string, title = ""): Level | null {
  const t = normalise(label);
  if (!t || /%|percent|\bbps?\b|basis point/.test(t)) return null;
  const found: Level[] = [];
  const between = new RegExp(`(?:between\\s+)?${NUM}\\s*(?:-|to|and)\\s*${NUM}`, "gi");
  for (const m of t.matchAll(between)) {
    let lo = numberFrom(m as RegExpExecArray, 1);
    const hi = numberFrom(m as RegExpExecArray, 4);
    // "60-62k": a suffix on the high end only applies to both.
    if (lo != null && !m[3] && m[6]) lo *= m[6].toLowerCase() === "k" ? 1e3 : 1e6;
    if (lo != null && hi != null && lo > 0 && hi > lo) found.push({ kind: "between", lo, hi });
  }
  if (found.length === 0) {
    const after = (words: string) => new RegExp(`(?:${words})\\s*${NUM}`, "gi");
    const before = (words: string) => new RegExp(`${NUM}\\s*(?:${words})`, "gi");
    const ups = [
      ...[...t.matchAll(after(String.raw`\babove\b|\bover\b|\bat least\b|\bgreater than\b|\bhigher than\b|>=|>|↑`))],
      ...[...t.matchAll(before(String.raw`or (?:above|higher|more)\b|\+(?!\d)`))],
    ];
    const downs = [
      ...[...t.matchAll(after(String.raw`\bbelow\b|\bunder\b|\bless than\b|\blower than\b|<=|<|↓`))],
      ...[...t.matchAll(before(String.raw`or (?:below|lower|less)\b`))],
    ];
    for (const m of ups) {
      const n = numberFrom(m as RegExpExecArray);
      if (n != null && n > 0) found.push({ kind: "above", lo: n });
    }
    for (const m of downs) {
      const n = numberFrom(m as RegExpExecArray);
      if (n != null && n > 0) found.push({ kind: "below", hi: n });
    }
    if (found.length === 0) {
      const bare = parseNumber(t);
      const dir = titleDirection(title);
      if (bare != null && bare > 0 && dir) found.push(dir === "above" ? { kind: "above", lo: bare } : { kind: "below", hi: bare });
    }
  }
  if (found.length !== 1) {
    // The same level read twice (e.g. "above 7,000 ... over 7,000") is still one reading.
    const keys = new Set(found.map((f) => JSON.stringify(f)));
    if (keys.size !== 1) return null;
  }
  return found[0];
}

/** Whether the question is about the price at its close or about the price ever reaching a level; null when unclear. */
export function questionMode(title: string): Mode | null {
  const t = normalise(title);
  // Words that only ever mean "at any point before the close".
  if (/\b(hit|hits|reach|reaches|touch|touches|at any (?:time|point)|any time|anytime|ever|all[- ]time high|ath|dip to|dips to)\b/.test(t)) return "touch";
  // An explicit closing or settling price.
  if (/\b(close|closes|closing|finish|finishes|settle|settles)\b/.test(t)) return "close";
  // "Fall below", "drop to": a move that counts whenever it happens.
  if (/\b(fall|falls|drop|drops|dip|dips|sink|sinks|crash|crashes)\s+(?:to|below|under)\b/.test(t)) return "touch";
  // "Above $100k by December 31" can mean on that day or at any point before it: unclear.
  if (/\bby\b/.test(t)) return null;
  if (/\b(end|ends|on|at|price range|price on|price today|up or down)\b/.test(t)) return "close";
  return null;
}

/** The numbers a level names. */
export function levelNumbers(level: Level): number[] {
  return level.kind === "above" ? [level.lo] : level.kind === "below" ? [level.hi] : [level.lo, level.hi];
}

/** True when every number the level names sits within [lowShare, highShare] times the current price. */
export function plausibleLevel(level: Level, spot: number, lowShare: number, highShare: number): boolean {
  return spot > 0 && levelNumbers(level).every((n) => n >= spot * lowShare && n <= spot * highShare);
}

/** The standard normal cumulative distribution (Abramowitz and Stegun 7.1.26, error under 1.5e-7). */
export function normCdf(x: number): number {
  if (!Number.isFinite(x)) return x > 0 ? 1 : 0;
  const z = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * z);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-z * z);
  return x >= 0 ? 0.5 * (1 + y) : 0.5 * (1 - y);
}

/**
 * The chance the price ends at or above a level (mode "close"), or ever reaches it (mode "touch", by the
 * reflection rule: twice the chance of ending beyond it), on a plain bell curve of log returns with no drift
 * beyond the volatility term. `sigma` is the yearly swing as a fraction (0.2 = 20%); `years` the time left.
 * Null when it cannot be worked out (e.g. a range in touch mode, or a touch level the price is already past).
 */
export function levelChance(level: Level, spot: number, sigma: number, years: number, mode: Mode): number | null {
  if (!(spot > 0) || !(sigma > 0) || !(years > 0)) return null;
  const sd = sigma * Math.sqrt(years);
  const mu = -0.5 * sigma * sigma * years;
  const pAbove = (k: number) => 1 - normCdf((Math.log(k / spot) - mu) / sd);
  if (mode === "close") {
    if (level.kind === "above") return pAbove(level.lo);
    if (level.kind === "below") return 1 - pAbove(level.hi);
    return Math.max(0, pAbove(level.lo) - pAbove(level.hi));
  }
  if (level.kind === "between") return null;
  const k = level.kind === "above" ? level.lo : level.hi;
  if (level.kind === "above" ? spot >= k : spot <= k) return null;
  return Math.min(1, 2 * (1 - normCdf(Math.abs(Math.log(k / spot)) / sd)));
}

/**
 * How many typical moves (`sd`, one standard deviation of the log price over the time left) the level lies from
 * the price: the nearer number for a range the price sits outside, 0 for a range it sits inside. A bell curve is
 * only trusted near the price; beyond a couple of typical moves real prices have much fatter tails than it says.
 */
export function sdsAway(level: Level, spot: number, sd: number): number {
  if (!(spot > 0) || !(sd > 0)) return Infinity;
  const away = (k: number) => Math.abs(Math.log(k / spot)) / sd;
  if (level.kind === "between") return spot >= level.lo && spot <= level.hi ? 0 : Math.min(away(level.lo), away(level.hi));
  return away(level.kind === "above" ? level.lo : level.hi);
}

/** The typical move (one standard deviation, as a fraction) over `years`, from a yearly swing in percent. */
export function expectedMove(annualPercent: number, years: number): number {
  return (annualPercent / 100) * Math.sqrt(Math.max(0, years));
}

/** The question's leading outcome and the level it names, or null when it names none. A "Yes" outcome is read from the title. */
export function leadingLevel(question: OutsideQuestion): { label: string; level: Level } | null {
  const lead = question.outcomes[0];
  if (!lead || !lead.label) return null;
  const text = /^\s*yes\s*$/i.test(lead.label) ? question.title : lead.label;
  const level = parseLevel(text, question.title);
  return level ? { label: lead.label, level } : null;
}

export function fmtNumber(n: number, digits = 0): string {
  return n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function fmtPercent(fraction: number): string {
  const p = fraction * 100;
  return `${p < 10 ? p.toFixed(1) : p.toFixed(0)}%`;
}

/** "at or above 7,000", "below 6,800", "between 6,850 and 6,899.99", for a method sentence. */
export function describeLevel(level: Level, prefix = ""): string {
  const f = (n: number) => `${prefix}${fmtNumber(n, Number.isInteger(n) ? 0 : 2)}`;
  return level.kind === "above" ? `at or above ${f(level.lo)}` : level.kind === "below" ? `below ${f(level.hi)}` : `between ${f(level.lo)} and ${f(level.hi)}`;
}

// ---------------------------------------------------------------------------------------------------------------
// Pure helpers for the S&P 500 reader.
// ---------------------------------------------------------------------------------------------------------------

export type IndexKind = "spx" | "ndx";

// A bare "S&P" counts only when a price word follows it straight away, so "S&P MidCap 400", "S&P/TSX" and the
// company S&P Global do not match.
const SPX = /\bs\s*&\s*p\s*500\b|\bs&p(?=\s*(?:\?|$|\s(?:close|closes|closing|price|level|above|below|up|down|range|end|ends|finish|today|on|at)\b))|\bspx\b|\bsp500\b/i;
const NDX = /\bnasdaq[- ]?100\b|\bndx\b/i;
const NOT_A_LEVEL =
  /\b(join|joins|joined|added|add|adds|inclusion|included|include|removed|remove|removal|constituent|constituents|member|weighting|weight|eps|earnings|dividend|rebalance|futures volume|etf|spy|qqq|tqqq|voo|ivv|outperform|beat|correlation|vix|volatility|stock|stocks|shares|equal[- ]weight|sector|sectors)\b/i;
const PRICE_WORD = /\b(close|closes|closing|price|level|above|below|between|range|end|ends|finish|settle|hit|reach|up or down|higher|lower|over|under)\b/i;

/** Which index the question is about, by strict word tests on title, category and rules; null when it is not plainly one. */
export function matchIndex(question: OutsideQuestion): IndexKind | null {
  const title = question.title ?? "";
  const text = `${title} ${question.rules ?? ""}`;
  const spx = SPX.test(title);
  const ndx = NDX.test(title);
  if (spx === ndx) return null;
  if (NOT_A_LEVEL.test(title) || !PRICE_WORD.test(title)) return null;
  // The rules must not point at a different index or an ETF as the thing settled on.
  if (spx && NDX.test(text)) return null;
  if (ndx && SPX.test(question.rules ?? "") && !NDX.test(question.rules ?? "")) return null;
  return spx ? "spx" : "ndx";
}

/** The last dated close in a Cboe history CSV ("DATE,OPEN,HIGH,LOW,CLOSE", dates as MM/DD/YYYY). */
export function parseCboeCsv(csv: string): { date: string; close: number } | null {
  const lines = csv.trim().split(/\r?\n/);
  if (lines.length < 2 || !/^date,/i.test(lines[0].trim())) return null;
  const head = lines[0].split(",").map((h) => h.trim().toUpperCase());
  const ci = head.indexOf("CLOSE");
  if (ci < 0) return null;
  for (let i = lines.length - 1; i > 0; i--) {
    const cells = lines[i].split(",");
    const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec((cells[0] ?? "").trim());
    const close = Number(cells[ci]);
    if (m && Number.isFinite(close) && close > 0) return { date: `${m[3]}-${m[1]}-${m[2]}`, close };
  }
  return null;
}

type NyParts = { y: number; m: number; d: number; minutes: number };

/** A moment as a New York calendar date and minutes past midnight there. */
export function nyParts(ms: number): NyParts {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(ms));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? NaN);
  return { y: get("year"), m: get("month"), d: get("day"), minutes: get("hour") * 60 + get("minute") };
}

/** The UTC offset of New York in minutes (e.g. -300) at a moment. */
export function nyOffsetMinutes(ms: number): number {
  const p = nyParts(ms);
  const asUtc = Date.UTC(p.y, p.m - 1, p.d, Math.floor(p.minutes / 60), p.minutes % 60);
  return Math.round((asUtc - Math.floor(ms / 60000) * 60000) / 60000);
}

const OPEN = 9 * 60 + 30;
const CLOSE = 16 * 60;

/**
 * How many US stock trading sessions (9:30 to 16:00 New York) lie between two moments, counting part of a session as
 * a share of one, from the shared NYSE calendar: a market holiday adds nothing and a half day (13:00 close) adds 210
 * of 390 minutes, as pm-edge.ts sessionsBetween (formulas1, 2026-12-21; amendment
 * 2026-12-21-formulas1-cboe-sessions-calendar). Before, every weekday counted as a full session, so a holiday week's
 * expected move read about a fifth too wide.
 */
export function tradingSessionsBetween(fromMs: number, toMs: number): number {
  if (!(toMs > fromMs)) return 0;
  const a = nyParts(fromMs);
  const b = nyParts(toMs);
  let day = Date.UTC(a.y, a.m - 1, a.d);
  const last = Date.UTC(b.y, b.m - 1, b.d);
  let minutes = 0;
  for (let i = 0; day <= last && i < 800; i++, day += 86400000) {
    const close = closeMinuteOf(new Date(day).toISOString().slice(0, 10));
    if (close == null) continue;
    const start = day === Date.UTC(a.y, a.m - 1, a.d) ? Math.max(OPEN, a.minutes) : OPEN;
    const stop = day === last ? Math.min(close, b.minutes) : close;
    if (stop > start) minutes += stop - start;
  }
  return minutes / (CLOSE - OPEN);
}

export type VixSeries = "VIX1D" | "VIX9D" | "VIX";

/**
 * True when the question settles part-way through a trading session that has not opened yet (e.g. "at 10am" on
 * tomorrow's session, asked this evening). The session count above then holds only the minutes after the open and
 * misses the jump the index makes overnight, which is often bigger, so the expected move it gives is far too small.
 */
export function endsInUnopenedSession(fromMs: number, toMs: number): boolean {
  const b = nyParts(toMs);
  // The day's real close (a holiday has none, a half day closes at 13:00), from the NYSE calendar (formulas1).
  const close = closeMinuteOf(new Date(Date.UTC(b.y, b.m - 1, b.d)).toISOString().slice(0, 10));
  if (close == null || b.minutes <= OPEN || b.minutes >= close) return false;
  const a = nyParts(fromMs);
  const sameDay = a.y === b.y && a.m === b.m && a.d === b.d;
  return !sameDay || a.minutes < OPEN;
}

/** The gauge whose horizon best fits the sessions left: VIX1D for a day, VIX9D up to about nine, VIX beyond. */
export function pickVix(sessions: number): VixSeries {
  return sessions <= 1 ? "VIX1D" : sessions <= 9 ? "VIX9D" : "VIX";
}

/** The latest price and its time from Yahoo's chart answer. */
export function parseYahooChart(json: unknown): { price: number; time: number } | null {
  const meta = (json as { chart?: { result?: Array<{ meta?: { regularMarketPrice?: unknown; regularMarketTime?: unknown } }> } })?.chart?.result?.[0]?.meta;
  const price = Number(meta?.regularMarketPrice);
  const time = Number(meta?.regularMarketTime);
  if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(time)) return null;
  return { price, time: time * 1000 };
}

const GAUGE_WORDS: Record<VixSeries, string> = {
  VIX1D: "VIX1D, Cboe's gauge of how big a swing S&P 500 options traders are paying for over the next trading day",
  VIX9D: "VIX9D, Cboe's gauge of how big a swing S&P 500 options traders are paying for over the next nine days",
  VIX: "The VIX, Cboe's gauge of how big a swing S&P 500 options traders are paying for over the next 30 days",
};

/** The ISO time of a Cboe daily close (16:15 New York) for a YYYY-MM-DD date. */
export function cboeCloseIso(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  const guess = Date.UTC(y, m - 1, d, 21, 15);
  return new Date(guess - (nyOffsetMinutes(guess) + 300) * 60000).toISOString();
}

function shortDate(ms: number): string {
  return new Date(ms).toLocaleDateString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric" });
}

/** Builds the read from fetched figures. Pure, so it can be tested without the network. */
export function buildCboeRead(args: {
  question: OutsideQuestion;
  kind: IndexKind;
  series: VixSeries;
  gauge: { date: string; close: number };
  sessions: number;
  closesAt: number;
  spot: { price: number; time: number } | null;
}): OutsideRead | null {
  const { question, kind, series, gauge, sessions, closesAt, spot } = args;
  if (!(sessions > 0) || !(gauge.close > 0)) return null;
  const move = expectedMove(gauge.close, sessions / 252);
  const when = shortDate(closesAt);
  const days = sessions < 1 ? `${fmtNumber(sessions * 6.5, 1)} trading hours` : `${fmtNumber(sessions, 1)} trading days`;
  const url = `https://www.cboe.com/us/indices/dashboard/${series.toLowerCase()}/`;
  const base = {
    id: `cboe-${series.toLowerCase()}`,
    source: "Cboe (S&P 500 options)",
    url,
    asOf: cboeCloseIso(gauge.date),
  };
  if (kind === "ndx") {
    return {
      ...base,
      label: `Options market's expected S&P 500 move by ${when}`,
      value: `about ±${fmtPercent(move)} for the S&P 500`,
      detail: `${GAUGE_WORDS[series]}, closed at ${fmtNumber(gauge.close, 2)} on ${gauge.date}: a typical S&P 500 move of about ±${fmtPercent(move)} over the ${days} left. This question is about the Nasdaq-100, which usually swings more than the S&P 500 (often a quarter to a half more), so read this as a floor, not a forecast for this question.`,
    };
  }
  const points = spot ? ` (±${fmtNumber(spot.price * move)} points from ${fmtNumber(spot.price)})` : "";
  const read: OutsideRead = {
    ...base,
    label: `Options market's expected S&P 500 move by ${when}`,
    value: `about ±${fmtPercent(move)}${points}`,
    detail: `${GAUGE_WORDS[series]}, closed at ${fmtNumber(gauge.close, 2)} on ${gauge.date}. Over the ${days} left that works out to a typical move of about ±${fmtPercent(move)}: roughly two times in three the index ends inside that band. It is a market price for protection from the last close, and it usually runs a little above the swings that follow.`,
  };
  const lead = leadingLevel(question);
  const mode = questionMode(question.title);
  if (spot && lead && mode && sessions <= 63 && plausibleLevel(lead.level, spot.price, 0.5, 2)) {
    // S&P 500 options price falls dearer than rises (a put several percent below the index costs a much higher
    // swing than a call the same distance above), and the VIX blends both and carries a premium for protection. One
    // symmetric bell curve on the VIX therefore overstates rises and understates falls, more the further the level
    // is from the index: on 2026-12-01 it gave 23 in 100 for touching 8,000 by December 31 where the exchange said
    // 9, and under 1 for touching 6,200 where it said 11. So a chance is given only for where the index ENDS, and
    // only for a level within one typical move of it; the expected move above stands either way.
    const p = mode === "close" && sdsAway(lead.level, spot.price, move) <= 1 ? levelChance(lead.level, spot.price, gauge.close / 100, sessions / 252, mode) : null;
    if (p != null) {
      read.chance = Math.round(p * 1000) / 1000;
      read.chanceFor = lead.label;
      read.method = `A bell curve on daily log returns, starting from the S&P 500 at ${fmtNumber(spot.price, 2)} (Yahoo) with a yearly swing of ${fmtNumber(gauge.close, 2)}% (${series}) scaled to the ${days} left, gives the chance it ends ${describeLevel(lead.level)}. It is given only for a level within one typical move of the index: further out, real markets have fatter tails than a bell curve and options price falls dearer than rises.`;
    } else if (mode === "touch") {
      read.detail += " No chance is given for whether the index touches a level on the way: options price falls dearer than rises, so a bell curve on the VIX would overstate rises and understate falls.";
    }
  }
  return read;
}

// ---------------------------------------------------------------------------------------------------------------
// The reader.
// ---------------------------------------------------------------------------------------------------------------

async function getText(url: string, accept: string, ua = "PulseDesk/1.0"): Promise<string | null> {
  try {
    const res = await politeFetch(url, { headers: { "User-Agent": ua, Accept: accept }, signal: AbortSignal.timeout(8000) });
    if (res.status !== 200) return null;
    return await res.text();
  } catch {
    return null;
  }
}

export const readCboe: OutsideReader = async (question, now) => {
  try {
    const kind = matchIndex(question);
    if (!kind || !question.closesAt) return [];
    const closesAt = Date.parse(question.closesAt);
    if (!Number.isFinite(closesAt)) return [];
    const sessions = tradingSessionsBetween(now, closesAt);
    if (sessions < 0.02 || sessions > 252) return [];
    // Settling part-way through a session not yet open: the overnight jump is not in the count, so say nothing.
    if (endsInUnopenedSession(now, closesAt)) return [];
    const series = pickVix(sessions);
    const csv = await getText(`https://cdn.cboe.com/api/global/us_indices/daily_prices/${series}_History.csv`, "text/csv,text/plain");
    const gauge = csv ? parseCboeCsv(csv) : null;
    if (!gauge) return [];
    // A gauge more than six days old (a stalled file) says nothing about now.
    if (now - Date.parse(cboeCloseIso(gauge.date)) > 6 * 86400000) return [];
    let spot: { price: number; time: number } | null = null;
    if (kind === "spx" && leadingLevel(question)) {
      const body = await getText("https://query1.finance.yahoo.com/v8/finance/chart/%5EGSPC?range=5d&interval=1d", "application/json", "Mozilla/5.0 (compatible; PulseDesk/1.0)");
      try {
        spot = body ? parseYahooChart(JSON.parse(body)) : null;
      } catch {
        spot = null;
      }
      if (spot && now - spot.time > 6 * 86400000) spot = null;
    }
    const read = buildCboeRead({ question, kind, series, gauge, sessions, closesAt, spot });
    return read ? [read] : [];
  } catch {
    return [];
  }
};

export default readCboe;

// The test registered as research/register.json entry 2026-12-02-entry-open-or-close:
// has buying at the day's close been a better entry than buying at that day's open?
// Writes src/lib/entry-open-close-results.ts.
//
//   node scripts/backtest-entry-open-close.mjs
//
// Reads daily bars (open, close, adjusted close) from Yahoo's chart feed for the
// board's symbols (src/lib/market.functions.ts: NAMES, MORE, MORE2, FUTURES, FX,
// COINS) and the 200 largest stocks of src/lib/universe-data.ts, at most 2 requests
// in flight with a 300 ms pause between batches. Raw responses are cached under
// data/cache/entry-oc-yahoo-* (gitignored) so nothing is fetched twice. A 403, 401,
// 429 or a web page instead of data stops every read at once: no other client or
// header set is tried, and the result is written as VOID.
//
// CHOICES FIXED BEFORE ANY OPEN PRICE WAS READ (the entry leaves these open):
//  1. History: period1 = 2006-12-02 (20 years before the registration date) to now.
//     Today's bar (by the market's own time zone) and later are left out as unfinished.
//  2. Adjustment: Yahoo's open and close are split-adjusted; each bar's dividend factor
//     adjclose/close is applied to that bar's open and close. The daytime return
//     close/open - 1 does not change; overnight = adjusted open / prior adjusted close - 1.
//  3. A bar with no positive close is skipped entirely (it gives no prior close either).
//     A day with a missing or zero open, or an open more than 50% from the prior close,
//     is dropped and counted. The first bar of each market has no prior close and is
//     not used (not counted as dropped).
//  4. Groups come from the fixed table GROUP_OF below, written before reading prices.
//     Board single stocks plus the 200 largest stocks of the site's list are "single
//     stocks" (US-listed, ADRs included). IBIT, BITO, ETHA (crypto funds) and UUP (a
//     dollar fund) fit none of the entry's seven groups and are left out and listed.
//  5. A group's day is a date (in the market's own time zone) on which at least one of
//     its markets has a valid day; the group's daytime and overnight return that day are
//     plain averages over its markets with a valid day.
//  6. Halves: the group's dates sorted; the later half starts at the date at position
//     floor(n/2). Latest 5 years: dates after the group's last date minus 5 years,
//     reported whole and split into halves the same way (figures only, no verdict).
//  7. Standard error of a mean: Newey-West with 5 lags, Bartlett weights (1 - l/6),
//     autocovariances divided by n. t = mean / se.
//  8. Verdict per group, in this order: "too few to tell" if either half has fewer than
//     1,000 days; "the close is the better entry" if in both halves the daytime mean is
//     below zero with t <= -2 and below the overnight mean; "the open is the better
//     entry" if t >= 2 in both halves; "no difference" if |t| < 2 in either half;
//     otherwise "no clear reading" (both halves 2 standard errors from zero, but the
//     entry's other conditions are not met: the halves point opposite ways, or the day
//     falls but not by less than the night). If exactly one of the seven groups reads
//     close-better or open-better and its smaller |t| of the two halves is below 2.7,
//     it is marked "possibly luck".
//  9. Placebo: each market's open is replaced by the prior day's open (adjusted):
//     placebo daytime = close / prior open - 1, placebo overnight = prior open / prior
//     close - 1, used on days where both that day and the prior day are valid. The
//     group's placebo daily series is rotated circularly by 200 shifts drawn with seed
//     SEED (uniform from 1 to n-1, one stream for all groups in the fixed group order),
//     halves taken by position, and the close-better pass rule applied. If it passes on
//     more than 5% of shifts (more than 10 of 200), that group's verdict is VOID.
// 10. Gap against cost: for the four fund and stock groups, the whole-sample and
//     latest-5-year daytime mean in basis points against a 2 basis point bid-ask cost.
// 11. Share of days the close was below the open: over market-days in the group.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

export const REGISTER_ID = "2026-12-02-entry-open-or-close";
export const SEED = 20261202;
export const LAGS = 5;
export const MIN_HALF_DAYS = 1000;
export const PLACEBO_SHIFTS = 200;
export const PLACEBO_MAX_SHARE = 0.05;
export const MAX_GAP = 0.5;
export const COST_BP = 2;
export const LUCK_T = 2.7;
const PERIOD1 = Date.UTC(2006, 11, 2) / 1000;
const UA = "Mozilla/5.0 (compatible; PulseDesk/1.0)";
const HOST = "query1.finance.yahoo.com";
const CACHE = fileURLToPath(new URL("../data/cache/", import.meta.url));
const PREFIX = "entry-oc-yahoo-";
const AT_ONCE = 2;
const PAUSE_MS = 300;

export const GROUPS = [
  { id: "stocks", label: "Single stocks" },
  { id: "stockFunds", label: "Stock funds" },
  { id: "bondFunds", label: "Bond funds" },
  { id: "commodityFunds", label: "Commodity funds" },
  { id: "futures", label: "Futures" },
  { id: "currencies", label: "Currencies" },
  { id: "coins", label: "Coins" },
];

// The fixed table of board funds. Every other NAMES/MORE/MORE2 symbol is a single stock.
const STOCK_FUNDS = ["SPY", "QQQ", "IWM", "DIA", "XLF", "XLE", "XLK", "XLV", "SMH", "EEM", "FXI", "VTI", "EFA", "EWJ", "EWZ", "VNQ", "XBI", "XOP", "KRE", "GDX", "XLY", "XLP", "XLU", "XLB", "SOXX", "IGV", "XLC", "XLRE", "KWEB", "ARKK", "SCHD", "VEA", "VWO", "TAN", "OIH", "JETS", "XRT", "XHB", "IEMG", "ITB", "XLI", "XME", "VIG"];
const BOND_FUNDS = ["TLT", "HYG", "LQD", "IEF", "SHY", "TIP", "EMB"];
const COMMODITY_FUNDS = ["GLD", "SLV", "USO", "UNG", "DBC", "DBA", "CPER", "WEAT", "CORN", "PPLT"];
export const LEFT_OUT = ["IBIT", "BITO", "ETHA", "UUP"];
export const GROUP_OF = Object.fromEntries([
  ...STOCK_FUNDS.map((s) => [s, "stockFunds"]),
  ...BOND_FUNDS.map((s) => [s, "bondFunds"]),
  ...COMMODITY_FUNDS.map((s) => [s, "commodityFunds"]),
]);

/** Pull the board's arrays out of market.functions.ts source text (it has server imports, so it is read, not imported). */
export function boardLists(src) {
  const pairs = (name) => {
    const m = src.match(new RegExp(`const ${name}[^=]*=\\s*\\[([\\s\\S]*?)\\n\\];`));
    if (!m) throw new Error(`list ${name} not found`);
    return [...m[1].matchAll(/\["([^"]+)",\s*"[^"]*"\]/g)].map((x) => x[1]);
  };
  const field = (name, key) => {
    const m = src.match(new RegExp(`const ${name}[^=]*=\\s*\\[([\\s\\S]*?)\\n\\];`));
    if (!m) throw new Error(`list ${name} not found`);
    return [...m[1].matchAll(new RegExp(`${key}:\\s*"([^"]+)"`, "g"))].map((x) => x[1]);
  };
  return { board: [...pairs("NAMES"), ...pairs("MORE"), ...pairs("MORE2")], futures: pairs("FUTURES"), fx: field("FX", "yahoo"), coins: field("COINS", "symbol") };
}

/** Every symbol with its group, from the fixed table. Single stocks: board non-funds plus the top 200, deduplicated. */
export function assignGroups({ board, futures, fx, coins }, top200) {
  const out = new Map();
  const left = [];
  for (const s of board) {
    if (LEFT_OUT.includes(s)) left.push(s);
    else out.set(s, GROUP_OF[s] ?? "stocks");
  }
  for (const raw of top200) {
    const s = raw.replace(/[/.]/g, "-");
    if (!out.has(s) && !LEFT_OUT.includes(s)) out.set(s, GROUP_OF[s] ?? "stocks");
  }
  for (const s of futures) out.set(s, "futures");
  for (const s of fx) out.set(s, "currencies");
  for (const s of coins) out.set(s, "coins");
  return { groups: out, leftOut: left };
}

const fmtCache = new Map();
function localDate(sec, tz) {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" });
    fmtCache.set(tz, f);
  }
  return f.format(new Date(sec * 1000));
}

/** Yahoo's chart response to bars {date, open, close} with the dividend factor applied; oldest first, unfinished days left out. */
export function parseBars(json, now = new Date()) {
  const r = json?.chart?.result?.[0];
  if (!r) return [];
  const tz = r.meta?.exchangeTimezoneName || "America/New_York";
  const today = localDate(Math.floor(now.getTime() / 1000), tz);
  const q = r.indicators?.quote?.[0] ?? {};
  const adj = r.indicators?.adjclose?.[0]?.adjclose ?? [];
  const bars = [];
  bars.withoutClose = 0;
  (r.timestamp ?? []).forEach((t, k) => {
    const c = q.close?.[k];
    const date = localDate(t, tz);
    if (date >= today) return;
    if (c == null || !Number.isFinite(c) || !(c > 0)) {
      bars.withoutClose += 1; // review: counted for the report; still skipped exactly as before
      return;
    }
    const a = adj[k];
    const f = a != null && Number.isFinite(a) && a > 0 ? a / c : 1;
    const o = q.open?.[k];
    const bar = { date, open: o != null && Number.isFinite(o) && o > 0 ? o * f : null, close: c * f };
    if (bars.length && bars[bars.length - 1].date === date) bars[bars.length - 1] = bar;
    else bars.push(bar);
  });
  return bars;
}

/** Per-market days: daytime and overnight returns, the placebo pair, and dropped days. */
export function marketDays(bars) {
  const days = [];
  let dropped = 0;
  let prevValid = false;
  for (let i = 1; i < bars.length; i++) {
    const b = bars[i];
    const p = bars[i - 1];
    const ok = b.open != null && b.open > 0 && Math.abs(b.open / p.close - 1) <= MAX_GAP;
    if (!ok) {
      dropped += 1;
      days.push({ date: b.date, dropped: true });
      prevValid = false;
      continue;
    }
    const d = { date: b.date, day: b.close / b.open - 1, over: b.open / p.close - 1, below: b.close < b.open };
    if (prevValid) {
      d.pDay = b.close / p.open - 1;
      d.pOver = p.open / p.close - 1;
    }
    days.push(d);
    prevValid = true;
  }
  return { days, dropped };
}

/** One group's daily series: date-sorted averages across its markets with a valid day. */
export function groupSeries(perMarket) {
  const by = new Map();
  const cell = (date) => {
    let c = by.get(date);
    if (!c) by.set(date, (c = { date, n: 0, day: 0, over: 0, below: 0, dropped: 0, pn: 0, pDay: 0, pOver: 0 }));
    return c;
  };
  for (const days of perMarket) {
    for (const d of days) {
      const c = cell(d.date);
      if (d.dropped) {
        c.dropped += 1;
        continue;
      }
      c.n += 1;
      c.day += d.day;
      c.over += d.over;
      if (d.below) c.below += 1;
      if (d.pDay != null) {
        c.pn += 1;
        c.pDay += d.pDay;
        c.pOver += d.pOver;
      }
    }
  }
  const rows = [...by.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
  return {
    real: rows.filter((c) => c.n > 0).map((c) => ({ date: c.date, day: c.day / c.n, over: c.over / c.n, n: c.n, below: c.below, dropped: c.dropped })),
    placebo: rows.filter((c) => c.pn > 0).map((c) => ({ date: c.date, day: c.pDay / c.pn, over: c.pOver / c.pn })),
    droppedOnEmptyDates: rows.filter((c) => c.n === 0).reduce((s, c) => s + c.dropped, 0),
  };
}

/** Split a date-sorted series in two at position floor(n/2). */
export function halves(rows) {
  const k = Math.floor(rows.length / 2);
  return [rows.slice(0, k), rows.slice(k)];
}

/** Newey-West standard error of the mean, Bartlett weights. Null with fewer than 2 values. */
export function neweyWestSe(x, lags = LAGS) {
  const n = x.length;
  if (n < 2) return null;
  const m = x.reduce((s, v) => s + v, 0) / n;
  const g = (l) => {
    let s = 0;
    for (let t = l; t < n; t++) s += (x[t] - m) * (x[t - l] - m);
    return s / n;
  };
  let v = g(0);
  for (let l = 1; l <= Math.min(lags, n - 1); l++) v += 2 * (1 - l / (lags + 1)) * g(l);
  return Math.sqrt(Math.max(v, 0) / n);
}

const mean = (x) => (x.length ? x.reduce((s, v) => s + v, 0) / x.length : null);

/** The figures for one stretch of a group's series. */
export function stretch(rows) {
  const day = rows.map((r) => r.day);
  const over = rows.map((r) => r.over);
  const dm = mean(day);
  const se = neweyWestSe(day);
  const om = mean(over);
  const ose = neweyWestSe(over);
  const md = rows.reduce((s, r) => s + (r.n ?? 0), 0);
  const below = rows.reduce((s, r) => s + (r.below ?? 0), 0);
  return {
    from: rows[0]?.date ?? null,
    to: rows[rows.length - 1]?.date ?? null,
    days: rows.length,
    marketDays: md,
    dropped: rows.reduce((s, r) => s + (r.dropped ?? 0), 0),
    dayBp: dm == null ? null : dm * 1e4,
    daySeBp: se == null ? null : se * 1e4,
    dayT: dm == null || !se ? null : dm / se,
    overBp: om == null ? null : om * 1e4,
    overSeBp: ose == null ? null : ose * 1e4,
    overT: om == null || !ose ? null : om / ose,
    closeBelowOpenShare: md ? below / md : null,
  };
}

/** The close-better pass condition for two halves. */
export function closeBetterPasses(a, b) {
  return [a, b].every((h) => h.dayT != null && h.dayBp < 0 && h.dayT <= -2 && h.dayBp < h.overBp);
}

/** The entry's reading of two halves (before the placebo and the luck note). */
export function verdictFor(a, b) {
  if (a.days < MIN_HALF_DAYS || b.days < MIN_HALF_DAYS) return "too few to tell";
  if (closeBetterPasses(a, b)) return "the close is the better entry";
  if (a.dayT >= 2 && b.dayT >= 2) return "the open is the better entry";
  if (Math.abs(a.dayT) < 2 || Math.abs(b.dayT) < 2) return "no difference";
  return "no clear reading";
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Rotate a series left by k places. */
export const rotate = (rows, k) => rows.slice(k).concat(rows.slice(0, k));

/** Placebo: rotate the placebo series by random shifts and count close-better passes. */
export function runPlacebo(rows, rng, shifts = PLACEBO_SHIFTS) {
  if (rows.length < 4) return { shifts: 0, passes: 0, share: null, void: false };
  let passes = 0;
  let openPasses = 0;
  for (let i = 0; i < shifts; i++) {
    const k = 1 + Math.floor(rng() * (rows.length - 1));
    const [a, b] = halves(rotate(rows, k));
    const sa = stretch(a);
    const sb = stretch(b);
    if (closeBetterPasses(sa, sb)) passes += 1;
    // Review check, added after the run: the same shifts read with the "open is better" rule.
    // It never changes a verdict; it only says whether this placebo can tell that reading from drift.
    if (sa.dayT != null && sb.dayT != null && sa.dayT >= 2 && sb.dayT >= 2) openPasses += 1;
  }
  return { shifts, passes, share: passes / shifts, void: passes / shifts > PLACEBO_MAX_SHARE, openPasses };
}

/** Review check, added after the run: markets whose removal alone changes a directional verdict. */
export function leaveOneOut(perMarket, symbols, verdict) {
  if (verdict !== "the close is the better entry" && verdict !== "the open is the better entry") return [];
  const out = [];
  perMarket.forEach((_, i) => {
    const gs = groupSeries(perMarket.filter((__, j) => j !== i));
    const [a, b] = halves(gs.real);
    const sa = stretch(a);
    const sb = stretch(b);
    const v = verdictFor(sa, sb);
    if (v !== verdict) {
      const own = perMarket[i].filter((d) => !d.dropped);
      out.push({ symbol: symbols[i], verdictWithout: v, firstTWithout: sa.dayT, secondTWithout: sb.dayT, ownDayBp: own.length ? (own.reduce((s, d) => s + d.day, 0) / own.length) * 1e4 : null });
    }
  });
  return out;
}

/** Mark "possibly luck" when exactly one group reads a direction and its weaker half has |t| below 2.7. */
export function luckNotes(groups) {
  const dir = groups.filter((g) => g.verdict === "the close is the better entry" || g.verdict === "the open is the better entry");
  const out = new Map();
  if (dir.length === 1) {
    const g = dir[0];
    const tMin = Math.min(Math.abs(g.first.dayT), Math.abs(g.second.dayT));
    if (tMin < LUCK_T) out.set(g.id, true);
  }
  return out;
}

const bp = (x) => (x == null ? "n/a" : `${x >= 0 ? "+" : ""}${x.toFixed(1)}`);

/** One plain sentence per group. */
export function plainLine(g) {
  if (g.verdict === "VOID") return `${g.label}: no valid result (${g.voidWhy}).`;
  if (g.verdict === "too few to tell") return `${g.label}: too few days to tell.`;
  const w = g.whole;
  const move = `from open to close the price moved ${bp(w.dayBp)} basis points a day on average, and ${bp(w.overBp)} from close to next open`;
  const said = {
    "the close is the better entry": "the close has been the better moment to buy",
    "the open is the better entry": "the open has been the better moment to buy",
    "no difference": "the open or the close made no clear difference",
    "no clear reading": "the two halves of history did not agree, so no clear reading",
  }[g.verdict];
  const rests = (g.dependsOn ?? []).length
    ? ` This reading rests on ${g.dependsOn.map((d) => d.symbol).join(" and ")}: without it the reading is "${g.dependsOn[0].verdictWithout}".`
    : "";
  const placeboNote = g.verdict === "the open is the better entry" && g.placebo && g.placebo.openPasses > PLACEBO_SHIFTS * PLACEBO_MAX_SHARE
    ? ` The check on the method, read the same way, also showed the open as better on ${g.placebo.openPasses} of ${g.placebo.shifts} shifts, so it cannot tell this from prices simply rising.`
    : "";
  return `${g.label}: ${said}${g.possiblyLuck ? " (possibly luck)" : ""}; ${move}.${rests}${placeboNote}`;
}

export function headline(result) {
  if (result.void) return `No result: ${result.void}`;
  const pick = (v) => result.groups.filter((g) => g.verdict === v).map((g) => `${g.label.toLowerCase()}${g.possiblyLuck ? " (possibly luck)" : ""}${(g.dependsOn ?? []).length ? ` (resting on one market's record, ${g.dependsOn.map((d) => d.symbol).join(" and ")})` : ""}`);
  const list = (xs) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
  const close = pick("the close is the better entry");
  const open = pick("the open is the better entry");
  const none = pick("no difference");
  const mixed = pick("no clear reading");
  const few = pick("too few to tell");
  const voided = pick("VOID");
  const parts = [];
  if (close.length) parts.push(`buying at the close beat buying at the open for ${list(close)}`);
  if (open.length) parts.push(`buying at the open beat the close for ${list(open)}`);
  if (none.length) parts.push(`it made no clear difference for ${list(none)}`);
  if (mixed.length) parts.push(`the two halves of history disagreed for ${list(mixed)}`);
  if (few.length) parts.push(`there were too few days to tell for ${list(few)}`);
  if (voided.length) parts.push(`the check on the method failed for ${list(voided)}`);
  return `On history, ${parts.join("; ")}.`;
}

async function fetchChart(symbol, now) {
  const cached = `${CACHE}${PREFIX}${symbol}.json`;
  if (existsSync(cached)) return { json: JSON.parse(readFileSync(cached, "utf8")), cached: true };
  const p2 = Math.floor(now.getTime() / 1000);
  const url = `https://${HOST}/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&period1=${PERIOD1}&period2=${p2}&includeAdjustedClose=true&events=div%2Csplit`;
  const res = await fetch(url, { headers: { Accept: "application/json", "User-Agent": UA }, signal: AbortSignal.timeout(30000) });
  const type = res.headers.get("content-type") ?? "";
  if (res.status === 401 || res.status === 403 || res.status === 429 || /text\/html/i.test(type)) {
    await res.body?.cancel().catch(() => undefined);
    return { refused: `${HOST} answered ${res.status}${/text\/html/i.test(type) ? " with a web page" : ""} for ${symbol}` };
  }
  if (!res.ok) {
    await res.body?.cancel().catch(() => undefined);
    if (res.status === 404) writeFileSync(cached, JSON.stringify({ chart: { result: null, error: { code: "Not Found" } } }));
    return { failed: `status ${res.status}` };
  }
  const json = await res.json();
  writeFileSync(cached, JSON.stringify(json));
  return { json };
}

function writeResults(result) {
  const header = `// Generated by scripts/backtest-entry-open-close.mjs. Do not edit by hand.
// The test registered as research/register.json entry ${REGISTER_ID}.

export type EntryOcVerdict = "the close is the better entry" | "the open is the better entry" | "no difference" | "no clear reading" | "too few to tell" | "VOID";

export type EntryOcStretch = {
  from: string | null;
  to: string | null;
  days: number;
  marketDays: number;
  dropped: number;
  dayBp: number | null;
  daySeBp: number | null;
  dayT: number | null;
  overBp: number | null;
  overSeBp: number | null;
  overT: number | null;
  closeBelowOpenShare: number | null;
};

export type EntryOcGroup = {
  id: string;
  label: string;
  verdict: EntryOcVerdict;
  possiblyLuck: boolean;
  voidWhy: string | null;
  plain: string;
  listed: number;
  markets: number;
  symbols: string[];
  noHistory: string[];
  first: EntryOcStretch;
  second: EntryOcStretch;
  whole: EntryOcStretch;
  latest5: { whole: EntryOcStretch; first: EntryOcStretch; second: EntryOcStretch };
  placebo: { shifts: number; passes: number; share: number | null; void: boolean; openPasses?: number };
  dependsOn: { symbol: string; verdictWithout: string; firstTWithout: number | null; secondTWithout: number | null; ownDayBp: number | null }[];
  barsWithoutClose: number;
  cost: { costBp: number; wholeGapBp: number | null; latest5GapBp: number | null; wholeBeatsCost: boolean | null; latest5BeatsCost: boolean | null } | null;
};

export type EntryOpenCloseResults = {
  registerId: string;
  generatedAt: string;
  void: string | null;
  source: string;
  seed: number;
  choices: string[];
  leftOut: string[];
  listed: number;
  fetched: number;
  groups: EntryOcGroup[];
  caveats: string[];
  reviewNotes: string[];
  headline: string;
};

export const entryOpenCloseResults: EntryOpenCloseResults = `;
  const target = fileURLToPath(new URL("../src/lib/entry-open-close-results.ts", import.meta.url));
  const tmp = `${target}.tmp`;
  writeFileSync(tmp, `${header}${JSON.stringify(result, null, 1)};\n`);
  renameSync(tmp, target);
  return target;
}

export const CHOICES = [
  "History from 2006-12-02 to the run date; unfinished days left out.",
  "Open and close adjusted for splits and dividends (Yahoo's adjusted close over close, applied to both).",
  "Days with a missing or zero open, or an open more than 50% from the prior close, are dropped and counted.",
  "Groups set by a fixed table written before any price was read; IBIT, BITO, ETHA and UUP fit no group and are left out.",
  "Each day, a group's return is the plain average over its markets with a valid day.",
  "Halves split at the middle date of each group's own days; latest 5 years reported the same way, figures only.",
  "Standard errors: Newey-West, 5 lags, Bartlett weights.",
  "The close is better: daytime average below zero by 2 standard errors and below the overnight average, in both halves. The open is better: 2 standard errors above zero in both. No difference: within 2 in either half. Anything else: no clear reading.",
  "One directional group out of seven with |t| under 2.7 in either half is marked possibly luck.",
  "Placebo: the prior day's open in place of today's, 200 circular shifts of each group's daily series, seed 20261202; more than 5% passes makes that group VOID.",
  "Gap against cost: the daytime average in basis points against 2 basis points.",
];

export const CAVEATS = [
  "History only, and the stocks were picked by their size today, so companies that shrank or died are missing.",
  "Yahoo's opening price is its own record of the first trade or auction; a real order at the open or close can fill at a different price.",
  "For stocks, funds, futures and currencies the averages are small, a few basis points a day; most single days go either way.",
  "Yahoo's daily records for some coins have days with moves no real market made; the entry has no rule to drop them, so they stay in.",
  "The check on the method was written for the 'close is better' reading only; it cannot rule out that an 'open is better' reading just reflects prices rising.",
  "Futures, currencies and coins trade around the clock, so their 'open' and 'close' are just the edges of a daily bar; they are reported apart.",
  "Past patterns can fade once they are known.",
  "This says nothing about which asset to own and gives no instruction to buy or sell.",
];

// Added by a second engineer's review after the one run. None of these changes a registered figure or verdict.
export const REVIEW_NOTES = [
  "dependsOn: for a group with a directional reading, each market whose removal alone changes the reading, with the halves' t without it.",
  "placebo.openPasses: the registered placebo shifts, read with the 'open is better' rule instead of the 'close is better' one.",
  "barsWithoutClose: bars with no positive close, skipped as before (choice 3) and now counted.",
];

async function main() {
  const now = new Date();
  const src = readFileSync(fileURLToPath(new URL("../src/lib/market.functions.ts", import.meta.url)), "utf8");
  const { universe } = await import(new URL("../src/lib/universe-data.ts", import.meta.url).href);
  const lists = boardLists(src);
  const top200 = universe.markets.slice(0, 200).map((m) => m.s);
  const { groups: groupOf, leftOut } = assignGroups(lists, top200);
  mkdirSync(CACHE, { recursive: true });

  const symbols = [...groupOf.keys()];
  const series = new Map();
  let refused = null;
  let fetched = 0;
  const failed = [];
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  for (let i = 0; i < symbols.length && !refused; i += AT_ONCE) {
    const batch = symbols.slice(i, i + AT_ONCE);
    const answers = await Promise.all(batch.map(async (s) => {
      try {
        return [s, await fetchChart(s, now)];
      } catch (error) {
        return [s, { failed: String(error?.message ?? error) }];
      }
    }));
    for (const [s, a] of answers) {
      if (a.refused) {
        refused = a.refused;
        break;
      }
      if (!a.json) {
        failed.push(s);
        continue;
      }
      // Count only answers with data, so a cached "not found" (no history) is not counted as read.
      if (a.json?.chart?.result?.[0]) fetched += 1;
      series.set(s, parseBars(a.json, now));
    }
    if ((i / AT_ONCE) % 25 === 0) process.stdout.write(`\r${Math.min(i + AT_ONCE, symbols.length)} of ${symbols.length}`);
    if (answers.some(([, a]) => !a.cached)) await sleep(PAUSE_MS);
  }
  process.stdout.write("\n");

  const shell = {
    registerId: REGISTER_ID,
    generatedAt: now.toISOString(),
    void: null,
    source: `${HOST} v8 chart, daily open, close and adjusted close, from 2006-12-02`,
    seed: SEED,
    choices: CHOICES,
    leftOut,
    listed: symbols.length,
    fetched,
    groups: [],
    caveats: CAVEATS,
    reviewNotes: REVIEW_NOTES,
    headline: "",
  };
  if (refused) {
    const result = { ...shell, void: `the price feed refused a read (${refused}); the run stopped and no other client was tried.` };
    result.headline = headline(result);
    console.log(`VOID: ${refused}`);
    console.log(`Wrote ${writeResults(result)}`);
    return;
  }

  const rng = mulberry32(SEED);
  const out = [];
  for (const g of GROUPS) {
    const members = symbols.filter((s) => groupOf.get(s) === g.id);
    const used = [];
    const none = [];
    const perMarket = [];
    let barsWithoutClose = 0;
    for (const s of members) {
      const bars = series.get(s);
      const md = bars ? marketDays(bars) : null;
      if (!md || !md.days.some((d) => !d.dropped)) {
        none.push(s);
        continue;
      }
      used.push(s);
      perMarket.push(md.days);
      barsWithoutClose += bars.withoutClose ?? 0;
    }
    const gs = groupSeries(perMarket);
    const [h1, h2] = halves(gs.real);
    const first = stretch(h1);
    const second = stretch(h2);
    const whole = stretch(gs.real);
    whole.dropped += gs.droppedOnEmptyDates;
    const last = gs.real.length ? gs.real[gs.real.length - 1].date : null;
    const since = last ? `${Number(last.slice(0, 4)) - 5}${last.slice(4)}` : null;
    const recent = since ? gs.real.filter((r) => r.date > since) : [];
    const [r1, r2] = halves(recent);
    const latest5 = { whole: stretch(recent), first: stretch(r1), second: stretch(r2) };
    const placebo = runPlacebo(gs.placebo, rng);
    let verdict = verdictFor(first, second);
    let voidWhy = null;
    if (placebo.void && verdict !== "too few to tell") {
      verdict = "VOID";
      voidWhy = `the placebo passed on ${placebo.passes} of ${placebo.shifts} shifts, more than 5%`;
    }
    const fundish = ["stocks", "stockFunds", "bondFunds", "commodityFunds"].includes(g.id);
    const gap = (s) => (s.dayBp == null ? null : -s.dayBp);
    const cost = fundish
      ? {
          costBp: COST_BP,
          wholeGapBp: gap(whole),
          latest5GapBp: gap(latest5.whole),
          wholeBeatsCost: gap(whole) == null ? null : Math.abs(gap(whole)) > COST_BP,
          latest5BeatsCost: gap(latest5.whole) == null ? null : Math.abs(gap(latest5.whole)) > COST_BP,
        }
      : null;
    const dependsOn = leaveOneOut(perMarket, used, verdict);
    out.push({ id: g.id, label: g.label, verdict, possiblyLuck: false, voidWhy, plain: "", listed: members.length, markets: used.length, symbols: used, noHistory: none, first, second, whole, latest5, placebo, cost, dependsOn, barsWithoutClose });
  }
  const luck = luckNotes(out);
  for (const g of out) {
    g.possiblyLuck = luck.get(g.id) ?? false;
    g.plain = plainLine(g);
  }
  const result = { ...shell, groups: out };
  result.headline = headline(result);

  for (const g of out) {
    console.log(`\n${g.label}: ${g.markets} of ${g.listed} markets; verdict ${g.verdict}${g.possiblyLuck ? " (possibly luck)" : ""}; placebo ${g.placebo.passes}/${g.placebo.shifts}`);
    for (const [n, s] of [["first", g.first], ["second", g.second], ["whole", g.whole], ["last5", g.latest5.whole]]) {
      console.log(`  ${n.padEnd(6)} ${s.from}..${s.to} days ${s.days} mkt-days ${s.marketDays} dropped ${s.dropped}  day ${bp(s.dayBp)}bp t ${s.dayT?.toFixed(2)}  over ${bp(s.overBp)}bp t ${s.overT?.toFixed(2)}  close<open ${s.closeBelowOpenShare == null ? "n/a" : (100 * s.closeBelowOpenShare).toFixed(1)}%`);
    }
    console.log(`  ${g.plain}`);
  }
  if (failed.length) console.log(`\nNo data: ${failed.join(" ")}`);
  console.log(`\n${result.headline}`);
  console.log(`Wrote ${writeResults(result)}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error?.stack || error);
    process.exit(1);
  });
}

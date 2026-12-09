// Tiingo, research only (tiingo round, 2026-12-09). Pure: the licence reading, the plan limits, the key names, the
// sample frame, the price parsers, the compact pack and the print filter. tiingo-research.server.ts runs them on the
// deployed server; nothing here or there is read by a page.
//
// THE LICENCE (research/tiingo-terms.md, read on Tiingo's own pages 2026-12-09). Every plan a key can be on without a
// signed redistribution licence (Starter $0, Power $30, Commercial $50 a month) is "Internal Use Only": "you may not
// display or share the data with another person or organization", "You may not redistribute the data in any form."
// So: Tiingo prices are stored for the site's own tests and are NEVER served: no page, no API route, no chart, no
// price check a visitor can see. Showing them needs Tiingo's redistribution licence (an owner decision; nothing was
// bought or agreed to). The individual plans are "for internal and personal use only"; a business needs the
// Commercial plan even for internal use, so whether the owner's research counts as personal is also the owner's call:
// the collector ships switched OFF and only runs after /api/jobs?mode=tiingo-on.

/** What may be done with Tiingo's data under every plan read. Asserted by tiingo-research.test.ts. */
export const TIINGO_LICENCE = {
  display: false,
  redistribute: false,
  internalUse: true,
  readOn: "2026-12-09",
  line: "Internal use only: Tiingo's data is kept for the site's own tests and is shown on no page.",
  displayNeeds: "Tiingo's redistribution licence (its product page: $250 a month for start-ups, $500 a month for enterprise)",
} as const;

/** The names the key is looked for under (the host's integration may have saved it under any of them). Case is ignored. */
export const TIINGO_KEY_NAMES: readonly string[] = ["TIINGO_API_TOKEN", "TIINGO_API_KEY", "TIINGO_TOKEN", "TIINGO_KEY", "TIINGO_DATA", "Tiingo_MARKETDATA"];

/**
 * The key from the server's environment, under any of TIINGO_KEY_NAMES (case ignored): trimmed, 8 to 400 characters of
 * letters, digits and - _ . Never logged, never returned by a route: callers pass it only into the Authorization header.
 */
export function findTiingoKey(env: Record<string, string | undefined>): string | null {
  const lower = new Map<string, string>();
  for (const k of Object.keys(env)) if (!lower.has(k.toLowerCase())) lower.set(k.toLowerCase(), k);
  for (const name of TIINGO_KEY_NAMES) {
    const raw = env[name] ?? env[lower.get(name.toLowerCase()) ?? ""];
    if (typeof raw !== "string") continue;
    const v = raw.trim().replace(/^(Token|Bearer)\s+/i, "");
    if (v.length >= 8 && v.length <= 400 && /^[A-Za-z0-9_.-]+$/.test(v)) return v;
  }
  return null;
}

/** The health line: only whether a key was found and the names looked for. Never a value, never which name held it. */
export function keyLine(env: Record<string, string | undefined>): { found: boolean; lookedFor: readonly string[]; text: string } {
  const found = findTiingoKey(env) != null;
  return { found, lookedFor: TIINGO_KEY_NAMES, text: `key found: ${found ? "yes" : "no"}; looked for ${TIINGO_KEY_NAMES.join(", ")}` };
}

// ---------------------------------------------------------------- plans and caps

export type PlanId = "starter" | "power" | "commercial";
export type Plan = { id: PlanId; name: string; price: string; perHour: number; perDay: number; symbolsPerMonth: number; mbPerMonth: number };
/** Tiingo's stated limits (pricing page and end-of-day product page, 2026-12-09). The Commercial plan's symbol count is not stated: Power's is used. */
export const PLANS: Readonly<Record<PlanId, Plan>> = {
  starter: { id: "starter", name: "Starter", price: "$0", perHour: 50, perDay: 1000, symbolsPerMonth: 500, mbPerMonth: 1000 },
  power: { id: "power", name: "Power", price: "$30 a month ($300 a year), individuals", perHour: 10_000, perDay: 100_000, symbolsPerMonth: 110_684, mbPerMonth: 40_000 },
  commercial: { id: "commercial", name: "Commercial", price: "$50 a month ($499 a year), internal commercial use", perHour: 20_000, perDay: 150_000, symbolsPerMonth: 110_684, mbPerMonth: 100_000 },
};
/** The site stops at this share of every stated limit (owner D7: "stop at 80%"). */
export const STOP_SHARE = 0.8;
/** Whatever the plan, the site asks Tiingo at most this often: a research store has no need for more. */
export const OWN_CEILING = { perHour: 240, perDay: 2400 };
export type Caps = { perHour: number; perDay: number; symbolsPerMonth: number; kbPerMonth: number };
/** The site's own caps for a plan: 80% of each stated limit, and never above OWN_CEILING. An unknown plan is Starter. */
export function capsFor(plan: string | null | undefined): Caps {
  const p = PLANS[(plan ?? "starter") as PlanId] ?? PLANS.starter;
  return {
    perHour: Math.min(OWN_CEILING.perHour, Math.floor(p.perHour * STOP_SHARE)),
    perDay: Math.min(OWN_CEILING.perDay, Math.floor(p.perDay * STOP_SHARE)),
    symbolsPerMonth: Math.floor(p.symbolsPerMonth * STOP_SHARE),
    kbPerMonth: Math.floor(p.mbPerMonth * 1000 * STOP_SHARE),
  };
}
export const quotaPeriods = (now: number) => {
  const iso = new Date(now).toISOString();
  return { hour: iso.slice(0, 13), day: iso.slice(0, 10), month: iso.slice(0, 7) };
};

// ---------------------------------------------------------------- the supported-tickers list and the sample frame

export const LIST_URL = "https://apimedia.tiingo.com/docs/tiingo/daily/supported_tickers.zip";
export const LIST_MEMBER = "supported_tickers.csv";
export const API_HOST = "api.tiingo.com";
export const API = `https://${API_HOST}`;
/** History is asked from here: the rule sweep's first decision month is 2004-01 and needs 36 months before it. */
export const HISTORY_START = "2000-01-01";
/** The frame's rule is versioned: a changed rule is a new frame and a new register entry, never an edit. */
export const FRAME_VERSION = 1;
export const FRAME_SEED = "pulse-desk tiingo frame v1 2026-12-09";
/** A ticker whose last price day is more than this many days before the list's own newest day is "no longer trading". */
export const DELISTED_AFTER_DAYS = 10;

export type ListRow = { ticker: string; exchange: string; assetType: string; currency: string; start: string | null; end: string | null };
const day = (v: string | undefined): string | null => (v && /^\d{4}-\d{2}-\d{2}$/.test(v.trim()) ? v.trim() : null);

/** One line of supported_tickers.csv (ticker,exchange,assetType,priceCurrency,startDate,endDate). Null for the header or a broken line. */
export function parseListLine(line: string): ListRow | null {
  const f = line.split(",");
  if (f.length < 6) return null;
  const ticker = f[0].trim().toUpperCase();
  if (!ticker || ticker === "TICKER") return null;
  return { ticker, exchange: f[1].trim().toUpperCase(), assetType: f[2].trim(), currency: f[3].trim().toUpperCase(), start: day(f[4]), end: day(f[5]) };
}

/** "listed": a US stock exchange. "otc": over the counter (where failed companies end up). Null: not a US venue. */
export function venueClass(exchange: string): "listed" | "otc" | null {
  const x = exchange.toUpperCase();
  if (/^(NYSE|NASDAQ|AMEX|BATS|CBOE|IEX|ARCA)\b/.test(x)) return "listed";
  if (/OTC|PINK|GREY|EXPM|NQB/.test(x)) return "otc";
  return null;
}

/** 32-bit FNV-1a with a final mix: the frame's fixed pseudo-random order. Pure and stable across machines. */
export function sampleKey(ticker: string, seed: string = FRAME_SEED): number {
  let h = 0x811c9dc5;
  const s = `${seed}|${ticker}`;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

export type FrameRow = { pos: number; ticker: string; exchange: string; venue: "listed" | "otc"; start: string; end: string; delisted: boolean };
export type FrameCounts = { listRows: number; listDay: string | null; kept: number; delisted: number; live: number; otc: number; leftOut: { notStock: number; notUsd: number; noDates: number; notUsVenue: number; endedBefore2001: number; shortLife: number; recycled: number; oddTicker: number; liveOtc: number } };

/**
 * The sample frame, FRAME_VERSION 1. From the whole list: US common-stock rows priced in dollars with a first and last
 * price day, on a US exchange or over the counter, whose prices reach 2001 or later and span at least 90 days. Left
 * out, each counted: tickers the list holds more than once (a recycled ticker: the API can only return its present
 * holder), tickers ending in a digit (Tiingo's own note: stored without prices), and over-the-counter names that still
 * trade (never on an exchange the tests cover, and most of the list). An over-the-counter name that STOPPED trading
 * stays in: that is where a failed company's ticker ends.
 * The order is a fixed pseudo-random one (sampleKey), so ANY prefix of the frame is a simple random sample of it:
 * survivors and failures in their true proportion, which is what lets a test be scored on a part of it.
 */
export function buildFrame(rows: readonly ListRow[]): { frame: FrameRow[]; counts: FrameCounts } {
  const leftOut = { notStock: 0, notUsd: 0, noDates: 0, notUsVenue: 0, endedBefore2001: 0, shortLife: 0, recycled: 0, oddTicker: 0, liveOtc: 0 };
  let listDay: string | null = null;
  const seen = new Map<string, number>();
  for (const r of rows) {
    seen.set(r.ticker, (seen.get(r.ticker) ?? 0) + 1);
    if (r.end && (!listDay || r.end > listDay)) listDay = r.end;
  }
  const cut = listDay ? new Date(Date.parse(`${listDay}T00:00:00Z`) - DELISTED_AFTER_DAYS * 86_400_000).toISOString().slice(0, 10) : null;
  const kept: Omit<FrameRow, "pos">[] = [];
  for (const r of rows) {
    if (r.assetType !== "Stock") { leftOut.notStock++; continue; }
    if (r.currency !== "USD") { leftOut.notUsd++; continue; }
    if (!r.start || !r.end) { leftOut.noDates++; continue; }
    const venue = venueClass(r.exchange);
    if (!venue) { leftOut.notUsVenue++; continue; }
    if (r.end < "2001-01-01") { leftOut.endedBefore2001++; continue; }
    if (Date.parse(r.end) - Date.parse(r.start) < 90 * 86_400_000) { leftOut.shortLife++; continue; }
    if ((seen.get(r.ticker) ?? 0) > 1) { leftOut.recycled++; continue; }
    if (!/^[A-Z][A-Z0-9-]{0,11}$/.test(r.ticker) || /\d$/.test(r.ticker)) { leftOut.oddTicker++; continue; }
    const delisted = cut != null && r.end < cut;
    if (venue === "otc" && !delisted) { leftOut.liveOtc++; continue; }
    kept.push({ ticker: r.ticker, exchange: r.exchange, venue, start: r.start, end: r.end, delisted });
  }
  kept.sort((a, b) => sampleKey(a.ticker) - sampleKey(b.ticker) || (a.ticker < b.ticker ? -1 : 1));
  const frame = kept.map((r, pos) => ({ pos, ...r }));
  return { frame, counts: { listRows: rows.length, listDay, kept: frame.length, delisted: frame.filter((r) => r.delisted).length, live: frame.filter((r) => !r.delisted).length, otc: frame.filter((r) => r.venue === "otc").length, leftOut } };
}

// ---------------------------------------------------------------- prices: parse and pack

export type Bar = { date: string; open: number; high: number; low: number; close: number; volume: number; adjClose: number; divCash: number; splitFactor: number };
const num = (v: unknown): number | null => {
  const x = typeof v === "string" ? (v.trim() === "" ? NaN : Number(v)) : v;
  return typeof x === "number" && Number.isFinite(x) ? x : null;
};

function barOf(r: Record<string, unknown>): Bar | null {
  const date = typeof r.date === "string" && /^\d{4}-\d{2}-\d{2}/.test(r.date) ? r.date.slice(0, 10) : null;
  const close = num(r.close);
  if (!date || close == null || close <= 0) return null;
  return { date, open: num(r.open) ?? close, high: num(r.high) ?? close, low: num(r.low) ?? close, close, volume: num(r.volume) ?? 0, adjClose: num(r.adjClose) ?? close, divCash: num(r.divCash) ?? 0, splitFactor: num(r.splitFactor) ?? 1 };
}

/**
 * The prices answer, JSON (an array of objects) or CSV (a header line naming the columns), oldest first, one bar a
 * day. Rows with no date or no positive close are dropped. Null when the text is neither shape (an error page).
 */
export function parsePrices(text: string): Bar[] | null {
  const t = text.trim();
  let rows: Array<Record<string, unknown>>;
  if (t.startsWith("[")) {
    try {
      const j = JSON.parse(t) as unknown;
      if (!Array.isArray(j)) return null;
      rows = j.filter((r): r is Record<string, unknown> => !!r && typeof r === "object");
    } catch {
      return null;
    }
  } else {
    const lines = t.split(/\r?\n/);
    const head = (lines[0] ?? "").split(",").map((h) => h.trim());
    if (!head.includes("date") || !head.includes("close")) return null;
    rows = lines.slice(1).filter((l) => l.trim()).map((l) => {
      const f = l.split(",");
      return Object.fromEntries(head.map((h, i) => [h, f[i]]));
    });
  }
  const byDay = new Map<string, Bar>();
  for (const r of rows) {
    const b = barOf(r);
    if (b) byDay.set(b.date, b);
  }
  return [...byDay.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
}

/** The kept shape: columns, days as a count from 1970-01-01, dividends and splits only where there was one. */
export type Pack = { v: 1; t: string; d: number[]; o: number[]; h: number[]; l: number[]; c: number[]; vol: number[]; ac: number[]; div: Array<[number, number]>; split: Array<[number, number]> };
const dayNo = (d: string) => Math.round(Date.parse(`${d}T00:00:00Z`) / 86_400_000);
const dayOf = (n: number) => new Date(n * 86_400_000).toISOString().slice(0, 10);

export function packBars(ticker: string, bars: readonly Bar[]): Pack {
  const p: Pack = { v: 1, t: ticker, d: [], o: [], h: [], l: [], c: [], vol: [], ac: [], div: [], split: [] };
  bars.forEach((b, i) => {
    p.d.push(dayNo(b.date));
    p.o.push(b.open);
    p.h.push(b.high);
    p.l.push(b.low);
    p.c.push(b.close);
    p.vol.push(b.volume);
    p.ac.push(b.adjClose);
    if (b.divCash) p.div.push([i, b.divCash]);
    if (b.splitFactor !== 1) p.split.push([i, b.splitFactor]);
  });
  return p;
}
export function unpackBars(p: Pack): Bar[] {
  const div = new Map(p.div);
  const split = new Map(p.split);
  return p.d.map((d, i) => ({ date: dayOf(d), open: p.o[i], high: p.h[i], low: p.l[i], close: p.c[i], volume: p.vol[i], adjClose: p.ac[i], divCash: div.get(i) ?? 0, splitFactor: split.get(i) ?? 1 }));
}

// ---------------------------------------------------------------- the print filter (register: tiingo-2026-12-09)

/**
 * PRINT_FILTER_VERSION 1, written down before any Tiingo row was read. On a series of adjusted closes in time order
 * (daily or month-end), a close is a BAD PRINT, and treated as missing, when either:
 *   (a) it stands alone: it is more than 3 times, or less than a third of, BOTH the close before it and the close
 *       after it, while those two neighbours are within a factor of 2 of each other (a spike that came straight back);
 *   (b) it begins a different series: it is more than 10 times the close before it (a tenfold rise between two closes
 *       is a new company on an old ticker, or an unrecorded reverse split, far more often than a real move). The break
 *       is one-sided on purpose: a fall of nine tenths is what a failure looks like and is KEPT.
 * Returns the indexes of bad prints (a) and of breaks (b). A reading may not use a window that contains a bad print
 * or spans a break; the callers apply that. Pure.
 */
export const PRINT_FILTER_VERSION = 1;
export function printFilter(closes: ReadonlyArray<number | null>): { bad: number[]; breaks: number[] } {
  const bad: number[] = [];
  const breaks: number[] = [];
  const ok = (x: number | null | undefined): x is number => typeof x === "number" && Number.isFinite(x) && x > 0;
  for (let i = 1; i < closes.length; i++) {
    const a = closes[i - 1];
    const b = closes[i];
    const c = closes[i + 1];
    if (!ok(a) || !ok(b)) continue;
    if (ok(c) && ((b > 3 * a && b > 3 * c) || (b < a / 3 && b < c / 3)) && a / c < 2 && c / a < 2) {
      bad.push(i);
      continue;
    }
    if (b > 10 * a && !bad.includes(i - 1)) breaks.push(i);
  }
  return { bad, breaks };
}

// ---------------------------------------------------------------- the collector's state and its words

export type HistoryState = {
  on: boolean;
  plan: PlanId;
  stage: "list" | "fill" | "done";
  frameVersion: number;
  listDay: string | null;
  listReadAt: string | null;
  counts: FrameCounts | null;
  stored: number;
  empty: number;
  failed: number;
  kb: number;
  pausedUntil: string | null;
  pauseWhy: string | null;
  /** A 401: the key was not accepted. Nothing is asked again until the step is switched on afresh. */
  keyRefused: boolean;
  /** Tickers in a row that came back with no prices. EMPTY_RUN_STOP of them switches the step off to be looked at. */
  emptyRun: number;
  note: string | null;
  updatedAt: string | null;
};
export const newState = (): HistoryState => ({ on: false, plan: "starter", stage: "list", frameVersion: FRAME_VERSION, listDay: null, listReadAt: null, counts: null, stored: 0, empty: 0, failed: 0, kb: 0, pausedUntil: null, pauseWhy: null, keyRefused: false, emptyRun: 0, note: null, updatedAt: null });

/** A refusal (403, 429, a challenge) pauses every Tiingo request for a day; a second look is never taken by another route. */
export const REFUSAL_PAUSE_MS = 24 * 3600_000;
/** A ticker is tried at most this many times before it is written down as failed. */
export const TICKER_TRIES = 3;
/** The tests are run once the first this-many frame tickers have been asked for (stored or found empty). */
export const SAMPLE_TARGET = 2400;
/** This many tickers in a row with no prices is not chance (a plan that does not serve them, a changed address): the step switches itself off. */
export const EMPTY_RUN_STOP = 8;

export function progressText(s: HistoryState | null, now: number = Date.now()): string {
  if (!s) return "Tiingo research history: not started (switch on with /api/jobs?mode=tiingo-on).";
  const done = s.stored + s.empty;
  const frame = s.counts?.kept ?? 0;
  const where = s.stage === "list" ? "the ticker list is not read yet" : `${s.stored} tickers stored, ${s.empty} with no prices, ${s.failed} failed, of ${frame} in the frame (${s.counts?.delisted ?? 0} no longer trading); the tests wait for ${SAMPLE_TARGET} (${Math.min(100, Math.round((100 * done) / SAMPLE_TARGET))}%)`;
  const pause = s.keyRefused ? " Stopped: Tiingo did not accept the key." : s.pausedUntil && Date.parse(s.pausedUntil) > now ? ` Paused until ${s.pausedUntil.slice(0, 16)}Z: ${s.pauseWhy ?? "refused"}.` : "";
  return `Tiingo research history (${s.on ? "on" : "off"}, ${PLANS[s.plan]?.name ?? "Starter"} limits): ${where}.${pause} ${TIINGO_LICENCE.line}`;
}

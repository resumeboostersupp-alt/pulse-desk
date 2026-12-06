// The forward records of the owner's "Explosive Moves" program (register entries 2026-12-06-explosive-h2-...-forward,
// -h3-otm-calls-forward, -h4-dealer-delta-forward, -h5-gap-rvol-5min-forward, -h8-crypto-flush-forward). Pure: the
// parsers, the per-stock and per-coin readings, the watch list and the tallies. The collector and loader are in
// explosive-forward.server.ts. Nothing here is a forecast or advice; nothing is used by any score.
import { CRYPTO_ROUND_TRIP, callDelta, cryptoFlushStarts, explode1d, fisherGreater, mean, median, roundTrip, tierOf, type Tier } from "./explosive-rules.ts";
import { parseYahooBars } from "./breakout-rules.ts";
import { newYorkNow } from "./nyse-calendar.ts";

export const FORWARD_IDS = {
  h2: "2026-12-06-explosive-h2-dtc-catalyst-rvol-forward",
  h3: "2026-12-06-explosive-h3-otm-calls-forward",
  h4: "2026-12-06-explosive-h4-dealer-delta-forward",
  h5: "2026-12-06-explosive-h5-gap-rvol-5min-forward",
  h8: "2026-12-06-explosive-h8-crypto-flush-forward",
} as const;

/** The first session (stocks) and UTC day (coins) a forward row may be written for. */
export const FIRST_SESSION = "2026-12-07";
export const FIRST_CRYPTO_DAY = "2026-12-07";

export const WATCH = { minDtc: 5, minAdv: 100_000, size: 100, chainSize: 40 } as const;
export const H2_RVOL = 2;
export const H5 = { gap: 0.04, high: 3, low: 1.5 } as const;
export const H3 = { days: 30, otm: 1.1, minContracts: 500, z: 2, minHistory: 10, history: 20, horizon: 21 } as const;
export const H4 = { entry: 0.075, unwind: 0.025, avg: 22, horizon: 22 } as const;
export const CROWDED_FUNDING = 0.0001;

// ------------------------------------------------------------------ watch list

export type ShortRow = { symbol: string; daysToCover: number | null; adv: number | null };

/** The 100 highest days to cover among the site's stocks with DTC >= 5 and FINRA average volume >= 100,000 shares. */
export function watchList(rows: readonly ShortRow[], keep: ReadonlySet<string>): Array<{ symbol: string; dtc: number }> {
  return rows
    .filter((r) => keep.has(r.symbol) && r.daysToCover != null && r.daysToCover >= WATCH.minDtc && (r.adv ?? 0) >= WATCH.minAdv)
    .map((r) => ({ symbol: r.symbol, dtc: r.daysToCover as number }))
    .sort((a, b) => b.dtc - a.dtc || (a.symbol < b.symbol ? -1 : 1))
    .slice(0, WATCH.size);
}

/** Symbols on a Nasdaq earnings-calendar answer (data.rows[].symbol), spelled the site's way (dash for a class). */
export function calendarSymbols(json: unknown): string[] | null {
  const rows = (json as { data?: { rows?: Array<{ symbol?: unknown }> | null } } | null)?.data?.rows;
  if (rows === null) return [];
  if (!Array.isArray(rows)) return null;
  return rows.map((r) => String(r?.symbol ?? "").trim().toUpperCase().replace(/[./ ]/g, "-")).filter(Boolean);
}

// ------------------------------------------------------------------ five-minute bars

export type FirstBars = Map<string, { firstVolume: number; firstOpen: number; firstClose: number; lastClose: number }>;

/** Per New York session: the 09:30 five-minute bar (volume, open, close) and the session's last close. */
export function firstBars(json: unknown): FirstBars {
  const r = (json as { chart?: { result?: Array<{ timestamp?: number[]; indicators?: { quote?: Array<Record<string, Array<number | null> | undefined>> } }> } })?.chart?.result?.[0];
  const ts = r?.timestamp ?? [];
  const q = r?.indicators?.quote?.[0] ?? {};
  const out: FirstBars = new Map();
  ts.forEach((sec, k) => {
    const { day, minute } = newYorkNow(sec * 1000);
    if (minute < 570 || minute >= 960) return;
    const c = q.close?.[k];
    const o = q.open?.[k];
    const v = q.volume?.[k];
    if (typeof c !== "number" || !(c > 0)) return;
    const cur = out.get(day);
    if (minute === 570 && typeof v === "number" && v >= 0 && typeof o === "number" && o > 0) out.set(day, { firstVolume: v, firstOpen: o, firstClose: c, lastClose: c });
    else if (cur) cur.lastClose = c;
  });
  return out;
}

/** First-five-minute volume on `day` over the mean of up to 20 earlier sessions' (at least 10); null when unknown. */
export function rvol5(bars: FirstBars, day: string): number | null {
  const today = bars.get(day);
  if (!today) return null;
  const earlier = [...bars.keys()].filter((d) => d < day).sort().slice(-20);
  if (earlier.length < 10) return null;
  const m = mean(earlier.map((d) => (bars.get(d) as { firstVolume: number }).firstVolume));
  return m != null && m > 0 ? today.firstVolume / m : null;
}

// ------------------------------------------------------------------ one stock-session

export type StockSession = {
  s: string;
  dtc: number;
  catalyst: boolean | null;
  rvol5: number | null;
  /** The 09:30 bar's open over the prior session's close, minus 1. */
  gap: number | null;
  /** EXPLODE_1D on the session (null: fewer than 60 earlier returns or no bar). */
  ex: boolean | null;
  /** Close of the 09:30 bar to the session's close, minus 1. */
  ret935: number | null;
  tier: Tier | null;
  cost: number | null;
};

export function stockSession(symbol: string, dtc: number, catalyst: boolean | null, fiveJson: unknown, dailyJson: unknown, day: string): StockSession {
  const fb = firstBars(fiveJson);
  const bars = parseYahooBars(dailyJson, "equity", day);
  const out: StockSession = { s: symbol, dtc, catalyst, rvol5: rvol5(fb, day), gap: null, ex: null, ret935: null, tier: null, cost: null };
  if (!bars) return out;
  const i = bars.days.indexOf(day);
  if (i < 1) return out;
  out.ex = explode1d(bars.close)[i] ?? null;
  const first = fb.get(day);
  if (first) {
    out.gap = first.firstOpen / bars.close[i - 1] - 1;
    out.ret935 = bars.close[i] / first.firstClose - 1;
  }
  if (i >= 20 && bars.volume) {
    let dv = 0;
    const r: number[] = [];
    for (let k = i - 19; k <= i; k++) {
      dv += bars.close[k] * bars.volume[k];
      r.push(bars.close[k] / bars.close[k - 1] - 1);
    }
    dv /= 20;
    const m = mean(r) as number;
    const sd = Math.sqrt(r.reduce((a, x) => a + (x - m) ** 2, 0) / (r.length - 1));
    out.tier = tierOf(dv);
    out.cost = out.tier ? roundTrip(out.tier, sd, dv) : null;
  }
  return out;
}

/** Grades an earlier session's H3 firing from today's daily bars: any EXPLODE_1D on the 21 sessions after it. */
export function explodeAfter(dailyJson: unknown, day: string, horizon: number, through: string): boolean | null {
  const bars = parseYahooBars(dailyJson, "equity", through);
  if (!bars) return null;
  const i = bars.days.indexOf(day);
  if (i < 0 || i + horizon >= bars.days.length) return null;
  const ex = explode1d(bars.close);
  for (let k = i + 1; k <= i + horizon; k++) if (ex[k] === true) return true;
  return false;
}

// ------------------------------------------------------------------ chains (H3, H4)

export type ChainLike = { spot: number; contracts: Array<{ expiry: string; type: "C" | "P"; strike: number; volume: number; openInterest: number | null; iv: number | null }> };

export function otmCallVolume(chain: ChainLike, day: string): number {
  const last = Date.parse(`${day}T00:00:00Z`) + H3.days * 86400_000;
  let v = 0;
  for (const c of chain.contracts) if (c.type === "C" && Date.parse(`${c.expiry}T00:00:00Z`) <= last && c.strike >= H3.otm * chain.spot) v += c.volume;
  return v;
}

/** Abnormal: at least 500 contracts and at least mean + 2 SD of the up to 20 earlier stored values (10 needed). */
export function abnormal(today: number, earlier: readonly number[]): boolean | null {
  const xs = earlier.slice(-H3.history);
  if (xs.length < H3.minHistory) return null;
  const m = mean(xs) as number;
  const sd = Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1));
  return today >= H3.minContracts && today >= m + 2 * sd;
}

/** Dealer call delta share: OI x 100 x delta over shares outstanding; null without open interest or shares. */
export function dealerCallShare(chain: ChainLike, shares: number | null, day: string): number | null {
  if (!(shares && shares > 0)) return null;
  let any = false;
  let delta = 0;
  for (const c of chain.contracts) {
    if (c.type !== "C" || c.openInterest == null || c.iv == null) continue;
    const years = (Date.parse(`${c.expiry}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`)) / (365 * 86400_000);
    const d = callDelta(chain.spot, c.strike, Math.max(years, 1 / 365), c.iv);
    if (d == null) continue;
    any = true;
    delta += c.openInterest * 100 * d;
  }
  return any ? delta / shares : null;
}

// ------------------------------------------------------------------ crypto (H8)

export type CoinDay = { crowded: boolean | null; onset: boolean | null; flush: boolean | null; price: number | null };

/** Daily open interest (Kraken candle close) by UTC day. */
export function krakenOi(json: unknown): Map<string, number> {
  const r = (json as { result?: { timestamp?: number[]; data?: unknown[][] } })?.result;
  const out = new Map<string, number>();
  (r?.timestamp ?? []).forEach((ts, k) => {
    const c = Number(r?.data?.[k]?.[3]);
    if (Number.isFinite(c) && c > 0) out.set(new Date(ts * 1000).toISOString().slice(0, 10), c);
  });
  return out;
}

/** Deribit funding rows: [timestamp ms, interest_8h, index_price]. */
export function deribitRows(json: unknown): Array<[number, number, number]> {
  const rows = (json as { result?: Array<{ timestamp?: number; interest_8h?: number; index_price?: number }> })?.result;
  return Array.isArray(rows) ? rows.filter((r) => Number.isFinite(r?.timestamp) && Number.isFinite(r?.interest_8h)).map((r) => [r.timestamp as number, r.interest_8h as number, Number(r.index_price)]) : [];
}

/** Crowded on day d: mean interest_8h over the 168 hours ending at the end of d above 0.0001 (150 values needed). */
export function crowdedOn(hours: ReadonlyArray<[number, number, number]>, day: string): boolean | null {
  const end = Date.parse(`${day}T00:00:00Z`) + 86400_000;
  const xs = hours.filter(([t]) => t > end - 168 * 3600_000 && t <= end).map(([, f]) => f);
  if (xs.length < 150) return null;
  return (mean(xs) as number) > CROWDED_FUNDING;
}

/** The flush label on `day` from the open-interest series (null without a year before it). */
export function flushOn(oi: ReadonlyMap<string, number>, day: string): boolean | null {
  const days = [...oi.keys()].sort();
  const all: string[] = [];
  if (!days.length) return null;
  for (let t = Date.parse(`${days[0]}T00:00:00Z`); t <= Date.parse(`${day}T00:00:00Z`); t += 86400_000) all.push(new Date(t).toISOString().slice(0, 10));
  const f = cryptoFlushStarts(all.map((d) => oi.get(d) ?? null));
  return f[all.length - 1] ?? null;
}

// ------------------------------------------------------------------ tallies

export type Tally = {
  id: string;
  label: string;
  state: "filling in" | "decided" | "not collecting";
  note: string;
  firings: number;
  hits: number;
  base: number;
  baseHits: number;
  precision: number | null;
  baseRate: number | null;
  p: number | null;
  meanAfterCost: number | null;
  medianAfterCost: number | null;
};

export function tallyOf(id: string, label: string, firings: Array<{ hit: boolean; net: number | null }>, rest: Array<{ hit: boolean }>, decideAt: number, note: string, collecting = true): Tally {
  const hits = firings.filter((f) => f.hit).length;
  const baseHits = rest.filter((f) => f.hit).length + hits;
  const base = rest.length + firings.length;
  const nets = firings.map((f) => f.net).filter((x): x is number => x != null);
  return {
    id,
    label,
    state: !collecting ? "not collecting" : firings.length >= decideAt ? "decided" : "filling in",
    note,
    firings: firings.length,
    hits,
    base,
    baseHits,
    precision: firings.length ? hits / firings.length : null,
    baseRate: base ? baseHits / base : null,
    p: fisherGreater(hits, firings.length, rest.filter((f) => f.hit).length, rest.length),
    meanAfterCost: mean(nets),
    medianAfterCost: median(nets),
  };
}

export const H8_NET = (ret: number | null) => (ret == null ? null : -ret - CRYPTO_ROUND_TRIP);

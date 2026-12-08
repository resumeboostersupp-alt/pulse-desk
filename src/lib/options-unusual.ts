// Unusual option trades (owner 2026-12-07: "upgrade our options feed to better single out really unusual trades").
// Pure: no network, no database. The server side (snapshots, storage, the forward record) is options-unusual.server.ts.
//
// WHAT IS FREE AND WHAT IS NOT. A trade-by-trade options tape (each print with its size, price, exchange and time) is
// paid data: Unusual Whales, Polygon/Massive options trades, Cboe LiveVol. Those are owner decisions; none is used.
// What the site reads is Nasdaq's option chain (options-flow.ts): each contract's volume SO FAR TODAY, open interest
// as of the previous close, bid, ask and last price. So:
//   - a "print" here is the volume a contract ADDED between two snapshots of its chain (the first snapshot of the day
//     counts the volume since the open). Several trades between two snapshots are one print to us.
//   - the time of a print is the window between the snapshots, not the trade's own time; Nasdaq's figures are
//     delayed, so a window is "late day" when it ends at or after 15:00 New York time.
//   - the SIDE is a hint from the LAST trade only: last at or above the ask = "bought (hint)", at or below the bid =
//     "sold (hint)", between them = unknown. It says nothing certain about the other trades of the window.
//
// THE SCORE IS A RANKING, NOT A PROBABILITY. Seven parts, each 0..1 and shown on screen, weighted by UNUSUAL_RULE and
// scaled to 0..100. The weights are a starting guess written down before any outcome; whether high-ranked trades say
// anything about the stock afterwards is the forward test 2026-12-07-unusual-clusters-forward. Untested until judged.
//
// EXCLUSIONS ARE SHOWN, NOT HIDDEN: likely spread legs (two contracts of the same expiry printing the same size in the
// same window), likely closing or rolling (the contract's open interest fell at the last overnight update while it
// traded, or a same-size print in a later expiry of the same side), dividend plays (in-the-money calls just before
// an ex-dividend date that falls before expiry).
import { daysBetween, midOf, type FlowContract } from "./options-flow.ts";

export const UNUSUAL_VERSION = "unusual-v1";
export const UNUSUAL_REGISTER_ID = "2026-12-07-unusual-clusters-forward";
export const RANKING_NOTE = "A ranking, not a probability: higher means more unusual by the seven parts shown, not more likely to pay.";
export const SIDE_NOTE = "Side is a hint from the last trade only (at or above the ask: bought; at or below the bid: sold; between: unknown). There is no trade tape.";
export const PAID_TAPES = "A trade-by-trade options tape is paid data (Unusual Whales, Polygon/Massive options trades, Cboe LiveVol); the site reads none. Owner decision.";

/** Every threshold in one place (the register entry quotes them). */
export const UNUSUAL_RULE = {
  /** A print is a candidate with at least this many contracts... */
  minPrint: 100,
  /** ...and at least this estimated premium ($, print x mid x 100). */
  minPremium: 25_000,
  /** Weights of the seven parts (sum 1). */
  weights: { volOi: 0.2, ownAvg: 0.15, premium: 0.2, shortDated: 0.1, otm: 0.1, share: 0.1, side: 0.15 },
  /** volume / OI scaled to 1 at this multiple (log2). */
  volOiFull: 10,
  /** day volume / own trailing mean scaled to 1 at this multiple (log2). */
  ownAvgFull: 10,
  /** Own trailing mean needs at least this many prior days with the contract read. */
  ownAvgMinDays: 3,
  /** Premium scaled 0 at minPremium, 1 at this. */
  premiumFull: 10_000_000,
  /** Days to expiry: at most 7 counts 1, at most 30 counts 0.5. */
  shortDays: 7,
  monthDays: 30,
  /** OTM fraction scaled to 1 at 20%. */
  otmFull: 0.2,
  /** Share of the stock's whole option volume scaled to 1 at 25%. */
  shareFull: 0.25,
  /** Side part: bought 1, unknown 0.4, sold 0. */
  sideUnknown: 0.4,
  /**
   * Spread legs: two prints of one expiry within 2% of each other's size in a snapshot window, both at least minPrint;
   * in a window from the open (the whole day so far, where sizes match by chance far more often) only exactly equal
   * sizes pair. The same tolerance decides a roll.
   */
  spreadTolerance: 0.02,
  /** Dividend play: ITM call (at least 2% in the money) with the ex-dividend date within this many days and before expiry. */
  dividendDays: 5,
  dividendItm: 0.02,
  /** Late day: a print window ending at or after 15:00 New York time that began at or after 14:00 (a window from the open is not late day). */
  lateMinute: 15 * 60,
  lateStartMinute: 14 * 60,
  /** Repeated buying: at least this many bought-side prints the same day, same direction. */
  repeated: 2,
} as const;

export type SideHint = "bought" | "sold" | "unknown";

/** The side hint from the last trade against the quote. */
export function sideHint(c: { last: number | null; bid: number | null; ask: number | null }): SideHint {
  if (c.last == null || !(c.last > 0)) return "unknown";
  if (c.ask != null && c.ask > 0 && c.last >= c.ask) return "bought";
  if (c.bid != null && c.bid > 0 && c.last <= c.bid) return "sold";
  return "unknown";
}

export type Snap = { at: string; vol: Record<string, number> };

/**
 * Contracts with at least `minVol` volume, compactly, for the next snapshot to compare against. A contract left out
 * counts as 0 next time, so its next print is overstated by less than `minVol` (under the 100-contract print floor).
 */
export function snapOf(contracts: readonly FlowContract[], at: string, minVol = 20): Snap {
  const vol: Record<string, number> = {};
  for (const c of contracts) if (c.volume >= minVol && c.volume > 0) vol[c.id] = c.volume;
  return { at, vol };
}

/** Volume added since the previous snapshot of the same day (all of today's volume when there is none). Never negative. */
export function printsSince(contracts: readonly FlowContract[], prev: Snap | null): Map<string, number> {
  const out = new Map<string, number>();
  for (const c of contracts) {
    const before = prev?.vol[c.id] ?? 0;
    const added = c.volume - before;
    if (added > 0) out.set(c.id, added);
  }
  return out;
}

export type HistDay = { day: string; vol: Record<string, number>; oi: Record<string, number> };

/** A contract's own mean daily volume over the stored prior days (days it was not listed with volume count 0). */
export function ownAverage(id: string, hist: readonly HistDay[]): { mean: number | null; days: number } {
  if (hist.length < UNUSUAL_RULE.ownAvgMinDays) return { mean: null, days: hist.length };
  const xs = hist.map((h) => h.vol[id] ?? 0);
  return { mean: xs.reduce((a, b) => a + b, 0) / xs.length, days: xs.length };
}

/** The same strike and side across every expiry: mean daily volume over the stored prior days. */
export function strikeAverage(type: "C" | "P", strike: number, hist: readonly HistDay[]): number | null {
  if (hist.length < UNUSUAL_RULE.ownAvgMinDays) return null;
  const tag = `${type}${String(Math.round(strike * 1000)).padStart(8, "0")}`;
  const xs = hist.map((h) => Object.entries(h.vol).reduce((a, [id, v]) => (id.endsWith(tag) ? a + v : a), 0));
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}

export type Parts = { volOi: number; ownAvg: number; premium: number; shortDated: number; otm: number; share: number; side: number };

const clamp01 = (x: number) => (Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0);

/** The seven parts, each 0..1. Missing figures score 0 (no credit without evidence), except side unknown (see the rule). */
export function partsOf(p: { volume: number; openInterest: number | null; ownMean: number | null; premium: number; dte: number; otm: number | null; share: number | null; side: SideHint }): Parts {
  const R = UNUSUAL_RULE;
  const volOi = p.openInterest == null ? 0 : p.openInterest === 0 ? (p.volume >= 500 ? 1 : 0.5) : clamp01(Math.log2(p.volume / p.openInterest) / Math.log2(R.volOiFull));
  const ownAvg = p.ownMean == null ? 0 : p.ownMean <= 0 ? 1 : clamp01(Math.log2(p.volume / p.ownMean) / Math.log2(R.ownAvgFull));
  const premium = clamp01(Math.log10(Math.max(p.premium, 1) / R.minPremium) / Math.log10(R.premiumFull / R.minPremium));
  const shortDated = p.dte <= R.shortDays ? 1 : p.dte <= R.monthDays ? 0.5 : 0;
  const otm = p.otm == null || p.otm <= 0 ? 0 : clamp01(p.otm / R.otmFull);
  const share = p.share == null ? 0 : clamp01(p.share / R.shareFull);
  const side = p.side === "bought" ? 1 : p.side === "sold" ? 0 : R.sideUnknown;
  return { volOi, ownAvg, premium, shortDated, otm, share, side };
}

/** 0..100, rounded to one decimal. A ranking (see RANKING_NOTE). */
export function scoreOf(parts: Parts): number {
  const w = UNUSUAL_RULE.weights;
  const s = parts.volOi * w.volOi + parts.ownAvg * w.ownAvg + parts.premium * w.premium + parts.shortDated * w.shortDated + parts.otm * w.otm + parts.share * w.share + parts.side * w.side;
  return Math.round(s * 1000) / 10;
}

export type Exclusion = "spread" | "closing" | "dividend";
export const EXCLUSION_WORDS: Record<Exclusion, string> = {
  spread: "Likely spread leg",
  closing: "Likely closing or roll",
  dividend: "Likely dividend play",
};

export type UnusualRow = {
  symbol: string;
  id: string;
  type: "C" | "P";
  expiry: string;
  strike: number;
  dte: number;
  spot: number;
  /** Call: strike / spot - 1; put: 1 - strike / spot. Negative = in the money. */
  otm: number | null;
  /** Contracts added in the window. */
  print: number;
  /** The window: previous snapshot (null = the open) to this read. */
  from: string | null;
  to: string;
  lateDay: boolean;
  dayVolume: number;
  openInterest: number | null;
  /** Today's volume / open interest. */
  volOi: number | null;
  ownMean: number | null;
  strikeMean: number | null;
  /** print x mid (or last) x 100, ESTIMATED. */
  premium: number;
  /** Today's contract volume / the stock's whole option volume today. */
  share: number | null;
  side: SideHint;
  last: number | null;
  bid: number | null;
  ask: number | null;
  parts: Parts;
  score: number;
  excluded: Exclusion | null;
  why: string | null;
  /** The next earnings report falls before this expiry (null: no date stored). */
  earningsBefore: boolean | null;
  earningsDate: string | null;
};

export type ReadContext = {
  symbol: string;
  spot: number;
  today: string;
  /** Snapshot time (ISO) and its New York minute of the day. */
  at: string;
  nyMinute: number;
  prev: Snap | null;
  /** The previous snapshot's New York minute of the day (same day), null when none. */
  prevMinute: number | null;
  hist: readonly HistDay[];
  earnings: { date: string; timing: string | null } | null;
  exDividend: string | null;
};

/** The candidate prints of one chain read: at least minPrint contracts and minPremium dollars, scored, with exclusions. */
export function unusualRows(contracts: readonly FlowContract[], ctx: ReadContext): UnusualRow[] {
  const R = UNUSUAL_RULE;
  const prints = printsSince(contracts, ctx.prev);
  const stockVolume = contracts.reduce((a, c) => a + c.volume, 0);
  // The newest stored day: its volume, and the open interest its read showed (as of the close before it). Today's
  // chain shows open interest as of the newest close, so the difference is what that day's trading did to it.
  const lastDay = ctx.hist.length ? ctx.hist[ctx.hist.length - 1] : null;
  const lastVol = lastDay?.vol ?? null;
  const prevOi = lastDay?.oi ?? null;
  const rows: UnusualRow[] = [];
  for (const c of contracts) {
    const print = prints.get(c.id) ?? 0;
    if (print < R.minPrint) continue;
    const dte = daysBetween(ctx.today, c.expiry);
    if (dte < 0) continue;
    const mid = midOf(c);
    const price = mid ?? (c.last != null && c.last > 0 ? c.last : null);
    if (price == null) continue;
    const premium = print * price * 100;
    if (premium < R.minPremium) continue;
    const otm = ctx.spot > 0 ? (c.type === "C" ? c.strike / ctx.spot - 1 : 1 - c.strike / ctx.spot) : null;
    const own = ownAverage(c.id, ctx.hist);
    const side = sideHint(c);
    const share = stockVolume > 0 ? c.volume / stockVolume : null;
    const parts = partsOf({ volume: c.volume, openInterest: c.openInterest, ownMean: own.mean, premium, dte, otm, share, side });
    let excluded: Exclusion | null = null;
    let why: string | null = null;
    // Closing: the contract's open interest fell at the last overnight update while it traded the day before.
    const oiNow = c.openInterest;
    const oiBefore = prevOi?.[c.id] ?? null;
    if (oiNow != null && oiBefore != null && oiNow < oiBefore && (lastVol?.[c.id] ?? 0) >= R.minPrint) {
      excluded = "closing";
      why = `Open interest fell from ${oiBefore.toLocaleString("en-US")} to ${oiNow.toLocaleString("en-US")} after the session of ${lastDay?.day} in which it traded ${(lastVol?.[c.id] ?? 0).toLocaleString("en-US")}: positions are being closed or rolled.`;
    }
    // Dividend play: an in-the-money call just before an ex-dividend date that falls before expiry.
    if (!excluded && c.type === "C" && ctx.exDividend && otm != null && otm <= -R.dividendItm) {
      const d = daysBetween(ctx.today, ctx.exDividend);
      if (d >= 0 && d <= R.dividendDays && ctx.exDividend <= c.expiry) {
        excluded = "dividend";
        why = `In-the-money call ${d} day${d === 1 ? "" : "s"} before the ex-dividend date ${ctx.exDividend}: often a dividend capture trade, not a view on the stock.`;
      }
    }
    rows.push({
      symbol: ctx.symbol,
      id: c.id,
      type: c.type,
      expiry: c.expiry,
      strike: c.strike,
      dte,
      spot: ctx.spot,
      otm: otm != null && Number.isFinite(otm) ? Math.round(otm * 10_000) / 10_000 : null,
      print,
      from: ctx.prev?.at ?? null,
      to: ctx.at,
      lateDay: ctx.nyMinute >= R.lateMinute && ctx.prevMinute != null && ctx.prevMinute >= R.lateStartMinute,
      dayVolume: c.volume,
      openInterest: c.openInterest,
      volOi: c.openInterest != null && c.openInterest > 0 ? Math.round((c.volume / c.openInterest) * 100) / 100 : null,
      ownMean: own.mean == null ? null : Math.round(own.mean),
      strikeMean: (() => {
        const m = strikeAverage(c.type, c.strike, ctx.hist);
        return m == null ? null : Math.round(m);
      })(),
      premium: Math.round(premium),
      share: share == null ? null : Math.round(share * 1000) / 1000,
      side,
      last: c.last,
      bid: c.bid,
      ask: c.ask,
      parts,
      score: scoreOf(parts),
      excluded,
      why,
      earningsBefore: ctx.earnings ? ctx.earnings.date < c.expiry || (ctx.earnings.date === c.expiry && !/after/i.test(ctx.earnings.timing ?? "")) : null,
      earningsDate: ctx.earnings?.date ?? null,
    });
  }
  markSpreads(rows);
  markRolls(rows);
  return rows.sort((a, b) => b.score - a.score || b.premium - a.premium || (a.id < b.id ? -1 : 1));
}

/** Two prints of one expiry within spreadTolerance of each other's size (equal sizes in a window from the open): both marked as likely spread legs. Greedy, closest sizes first. */
export function markSpreads(rows: UnusualRow[]): void {
  const tol = UNUSUAL_RULE.spreadTolerance;
  const pairs: Array<{ a: UnusualRow; b: UnusualRow; gap: number }> = [];
  for (let i = 0; i < rows.length; i++)
    for (let j = i + 1; j < rows.length; j++) {
      const a = rows[i];
      const b = rows[j];
      if (a.symbol !== b.symbol || a.expiry !== b.expiry || a.id === b.id) continue;
      const gap = Math.abs(a.print - b.print) / Math.max(a.print, b.print);
      if (a.from == null || b.from == null ? gap === 0 : gap <= tol) pairs.push({ a, b, gap });
    }
  pairs.sort((x, y) => x.gap - y.gap);
  const used = new Set<string>();
  for (const { a, b } of pairs) {
    if (used.has(a.id) || used.has(b.id)) continue;
    used.add(a.id);
    used.add(b.id);
    for (const [r, o] of [[a, b], [b, a]] as const) {
      if (r.excluded) continue;
      r.excluded = "spread";
      r.why = `Printed ${r.print.toLocaleString("en-US")} in the same window as the ${o.type === "C" ? "call" : "put"} at $${o.strike} of the same expiry (${o.print.toLocaleString("en-US")}): likely two legs of one spread.`;
    }
  }
}

/** A roll: a print that could close (print at most open interest) and a same-side print of a later expiry within tolerance. */
export function markRolls(rows: UnusualRow[]): void {
  const tol = UNUSUAL_RULE.spreadTolerance;
  for (const a of rows) {
    if (a.excluded || a.openInterest == null || a.print > a.openInterest) continue;
    const b = rows.find((o) => o !== a && !o.excluded && o.symbol === a.symbol && o.type === a.type && o.expiry > a.expiry && (a.from == null || o.from == null ? o.print === a.print : Math.abs(o.print - a.print) / Math.max(o.print, a.print) <= tol));
    if (!b) continue;
    for (const [r, o] of [[a, b], [b, a]] as const) {
      r.excluded = "closing";
      r.why = `The same size (${r.print.toLocaleString("en-US")}) printed in the ${o.expiry} expiry of the same side in the same window: likely a roll from one expiry to another.`;
    }
  }
}

// ------------------------------------------------------------------ filters

export type Filters = {
  type?: "C" | "P" | "both";
  minPremium?: number;
  maxDte?: number | null;
  otmOnly?: boolean;
  opening?: boolean;
  boughtOnly?: boolean;
  sector?: string | null;
  under10?: boolean;
  beforeEarnings?: boolean;
  showExcluded?: boolean;
};

/** The table's filters. `sectors` maps symbol to sector name. Excluded rows are kept out unless asked for. */
export function applyFilters<T extends UnusualRow>(rows: readonly T[], f: Filters, sectors: Readonly<Record<string, string>> = {}): T[] {
  return rows.filter((r) => {
    if (!f.showExcluded && r.excluded) return false;
    if (f.type && f.type !== "both" && r.type !== f.type) return false;
    if (f.minPremium && r.premium < f.minPremium) return false;
    if (f.maxDte != null && r.dte > f.maxDte) return false;
    if (f.otmOnly && !(r.otm != null && r.otm > 0)) return false;
    if (f.opening && !(r.openInterest != null && r.dayVolume > r.openInterest)) return false;
    if (f.boughtOnly && r.side !== "bought") return false;
    if (f.sector && sectors[r.symbol] !== f.sector) return false;
    if (f.under10 && !(r.spot < 10)) return false;
    if (f.beforeEarnings && r.earningsBefore !== true) return false;
    return true;
  });
}

// ------------------------------------------------------------------ clusters

export type Cluster = {
  symbol: string;
  direction: "calls" | "puts";
  /** Non-excluded unusual rows of that side today, and how many were bought-side hints. */
  rows: number;
  bought: number;
  contracts: number;
  premium: number;
  /** Sum of the top three scores: the cluster's ranking. */
  score: number;
  repeated: boolean;
  lateDay: boolean;
};

/** One stock's rows of a day, grouped by side. Excluded rows are left out. */
export function clustersOf(rows: readonly UnusualRow[]): Cluster[] {
  const by = new Map<string, UnusualRow[]>();
  for (const r of rows) {
    if (r.excluded) continue;
    const k = `${r.symbol}|${r.type}`;
    by.set(k, [...(by.get(k) ?? []), r]);
  }
  const out: Cluster[] = [];
  for (const [k, list] of by) {
    const [symbol, type] = k.split("|");
    const bought = list.filter((r) => r.side === "bought");
    const top = [...list].sort((a, b) => b.score - a.score).slice(0, 3);
    out.push({
      symbol,
      direction: type === "C" ? "calls" : "puts",
      rows: list.length,
      bought: bought.length,
      contracts: list.reduce((a, r) => a + r.print, 0),
      premium: list.reduce((a, r) => a + r.premium, 0),
      score: Math.round(top.reduce((a, r) => a + r.score, 0) * 10) / 10,
      repeated: bought.length >= UNUSUAL_RULE.repeated,
      lateDay: list.some((r) => r.lateDay),
    });
  }
  return out.sort((a, b) => b.score - a.score || (a.symbol < b.symbol ? -1 : 1));
}

/** The forward test's daily list: the top `n` call clusters with at least one bought-side print, by cluster score. */
export function topBoughtCallClusters(clusters: readonly Cluster[], n = 20): Cluster[] {
  return clusters.filter((c) => c.direction === "calls" && c.bought >= 1).sort((a, b) => b.score - a.score || (a.symbol < b.symbol ? -1 : 1)).slice(0, n);
}

// ------------------------------------------------------------------ the forward test's pure parts

export const CLUSTER_TEST = {
  topN: 20,
  /** Written once per session, from the first collector pass at or after this UTC time on the session's day... */
  writeAfterUtc: "22:30",
  horizons: [1, 5, 20] as const,
  primary: 5,
  /** Jump thresholds both ways, by horizon. */
  jump: { 1: 0.05, 5: 0.1, 20: 0.2 } as Record<number, number>,
  nwLags: 5,
  bar: 2,
  minEvents: 300,
  decideAt: 600,
  endDate: "2027-09-30",
  cost: 0.005,
} as const;

export type ClusterOutcome = { symbol: string; r: Record<number, number | null>; spy: Record<number, number | null>; own: Record<number, number | null>; /** The stock's own jump shares over its prior windows (the base rate both ways). */ ownJump?: Record<number, { up: number | null; down: number | null }> };

/** Per-session spreads (event return minus SPY over the same dates) at one horizon. */
export function sessionSpreads(days: ReadonlyArray<{ day: string; events: ClusterOutcome[] }>, h: number, vs: "spy" | "own"): number[] {
  const out: number[] = [];
  for (const d of [...days].sort((a, b) => (a.day < b.day ? -1 : 1))) {
    const xs = d.events.map((e) => (e.r[h] != null && e[vs][h] != null ? (e.r[h] as number) - (e[vs][h] as number) : null)).filter((x): x is number => x != null);
    if (xs.length) out.push(xs.reduce((a, b) => a + b, 0) / xs.length);
  }
  return out;
}

/** Share of events whose return at horizon h is at least the jump size up (or at most minus it down). */
export function jumpShare(events: readonly ClusterOutcome[], h: number, way: "up" | "down", key: "r" | "base" = "r"): { share: number | null; n: number } {
  const t = CLUSTER_TEST.jump[h];
  const xs = events.map((e) => (key === "r" ? e.r[h] : null)).filter((x): x is number => x != null);
  if (!xs.length) return { share: null, n: 0 };
  return { share: xs.filter((x) => (way === "up" ? x >= t : x <= -t)).length / xs.length, n: xs.length };
}

/** Share of the stock's own prior h-session windows (ending on or before `before`) that jumped up / down by the test's size. */
export function ownJumpRate(days: readonly string[], closes: readonly number[], before: string, h: number): { up: number | null; down: number | null } {
  const t = CLUSTER_TEST.jump[h];
  const xs: number[] = [];
  for (let i = 0; i + h < days.length; i++) {
    if (days[i + h] > before) break;
    if (closes[i] > 0 && closes[i + h] > 0) xs.push(closes[i + h] / closes[i] - 1);
  }
  if (xs.length < 10) return { up: null, down: null };
  return { up: xs.filter((x) => x >= t).length / xs.length, down: xs.filter((x) => x <= -t).length / xs.length };
}

/** The mean h-session return of a close series over every window that ENDS on or before `before` (the stock's base rate). */
export function ownBaseRate(days: readonly string[], closes: readonly number[], before: string, h: number): number | null {
  const xs: number[] = [];
  for (let i = 0; i + h < days.length; i++) {
    if (days[i + h] > before) break;
    const a = closes[i];
    const b = closes[i + h];
    if (a > 0 && b > 0) xs.push(b / a - 1);
  }
  return xs.length >= 10 ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
}

// ------------------------------------------------------------------ crypto options, market-wide (Deribit book summary)

export type CryptoOptionsSummary = {
  coin: "BTC" | "ETH";
  /** Put open interest / call open interest, and the same for the last 24 hours' volume (both in coin units). */
  pcOi: number | null;
  pcVolume: number | null;
  /** 25-delta skew (put IV minus call IV, decimals) and ATM IV of the expiry nearest 30 days. */
  skew25: number | null;
  atmIv: number | null;
  expiry: string | null;
  instruments: number;
};

const DMONTHS: Record<string, number> = { JAN: 0, FEB: 1, MAR: 2, APR: 3, MAY: 4, JUN: 5, JUL: 6, AUG: 7, SEP: 8, OCT: 9, NOV: 10, DEC: 11 };
function cdfN(x: number): number {
  const s = x < 0 ? -1 : 1;
  const z = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * z);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-z * z);
  return 0.5 * (1 + s * y);
}

/** One coin's put/call and skew from Deribit's get_book_summary_by_currency?kind=option reply. Null when the shape is wrong. */
export function cryptoOptionsSummary(json: unknown, coin: "BTC" | "ETH", nowMs: number): CryptoOptionsSummary | null {
  const rows = (json as { result?: unknown } | null)?.result;
  if (!Array.isArray(rows) || !rows.length) return null;
  let callOi = 0;
  let putOi = 0;
  let callVol = 0;
  let putVol = 0;
  type P = { expiry: number; strike: number; type: "C" | "P"; iv: number; F: number };
  const pts: P[] = [];
  for (const r of rows as Array<Record<string, unknown>>) {
    const m = /^([A-Z]+)-(\d{1,2})([A-Z]{3})(\d{2})-(\d+(?:d\d+)?)-([CP])$/.exec(String(r?.instrument_name ?? ""));
    if (!m || m[1] !== coin || !(m[3] in DMONTHS)) continue;
    const type = m[6] as "C" | "P";
    const oi = Number(r.open_interest);
    const vol = Number(r.volume);
    if (Number.isFinite(oi) && oi > 0) {
      if (type === "C") callOi += oi;
      else putOi += oi;
    }
    if (Number.isFinite(vol) && vol > 0) {
      if (type === "C") callVol += vol;
      else putVol += vol;
    }
    const iv = Number(r.mark_iv) / 100;
    const F = Number(r.underlying_price);
    if (iv > 0 && iv < 5 && F > 0) pts.push({ expiry: Date.UTC(2000 + Number(m[4]), DMONTHS[m[3]], Number(m[2]), 8), strike: Number(m[5].replace("d", ".")), type, iv, F });
  }
  const expiries = [...new Set(pts.map((p) => p.expiry))].filter((e) => e - nowMs >= 7 * 86400_000).sort((a, b) => Math.abs(a - nowMs - 30 * 86400_000) - Math.abs(b - nowMs - 30 * 86400_000));
  let skew: number | null = null;
  let atm: number | null = null;
  let expiry: string | null = null;
  for (const e of expiries.slice(0, 3)) {
    const list = pts.filter((p) => p.expiry === e);
    const T = (e - nowMs) / (365 * 86400_000);
    const F = list.map((p) => p.F).sort((a, b) => a - b)[Math.floor(list.length / 2)];
    const at = (type: "C" | "P", target: number) => {
      const xs = list
        .filter((p) => p.type === type && (type === "C" ? p.strike >= F : p.strike <= F))
        .map((p) => {
          const d1 = (Math.log(F / p.strike) + 0.5 * p.iv * p.iv * T) / (p.iv * Math.sqrt(T));
          return { d: Math.abs(type === "C" ? cdfN(d1) : cdfN(d1) - 1), iv: p.iv };
        })
        .sort((a, b) => a.d - b.d);
      for (let i = 1; i < xs.length; i++) if (xs[i - 1].d <= target && xs[i].d >= target) return xs[i].d === xs[i - 1].d ? xs[i].iv : xs[i - 1].iv + ((xs[i].iv - xs[i - 1].iv) * (target - xs[i - 1].d)) / (xs[i].d - xs[i - 1].d);
      return null;
    };
    const p25 = at("P", 0.25);
    const c25 = at("C", 0.25);
    const nearest = [...list].sort((a, b) => Math.abs(a.strike - F) - Math.abs(b.strike - F))[0];
    if (p25 != null && c25 != null) {
      skew = Math.round((p25 - c25) * 10_000) / 10_000;
      atm = nearest ? Math.round(nearest.iv * 10_000) / 10_000 : null;
      expiry = new Date(e).toISOString().slice(0, 10);
      break;
    }
  }
  return { coin, pcOi: callOi > 0 ? Math.round((putOi / callOi) * 1000) / 1000 : null, pcVolume: callVol > 0 ? Math.round((putVol / callVol) * 1000) / 1000 : null, skew25: skew, atmIv: atm, expiry, instruments: rows.length };
}

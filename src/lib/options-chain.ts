// Option chain arithmetic for the chain view (display only — no figure here feeds a pick, a score or a registered
// test): the strike ladder for one expiry, the at-the-money strike and its implied volatility, the expected move priced
// by the at-the-money straddle, put/call volume and open-interest ratios, the IV term structure across expiries, and
// unusual activity (today's volume above yesterday's open interest). Tested in options-chain.test.ts.

import type { LiveContract } from "./outside/alpaca-options.ts";
import { allBlank } from "./table-columns.ts";

/** Calendar days from `today` (YYYY-MM-DD) to an expiry. */
export function daysTo(expiry: string, today: string): number {
  return Math.round((Date.parse(`${expiry}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400_000);
}

/** The middle of the quote; null without a two-sided quote (bid may be 0, ask must be above 0 and not below the bid). */
export function mid(c: Pick<LiveContract, "bid" | "ask"> | null | undefined): number | null {
  if (!c || c.bid == null || c.ask == null || !(c.ask > 0) || c.ask < c.bid) return null;
  return (c.bid + c.ask) / 2;
}

export function expiriesOf(contracts: readonly LiveContract[], today: string): Array<{ expiry: string; dte: number; contracts: number }> {
  const by = new Map<string, number>();
  for (const c of contracts) if (daysTo(c.expiry, today) >= 0) by.set(c.expiry, (by.get(c.expiry) ?? 0) + 1);
  return [...by].sort((a, b) => a[0].localeCompare(b[0])).map(([expiry, n]) => ({ expiry, dte: daysTo(expiry, today), contracts: n }));
}

export type LadderRow = { strike: number; call: LiveContract | null; put: LiveContract | null };

/** Calls and puts side by side by strike, lowest strike first. */
export function ladder(contracts: readonly LiveContract[], expiry: string): LadderRow[] {
  const by = new Map<number, LadderRow>();
  for (const c of contracts) {
    if (c.expiry !== expiry) continue;
    const row = by.get(c.strike) ?? { strike: c.strike, call: null, put: null };
    if (c.type === "C") row.call = c;
    else row.put = c;
    by.set(c.strike, row);
  }
  return [...by.values()].sort((a, b) => a.strike - b.strike);
}

/** The strike nearest the spot price that has both a call and a put; ties go to the lower strike. */
export function atmRow(rows: readonly LadderRow[], spot: number): LadderRow | null {
  let best: LadderRow | null = null;
  for (const r of rows) {
    if (!r.call || !r.put) continue;
    if (!best || Math.abs(r.strike - spot) < Math.abs(best.strike - spot)) best = r;
  }
  return best;
}

/** The mean of the at-the-money call's and put's implied volatility (either alone when the other is missing). */
export function atmIv(row: LadderRow | null): number | null {
  if (!row) return null;
  const ivs = [row.call?.iv, row.put?.iv].filter((x): x is number => x != null && x > 0);
  return ivs.length ? ivs.reduce((a, b) => a + b, 0) / ivs.length : null;
}

/**
 * The move the market prices to expiry: the at-the-money straddle's mid (call mid + put mid), in dollars and as a
 * fraction of the spot. Null without two-sided quotes on both legs. Why a straddle: at the money it pays the size of
 * the move either way, so its price estimates the expected ABSOLUTE move, about sqrt(2/pi) = 0.8 of one standard
 * deviation (ivMove) for a normal move; it is not a one-standard-deviation band. When the strike is off the spot the
 * in-the-money leg adds about |spot - strike|, so it reads slightly high.
 */
/** The expected move from the whole ladder: the straddle priced at the spot (spotStraddle), not at the nearest strike. */
export function expectedMoveAtSpot(rows: readonly LadderRow[], spot: number): { dollars: number; fraction: number; strike: number; method: "at the strike" | "interpolated" | "less exercise value" } | null {
  const at = spotStraddle(rows.map((r) => { const c = mid(r.call); const p = mid(r.put); return { strike: r.strike, straddle: c != null && p != null ? c + p : null }; }), spot);
  return at ? { dollars: at.dollars, fraction: at.dollars / spot, strike: at.strike, method: at.method } : null;
}

export function expectedMove(row: LadderRow | null, spot: number): { dollars: number; fraction: number; strike: number } | null {
  if (!row || !(spot > 0)) return null;
  const c = mid(row.call);
  const p = mid(row.put);
  if (c == null || p == null) return null;
  const dollars = c + p;
  return { dollars, fraction: dollars / spot, strike: row.strike };
}

/**
 * The straddle priced AT the spot from per-strike straddles (call mid + put mid; null when either leg lacks a two-sided
 * quote). Off the strike, the in-the-money leg carries |spot - strike| of exercise value that is not an expected move,
 * so the nearest strike's straddle reads high by about that much far from the strike. Near the money the straddle is
 * close to its minimum (its slope in strike, e^(-rT)(1 - 2N(d2)), is near 0), so a straight line between the two
 * strikes either side overstates it by the curvature. So: with three strikes around the spot (the two either side
 * plus the next nearest) a quadratic through them is read at the spot (error third order in the strike gap); with only
 * the two either side, the straight line; with the spot outside every strike, the nearest strike's straddle less
 * |spot - strike| (its time value: deep in or out of the money the in-the-money leg is about its exercise value).
 * Null when nothing is left.
 */
export function spotStraddle(points: ReadonlyArray<{ strike: number; straddle: number | null }>, spot: number): { dollars: number; method: "at the strike" | "interpolated" | "less exercise value"; strike: number } | null {
  if (!(spot > 0)) return null;
  const ok = points.filter((p) => p.straddle != null && p.straddle > 0 && p.strike > 0).sort((a, b) => a.strike - b.strike) as Array<{ strike: number; straddle: number }>;
  if (!ok.length) return null;
  const exact = ok.find((p) => p.strike === spot);
  if (exact) return { dollars: exact.straddle, method: "at the strike", strike: exact.strike };
  const below = [...ok].reverse().find((p) => p.strike < spot);
  const above = ok.find((p) => p.strike > spot);
  if (below && above) {
    const near = Math.abs(spot - below.strike) <= Math.abs(above.strike - spot) ? below.strike : above.strike;
    // The third point: the next strike out on the nearer side when there is one, else on the other side.
    const lower = [...ok].reverse().find((p) => p.strike < below.strike);
    const upper = ok.find((p) => p.strike > above.strike);
    const third = near === below.strike ? (lower ?? upper) : (upper ?? lower);
    if (third) {
      const pts = [below, above, third];
      let v = 0;
      for (let i = 0; i < 3; i++) {
        let l = pts[i].straddle;
        for (let j = 0; j < 3; j++) if (j !== i) l *= (spot - pts[j].strike) / (pts[i].strike - pts[j].strike);
        v += l;
      }
      // Noisy quotes can make the curve dip to 0 or below; then the straight line is used.
      if (v > 0) return { dollars: v, method: "interpolated", strike: near };
    }
    const w = (spot - below.strike) / (above.strike - below.strike);
    return { dollars: below.straddle + w * (above.straddle - below.straddle), method: "interpolated", strike: Math.abs(spot - below.strike) <= Math.abs(above.strike - spot) ? below.strike : above.strike };
  }
  const near = ok.reduce((a, b) => (Math.abs(b.strike - spot) < Math.abs(a.strike - spot) ? b : a));
  const left = near.straddle - Math.abs(spot - near.strike);
  return left > 0 ? { dollars: left, method: "less exercise value", strike: near.strike } : null;
}

/** The one-standard-deviation move implied by an IV over `dte` calendar days (spot x IV x sqrt(days/365)): IV is a
 * yearly standard deviation of log returns, and variance grows with time, so it scales by the square root of the
 * fraction of a year. For comparison with the straddle, which prices about 0.8 of this. */
export function ivMove(iv: number | null, dte: number, spot: number): number | null {
  if (iv == null || !(iv > 0) || !(spot > 0) || dte < 0) return null;
  return spot * iv * Math.sqrt(Math.max(dte, 1) / 365);
}

export type Ratios = { callVolume: number; putVolume: number; putCallVolume: number | null; callOi: number | null; putOi: number | null; putCallOi: number | null };

/** Put/call ratios. Open interest totals are null unless every contract counted has its open interest read. */
/** Open interest counts only when at least this share of the contracts carry it (the rest are left out of both sides). */
export const OI_MIN_SHARE = 0.8;
export function ratios(contracts: readonly LiveContract[]): Ratios {
  let callVolume = 0;
  let putVolume = 0;
  let callOi = 0;
  let putOi = 0;
  let withOi = 0;
  for (const c of contracts) {
    if (c.type === "C") callVolume += c.volume;
    else putVolume += c.volume;
    if (c.openInterest == null) continue;
    withOi++;
    if (c.type === "C") callOi += c.openInterest;
    else putOi += c.openInterest;
  }
  // One contract listed today has no open interest yet; that alone should not blank the ratio.
  const oiKnown = contracts.length > 0 && withOi / contracts.length >= OI_MIN_SHARE;
  return {
    callVolume,
    putVolume,
    putCallVolume: callVolume > 0 ? putVolume / callVolume : null,
    callOi: oiKnown ? callOi : null,
    putOi: oiKnown ? putOi : null,
    putCallOi: oiKnown && callOi > 0 ? putOi / callOi : null,
  };
}

export type TermPoint = { expiry: string; dte: number; atmStrike: number | null; atmIv: number | null; move: number | null; moveFraction: number | null };

/** At-the-money IV and straddle move for every expiry, nearest first. */
export function termStructure(contracts: readonly LiveContract[], spot: number, today: string): TermPoint[] {
  return expiriesOf(contracts, today).map(({ expiry, dte }) => {
    const rows = ladder(contracts, expiry);
    const row = atmRow(rows, spot);
    const move = expectedMoveAtSpot(rows, spot);
    return { expiry, dte, atmStrike: row?.strike ?? null, atmIv: atmIv(row), move: move?.dollars ?? null, moveFraction: move?.fraction ?? null };
  });
}

export type Unusual = { contract: LiveContract; volume: number; openInterest: number | null; volumeOverOi: number | null; premium: number | null };

/** Contracts traded at least this many times today count for the unusual list. */
export const UNUSUAL_MIN_VOLUME = 100;

/**
 * Today's volume above yesterday's open interest (new positions likely being opened), at least UNUSUAL_MIN_VOLUME
 * contracts, largest premium first (volume x mid x 100). Contracts with no open interest read are left out: the test
 * cannot be made for them.
 */
export function unusualActivity(contracts: readonly LiveContract[], minVolume = UNUSUAL_MIN_VOLUME, limit = 15): Unusual[] {
  const out: Unusual[] = [];
  for (const c of contracts) {
    if (c.volume < minVolume || c.openInterest == null) continue;
    if (!(c.volume > c.openInterest)) continue;
    const m = mid(c) ?? c.last;
    out.push({ contract: c, volume: c.volume, openInterest: c.openInterest, volumeOverOi: c.openInterest > 0 ? c.volume / c.openInterest : null, premium: m != null ? c.volume * m * 100 : null });
  }
  return out.sort((a, b) => (b.premium ?? 0) - (a.premium ?? 0) || b.volume - a.volume).slice(0, limit);
}

/** The newest quote time in a set of contracts, ms. */
export function newestQuote(contracts: readonly LiveContract[]): number | null {
  let n: number | null = null;
  for (const c of contracts) if (c.quoteAt != null && (n == null || c.quoteAt > n)) n = c.quoteAt;
  return n;
}

/** The chain table's per-side columns, in order. */
export const CHAIN_COLUMNS = ["Bid", "Ask", "Last", "Vol", "OI", "IV", "Δ", "Γ", "Θ", "V", "Quote"] as const;
export type ChainColumn = (typeof CHAIN_COLUMNS)[number];

const PICK: Record<ChainColumn, (c: LiveContract) => unknown> = {
  Bid: (c) => c.bid,
  Ask: (c) => c.ask,
  Last: (c) => c.last,
  // A contract with no daily bar reads 0 traded; a column of zeros is "nothing traded yet", so it counts as blank.
  Vol: (c) => (c.volume > 0 ? c.volume : null),
  OI: (c) => c.openInterest,
  IV: (c) => c.iv,
  "Δ": (c) => c.delta,
  "Γ": (c) => c.gamma,
  "Θ": (c) => c.theta,
  V: (c) => c.vega,
  Quote: (c) => c.quoteAt,
};

const GREEKS: ChainColumn[] = ["IV", "Δ", "Γ", "Θ", "V"];

/**
 * The chain columns that are blank on every call and put of the expiry shown, grouped with the plain reason each is
 * blank, so the table can leave them out and say why. `today` is the New York date; `marketOpen` the session state;
 * `oiNote` the server's open-interest note, if any.
 */
export function blankChainColumns(rows: readonly LadderRow[], ctx: { expiry: string | null; today: string; marketOpen: boolean; oiNote: string | null }): { hidden: Set<ChainColumn>; reasons: string[] } {
  const contracts = rows.flatMap((r) => [r.call, r.put]).filter((c): c is LiveContract => c != null);
  const hidden = new Set<ChainColumn>();
  for (const k of CHAIN_COLUMNS) if (allBlank(contracts, PICK[k])) hidden.add(k);
  const reasons: string[] = [];
  const greeks = GREEKS.filter((k) => hidden.has(k));
  if (greeks.length) {
    const why =
      ctx.expiry === ctx.today
        ? "Alpaca's indicative feed gives no implied volatility or greeks for contracts on their expiry day"
        : ctx.marketOpen
          ? "Alpaca's feed returned no implied volatility or greeks for this expiry"
          : "Alpaca's feed returned no implied volatility or greeks for this expiry while the market is closed (it works them out from live quotes)";
    reasons.push(`${greeks.join(", ")}: ${why}.`);
  }
  if (hidden.has("Last")) reasons.push(`Last: no contract in this expiry has a trade on the feed${ctx.marketOpen ? " yet" : ""}.`);
  if (hidden.has("Vol")) reasons.push(`Vol: nothing in this expiry has traded ${ctx.marketOpen ? "yet today" : "in today's session (the market is closed; the count starts at the open)"}.`);
  if (hidden.has("OI")) reasons.push(`OI: ${ctx.oiNote ?? "Alpaca's contracts list gave no open interest for this expiry."}`);
  const quoteCols = (["Bid", "Ask", "Quote"] as ChainColumn[]).filter((k) => hidden.has(k));
  if (quoteCols.length) reasons.push(`${quoteCols.join(", ")}: the feed has no quote for any contract in this expiry.`);
  return { hidden, reasons };
}


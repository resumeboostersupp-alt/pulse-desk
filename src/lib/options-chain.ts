// Option chain arithmetic for the chain view (display only — no figure here feeds a pick, a score or a registered
// test): the strike ladder for one expiry, the at-the-money strike and its implied volatility, the expected move priced
// by the at-the-money straddle, put/call volume and open-interest ratios, the IV term structure across expiries, and
// unusual activity (today's volume above yesterday's open interest). Tested in options-chain.test.ts.

import type { LiveContract } from "./outside/alpaca-options.ts";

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
export function expectedMove(row: LadderRow | null, spot: number): { dollars: number; fraction: number; strike: number } | null {
  if (!row || !(spot > 0)) return null;
  const c = mid(row.call);
  const p = mid(row.put);
  if (c == null || p == null) return null;
  const dollars = c + p;
  return { dollars, fraction: dollars / spot, strike: row.strike };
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
    const row = atmRow(ladder(contracts, expiry), spot);
    const move = expectedMove(row, spot);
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

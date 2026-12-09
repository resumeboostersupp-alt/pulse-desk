// Coin price questions ("Bitcoin above $95,000 on December 12?") read off Deribit's option chain. The chain's own
// arithmetic is in src/lib/outside/deribit-options.ts (forward, volatility at the level, blended to the question's
// time). This file adds the registered reference of 2026-12-08-sig-23: N(d2) with implied VARIANCE cut to 85%, because
// options price more movement than usually comes (the variance risk premium), and keeps the two other readings
// beside it so the range says how far the methods disagree. Pure.
import { black76D, normCdf, type Blend } from "../outside/deribit-options.ts";
import type { Level } from "../outside/cboe.ts";
import { clamp01, SPECS, type Arm, type RefInput } from "./types.ts";

/** Share of implied variance kept (fixed in the register; 1 = the options market's own figure). */
export const VARIANCE_KEPT = 0.85;
const YEAR_MS = 365 * 86400000;

/** The chance of ending above K: N(d2) at forward F, yearly volatility sigma and T years, with `kept` of the variance. */
export function chanceAbove(F: number, K: number, sigma: number, T: number, kept = VARIANCE_KEPT): number | null {
  const d = black76D(F, K, sigma * Math.sqrt(kept), T);
  return d ? normCdf(d.d2) : null;
}

export type CryptoRef = { p: number; low: number; high: number; arms: Arm[]; inputs: RefInput[] };

const fmtUsd = (x: number) => `$${Math.round(x).toLocaleString("en-US")}`;

/**
 * The reference for one level from the chain's blend at each of the level's boundaries (one for above/below, two for
 * between) and the chain's own chance for the level. Null when a part is missing.
 */
export function cryptoReference(level: Level, parts: Blend[], chainChance: number, at: number, now: number, asOf: string): CryptoRef | null {
  const T = (at - now) / YEAR_MS;
  if (!(T > 0) || !parts.length || !(chainChance >= 0 && chainChance <= 1)) return null;
  const ks = level.kind === "above" ? [level.lo] : level.kind === "below" ? [level.hi] : [level.lo, level.hi];
  if (ks.length !== parts.length) return null;
  const of = (p: number[]) => (level.kind === "above" ? p[0] : level.kind === "below" ? 1 - p[0] : Math.max(0, p[0] - p[1]));
  const cut: number[] = [];
  const plain: number[] = [];
  for (let i = 0; i < ks.length; i++) {
    const a = chanceAbove(parts[i].forward, ks[i], parts[i].iv, T);
    const b = chanceAbove(parts[i].forward, ks[i], parts[i].iv, T, 1);
    if (a == null || b == null) return null;
    cut.push(a);
    plain.push(b);
  }
  const p = clamp01(of(cut));
  const noCut = clamp01(of(plain));
  const all = [p, noCut, chainChance];
  const floor = SPECS.crypto.floor;
  return {
    p,
    low: clamp01(Math.min(...all) - floor),
    high: clamp01(Math.max(...all) + floor),
    arms: [
      { id: "deribit-haircut", source: "Deribit options, variance cut 15%", chance: p, asOf },
      { id: "deribit-plain", source: "Deribit options, no cut", chance: noCut, asOf },
      { id: "deribit-chain", source: "Deribit options, slope of call prices", chance: chainChance, asOf },
    ],
    inputs: [
      { name: "Futures price for that date", value: fmtUsd(parts[0].forward) },
      { name: "Yearly swing options are paying for at this level", value: `${(parts[0].iv * 100).toFixed(0)}%` },
      { name: "Days left", value: (T * 365).toFixed(1) },
    ],
  };
}

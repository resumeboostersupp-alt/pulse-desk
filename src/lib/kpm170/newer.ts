// kpm170 (register 2026-12-31-kpm170-own-coin-chance-for-an-old-figure): a row of Best bets whose only outside figure is
// old, set beside our own coin chance where the site already holds one. The stored lists and every record never read this.
// Pure: no database, no network.
import { TOGETHER_MIN } from "../kpm156/newest.ts";

export const NEWER_ID = "2026-12-31-kpm170-own-coin-chance-for-an-old-figure";
/** Our own chance that Yes is right, its range, when it was worked out and when the question is settled. */
export type OwnChance = { p: number; low: number; high: number; at: string; settles: string };

const apart = (a: string | null | undefined, b: number) => Math.abs(Date.parse(a ?? "") - b) / 60_000;
/** True when the chance may stand beside this price: both read within an hour, the chance itself under an hour old, and the question still running. */
export function standsBeside(c: OwnChance | undefined, priceAt: string | null, now: number): c is OwnChance {
  if (!c || !(now < Date.parse(c.settles))) return false;
  const price = Date.parse(priceAt ?? "");
  return Number.isFinite(price) && apart(c.at, price) <= TOGETHER_MIN && apart(c.at, now) <= TOGETHER_MIN;
}
/** The chance for the side a row stands on. */
export const sideChance = (c: OwnChance, side: "yes" | "no"): number => (side === "yes" ? c.p : 1 - c.p);

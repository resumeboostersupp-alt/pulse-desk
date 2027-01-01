// proof1: made-up prices for the two programs (after.ts and research/proof/second/after.py). No real stock, no real price, no real day's
// close is here. `byHand`: one short case for each thing that can go wrong, its answer worked out by hand in after.test.ts. `byChance`:
// many at once from a fixed seed, where the two programs only have to agree.
import type { Input } from "./after.ts";

/** Weekdays from Monday 4 June 2040, each opening at 13:30 UTC: a calendar of its own, in no real year of this site. */
export const days = (n: number): Input["sessions"] => {
  const out: Input["sessions"] = [];
  for (let t = Date.UTC(2040, 5, 4); out.length < n; t += 86_400_000) if (new Date(t).getUTCDay() % 6) { const day = new Date(t).toISOString().slice(0, 10); out.push({ day, opens: `${day}T13:30:00.000Z` }); }
  return out;
};
const S = days(100), D = S.map((s) => s.day);
/** The evening after session i. */
const eve = (i: number) => `${D[i]}T22:00:00.000Z`;
type Quotes = Record<string, [number | null, number | null]>;
/** Closes from session 1 on (the pick is written the evening of session 0), each open at the close before. */
const run = (first: number, closes: Array<number | null>, then?: number, upTo = 70): Quotes => {
  const q: Quotes = {};
  let was = first;
  for (let i = 1; i <= upTo; i++) { const c = i <= closes.length ? closes[i - 1] : then ?? null; if (c != null) { q[D[i]] = [was, c]; was = c; } }
  return q;
};
const flat = (v: number, n: number) => Array.from({ length: n }, () => v);

export function byHand(): Input {
  const q: Input["prices"] = {
    SPLIT: run(100, [101, ...flat(25.5, 9)], 26), // 4 new for 1 on session 2
    UNTOLD: run(100, [101], 50.2), // the same kind of step and no split stored
    REAL: run(10, [10], 20), // doubled for real, settled by hand
    STOPS: run(20, [20, 18, 12]), // no longer trades from session 4, nobody knows why
    BOUGHT: run(20, [20, 26]), // taken over for cash: no longer trades from session 3, and why is known
    JUMP: run(50, [51, 55, 70, 66], 52), // up 40% on session 3, then back
    FALL: run(50, [48, 44, 39, 35], 34), // down 32%: past the fair line of 21 sessions, not the same-percent one
    PLAIN: run(100, [100], 60), // down 40%: past the fair line of 21 sessions, and on the same-percent one
    GAPS: run(10, [null, null, 10.2, null, null, 12.6, null], 11), // no trade in the first two sessions, no close on the last of five
    QUIET: run(10, [10, 11], undefined, 2), // no close ever again, and nothing says why
    NEVER: {}, // no trade in six sessions
    BOTH: run(10, [8, 7.9, 8, 9, 12.6], 12), // down first, up within the same five sessions
    PAYS: run(100, [100, 100], 98), // 30 a share paid on session 3
    OLDCO: run(10, [10, 11, 12], 300), // the ticker goes to another company on session 4
    NEWCO: Object.fromEntries(Object.entries(run(10, flat(14, 60))).filter(([d]) => d >= D[4])), // ... and OLDCO goes on here
    TAKEN: run(10, [10, 11], 400), // the ticker goes to another company on session 3; this one is gone
  };
  const one = (symbol: string, list = "a", at = 0, price: number | null = null) => ({ list, symbol, written: eve(at), price });
  return {
    sessions: S, through: D[70], openChecked: true, payoutsHeld: true, prices: q,
    splits: [["SPLIT", D[2], 4]], payouts: [["PAYS", D[3], 30]], renames: [["OLDCO", "NEWCO", D[4]]], taken: [["OLDCO", D[4]], ["TAKEN", D[3]]],
    ends: [["STOPS", D[4], null], ["BOUGHT", D[3], "bought for cash"]], real: [["REAL", D[2]]],
    picks: [...Object.keys(q).filter((s) => s !== "NEWCO").map((s) => one(s)), one("JUMP", "b"), one("JUMP", "a", 20), one("FALL", "b", 60), one("JUMP", "b", 70)],
  };
}

/** A fixed row of numbers in [0, 1). */
const chance = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
export function byChance(stocks: number, seed: number, o: { openChecked: boolean; payoutsHeld: boolean } = { openChecked: true, payoutsHeld: true }): Input {
  const r = chance(seed), pickDay = () => 1 + Math.floor(r() * 90), x: Input = { sessions: S, through: D[95], ...o, prices: {}, splits: [], payouts: [], renames: [], taken: [], ends: [], real: [], picks: [] };
  const sizes = [2, 3, 10, 0.1, 0.5, 1.5];
  for (let k = 0; k < stocks; k++) {
    const s = `M${k}`, swing = 0.005 + r() * 0.12, holes = r() < 0.3 ? 0.25 : 0.01, q: Quotes = {};
    let p = 2 + r() * 100, name = s;
    const splitAt = r() < 0.25 ? pickDay() : -1, size = sizes[Math.floor(r() * sizes.length)], told = r() < 0.6, renameAt = r() < 0.15 ? pickDay() : -1, endAt = r() < 0.15 ? pickDay() : -1, takenAt = r() < 0.08 ? pickDay() : -1;
    x.prices[s] = q;
    for (let i = 0; i < S.length; i++) {
      if (i === renameAt) { name = `${s}N`; x.prices[name] = {}; x.renames.push([s, name, D[i]]); if (r() < 0.5) x.taken.push([s, D[i]]); }
      if (i === splitAt) { p /= size; if (told) x.splits.push([name, D[i], size]); }
      if (r() < 0.02) x.payouts.push([name, D[i], p * r() * 0.1]);
      if (r() < 0.01) x.real.push([name, D[i]]);
      const open = p * (1 + (r() - 0.5) * swing), was = p;
      p = Math.max(0.01, was * (1 + (r() - 0.49) * 2 * swing) * (r() < 0.01 ? 2 : 1));
      if (r() >= holes) x.prices[name][D[i]] = [r() < 0.1 ? null : open, r() < 0.05 ? null : p];
    }
    if (endAt > 0) x.ends.push([endAt >= renameAt ? name : s, D[endAt], r() < 0.5 ? null : "bought"]);
    if (takenAt > 0) x.taken.push([takenAt >= renameAt && renameAt > 0 ? name : s, D[takenAt]]);
    for (let n = 1 + Math.floor(r() * 2); n > 0; n--) x.picks.push({ list: `list ${Math.floor(r() * 3)}`, symbol: s, written: `${D[Math.floor(r() * 96)]}T${r() < 0.5 ? "13:05:00" : "22:00:00"}.000Z`, price: null });
  }
  return x;
}
/** What the stored answers of the second program were worked out from, in this order. */
export const CASES = (): Record<string, Input> => ({ byHand: byHand(), chance1: byChance(60, 11), chance2: byChance(40, 12, { openChecked: false, payoutsHeld: false }) });

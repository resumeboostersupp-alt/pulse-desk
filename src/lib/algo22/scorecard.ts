// algo22: the arithmetic of 2026-12-02-live-scorecard-tier-test. Which events are read, and what happens where the entry
// leaves a choice open, is register entry 2026-12-29-algo22-live-scorecard-rows. Pure.
//   S          (y - p)^2 - p(1 - p): how much more surprising the result was than the price said it should be.
//   compared   THIN less active inside exchange x category x price band, then a weighted mean over those strata.
//   weights    the entry does not name them: each of the three usual ones is worked out, and only one word from all three
//              is a verdict. Different words leave the entry open.
//   error      clustered by event and closing day; with one unit an event that is the closing day.
//   the word   t of 2 or more in both halves, and 500 shuffles of the label pass at most 25 times.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { rd, type OnceCell } from "../algo11/cells.ts";
import { mulberry32 } from "../catalysts5/study.ts";

export const tierRule = { events: 1500, thin: 300, endsOn: "2027-06-30", since: "2026-12-02", spread: 0.1, reportSpread: 0.06, tBar: 2, draws: 500, seed: 20261202, placeboShare: 0.05, bands: [0.1, 0.25, 0.5, 0.75, 0.9] } as const;
export const WEIGHTS = ["thin events", "all events", "both counts"] as const;
export type Weight = (typeof WEIGHTS)[number];
export type TierUnit = { venue: string; category: string; price: number; spread: number; thin: boolean; /** scheduled close, ms */ closes: number; /** when the site stored the result, ms */ stored: number; yes: boolean };

export const OPEN_WORD = "NOT DECIDED: the entry does not name its weights, and the three usual ones disagree";
const stratum = (u: TierUnit) => `${u.venue}|${u.category}|${tierRule.bands.filter((b) => u.price >= b).length}`;
const surprise = (u: TierUnit) => ((u.yes ? 1 : 0) - u.price) ** 2 - u.price * (1 - u.price);
type Item = { s: number; day: number; strat: number };
const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** The weighted difference, THIN less active, with its t. Strata without both kinds are left out and counted. */
export function contrast(items: readonly Item[], thin: ArrayLike<boolean | number>, weight: Weight) {
  const st = new Map<number, { n1: number; n0: number; s1: number; s0: number }>();
  items.forEach((x, i) => {
    let g = st.get(x.strat);
    if (!g) st.set(x.strat, (g = { n1: 0, n0: 0, s1: 0, s0: 0 }));
    if (thin[i]) { g.n1++; g.s1 += x.s; } else { g.n0++; g.s0 += x.s; }
  });
  let W = 0, D = 0, used = 0;
  const w = new Map<number, number>();
  for (const [k, g] of st) {
    if (!g.n1 || !g.n0) continue;
    const x = weight === "thin events" ? g.n1 : weight === "all events" ? g.n1 + g.n0 : (g.n1 * g.n0) / (g.n1 + g.n0);
    w.set(k, x); W += x; D += x * (g.s1 / g.n1 - g.s0 / g.n0); used += g.n1 + g.n0;
  }
  if (!W) return { diff: null, t: null, used, strata: 0, leftOut: st.size };
  const days = new Map<number, number>();
  items.forEach((x, i) => {
    const wt = w.get(x.strat);
    if (wt == null) return;
    const g = st.get(x.strat)!, u = thin[i] ? (x.s - g.s1 / g.n1) / g.n1 : -(x.s - g.s0 / g.n0) / g.n0;
    days.set(x.day, (days.get(x.day) ?? 0) + (wt / W) * u);
  });
  const G = days.size, v = G > 1 ? (G / (G - 1)) * [...days.values()].reduce((a, b) => a + b * b, 0) : 0;
  // Rounding dust in a spread of exactly nothing is not a standard error.
  return { diff: D / W, t: v > 1e-24 ? D / W / Math.sqrt(v) : null, used, strata: w.size, leftOut: st.size - w.size };
}

function prepared(units: readonly TierUnit[]) {
  const keys = new Map<string, number>(), closes = units.map((u) => u.closes).sort((a, b) => a - b), n = closes.length;
  const median = n ? (closes[(n - 1) >> 1] + closes[n >> 1]) / 2 : 0;
  const items = units.map((u): Item => { const k = stratum(u); if (!keys.has(k)) keys.set(k, keys.size); return { s: surprise(u), day: Math.floor(u.closes / 86_400_000), strat: keys.get(k)! }; });
  const first = units.flatMap((u, i) => (u.closes <= median ? [i] : [])), second = units.flatMap((u, i) => (u.closes > median ? [i] : []));
  return { items, halves: [first, second], median };
}
const halfReads = (items: readonly Item[], halves: readonly number[][], thin: ArrayLike<boolean | number>, weight: Weight) => halves.map((h) => contrast(h.map((i) => items[i]), h.map((i) => thin[i]), weight));
const fires = (rs: ReadonlyArray<{ diff: number | null; t: number | null }>) => rs.every((r) => r.diff != null && r.diff > 0 && r.t != null && r.t >= tierRule.tBar);

/** The entry's three readings, one for each way to weigh. */
export function tierReads(units: readonly TierUnit[], draws: number = tierRule.draws) {
  const { items, halves } = prepared(units), thin = units.map((u) => u.thin), rnd = mulberry32(tierRule.seed);
  const groups = [...items.reduce((m, x, i) => m.set(x.strat, [...(m.get(x.strat) ?? []), i]), new Map<number, number[]>()).values()];
  const fired = WEIGHTS.map(() => 0);
  for (let d = 0; d < draws; d++) {
    const mixed = [...thin];
    for (const g of groups) for (let i = g.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [mixed[g[i]], mixed[g[j]]] = [mixed[g[j]], mixed[g[i]]]; }
    WEIGHTS.forEach((w, k) => { if (fires(halfReads(items, halves, mixed, w))) fired[k]++; });
  }
  return WEIGHTS.map((weight, k) => {
    const hs = halfReads(items, halves, thin, weight), all = contrast(items, thin, weight), readable = hs.every((h) => h.t != null);
    return { weight, all, halves: hs, placebo: fired[k], word: !readable ? "TOO FEW TO TELL" : fires(hs) && fired[k] <= tierRule.placeboShare * draws ? "PASSES" : "DID NOT PASS" };
  });
}
export type TierRead = ReturnType<typeof tierReads>;

export function tierCell(units: readonly TierUnit[], reads: TierRead): OnceCell {
  const words = new Set(reads.map((r) => r.word)), one = words.size === 1 ? [...words][0] : OPEN_WORD, r = reads[0];
  return { rows: units.length, dueDays: new Set(units.map((u) => Math.floor(u.closes / 86_400_000))).size, meanD: rd(r?.all.diff, 6), t: rd(r?.all.t, 3), z: null, halves: (r?.halves ?? []).map((h) => rd(h.diff, 6)), p: null, enough: one !== "TOO FEW TO TELL", barsOk: one === "PASSES", own: { verdict: one } };
}

/** The smallest difference each half could find four times in five, from its counts and the spread of S inside strata. No difference is worked out. */
export function tierPower(units: readonly TierUnit[]) {
  const { items, halves } = prepared(units);
  return halves.map((h) => {
    const by = new Map<string, number[]>();
    for (const i of h) { const k = `${items[i].strat}|${units[i].thin}`; by.set(k, [...(by.get(k) ?? []), items[i].s]); }
    let ss = 0, df = 0;
    for (const v of by.values()) { const m = mean(v)!; ss += v.reduce((a, x) => a + (x - m) ** 2, 0); df += v.length - 1; }
    const n1 = h.filter((i) => units[i].thin).length, n0 = h.length - n1;
    return { thin: n1, active: n0, smallest: df > 0 && n1 && n0 ? rd((tierRule.tBar + 0.8416) * Math.sqrt((ss / df) * (1 / n1 + 1 / n0))) : null };
  });
}

export function tierAlso(units: readonly TierUnit[], reads: TierRead) {
  const count = (key: (u: TierUnit) => string) => { const m: Record<string, { events: number; thin: number }> = {}; for (const u of units) { const g = (m[key(u)] ??= { events: 0, thin: 0 }); g.events++; if (u.thin) g.thin++; } return m; };
  const early = units.filter((u) => u.stored < u.closes), p = prepared(units), wide = units.map((u) => u.spread > tierRule.reportSpread + 1e-9);
  const show = (r: ReturnType<typeof contrast>) => ({ diff: rd(r.diff, 6), t: rd(r.t, 3), strata: r.strata, strataLeftOut: r.leftOut, events: r.used });
  return {
    note: "the word is a verdict only when all three ways to weigh give it; a difference above 0 means thin quotes were less accurate",
    readings: reads.map((r) => ({ weight: r.weight, word: r.word, whole: show(r.all), halves: r.halves.map(show), placeboPassed: r.placebo })),
    shareThin: rd(units.length ? units.filter((u) => u.thin).length / units.length : null, 4), byExchange: count((u) => u.venue), byCategory: count((u) => `${u.venue}: ${u.category || "none"}`),
    endedEarly: { events: early.length, thin: early.filter((u) => u.thin).length, meanS: rd(mean(early.map(surprise))) },
    atSixCents: { note: "report only", ...show(contrast(p.items, wide, "thin events")) },
  };
}

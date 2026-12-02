// How often the market has been wrong, from data already held: the rates in the results files, and the biggest upsets
// in the site's own graded record. Pure, so it can be tested; the database read is in mispriced.server.ts.
//
// "Wrong" here is plain: the side priced likelier lost. A price of 90 is meant to lose about one time in ten, so an
// upset on its own says nothing against the price; read against how many such picks there were, it says how often.

import type { AccuracyBand } from "./accuracy-results.ts";

/** A bet's last daily mark before it closed, and how it settled. `yes` is how the "yes" side settled. */
export type GradedLastMark = { venue: string; id: string; price: number; day: string; closes: string; yes: boolean; title?: string | null; outcome?: string | null };

/** The side the price favoured and the chance it gave that side: a "yes" price of 8 is a "no" pick at 92. */
export function favouriteOf(price: number): { side: "yes" | "no"; chance: number } {
  return price >= 0.5 ? { side: "yes", chance: price } : { side: "no", chance: 1 - price };
}

export type Upset = { venue: string; id: string; title: string | null; outcome: string | null; side: "yes" | "no"; chance: number; day: string; closes: string };
export type UpsetTally = {
  /** Graded picks marked at the floor or surer (either side), and how many of them lost. */
  total: number;
  lost: number;
  byVenue: Record<string, { total: number; lost: number }>;
  /** The first and last closing dates among them. */
  since: string | null;
  until: string | null;
  /** The upsets, newest closing first, at most `limit`. */
  upsets: Upset[];
};

const EPS = 1e-9;

/**
 * Every graded mark whose favoured side was priced at `floor` or more (so a "yes" at 92 and a "yes" at 8, which is
 * "no" at 92, both count), how many of those lost, and the newest upsets. A mark at exactly the floor counts.
 */
export function upsetTally(rows: GradedLastMark[], floor = 0.9, limit = 20): UpsetTally {
  const out: UpsetTally = { total: 0, lost: 0, byVenue: {}, since: null, until: null, upsets: [] };
  const all: Upset[] = [];
  for (const r of rows) {
    if (!(typeof r.price === "number" && r.price >= 0 && r.price <= 1) || typeof r.yes !== "boolean") continue;
    const fav = favouriteOf(r.price);
    if (fav.chance < floor - EPS) continue;
    const lost = fav.side === "yes" ? !r.yes : r.yes;
    out.total += 1;
    const v = (out.byVenue[r.venue] ??= { total: 0, lost: 0 });
    v.total += 1;
    if (!out.since || r.closes < out.since) out.since = r.closes;
    if (!out.until || r.closes > out.until) out.until = r.closes;
    if (!lost) continue;
    out.lost += 1;
    v.lost += 1;
    all.push({ venue: r.venue, id: r.id, title: r.title ?? null, outcome: r.outcome ?? null, side: fav.side, chance: fav.chance, day: r.day, closes: r.closes });
  }
  out.upsets = all.sort((a, b) => (a.closes < b.closes ? 1 : a.closes > b.closes ? -1 : b.chance - a.chance)).slice(0, limit);
  return out;
}

// ------------------------------------------------------------------ the rates in the results files

export type RateBand = { from: number; to: number; n: number; said: number; came: number };
export type VenueRates = {
  venue: string;
  /** Which study the figures come from, and the dates of the bets in it. */
  study: string;
  from: string | null;
  to: string | null;
  bets: number;
  bands: RateBand[];
  /** Picks priced 90 or more: how many, what they were priced at on average, and how often they lost. */
  sure: { n: number; said: number; lost: number } | null;
  /** Bets priced under 10: how many, their average price, and how often they won. */
  long: { n: number; said: number; won: number } | null;
  /** Why a study could not be used, when it could not. */
  note: string | null;
  /** What the pooled figures leave out, when they are not every bet in the study. */
  scope?: string | null;
};

type AtlasCellLike = { exchange: string; category?: string; horizon: string; band: string; markets: number; avgPrice: number | null; cameTrue: number | null };
type AccuracyVenueLike = { refused: string | null; bets: number; from: string | null; to: string | null; bands: AccuracyBand[] };

/** Reads an atlas band ("[90,95)", "[98,100]") as its bounds from 0 to 1. */
export function bandBounds(band: string): [number, number] | null {
  const m = band.match(/^[[(]\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*[\])]$/);
  return m ? [Number(m[1]) / 100, Number(m[2]) / 100] : null;
}

const FEW = 100;

function edges(bands: RateBand[]): Pick<VenueRates, "sure" | "long"> {
  const top = bands.filter((b) => b.from >= 0.9 - EPS && b.n > 0);
  const low = bands.filter((b) => b.to <= 0.1 + EPS && b.n > 0);
  const pool = (list: RateBand[]) => {
    const n = list.reduce((s, b) => s + b.n, 0);
    return n ? { n, said: list.reduce((s, b) => s + b.n * b.said, 0) / n, came: list.reduce((s, b) => s + b.n * b.came, 0) / n } : null;
  };
  const t = pool(top);
  const l = pool(low);
  return { sure: t ? { n: t.n, said: t.said, lost: 1 - t.came } : null, long: l ? { n: l.n, said: l.said, won: l.came } : null };
}

/** The accuracy audit's bands for one exchange (the price a day before the close), or a note saying why there are none. */
export function auditRates(venue: string, v: AccuracyVenueLike): VenueRates {
  const bands = v.bands.map((b) => ({ from: b.from, to: b.to, n: b.n, said: b.said, came: b.came }));
  const base = { venue, study: "accuracy audit (price a day before the close)", from: v.from, to: v.to, bets: v.bets, bands };
  if (v.bets < FEW) return { ...base, sure: null, long: null, note: v.refused ? `the audit read only ${v.bets} bets (${v.refused})` : `the audit read only ${v.bets} bets` };
  return { ...base, ...edges(bands), note: null };
}

/**
 * The archive atlas's Kalshi cells one day before the close, pooled over every category into tens: the three top
 * bands (90 to 95, 95 to 98, 98 to 100) become "90 or more" and the three bottom ones "under 10". Counts are cell
 * sizes; came-true rates are weighted by them.
 */
export function atlasRates(cells: AtlasCellLike[], exchange: string, from: string | null, to: string | null, horizon = "1d"): VenueRates {
  const tens = new Map<number, { n: number; said: number; came: number }>();
  const cats = new Set<string>();
  const topCats = new Set<string>();
  let topTo = 0;
  for (const c of cells) {
    if (c.exchange !== exchange || c.horizon !== horizon || c.avgPrice == null || c.cameTrue == null || !(c.markets > 0)) continue;
    const b = bandBounds(c.band);
    if (!b) continue;
    if (c.category) cats.add(c.category);
    if (b[0] >= 0.9 - EPS) {
      if (c.category) topCats.add(c.category);
      topTo = Math.max(topTo, b[1]);
    }
    const ten = Math.min(9, Math.floor(b[0] * 10 + EPS));
    const t = tens.get(ten) ?? { n: 0, said: 0, came: 0 };
    t.n += c.markets;
    t.said += c.markets * c.avgPrice;
    t.came += c.markets * c.cameTrue;
    tens.set(ten, t);
  }
  const bands: RateBand[] = [...tens.entries()].sort((a, b) => a[0] - b[0]).map(([ten, t]) => ({ from: ten / 10, to: (ten + 1) / 10, n: t.n, said: t.said / t.n, came: t.came / t.n }));
  const bets = bands.reduce((s, b) => s + b.n, 0);
  // The results file keeps only the cells large enough to be shown, so the pool is those cells, not every bet scored.
  const scope = cats.size
    ? `pooled from the archive's cells large enough to be shown only: ${topCats.size} of ${cats.size} categories have a cell at 90 or more${topTo > 0 && topTo < 1 - EPS ? `, and none of those cells is priced ${Math.round(topTo * 100)} or more` : ""}`
    : null;
  const base = { venue: exchange, study: "archive atlas (price a day before the close)", from, to, bets, bands, scope };
  if (bets < FEW) return { ...base, sure: null, long: null, note: `the archive scored only ${bets} ${exchange} bets` };
  return { ...base, ...edges(bands), note: null };
}

/** One sentence of the rate, in whole picks per hundred, to one decimal under ten. */
export const perHundred = (x: number) => {
  const v = x * 100;
  return v < 10 ? v.toFixed(1) : v.toFixed(0);
};

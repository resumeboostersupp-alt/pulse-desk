// learn1 stage 2: challenger B, the survivorship check (register 2026-12-19-learn1-wl-challenger-b-survivorship).
// Pure: the per-date scoring and the totals. The server side (wl-survivor.server.ts) reads the Tiingo store; nothing
// here sees a ticker, and the totals carry no ticker, price, return series or chart (the Tiingo family's rule).
import * as W from "./wl-model.ts";

export const SURVIVOR_KEY = "learn1-survivor";
export const SURVIVOR_STATE_KEY = "learn1-survivor-state";
export const SURVIVOR_VERSION = "b-1";
/** Decision dates every 10th SPY session. */
export const STEP = 10;
/** The champion's first decision date: every label window and its embargo end before it. */
export const CHAMPION_FIRST = "2022-12-05";
/** A name still trades when its frame row is not marked delisted and its bars reach this day. */
export const ALIVE_FROM = "2026-11-01";

export type SetName = "all" | "survivors";
export type Row = { raw: Float64Array; ex: number; close: number };
export type DateStat = { n: number; auc: number | null; spread: number | null; bands: Record<string, [number, number]> };

/** One decision date of one set: rank within the set, score with the champion, per-date AUC, spread, band hits. */
export function scoreDate(rows: readonly Row[], ch: W.Champion, cuts: W.Cuts | null): DateStat {
  const ranks = W.rankDate(rows.map((r) => r.raw));
  const p = ranks.map((r) => W.chanceOf(ch, r));
  const y: number[] = rows.map((r) => (r.ex - W.costOf(r.close) > 0 ? 1 : 0));
  const pos = y.reduce((a, b) => a + b, 0);
  const auc = pos > 0 && pos < y.length ? W.auc(p, y) : null;
  let spread: number | null = null;
  const order = p.map((_, i) => i).sort((a, b) => p[b] - p[a]);
  const k = Math.floor(rows.length / 10);
  if (k >= 3) {
    const leg = (ids: number[], sign: number) => ids.reduce((s, i) => s + sign * rows[i].ex - W.costOf(rows[i].close), 0) / ids.length;
    spread = leg(order.slice(0, k), 1) + leg(order.slice(order.length - k), -1);
  }
  const bands: Record<string, [number, number]> = {};
  if (cuts) {
    rows.forEach((r, i) => {
      const rating = W.ratingOf(p[i], cuts);
      if (rating === "HOLD") return;
      const c = W.costOf(r.close);
      const hit = W.isSellSide(rating) ? (r.ex < -c ? 1 : 0) : (r.ex - c > 0 ? 1 : 0);
      const b = bands[rating] ?? [0, 0];
      b[0]++; b[1] += hit;
      bands[rating] = b;
    });
  }
  return { n: rows.length, auc, spread, bands };
}

export type SetTotals = { dates: number; names: number; meanAuc: number | null; spreadAfterCosts: { mean: number | null; t: number | null; n: number }; bands: Array<{ rating: string; n: number; hit: number | null }> };

const r4 = (x: number | null) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);
const r6 = (x: number | null) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e6) / 1e6);

export function totals(stats: readonly DateStat[], h: number): SetTotals {
  const aucs = stats.map((s) => s.auc).filter((x): x is number => x != null);
  const spreads = stats.map((s) => s.spread).filter((x): x is number => x != null);
  // Dates are 10 sessions apart: windows overlap only past h = 10.
  const nw = W.neweyWest(spreads, Math.max(1, Math.ceil(h / STEP) - 1));
  const by = new Map<string, [number, number]>();
  for (const s of stats) for (const [k, [n, hit]] of Object.entries(s.bands)) { const b = by.get(k) ?? [0, 0]; b[0] += n; b[1] += hit; by.set(k, b); }
  return {
    dates: stats.length,
    names: stats.reduce((a, s) => a + s.n, 0),
    meanAuc: r4(aucs.length ? aucs.reduce((a, b) => a + b, 0) / aucs.length : null),
    spreadAfterCosts: { mean: r6(nw.mean), t: r4(nw.t), n: nw.n },
    bands: [...by].sort().map(([rating, [n, hit]]) => ({ rating, n, hit: r4(n ? hit / n : null) })),
  };
}

/** The register's reading: survivorship flatters at h when survivors' spread beats all names' by 1 point or their AUC by 0.01. */
export function flatters(all: SetTotals, surv: SetTotals): boolean | null {
  const ds = surv.spreadAfterCosts.mean != null && all.spreadAfterCosts.mean != null ? surv.spreadAfterCosts.mean - all.spreadAfterCosts.mean : null;
  const da = surv.meanAuc != null && all.meanAuc != null ? surv.meanAuc - all.meanAuc : null;
  if (ds == null && da == null) return null;
  return (ds != null && ds >= 0.01) || (da != null && da >= 0.01);
}

/** What kv learn1-survivor holds (totals only). */
export type SurvivorView = {
  registerId: string; version: string; ranAt: string; spySource: string; closes: string;
  names: { all: number; survivors: number }; from: string | null; to: string | null;
  horizons: Array<{ h: number; all: SetTotals; survivors: SetTotals; aucGap: number | null; spreadGap: number | null; flatters: boolean | null }>;
};

// learn6 (owner 2026-12-21: "Keep upgrading everything all tabs all data and all formulas"): the pure parts of the
// round's one Actions run (scripts/learn6.mjs, .github/workflows/learn6-run.yml). Registers
// 2026-12-21-learn6-champion-on-screened-export (described only) and 2026-12-21-learn6-signal-inputs-challenger (judged
// by learn5's promotion rule) fix every number here. No I/O, no server or network imports.
import { auc, brier, neweyWest } from "./wl-model.ts";

export const IDS = {
  screened: "2026-12-21-learn6-champion-on-screened-export",
  challenger: "2026-12-21-learn6-signal-inputs-challenger",
} as const;

/** The price screen the run applies (tabs20's file, pinned). */
export const SCREEN_FILE = "src/lib/learn/price-screen.ts";
export const SCREEN_SHA256 = "c6c65962b1b5ee5e618434542e6c381e2df4118352cf1fa15e7f8363d8ed4dfb";

/** The registered input screen: |Newey-West t| of the mean per-date rank correlation, the fewest names a date needs, the fewest inputs a challenger needs. */
export const SCREEN_RULE = { t: 2, minNames: 30, minInputs: 2 } as const;

export const lagOf = (h: number): number => Math.max(1, Math.ceil(h / 5) - 1);

/** Average ranks (ties share their mean rank), 0-based. */
export function ranks(xs: readonly number[]): number[] {
  const idx = xs.map((_, i) => i).sort((a, b) => xs[a] - xs[b]);
  const out = new Array<number>(xs.length);
  for (let i = 0; i < idx.length; ) {
    let j = i;
    while (j + 1 < idx.length && xs[idx[j + 1]] === xs[idx[i]]) j++;
    const r = (i + j) / 2;
    for (let q = i; q <= j; q++) out[idx[q]] = r;
    i = j + 1;
  }
  return out;
}

/** Spearman's correlation of the finite pairs; null under `min` pairs or with no spread. */
export function spearman(x: readonly number[], y: readonly number[], min: number = SCREEN_RULE.minNames): number | null {
  const a: number[] = [], b: number[] = [];
  for (let i = 0; i < x.length; i++) if (Number.isFinite(x[i]) && Number.isFinite(y[i])) { a.push(x[i]); b.push(y[i]); }
  if (a.length < min) return null;
  const ra = ranks(a), rb = ranks(b);
  const n = ra.length, ma = (n - 1) / 2;
  let sab = 0, saa = 0, sbb = 0;
  for (let i = 0; i < n; i++) { const p = ra[i] - ma, q = rb[i] - ma; sab += p * q; saa += p * p; sbb += q * q; }
  return saa > 0 && sbb > 0 ? sab / Math.sqrt(saa * sbb) : null;
}

export type InputSignal = { input: string; dates: number; ic: number | null; t: number | null; kept: boolean };

/**
 * The registered input screen at one horizon: `perDate[a]` holds input a's rank correlation on each selection date
 * (nulls for dates under the name minimum are dropped). Kept: |t| >= 2. Under 2 kept: no challenger (formed false).
 */
export function screenInputs(names: readonly string[], perDate: ReadonlyArray<ReadonlyArray<number | null>>, h: number): { inputs: InputSignal[]; kept: string[]; formed: boolean } {
  const inputs = names.map((input, a) => {
    const xs = (perDate[a] ?? []).filter((v): v is number => v != null && Number.isFinite(v));
    if (xs.length < 3) return { input, dates: xs.length, ic: null, t: null, kept: false };
    const nw = neweyWest(xs, lagOf(h));
    const t = Number.isFinite(nw.t) ? nw.t : null;
    return { input, dates: xs.length, ic: nw.mean, t, kept: t != null && Math.abs(t) >= SCREEN_RULE.t };
  });
  const kept = inputs.filter((x) => x.kept).map((x) => x.input);
  return { inputs, kept, formed: kept.length >= SCREEN_RULE.minInputs };
}

export type Scored = { p: number; ex: number; cost: number };

/**
 * A model's held-out chances scored against labels (described only): AUC and Brier of beating SPY after costs, Brier of
 * the selection base rate, and the per-date top-minus-bottom tenth spread after each leg's cost with its Newey-West t.
 * Dates with fewer than 30 rows (3 in each tenth) give no spread.
 */
export function scoreChances(byDate: ReadonlyArray<readonly Scored[]>, base: number, h: number) {
  const P: number[] = [], Y: number[] = [], spreads: number[] = [];
  let rows = 0, dates = 0;
  for (const xs0 of byDate) {
    const xs = xs0.filter((x) => Number.isFinite(x.p) && Number.isFinite(x.ex));
    if (!xs.length) continue;
    dates++;
    for (const x of xs) { P.push(x.p); Y.push(x.ex - x.cost > 0 ? 1 : 0); rows++; }
    const s = [...xs].sort((a, b) => b.p - a.p);
    const n = Math.floor(s.length / 10);
    if (n < 3) continue;
    const m = (arr: readonly Scored[], f: (x: Scored) => number) => arr.reduce((q, x) => q + f(x), 0) / arr.length;
    const top = s.slice(0, n), bot = s.slice(s.length - n);
    spreads.push(m(top, (x) => x.ex) - m(bot, (x) => x.ex) - m(top, (x) => x.cost) - m(bot, (x) => x.cost));
  }
  const nw = spreads.length >= 3 ? neweyWest(spreads, lagOf(h)) : null;
  return {
    rows, dates,
    auc: rows ? auc(P, Y) : null,
    brier: rows ? brier(P, Y) : null,
    brierBase: rows ? brier(P.map(() => base), Y) : null,
    spreadAfterCosts: { mean: nw ? nw.mean : null, t: nw && Number.isFinite(nw.t) ? nw.t : null, n: spreads.length },
  };
}

/** learn5's model rule (2026-12-20-learn5-wl-promotion-rule step 1), as scripts/learn5.mjs modelPasses. */
export const modelPasses = (r: { spreadAboveCosts?: boolean; auc: number | null; brier: number | null; brierBase: number | null }): boolean =>
  Boolean(r.spreadAboveCosts && r.auc != null && r.auc > 0.5 && r.brier != null && r.brierBase != null && r.brier < r.brierBase);

/** Holm at 0.05 over one-sided p values: which survive. */
export function holm(ps: readonly number[], alpha = 0.05): boolean[] {
  const order = ps.map((p, i) => [p, i] as const).sort((a, b) => a[0] - b[0]);
  const keep = new Array<boolean>(ps.length).fill(false);
  for (let r = 0; r < order.length; r++) {
    if (order[r][0] <= alpha / (order.length - r)) keep[order[r][1]] = true;
    else break;
  }
  return keep;
}

/** The registered promotion cell at one horizon (learn5's rule applied to this challenger). */
export function promotionCell(h: number, formed: boolean, passes: boolean, gain: number | null, t: number | null, holmKeep: boolean) {
  const beats = (gain ?? 0) > 0 && (t ?? -Infinity) >= 2;
  const promoted = formed && passes && beats && holmKeep;
  const why = !formed
    ? "fewer than 2 inputs ranked returns in the selection years, so no challenger was formed; the champion is kept"
    : promoted
      ? "promoted, not live (the live inputs check and its own forward record come first)"
      : !passes
        ? "the challenger did not pass its model rule, so the champion is kept"
        : !beats
          ? "the challenger did not beat the champion's log loss with t of 2 or more, so the champion is kept"
          : "the gain did not survive Holm across the two horizons, so the champion is kept";
  return { h, formed, passes, beats, holm: holmKeep, promoted, live: false, why };
}

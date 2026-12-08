// Multiple-testing disclosures for wide tests (many rules or cells tried at once). Pure; no imports. Math fix
// 2026-12-07: shown BESIDE a registered verdict as a labelled line, never in place of it; the register's own bars
// decide the verdict.

/** Standard normal CDF (Abramowitz-Stegun 7.1.26 on erf; absolute error under 1.5e-7). */
export function normCdf(z: number): number {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return z >= 0 ? 0.5 * (1 + y) : 0.5 * (1 - y);
}

/**
 * The one-sided p of a rule that must clear SEVERAL z bars at once (both halves, a matched comparison, ...): by the
 * intersection-union test it is the largest of the parts' one-sided p, i.e. the p of its weakest z. Null when any
 * needed z is missing (the rule could not be read).
 */
export function weakestP(zs: Array<number | null | undefined>): number | null {
  if (!zs.length || zs.some((z) => z == null || !Number.isFinite(z))) return null;
  return 1 - normCdf(Math.min(...(zs as number[])));
}

/**
 * Benjamini-Hochberg adjusted p-values (step-up, monotone), in the input order. A null p (a rule too thin to read)
 * still counts as one of the m tried, with p taken as 1, so trying it is not forgotten.
 */
export function bhAdjust(ps: Array<number | null>): number[] {
  const m = ps.length;
  const order = ps.map((p, i) => ({ p: p ?? 1, i })).sort((a, b) => a.p - b.p);
  const out = new Array<number>(m).fill(1);
  let min = 1;
  for (let k = m - 1; k >= 0; k--) {
    min = Math.min(min, (order[k].p * m) / (k + 1));
    out[order[k].i] = min;
  }
  return out;
}

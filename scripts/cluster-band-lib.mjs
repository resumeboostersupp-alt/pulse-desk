// One calibration band (bets whose price fell in a range) with its uncertainty counted by QUESTION, not by bet.
// Math fix 2026-12-07: several bets on one question (e.g. the outcomes of one Polymarket event) settle together, so
// treating them as independent coin flips made the bars too narrow and the "more than chance" colour too eager.
//
// What it estimates and why this way: the gap (came true - price said) is a mean over bets; its cluster-robust
// variance (sum over questions of the squared summed residual, with the G/(G-1) small-sample factor) is compared with
// the variance the same residuals would have if every bet were independent. That ratio is the design effect (Kish);
// it is floored at 1, so the bar is never narrower than the plain binomial one. The band's effective size n / deff
// feeds the usual Wilson interval and the z against the price (a design-effect-corrected Wilson, Korn and Graubard
// 1998). With fewer than 3 questions the cluster variance cannot be estimated, and the band counts as one bet per
// question (the most cautious reading).

/**
 * @param {Array<{ cluster: string; yes: boolean; p: number }>} rows the bets in the band
 * @returns {{ n: number; questions: number; said: number; came: number; deff: number; nEff: number; z: number; zIid: number }}
 */
export function clusteredBand(rows) {
  const n = rows.length;
  if (!n) return { n: 0, questions: 0, said: 0, came: 0, deff: 1, nEff: 0, z: 0, zIid: 0 };
  const said = rows.reduce((a, r) => a + r.p, 0) / n;
  const came = rows.filter((r) => r.yes).length / n;
  const gap = came - said;
  const sums = new Map();
  for (const r of rows) sums.set(r.cluster, (sums.get(r.cluster) ?? 0) + ((r.yes ? 1 : 0) - r.p - gap));
  const G = sums.size;
  let deff;
  if (G < 3) deff = n / G;
  else {
    let vCl = 0;
    for (const s of sums.values()) vCl += s * s;
    vCl *= G / (G - 1);
    let vIid = 0;
    for (const r of rows) vIid += ((r.yes ? 1 : 0) - r.p - gap) ** 2;
    deff = vIid > 0 ? Math.max(1, vCl / vIid) : n / G;
  }
  deff = Math.min(deff, n); // never fewer than one effective bet
  const nEff = n / deff;
  const se = Math.sqrt((said * (1 - said)) / n);
  const zIid = se > 0 ? gap / se : 0;
  return { n, questions: G, said, came, deff, nEff, z: zIid / Math.sqrt(deff), zIid };
}

/** The Wilson 95% interval for a share p of an effective sample size n (n may be fractional). */
export function wilsonEff(p, n, z = 1.96) {
  if (!(n > 0)) return [0, 1];
  const d = 1 + (z * z) / n;
  const mid = (p + (z * z) / (2 * n)) / d;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [Math.max(0, mid - half), Math.min(1, mid + half)];
}

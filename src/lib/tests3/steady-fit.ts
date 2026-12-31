// tests3-d: the chance-from-several-inputs fit (logistic regression) that cannot run away. For NEW register entries only.
// squeeze-v2.ts's fitLogisticMulti takes the full step every time and never looks at whether the error went up; published
// figures and frozen live weights rest on it, so it stays as it is. Same model, same rows, same penalty on the weights
// (none on the level). The differences: a step that makes the error worse is halved until it does not, and a fit that has
// not settled says so and gives no weights, so no chance can be worked out from it. Pure: no clock, no I/O.

export type FitGroup = { x: readonly number[]; n: number; y: number };
export type SteadyFit = {
  settled: true; a: number; w: number[]; steps: number; halvings: number; error: number;
} | { settled: false; why: string; steps: number };

export const STEADY: Readonly<{ l2: number; steps: number; halvings: number; tol: number }> = Object.freeze({ l2: 1, steps: 100, halvings: 40, tol: 1e-9 });

const chance = (z: number) => (z >= 0 ? 1 / (1 + Math.exp(-z)) : Math.exp(z) / (1 + Math.exp(z)));
/** ln(1 + e^z) without overflow. */
const soft = (z: number) => (z > 0 ? z + Math.log1p(Math.exp(-z)) : Math.log1p(Math.exp(z)));

/** The figure the fit makes as small as it can: how badly the chances miss, plus the penalty on large weights. */
export function fitError(groups: readonly FitGroup[], beta: readonly number[], l2: number = STEADY.l2): number {
  let e = 0;
  for (let j = 1; j < beta.length; j++) e += (l2 * beta[j] * beta[j]) / 2;
  for (const g of groups) {
    let z = beta[0];
    for (let j = 1; j < beta.length; j++) z += beta[j] * g.x[j - 1];
    e += g.n * soft(z) - g.y * z;
  }
  return e;
}

export function steadyFit(groups: readonly FitGroup[], opts: Partial<typeof STEADY> = {}): SteadyFit {
  const { l2, steps, halvings, tol } = { ...STEADY, ...opts };
  const no = (why: string, at = 0): SteadyFit => ({ settled: false, why, steps: at });
  const N = groups.reduce((s, g) => s + g.n, 0), Y = groups.reduce((s, g) => s + g.y, 0), k = groups[0]?.x.length ?? 0, d = k + 1;
  if (!(N > 0)) return no("no rows");
  if (!(Y > 0 && Y < N)) return no("every row ended the same way, so there is no chance to fit");
  if (groups.some((g) => g.x.length !== k || !g.x.every(Number.isFinite))) return no("an input is missing");
  let beta = new Array<number>(d).fill(0), halved = 0;
  beta[0] = Math.log(Y / (N - Y));
  let error = fitError(groups, beta, l2);
  for (let it = 1; it <= steps; it++) {
    const g = new Array<number>(d).fill(0), H = Array.from({ length: d }, () => new Array<number>(d + 1).fill(0));
    for (let j = 1; j < d; j++) { g[j] = -l2 * beta[j]; H[j][j] = l2; }
    for (const r of groups) {
      let z = beta[0];
      for (let j = 1; j < d; j++) z += beta[j] * r.x[j - 1];
      const p = chance(z), miss = r.y - r.n * p, v = r.n * p * (1 - p);
      for (let i = 0; i < d; i++) {
        const xi = i ? r.x[i - 1] : 1;
        g[i] += miss * xi;
        for (let j = i; j < d; j++) H[i][j] += v * xi * (j ? r.x[j - 1] : 1);
      }
    }
    for (let i = 0; i < d; i++) { for (let j = 0; j < i; j++) H[i][j] = H[j][i]; H[i][d] = g[i]; }
    const step = solved(H);
    if (!step) return no("the inputs say the same thing twice, so the weights cannot be told apart", it);
    // How much better the error can still get. Settled when that is nothing against the error itself.
    const left = step.reduce((s, x, j) => s + x * g[j], 0) / 2;
    if (!Number.isFinite(left)) return no("the figures ran out of range", it);
    if (Math.max(...step.map(Math.abs)) < tol || left <= 1e-14 * error) return { settled: true, a: beta[0], w: beta.slice(1), steps: it, halvings: halved, error };
    let t = 1, tries = 0;
    for (; ; t /= 2, tries++) {
      const next = beta.map((b, j) => b + t * step[j]), e = fitError(groups, next, l2);
      if (e <= error + 1e-13 * error) { beta = next; error = Math.min(e, error); break; }
      if (tries >= halvings) return no("no step made the error smaller", it);
    }
    halved += tries;
  }
  return no(`still moving after ${steps} steps`, steps);
}

/** Gaussian elimination with the largest pivot; the last column holds the right-hand side. */
function solved(M: number[][]): number[] | null {
  const n = M.length;
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (!(Math.abs(M[p][c]) > 1e-10)) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) if (r !== c) {
      const f = M[r][c] / M[c][c];
      if (f) for (let j = c; j <= n; j++) M[r][j] -= f * M[c][j];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}

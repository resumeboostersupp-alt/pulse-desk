// A stock's factor tilt (owner 2026-12-07, "upgrade each info with each stock picker and asset"): how its daily
// returns have lined up with the Fama-French factors over its last 252 trading days, by an ordinary least-squares
// regression of the stock's daily return on the factors' daily returns, with a constant.
//
// Factors: market over cash (Mkt-RF), small less big (SMB), value less growth (HML), profitable less unprofitable
// (RMW), cautious less aggressive investment (CMA) and momentum (Mom), the daily files the site already keeps
// (kv feed:french-factors, outside/french-factors.ts). When the five-factor columns are missing the regression falls
// back to market, size, value and momentum. The risk-free rate is not kept with the factors, so the stock's own daily
// return is used rather than its return over cash; the bill rate barely moves within a year, so the constant takes it
// up and the slopes are unchanged to well under a hundredth.
//
// Pure: no requests, no database. CONTEXT ONLY: nothing here feeds a pick, a rank, a score, a flag or a size, and no
// tilt has been tested on this site as a sign of where a price goes.
import type { FactorId, FactorRow } from "./outside/french-factors.ts";

export const TILT_WINDOW = 252;
export const TILT_MIN_DAYS = 120;
export const UNTESTED_LINE = "Untested — shown as context, not used in any pick.";

/** The factors in the full model, in order, and the fallback when the five-factor columns are missing. */
export const TILT_FACTORS: FactorId[] = ["Mkt-RF", "SMB", "HML", "RMW", "CMA", "Mom"];
export const TILT_FACTORS_4: FactorId[] = ["Mkt-RF", "SMB", "HML", "Mom"];

export type Tilt = {
  /** Slope on each factor in the model; a factor not in the model is null. */
  beta: Record<FactorId, number | null>;
  /** The constant (daily). */
  alpha: number;
  r2: number;
  /** Returns used, and the first and last day of the window. */
  n: number;
  from: string;
  to: string;
  factors: FactorId[];
};

/**
 * Least squares: the b that minimises |y - Xb|, from the normal equations solved by Gaussian elimination with partial
 * pivoting. Null when the columns are not independent (a factor constant over the window, too few rows).
 */
export function ols(X: number[][], y: number[]): number[] | null {
  const n = X.length;
  const k = X[0]?.length ?? 0;
  if (!k || n < k || y.length !== n) return null;
  const A = Array.from({ length: k }, () => new Array<number>(k + 1).fill(0));
  for (let r = 0; r < n; r++) {
    const row = X[r];
    for (let i = 0; i < k; i++) {
      const xi = row[i];
      for (let j = i; j < k; j++) A[i][j] += xi * row[j];
      A[i][k] += xi * y[r];
    }
  }
  for (let i = 0; i < k; i++) for (let j = 0; j < i; j++) A[i][j] = A[j][i];
  // Scale-aware singularity test: a pivot tiny against the matrix's own size means dependent columns.
  const scale = Math.max(...A.map((r) => Math.max(...r.slice(0, k).map(Math.abs))), 0);
  if (!(scale > 0)) return null;
  for (let c = 0; c < k; c++) {
    let p = c;
    for (let r = c + 1; r < k; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    if (Math.abs(A[p][c]) < scale * 1e-12) return null;
    if (p !== c) [A[p], A[c]] = [A[c], A[p]];
    for (let r = c + 1; r < k; r++) {
      const f = A[r][c] / A[c][c];
      if (!f) continue;
      for (let j = c; j <= k; j++) A[r][j] -= f * A[c][j];
    }
  }
  const b = new Array<number>(k).fill(0);
  for (let i = k - 1; i >= 0; i--) {
    let s = A[i][k];
    for (let j = i + 1; j < k; j++) s -= A[i][j] * b[j];
    b[i] = s / A[i][i];
  }
  return b.every(Number.isFinite) ? b : null;
}

/**
 * Daily returns matched to the factor calendar: a return from one close to the next counts only when the two closes
 * fall on consecutive days of the factor files (a missing close would otherwise make a two-day return look like one).
 * Closes are [day "YYYY-MM-DD", close]; any order; non-positive or non-finite closes are ignored.
 */
export function matchedReturns(closes: ReadonlyArray<readonly [string, number]>, factors: readonly FactorRow[]): Array<{ d: string; r: number; f: FactorRow }> {
  const index = new Map<string, number>();
  factors.forEach((f, i) => index.set(f.d, i));
  const byDay = new Map<string, number>();
  for (const [d, c] of closes) if (typeof d === "string" && Number.isFinite(c) && c > 0) byDay.set(d.slice(0, 10), c);
  const days = [...byDay.keys()].filter((d) => index.has(d)).sort();
  const out: Array<{ d: string; r: number; f: FactorRow }> = [];
  for (let i = 1; i < days.length; i++) {
    const a = index.get(days[i - 1])!;
    const b = index.get(days[i])!;
    if (b !== a + 1) continue;
    out.push({ d: days[i], r: byDay.get(days[i])! / byDay.get(days[i - 1])! - 1, f: factors[b] });
  }
  return out;
}

const complete = (f: FactorRow, ids: FactorId[]) => ids.every((id) => typeof f[id] === "number" && Number.isFinite(f[id] as number));

/**
 * The regression over the last `window` matched returns. Null ("–" on the page) when fewer than `min` returns line
 * up with complete factor days, or the regression cannot be solved.
 */
export function factorTilt(closes: ReadonlyArray<readonly [string, number]>, factors: readonly FactorRow[] | null | undefined, window = TILT_WINDOW, min = TILT_MIN_DAYS): Tilt | null {
  if (!factors?.length) return null;
  const matched = matchedReturns(closes, factors);
  for (const ids of [TILT_FACTORS, TILT_FACTORS_4]) {
    const rows = matched.filter((m) => complete(m.f, ids)).slice(-window);
    if (rows.length < min) continue;
    const X = rows.map((m) => [1, ...ids.map((id) => m.f[id] as number)]);
    const y = rows.map((m) => m.r);
    const b = ols(X, y);
    if (!b) continue;
    const mean = y.reduce((a, v) => a + v, 0) / y.length;
    let ssr = 0;
    let sst = 0;
    rows.forEach((_, i) => {
      const fit = X[i].reduce((a, x, j) => a + x * b[j], 0);
      ssr += (y[i] - fit) ** 2;
      sst += (y[i] - mean) ** 2;
    });
    const beta = Object.fromEntries(TILT_FACTORS.map((id) => [id, null])) as Record<FactorId, number | null>;
    ids.forEach((id, j) => (beta[id] = b[j + 1]));
    return { beta, alpha: b[0], r2: sst > 0 ? Math.max(0, 1 - ssr / sst) : 0, n: rows.length, from: rows[0].d, to: rows[rows.length - 1].d, factors: ids };
  }
  return null;
}

/** What the batch keeps per stock: slopes rounded to 3 places (market, size, value, profit, investment, momentum), R², n, window. */
export type TiltRow = { b: [number, number, number, number | null, number | null, number]; r2: number; n: number; from: string; to: string };

const r3 = (x: number) => Math.round(x * 1000) / 1000;
export function tiltRow(t: Tilt): TiltRow {
  const g = (id: FactorId) => (t.beta[id] == null ? null : r3(t.beta[id] as number));
  return { b: [g("Mkt-RF") ?? 0, g("SMB") ?? 0, g("HML") ?? 0, g("RMW"), g("CMA"), g("Mom") ?? 0], r2: Math.round(t.r2 * 100) / 100, n: t.n, from: t.from, to: t.to };
}

/** The leans worth naming: a slope of a quarter or more either way (a fifth for momentum, whose slopes run smaller). */
export function tiltLeans(row: Pick<TiltRow, "b">): Array<{ id: FactorId; word: string; short: string; plain: string }> {
  const [, smb, hml, rmw, cma, mom] = row.b;
  const out: Array<{ id: FactorId; word: string; short: string; plain: string }> = [];
  if (smb >= 0.25) out.push({ id: "SMB", word: "small-company", short: "small", plain: "small company" });
  else if (smb <= -0.25) out.push({ id: "SMB", word: "large-company", short: "large", plain: "large company" });
  if (hml >= 0.25) out.push({ id: "HML", word: "value", short: "value", plain: "cheap (value)" });
  else if (hml <= -0.25) out.push({ id: "HML", word: "growth", short: "growth", plain: "growth" });
  if (mom >= 0.2) out.push({ id: "Mom", word: "high-momentum", short: "mom+", plain: "rising trend" });
  else if (mom <= -0.2) out.push({ id: "Mom", word: "low-momentum (recent losers)", short: "mom−", plain: "falling trend" });
  if (rmw != null && rmw >= 0.25) out.push({ id: "RMW", word: "high-profit", short: "profit+", plain: "profitable" });
  else if (rmw != null && rmw <= -0.25) out.push({ id: "RMW", word: "low-profit", short: "profit−", plain: "low profit" });
  if (cma != null && cma >= 0.25) out.push({ id: "CMA", word: "slow-investing", short: "cautious", plain: "invests cautiously" });
  else if (cma != null && cma <= -0.25) out.push({ id: "CMA", word: "fast-investing", short: "aggressive", plain: "invests heavily" });
  return out;
}

const signed = (x: number | null, d = 2) => (x == null ? "–" : `${x >= 0 ? "+" : "−"}${Math.abs(x).toFixed(d)}`);

/** Plain words, e.g. "Moves 1.3x the market; leans small-company and high-momentum." */
export function tiltWords(row: Pick<TiltRow, "b">): string {
  const mkt = row.b[0];
  const first = mkt < 0 ? `Has moved against the market (${mkt.toFixed(2)}x)` : mkt < 0.2 ? `Has barely moved with the market (${mkt.toFixed(2)}x)` : `Moves ${mkt.toFixed(1)}x the market`;
  const leans = tiltLeans(row).map((l) => l.word);
  if (!leans.length) return `${first}; no strong lean on size, value, momentum, profitability or investment.`;
  const list = leans.length === 1 ? leans[0] : `${leans.slice(0, -1).join(", ")} and ${leans[leans.length - 1]}`;
  return `${first}; leans ${list}.`;
}

/** The chip's short text in plain words, e.g. "moves 1.3× the market · small company · rising trend". */
export function tiltChipText(row: Pick<TiltRow, "b">): string {
  const mkt = row.b[0];
  const first = mkt < 0 ? "moves against the market" : mkt < 0.2 ? "barely follows the market" : `moves ${mkt.toFixed(1)}× the market`;
  return [first, ...tiltLeans(row).slice(0, 2).map((l) => l.plain)].join(" · ");
}

/** The chip's hover text: every figure, the window and the as-of, and the untested line. */
export function tiltTitle(row: TiltRow, asOf: string | null): string {
  const [mkt, smb, hml, rmw, cma, mom] = row.b;
  return [
    tiltWords(row),
    `Market beta ${mkt.toFixed(2)}, size (small less big) ${signed(smb)}, value (cheap less dear) ${signed(hml)}, momentum ${signed(mom)}${rmw != null ? `, profitability ${signed(rmw)}` : ""}${cma != null ? `, investment ${signed(cma)}` : ""}.`,
    `R² ${row.r2.toFixed(2)}: the factors line up with ${Math.round(row.r2 * 100)}% of its daily moves.`,
    `Window: ${row.n} trading days, ${row.from} to ${row.to}${asOf ? `; worked out ${asOf}` : ""}. Fama-French daily factors (Kenneth R. French data library), which run one to two months behind.`,
    UNTESTED_LINE,
  ].join("\n");
}

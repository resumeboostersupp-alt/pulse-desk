// Option prices and implied volatility with early exercise (math fix 2026-12-07). US stock options are AMERICAN: the
// holder may exercise any day, which makes a put (and a call on a dividend payer) worth more than the European
// Black-Scholes price. Backing an implied volatility out of an American put's quote with the European formula reads
// the early-exercise premium as extra volatility, so deep in-the-money puts showed too high an IV. Here:
//   - Cox-Ross-Rubinstein binomial tree (CRR_STEPS = 200 steps; the price at each node is the larger of holding and
//     exercising) for American options, with a continuous dividend yield q where one is known (0 otherwise);
//   - the European Black-Scholes-Merton price (with q) for European-style options: cash-settled index options such as
//     SPX, NDX, RUT and VIX (EUROPEAN_INDEX), and for an American call with no dividend, where early exercise is
//     never worth it and the two prices are equal (Merton 1973), which also keeps the solver fast.
// Pure: no imports. Accuracy: 200 CRR steps price an at-the-money option to within about 0.1-0.3% of the limit, well
// inside a quote's bid-ask spread.

export const CRR_STEPS = 200;
/** Cash-settled, European-style index options (the rest of the US listed market is American). */
export const EUROPEAN_INDEX: ReadonlySet<string> = new Set(["SPX", "SPXW", "XSP", "NDX", "NDXP", "XND", "RUT", "RUTW", "MRUT", "VIX", "VIXW", "DJX", "XEO"]);
export type ExerciseStyle = "american" | "european";
/** The exercise style of a root symbol: European for the cash-settled indexes above, American for everything else. */
export const styleOf = (symbol: string | null | undefined): ExerciseStyle => (symbol && EUROPEAN_INDEX.has(symbol.toUpperCase().replace(/^\^/, "")) ? "european" : "american");

function cdf(x: number): number {
  // Abramowitz and Stegun 7.1.26 through erf (absolute error below 1.5e-7).
  const s = x < 0 ? -1 : 1;
  const z = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * z);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-z * z);
  return 0.5 * (1 + s * y);
}

/** Black-Scholes-Merton European price with a continuous dividend yield q. */
export function europeanPrice(type: "C" | "P", spot: number, strike: number, years: number, vol: number, rate: number, q = 0): number {
  if (!(years > 0) || !(vol > 0)) return Math.max(0, type === "C" ? spot - strike : strike - spot);
  const sq = vol * Math.sqrt(years);
  const d1 = (Math.log(spot / strike) + (rate - q + (vol * vol) / 2) * years) / sq;
  const d2 = d1 - sq;
  const dq = Math.exp(-q * years);
  const dr = Math.exp(-rate * years);
  return type === "C" ? spot * dq * cdf(d1) - strike * dr * cdf(d2) : strike * dr * cdf(-d2) - spot * dq * cdf(-d1);
}

/** Cox-Ross-Rubinstein American price: up u = e^(vol sqrt(dt)), down 1/u, risk-neutral p = (e^((r-q)dt) - d)/(u - d). */
export function americanPrice(type: "C" | "P", spot: number, strike: number, years: number, vol: number, rate: number, q = 0, steps = CRR_STEPS): number {
  const intrinsic = (s: number) => Math.max(0, type === "C" ? s - strike : strike - s);
  if (!(years > 0) || !(vol > 0)) return intrinsic(spot);
  const n = Math.max(1, Math.round(steps));
  const dt = years / n;
  const u = Math.exp(vol * Math.sqrt(dt));
  const d = 1 / u;
  const disc = Math.exp(-rate * dt);
  const p = (Math.exp((rate - q) * dt) - d) / (u - d);
  if (!(p > 0 && p < 1)) return NaN;
  const v = new Float64Array(n + 1);
  // Node i at step k has price spot * u^(k - 2i).
  for (let i = 0; i <= n; i++) v[i] = intrinsic(spot * Math.pow(u, n - 2 * i));
  for (let k = n - 1; k >= 0; k--) {
    let s = spot * Math.pow(u, k);
    const d2 = d * d;
    for (let i = 0; i <= k; i++) {
      const hold = disc * (p * v[i] + (1 - p) * v[i + 1]);
      const ex = intrinsic(s);
      v[i] = hold > ex ? hold : ex;
      s *= d2;
    }
  }
  return v[0];
}

/** The price under the style: European BSM, or CRR American (an American call with q <= 0 is priced as European, equal by Merton). */
export function optionPrice(type: "C" | "P", spot: number, strike: number, years: number, vol: number, rate: number, q = 0, style: ExerciseStyle = "american"): number {
  if (style === "european" || (type === "C" && q <= 0)) return europeanPrice(type, spot, strike, years, vol, rate, q);
  return americanPrice(type, spot, strike, years, vol, rate, q);
}

/**
 * Implied volatility from an option's price under its exercise style, rounded to 4 decimals. Null when the price is
 * outside what volatilities from 1% to 500% give (including a price at or below the exercise value, which has no
 * time value to read a volatility from). Solved by the Illinois false-position method on price(vol) - price, which
 * converges in a handful of tree evaluations because price rises smoothly with volatility.
 */
export function impliedVolStyled(type: "C" | "P", price: number, spot: number, strike: number, days: number, rate: number, q = 0, style: ExerciseStyle = "american"): number | null {
  if (!(price > 0 && spot > 0 && strike > 0 && days >= 1)) return null;
  const years = days / 365;
  const f = (vol: number) => optionPrice(type, spot, strike, years, vol, rate, q, style) - price;
  let a = 0.01;
  let b = 5;
  let fa = f(a);
  let fb = f(b);
  if (!Number.isFinite(fa) || !Number.isFinite(fb) || fa > 0 || fb < 0) return null;
  if (fa === 0) return a;
  let side = 0;
  let c = a;
  for (let i = 0; i < 100; i++) {
    c = (a * fb - b * fa) / (fb - fa);
    const fc = f(c);
    if (!Number.isFinite(fc)) return null;
    if (Math.abs(fc) < 1e-7 * Math.max(1, price) || b - a < 1e-6) break;
    if (fc * fb > 0) {
      b = c;
      fb = fc;
      if (side === -1) fa /= 2;
      side = -1;
    } else {
      a = c;
      fa = fc;
      if (side === 1) fb /= 2;
      side = 1;
    }
  }
  return Math.round(c * 10_000) / 10_000;
}

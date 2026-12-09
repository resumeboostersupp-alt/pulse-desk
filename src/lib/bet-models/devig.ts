// Taking a bookmaker's margin out of its odds, three ways. The proportional way (scale 1/odds to add up to 1) is what
// the site's readers do today; the power way passed the site's own test (2026-12-02-devig-method) and is the procedure
// registered for 2026-12-08-sig-05; Shin's way models the margin as protection against informed bettors and moves
// long shots most. All three agree on an even line and differ by a point or two on a lopsided one. Pure.

const ok = (decimals: number[]) => decimals.length >= 2 && decimals.every((d) => Number.isFinite(d) && d > 1);

/** 1/odds scaled to add up to 1. */
export function proportional(decimals: number[]): number[] | null {
  if (!ok(decimals)) return null;
  const inv = decimals.map((d) => 1 / d);
  const sum = inv.reduce((s, x) => s + x, 0);
  return sum >= 1 && sum <= 1.25 ? inv.map((x) => x / sum) : null;
}

/** p_i = (1/o_i)^k with k found so the chances add up to 1 (any number of sides). */
export function power(decimals: number[]): number[] | null {
  if (!ok(decimals)) return null;
  const inv = decimals.map((d) => 1 / d);
  const sum = inv.reduce((s, x) => s + x, 0);
  if (sum < 1 || sum > 1.25) return null;
  const f = (k: number) => inv.reduce((s, x) => s + Math.pow(x, k), 0) - 1;
  let lo = 1;
  let hi = 2;
  while (f(hi) > 0 && hi < 64) hi *= 2;
  if (f(hi) > 0) return null;
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2;
    if (f(mid) > 0) lo = mid;
    else hi = mid;
  }
  const out = inv.map((x) => Math.pow(x, (lo + hi) / 2));
  const s = out.reduce((a, b) => a + b, 0);
  return out.map((x) => x / s);
}

/**
 * Shin (1993): p_i = (sqrt(z² + 4(1-z) q_i² / B) - z) / (2(1-z)) with q_i = 1/o_i, B their sum, and z (the share of
 * informed money) found so the chances add up to 1.
 */
export function shin(decimals: number[]): { p: number[]; z: number } | null {
  if (!ok(decimals)) return null;
  const q = decimals.map((d) => 1 / d);
  const B = q.reduce((s, x) => s + x, 0);
  if (B < 1 || B > 1.25) return null;
  const at = (z: number) => q.map((x) => (Math.sqrt(z * z + (4 * (1 - z) * x * x) / B) - z) / (2 * (1 - z)));
  const f = (z: number) => at(z).reduce((s, x) => s + x, 0) - 1;
  let lo = 0;
  let hi = 0.4;
  if (f(lo) <= 0) return { p: at(0).map((x, _, a) => x / a.reduce((s, y) => s + y, 0)), z: 0 };
  if (f(hi) > 0) return null;
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2;
    if (f(mid) > 0) lo = mid;
    else hi = mid;
  }
  const z = (lo + hi) / 2;
  return { p: at(z), z };
}

/** The middle value. */
export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * The registered sig-05 consensus for one side: each book's power-method chance, then the median across books.
 * Null with fewer than `minBooks` usable books. `books` holds each book's decimal odds for every side, same order.
 */
export function powerMedian(books: number[][], side: number, minBooks = 5): { p: number; low: number; high: number; books: number } | null {
  const ps: number[] = [];
  for (const b of books) {
    const p = power(b);
    if (p && p[side] != null) ps.push(p[side]);
  }
  const m = median(ps);
  if (m == null || ps.length < minBooks) return null;
  return { p: m, low: Math.min(...ps), high: Math.max(...ps), books: ps.length };
}

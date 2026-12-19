// The scorer of register entry 2026-12-19-sources2-onchain-history (sources2 round 2): whether bitcoin's and ether's
// 30-day net exchange outflow (share of market value) and MVRV ranked the next 30 days' return, by Spearman rank
// correlation per coin, combined across the coins (Stouffer, weighted by sqrt(n - 3)). Every rule is the entry's, fixed
// before any outcome. Used by scripts/backtest-onchain-history.mjs; pure (no network, no clock).

export const REGISTER_ID = "2026-12-19-sources2-onchain-history";
export const ORIGIN = "2010-07-18";
export const END = "2026-12-17";
export const DEV_END = "2022-12-31";
export const HELD_START = "2023-01-01";
export const STEP = 30;
export const HORIZON = 30;
export const FLOW_WINDOW = 30;
export const Z_BAR = 2.24;
export const MIN_HELD = 30;
export const MIN_ASSET_N = 10;
export const PLACEBO_DRAWS = 500;
export const SEED = 20261219;

export type HistDay = { day: string; price: number | null; cap: number | null; mvrv: number | null; inUsd: number | null; outUsd: number | null };
export type Sample = { day: string; m1: number; m2: number; r: number };
export type Member = "m1" | "m2";
export const EXPECTED_SIGN: Record<Member, 1 | -1> = { m1: 1, m2: -1 };

const DAY = 86_400_000;
const dayNum = (iso: string) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / DAY);
const isoOf = (n: number) => new Date(n * DAY).toISOString().slice(0, 10);

/** Sample days of one coin, in the entry's phase (`phase` 0 is the judged one; 1..29 are reported only). Pure. */
export function samplesOf(days: readonly HistDay[], phase = 0): Sample[] {
  const by = new Map(days.map((d) => [d.day, d]));
  const ok = (d: HistDay | undefined): d is HistDay => !!d && d.price != null && d.cap != null && d.mvrv != null && d.inUsd != null && d.outUsd != null;
  const sorted = [...days].sort((a, b) => a.day.localeCompare(b.day));
  const firstFull = sorted.find((d) => ok(d));
  if (!firstFull) return [];
  const origin = dayNum(ORIGIN);
  const end = dayNum(END);
  const out: Sample[] = [];
  for (let n = dayNum(firstFull.day) + FLOW_WINDOW - 1; n + HORIZON + 1 <= end; n++) {
    if ((((n - origin - phase) % STEP) + STEP) % STEP !== 0) continue;
    const d = by.get(isoOf(n));
    const entry = by.get(isoOf(n + 1));
    const exit = by.get(isoOf(n + HORIZON + 1));
    if (!ok(d) || !entry?.price || !exit?.price) continue;
    let net = 0;
    let whole = true;
    for (let k = 0; k < FLOW_WINDOW; k++) {
      const w = by.get(isoOf(n - k));
      if (!ok(w)) {
        whole = false;
        break;
      }
      net += w.outUsd! - w.inUsd!;
    }
    if (!whole || !(d.cap! > 0)) continue;
    out.push({ day: d.day, m1: net / d.cap!, m2: d.mvrv!, r: Math.log(exit.price / entry.price) });
  }
  return out;
}

/** Average ranks (ties share the mean rank). Pure. */
export function ranks(xs: readonly number[]): number[] {
  const idx = xs.map((x, i) => [x, i] as const).sort((a, b) => a[0] - b[0]);
  const out = new Array<number>(xs.length);
  for (let i = 0; i < idx.length; ) {
    let j = i;
    while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
    for (let k = i; k <= j; k++) out[idx[k][1]] = (i + j) / 2 + 1;
    i = j + 1;
  }
  return out;
}

/** Spearman rank correlation, or null below 3 pairs or with no spread. Pure. */
export function spearman(x: readonly number[], y: readonly number[]): number | null {
  const n = x.length;
  if (n < 3 || y.length !== n) return null;
  const rx = ranks(x);
  const ry = ranks(y);
  const mx = rx.reduce((a, b) => a + b, 0) / n;
  const my = ry.reduce((a, b) => a + b, 0) / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (rx[i] - mx) * (ry[i] - my);
    sxx += (rx[i] - mx) ** 2;
    syy += (ry[i] - my) ** 2;
  }
  return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : null;
}

export type AssetStat = { asset: string; n: number; ic: number | null };

/** The combined Z over coins with n >= MIN_ASSET_N: sum(atanh(IC) * (n - 3)) / sqrt(sum(n - 3)). Pure. */
export function combinedZ(stats: readonly AssetStat[]): number | null {
  const use = stats.filter((s) => s.n >= MIN_ASSET_N && s.ic != null && Math.abs(s.ic) < 1);
  if (!use.length) return null;
  const num = use.reduce((a, s) => a + Math.atanh(s.ic!) * (s.n - 3), 0);
  const den = Math.sqrt(use.reduce((a, s) => a + (s.n - 3), 0));
  return den > 0 ? num / den : null;
}

/** A seeded generator (mulberry32). Pure. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const inDev = (s: Sample) => s.day <= DEV_END;
export const inHeld = (s: Sample) => s.day >= HELD_START;

export type SplitStat = { assets: AssetStat[]; n: number; z: number | null; signedZ: number | null; pass: boolean };

/** One member on one split. Pure. */
export function splitStat(byAsset: Record<string, Sample[]>, member: Member, keep: (s: Sample) => boolean): SplitStat {
  const assets = Object.entries(byAsset).map(([asset, list]) => {
    const s = list.filter(keep);
    return { asset, n: s.length, ic: spearman(s.map((x) => x[member]), s.map((x) => x.r)) };
  });
  const z = combinedZ(assets);
  const signedZ = z == null ? null : z * EXPECTED_SIGN[member];
  return { assets, n: assets.reduce((a, s) => a + s.n, 0), z, signedZ, pass: signedZ != null && signedZ >= Z_BAR };
}

/** The share of shuffled draws whose signed Z is at or above the observed one. Pure. */
export function placeboShare(byAsset: Record<string, Sample[]>, member: Member, keep: (s: Sample) => boolean, observed: number | null, draws = PLACEBO_DRAWS, seed = SEED): number | null {
  if (observed == null) return null;
  const next = rng(seed);
  let hit = 0;
  for (let d = 0; d < draws; d++) {
    const shuffled: Record<string, Sample[]> = {};
    for (const [asset, list] of Object.entries(byAsset)) {
      const s = list.filter(keep);
      const vals = s.map((x) => x[member]);
      for (let i = vals.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [vals[i], vals[j]] = [vals[j], vals[i]];
      }
      shuffled[asset] = s.map((x, i) => ({ ...x, [member]: vals[i] }));
    }
    const z = splitStat(shuffled, member, () => true).signedZ;
    if (z != null && z >= observed) hit++;
  }
  return hit / draws;
}

/** The verdict word by the entry's rule. Pure. */
export function verdictOf(m: Record<Member, { dev: SplitStat; held: SplitStat }>): "PASS" | "DID NOT PASS" | "TOO FEW" {
  if (m.m1.held.n < MIN_HELD) return "TOO FEW";
  return (["m1", "m2"] as const).some((k) => m[k].dev.pass && m[k].held.pass) ? "PASS" : "DID NOT PASS";
}

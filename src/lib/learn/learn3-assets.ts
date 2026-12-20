// learn3 item 4: the 12-month trend rule per asset class (register 2026-12-20-learn3-asset-trend). Pure: no I/O.
// scripts/learn3-assets.mjs reads the cached charts and writes src/lib/learn/learn3-assets-results.ts.
import { nw } from "./learn2.ts";

export const ASSET_TREND_ID = "2026-12-20-learn3-asset-trend";

export type ClassId = "fx" | "commodity" | "crypto";
export const CLASSES: ReadonlyArray<{ id: ClassId; name: string; markets: readonly string[]; rt: number; heldFrom: string; heldTo: string }> = [
  { id: "fx", name: "Currencies", markets: ["EURUSD=X", "GBPUSD=X", "AUDUSD=X", "NZDUSD=X", "JPY=X", "USDCAD=X", "USDCHF=X"], rt: 0.0005, heldFrom: "2013-01", heldTo: "2026-11" },
  { id: "commodity", name: "Commodity funds", markets: ["DBC", "USO", "GLD"], rt: 0.001, heldFrom: "2013-01", heldTo: "2026-11" },
  { id: "crypto", name: "Coins", markets: ["BTC-USD", "ETH-USD"], rt: 0.01, heldFrom: "2019-01", heldTo: "2026-11" },
];
export const TREND = { lookback: 12, volDays: 60, nwLag: 2, placeboPaths: 200, placeboSeed: 20261220, placeboMinShift: 13, placeboVoid: 0.07, minCloses: 300 } as const;

export type Daily = { id: string; d: readonly string[]; c: readonly number[] };

/** The last close of each calendar month, oldest first; the series' last calendar month (in progress) is left out. */
export function monthEnds(s: Daily): Array<{ month: string; i: number }> {
  const out: Array<{ month: string; i: number }> = [];
  for (let i = 0; i < s.d.length; i++) {
    const m = s.d[i].slice(0, 7);
    if (out.length && out[out.length - 1].month === m) out[out.length - 1].i = i;
    else out.push({ month: m, i });
  }
  out.pop();
  return out;
}

export const addMonths = (m: string, k: number): string => {
  const y = Number(m.slice(0, 4)), mo = Number(m.slice(5, 7)) - 1 + k;
  const yy = y + Math.floor(mo / 12), mm = ((mo % 12) + 12) % 12;
  return `${yy}-${String(mm + 1).padStart(2, "0")}`;
};

/** sd of the last n daily log returns ending at index i (null when fewer than n). */
export function dailySd(c: readonly number[], i: number, n: number): number | null {
  if (i - n < 0) return null;
  let s = 0, q = 0;
  for (let j = i - n + 1; j <= i; j++) { const x = Math.log(c[j] / c[j - 1]); s += x; q += x * x; }
  const v = q / n - (s / n) ** 2;
  return v > 0 ? Math.sqrt(v * (n / (n - 1))) : null;
}

/** One market's monthly frame: month -> close, the 12-month signal, the inverse-vol weight input and next month's return. */
export type MarketMonths = { id: string; months: string[]; sig: number[]; inv: Array<number | null>; next: Array<number | null> };

export function marketMonths(s: Daily): MarketMonths {
  const me = monthEnds(s);
  const at = new Map(me.map((x) => [x.month, x.i]));
  const months: string[] = [], sig: number[] = [], inv: Array<number | null> = [], next: Array<number | null> = [];
  for (const { month, i } of me) {
    const back = at.get(addMonths(month, -TREND.lookback));
    const fwd = at.get(addMonths(month, 1));
    months.push(month);
    const r12 = back != null ? s.c[i] / s.c[back] - 1 : NaN;
    sig.push(Number.isFinite(r12) ? (r12 > 0 ? 1 : r12 < 0 ? -1 : 0) : 0);
    const sd = dailySd(s.c, i, TREND.volDays);
    inv.push(sd ? 1 / sd : null);
    next.push(fwd != null ? s.c[fwd] / s.c[i] - 1 : null);
  }
  return { id: s.id, months, sig, inv, next };
}

export type ClassMonth = { month: string; gross: number; cost: number; net: number; hold: number; longShare: number; n: number; by: Record<string, number> };

/**
 * The class portfolio month by month (months where at least one market has a signal, a weight and a next return).
 * `sigOf(market index, month index)` lets the placebo swap in shifted signals.
 */
export function classMonths(ms: readonly MarketMonths[], rt: number, sigOf?: (k: number, j: number) => number): ClassMonth[] {
  const all = [...new Set(ms.flatMap((m) => m.months))].sort();
  const idx = ms.map((m) => new Map(m.months.map((x, j) => [x, j])));
  const prev = ms.map(() => 0);
  const out: ClassMonth[] = [];
  for (const month of all) {
    const live: Array<{ k: number; s: number; inv: number; r: number }> = [];
    ms.forEach((m, k) => {
      const j = idx[k].get(month);
      if (j == null) return;
      const s = sigOf ? sigOf(k, j) : m.sig[j];
      const inv = m.inv[j], r = m.next[j];
      if (s !== 0 && inv != null && r != null) live.push({ k, s, inv, r });
    });
    // positions not live this month are closed (s = 0) and pay for it
    const sNow = ms.map(() => 0);
    for (const x of live) sNow[x.k] = x.s;
    if (!live.length) { ms.forEach((_, k) => { prev[k] = 0; }); continue; }
    const tot = live.reduce((a, x) => a + x.inv, 0);
    let gross = 0, cost = 0, hold = 0, longShare = 0;
    const by: Record<string, number> = {};
    for (const x of live) {
      const w = x.inv / tot;
      const g = w * x.s * x.r, c = w * Math.abs(x.s - prev[x.k]) * (rt / 2);
      gross += g; cost += c; hold += w * x.r; if (x.s > 0) longShare += w;
      by[ms[x.k].id] = g - c;
    }
    ms.forEach((_, k) => { prev[k] = sNow[k]; });
    out.push({ month, gross, cost, net: gross - cost, hold, longShare, n: live.length, by });
  }
  return out;
}

export type TrendStat = { months: number; mean: number | null; t: number | null; annual: number | null };
export function stat(xs: readonly number[]): TrendStat {
  if (!xs.length) return { months: 0, mean: null, t: null, annual: null };
  const r = nw(xs, TREND.nwLag);
  return { months: xs.length, mean: r.mean, t: Number.isFinite(r.t) ? r.t : null, annual: r.mean * 12 };
}

export function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}
export function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** The placebo: the share of paths whose held-out t reaches 2 with every market's signals shifted by one offset. */
export function placebo(ms: readonly MarketMonths[], rt: number, inHeld: (month: string) => boolean): { paths: number; tOver2: number; share: number } {
  const nMin = Math.min(...ms.map((m) => m.sig.length));
  let over = 0;
  for (let p = 0; p < TREND.placeboPaths; p++) {
    const u = mulberry(fnv1a(`${TREND.placeboSeed}:${p}`))();
    const o = TREND.placeboMinShift + Math.floor(u * Math.max(1, nMin - 2 * TREND.placeboMinShift + 1));
    const rows = classMonths(ms, rt, (k, j) => { const n = ms[k].sig.length; return ms[k].sig[(j + o) % n]; });
    const st = stat(rows.filter((r) => inHeld(r.month)).map((r) => r.net));
    if ((st.t ?? -Infinity) >= 2) over++;
  }
  return { paths: TREND.placeboPaths, tOver2: over, share: over / TREND.placeboPaths };
}

/** The trend call a month-end close history gives today (for the live rating, used only after a pass). */
export function trendCall(s: Daily): { month: string; signal: number; r12: number } | null {
  const mm = marketMonths(s);
  const j = mm.months.length - 1;
  if (j < 0) return null;
  const me = monthEnds(s);
  const at = new Map(me.map((x) => [x.month, x.i]));
  const back = at.get(addMonths(mm.months[j], -TREND.lookback));
  if (back == null) return null;
  return { month: mm.months[j], signal: mm.sig[j], r12: s.c[me[j].i] / s.c[back] - 1 };
}

// sentiment4 stage d: the signal layer for stocks, coins, futures and currencies, built ONLY from sentiment3's daily
// records (estimates kind 'sentiment3-day': one record a session, written after the close and never rewritten, so every
// figure here is point in time). Pure. Adds what the records do not give by themselves:
//   buzz        counted stories in 7 days against the entity's OWN median over its earlier records (needs 3)
//   novelty     the share of the week's counted stories that are new since the previous close
//   dispersion  1 - |net fresh stance| / fresh count: 0 when every new story agrees, 1 when they cancel
//   indices     count-weighted mean media score by class and by sector, with N
//   movers      the biggest media-score changes against the record five sessions earlier, and the biggest buzz
//   IC          cross-sectional Spearman rank IC of a signal against graded excess returns, by horizon, with a
//               t over sessions, halves, turnover of the top fifth, and a long-short fifth spread net of costs
// Nothing here is a pick: every reading is "not tested yet" until 2026-12-14-sentiment4-asset-ic is judged.
import type { S3Class, S3Day, S3Outcome, S3Row } from "../sentiment3-day.ts";

export const SIGNALS_VERSION = 1;
export const SIG_RULE = Object.freeze({ usualMin: 3, buzzHigh: 2, minNames: 20, fifth: 0.2, passT: 2.4, minSessions: 60, cost: { e: 0.002, c: 0.004, f: 0.0005, x: 0.0005 } as Record<S3Class, number> });

export type Signal = { symbol: string; cls: S3Class; media: number | null; last7: number; usual7: number | null; buzz: number | null; novelty: number | null; dispersion: number | null; fresh: number; freshN: number };

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Signals for one record, with buzz against each entity's own earlier records (only records BEFORE rec.day count). */
export function signalsOf(rec: S3Day, earlier: readonly S3Day[]): Signal[] {
  const past = new Map<string, number[]>();
  for (const r of earlier) {
    if (r.skipped || r.day >= rec.day) continue;
    for (const row of r.rows) {
      if (!past.has(row[0])) past.set(row[0], []);
      past.get(row[0])!.push(row[4]);
    }
  }
  return rec.rows.map((row: S3Row) => {
    const [symbol, cls, media, , last7, , , , , fresh, freshN] = row;
    const hist = past.get(symbol) ?? [];
    const usual7 = hist.length >= SIG_RULE.usualMin ? median(hist) : null;
    return {
      symbol,
      cls,
      media,
      last7,
      usual7,
      buzz: usual7 == null ? null : last7 / Math.max(1, usual7),
      novelty: last7 > 0 ? Math.min(1, freshN / last7) : null,
      dispersion: freshN > 0 ? 1 - Math.abs(fresh) / freshN : null,
      fresh,
      freshN,
    };
  });
}

export type IndexRow = { key: string; n: number; stories: number; mood: number | null };

/** Count-weighted mean media score by class and by sector (stocks only); rows without a media score are left out. */
export function indicesOf(sig: readonly Signal[], sectorOf: (s: string) => string | null): { byClass: IndexRow[]; bySector: IndexRow[] } {
  const agg = (rows: Signal[], key: string): IndexRow => {
    const xs = rows.filter((r) => r.media != null && r.last7 > 0);
    const w = xs.reduce((a, r) => a + r.last7, 0);
    return { key, n: xs.length, stories: w, mood: w > 0 ? Math.round(xs.reduce((a, r) => a + (r.media as number) * r.last7, 0) / w) : null };
  };
  const classes: S3Class[] = ["e", "c", "f", "x"];
  const sectors = new Map<string, Signal[]>();
  for (const r of sig) {
    if (r.cls !== "e") continue;
    const s = sectorOf(r.symbol);
    if (!s) continue;
    if (!sectors.has(s)) sectors.set(s, []);
    sectors.get(s)!.push(r);
  }
  return {
    byClass: classes.map((c) => agg(sig.filter((r) => r.cls === c), c)),
    bySector: [...sectors.entries()].map(([k, rows]) => agg(rows, k)).filter((r) => r.n > 0).sort((a, b) => b.stories - a.stories),
  };
}

/** Biggest media-score moves against an earlier record, and the biggest buzz; n rows each. */
export function moversOf(sig: readonly Signal[], earlier: S3Day | null, n = 10): { mood: Array<Signal & { change: number }>; buzz: Signal[] } {
  const before = new Map((earlier?.rows ?? []).map((r) => [r[0], r[2]]));
  const mood = sig
    .flatMap((s) => {
      const b = before.get(s.symbol);
      return s.media != null && b != null ? [{ ...s, change: s.media - b }] : [];
    })
    .sort((a, b) => Math.abs(b.change) - Math.abs(a.change) || a.symbol.localeCompare(b.symbol))
    .slice(0, n);
  const buzz = sig.filter((s) => s.buzz != null && s.buzz >= SIG_RULE.buzzHigh).sort((a, b) => (b.buzz ?? 0) - (a.buzz ?? 0) || b.last7 - a.last7).slice(0, n);
  return { mood, buzz };
}

/** Average ranks (ties share their mean rank). */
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

export function spearman(a: readonly number[], b: readonly number[]): number | null {
  if (a.length < 3 || a.length !== b.length) return null;
  const ra = ranks(a);
  const rb = ranks(b);
  const n = a.length;
  const ma = ra.reduce((x, y) => x + y, 0) / n;
  const mb = rb.reduce((x, y) => x + y, 0) / n;
  let sab = 0, saa = 0, sbb = 0;
  for (let i = 0; i < n; i++) {
    sab += (ra[i] - ma) * (rb[i] - mb);
    saa += (ra[i] - ma) ** 2;
    sbb += (rb[i] - mb) ** 2;
  }
  return saa > 0 && sbb > 0 ? sab / Math.sqrt(saa * sbb) : null;
}

/** The three registered signals. S1 the media score; S2 fresh stance per new story (novelty: only since the last close); S3 the media score among names at 2x or more their usual coverage. */
export const SIGNAL_DEFS = {
  S1: (s: Signal) => s.media,
  S2: (s: Signal) => (s.freshN >= 2 ? s.fresh / s.freshN : null),
  S3: (s: Signal) => (s.buzz != null && s.buzz >= SIG_RULE.buzzHigh ? s.media : null),
} as const;
export type SignalId = keyof typeof SIGNAL_DEFS;

export type IcCell = { signal: SignalId; horizon: 5 | 20; sessions: number; meanIc: number | null; t: number | null; firstHalf: number | null; secondHalf: number | null; turnover: number | null; spreadNet: number | null; verdict: "too few to tell" | "passes" | "does not pass" };

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const tOf = (xs: number[]) => {
  if (xs.length < 3) return null;
  const m = mean(xs) as number;
  const sd = Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1));
  return sd > 0 ? (m / sd) * Math.sqrt(xs.length) : null;
};

/** One IC cell over graded records (stocks and funds, class e, the graded flag), in record order. */
export function icCell(days: ReadonlyArray<{ rec: S3Day; out: S3Outcome | null; sig: Signal[] }>, signal: SignalId, horizon: 5 | 20, cls: S3Class = "e"): IcCell {
  const ics: number[] = [];
  const spreads: number[] = [];
  const turns: number[] = [];
  let prevTop: Set<string> | null = null;
  for (const d of days) {
    if (!d.out) continue;
    const ret = horizon === 5 ? d.out.r5 : d.out.r20;
    const flags = new Map(d.rec.rows.map((r) => [r[0], r[11]]));
    const xs = d.sig.flatMap((s) => {
      const v = SIGNAL_DEFS[signal](s);
      const r = ret[s.symbol];
      return s.cls === cls && ((flags.get(s.symbol) ?? 0) & 1) && v != null && r != null && Number.isFinite(r) ? [{ s: s.symbol, v, r }] : [];
    });
    if (xs.length < SIG_RULE.minNames) continue;
    const ic = spearman(xs.map((x) => x.v), xs.map((x) => x.r));
    if (ic == null) continue;
    ics.push(ic);
    const sorted = [...xs].sort((a, b) => a.v - b.v || a.s.localeCompare(b.s));
    const k = Math.max(1, Math.floor(sorted.length * SIG_RULE.fifth));
    const top = sorted.slice(-k);
    const bottom = sorted.slice(0, k);
    const topSet = new Set(top.map((x) => x.s));
    const turnover = prevTop ? [...topSet].filter((s) => !prevTop!.has(s)).length / k : 1;
    if (prevTop) turns.push(turnover);
    prevTop = topSet;
    // Long the top fifth, short the bottom fifth; both sides pay a round trip on the share that turned over.
    spreads.push((mean(top.map((x) => x.r)) as number) - (mean(bottom.map((x) => x.r)) as number) - 2 * SIG_RULE.cost[cls] * turnover);
  }
  const half = Math.floor(ics.length / 2);
  const m = mean(ics);
  const t = tOf(ics);
  const h1 = mean(ics.slice(0, half));
  const h2 = mean(ics.slice(half));
  const net = mean(spreads);
  const verdict: IcCell["verdict"] = ics.length < SIG_RULE.minSessions ? "too few to tell" : m != null && m > 0 && t != null && t >= SIG_RULE.passT && (h1 ?? 0) > 0 && (h2 ?? 0) > 0 && (net ?? 0) > 0 ? "passes" : "does not pass";
  const r4 = (x: number | null) => (x == null ? null : Math.round(x * 10_000) / 10_000);
  return { signal, horizon, sessions: ics.length, meanIc: r4(m), t: t == null ? null : Math.round(t * 100) / 100, firstHalf: r4(h1), secondHalf: r4(h2), turnover: r4(mean(turns)), spreadNet: r4(net), verdict };
}

/** Every registered cell: three signals at 5 and 20 sessions (the decay curve is the 5 -> 20 change of each signal's IC). */
export function icReport(days: ReadonlyArray<{ rec: S3Day; out: S3Outcome | null }>): { at: string | null; cells: IcCell[] } {
  const withSig = days.map((d, i) => ({ ...d, sig: signalsOf(d.rec, days.slice(Math.max(0, i - 30), i).map((x) => x.rec)) }));
  const cells: IcCell[] = [];
  for (const s of Object.keys(SIGNAL_DEFS) as SignalId[]) for (const h of [5, 20] as const) cells.push(icCell(withSig, s, h));
  return { at: days.length ? days[days.length - 1].rec.day : null, cells };
}

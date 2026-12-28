// Squeeze-v2 (owner 2026-12-07: "We need to get better at the way we identify short squeezes accurately as well").
// Pure: the eleven parts (SETUP fuel vs IGNITION move under way), the multi-part walk-forward logistic, the stage
// badge, the live evidence parsers (Reg SHO threshold lists, the FINRA short-sale volume trend), and the forward
// record's arithmetic. No I/O, no clock. squeeze-v1 (src/lib/squeeze.ts) stays exactly as registered, beside it.
//
// Register entries: 2026-12-07-squeeze-v2-history (scored by scripts/backtest-squeeze-v2.mjs into
// src/lib/squeeze-v2-results.ts) and 2026-12-07-squeeze-v2-forward (written each session by squeeze.server.ts).
// Every definition below is the entries'. Evidence that history could not see (threshold lists, short-sale volume
// trend, LULD pauses, call surges) is shown live as context and is NOT in the v2 score.

import { mulberry32, nwSe, meanOf, sigmoid, brier, type TargetId, TARGETS } from "./squeeze.ts";
import { signedFixed } from "./signed-text.ts";

export const V2_HISTORY_ID = "2026-12-07-squeeze-v2-history";
export const V2_FORWARD_ID = "2026-12-07-squeeze-v2-forward";
export const V2_VERSION = "squeeze-v2";
export const V2_SEED = 20261209;
export const dash = "–";

/** The eleven parts in the model's order. SETUP = fuel present before a move; IGNITION = a move under way on the day. */
export const SETUP_KEYS = ["dtc", "siUp", "siJump", "dtcUp", "catalyst"] as const;
export const IGNITION_KEYS = ["above20", "rvol2in5", "up5", "brk20", "gap10", "up3"] as const;
export const PART_KEYS = [...SETUP_KEYS, ...IGNITION_KEYS] as const;
export type PartKey = (typeof PART_KEYS)[number];
export type V2Parts = Record<PartKey, number | null>;

export const PART_WORDS: Record<PartKey, string> = {
  dtc: "days to cover rank",
  siUp: "shares short rising vs the report before",
  siJump: "shares short up 20% or more vs the report before",
  dtcUp: "days to cover up vs the report before",
  catalyst: "an earnings date in the next 10 sessions",
  above20: "close above its 20-session average",
  rvol2in5: "a 2x volume day in the last 5 sessions",
  up5: "up 10% or more in 5 sessions",
  brk20: "close above the 20-session closing high on 2x volume",
  gap10: "opened 10% or more above the close before",
  up3: "three up closes in a row",
};

/** Thresholds fixed in the history entry. */
export const V2_LINES = Object.freeze({ siJump: 1.2, rvol: 2, rvolAvg: 50, high: 20, gap: 0.1, upDays: 3, setupDtc: 0.8, setupMin: 2, l2: 1.0, iters: 50 });

/** The days-to-cover rank as the model reads it: rounded to one decimal. */
export const dtcPart = (rank: number | null | undefined): number | null => (rank == null || !Number.isFinite(rank) ? null : Math.round(Math.max(0, Math.min(1, rank)) * 10) / 10);

const b = (x: boolean | null | undefined): number | null => (x == null ? null : x ? 1 : 0);

/** Close of t above every close of t-20..t-1, and volume of t at least 2x the mean of the 50 sessions before t. */
export function brk20At(close: readonly number[], volume: readonly number[] | null, t: number): boolean | null {
  if (t - V2_LINES.high < 0 || t > close.length - 1) return null;
  let hi = -Infinity;
  for (let k = t - V2_LINES.high; k < t; k++) if (close[k] > hi) hi = close[k];
  if (!(close[t] > hi)) return false;
  if (!volume || t - V2_LINES.rvolAvg < 0) return null;
  let s = 0;
  for (let k = t - V2_LINES.rvolAvg; k < t; k++) s += volume[k];
  const avg = s / V2_LINES.rvolAvg;
  return avg > 0 ? volume[t] >= V2_LINES.rvol * avg : null;
}

/** The same from 21+ closes and the newest bar's relative volume (the Under $10 digest's fields). */
export function brk20FromCloses(closes: readonly number[], rvolToday: number | null | undefined): boolean | null {
  const t = closes.length - 1;
  if (t - V2_LINES.high < 0) return null;
  let hi = -Infinity;
  for (let k = t - V2_LINES.high; k < t; k++) if (closes[k] > hi) hi = closes[k];
  if (!(closes[t] > hi)) return false;
  return rvolToday == null || !Number.isFinite(rvolToday) ? null : rvolToday >= V2_LINES.rvol;
}

/** Open of t at least 10% above the close of t-1. */
export function gap10At(open: readonly number[], close: readonly number[], t: number): boolean | null {
  if (t < 1 || t > close.length - 1 || !(close[t - 1] > 0) || !(open[t] > 0)) return null;
  return open[t] >= (1 + V2_LINES.gap) * close[t - 1];
}

/** The closes of t-2, t-1 and t each above the close before. */
export function up3At(close: readonly number[], t: number): boolean | null {
  if (t < V2_LINES.upDays || t > close.length - 1) return null;
  for (let k = t - V2_LINES.upDays + 1; k <= t; k++) if (!(close[k] > close[k - 1])) return false;
  return true;
}

/** The SETUP parts from a FINRA row and the report before. */
export function setupParts(a: { dtcRank: number | null; shares: number | null; previous: number | null; dtc: number | null; dtcBefore: number | null | undefined; priorRead: boolean; catalyst: boolean | null }): Pick<V2Parts, (typeof SETUP_KEYS)[number]> {
  const ok = a.shares != null && a.previous != null && a.previous > 0;
  return {
    dtc: dtcPart(a.dtcRank),
    siUp: ok ? b(a.shares! > a.previous!) : null,
    siJump: ok ? b(a.shares! >= V2_LINES.siJump * a.previous!) : null,
    // The history entry: no row in the report before counts 0. Live, no prior report stored at all: not read.
    dtcUp: !a.priorRead ? null : a.dtc == null ? null : a.dtcBefore == null ? 0 : b(a.dtc > a.dtcBefore),
    catalyst: b(a.catalyst),
  };
}

export const NO_PARTS: V2Parts = Object.fromEntries(PART_KEYS.map((k) => [k, null])) as V2Parts;

export function v2Scored(p: V2Parts): boolean {
  return PART_KEYS.every((k) => p[k] != null && Number.isFinite(p[k] as number));
}

export function missingV2(p: V2Parts): string[] {
  return PART_KEYS.filter((k) => p[k] == null).map((k) => PART_WORDS[k]);
}

export type StageBadge = "IGNITION" | "SETUP" | "NONE";

/** IGNITION = brk20 or gap10 or (up5 and rvol2in5); SETUP = not IGNITION and two or more of dtc >= 0.8, siUp, dtcUp, catalyst. Null when a needed part is unread. */
export function stageBadge(p: V2Parts): StageBadge | null {
  if (p.brk20 === 1 || p.gap10 === 1 || (p.up5 === 1 && p.rvol2in5 === 1)) return "IGNITION";
  const ign = [p.brk20, p.gap10, p.up5, p.rvol2in5];
  if (ign.some((x) => x == null)) return null;
  const setup = [p.dtc == null ? null : p.dtc >= V2_LINES.setupDtc, p.siUp == null ? null : p.siUp === 1, p.dtcUp == null ? null : p.dtcUp === 1, p.catalyst == null ? null : p.catalyst === 1];
  const on = setup.filter((x) => x === true).length;
  if (on >= V2_LINES.setupMin) return "SETUP";
  if (on + setup.filter((x) => x == null).length >= V2_LINES.setupMin) return null;
  return "NONE";
}

export const BADGE_WORDS: Record<StageBadge, string> = {
  IGNITION: "Ignition: a move is under way today (breakout on volume, a gap up, or up 10% in 5 sessions on 2x volume)",
  SETUP: "Setup: fuel is present (two or more of: days to cover in the top fifth, shares short rising, days to cover rising, earnings within 10 sessions), no move yet",
  NONE: "Neither: no ignition and too little fuel",
};

// ------------------------------------------------------------------ the model

export type V2Fit = { a: number; w: number[] };

/**
 * Multi-part logistic regression by Newton-Raphson on grouped rows ({x: part vector, n rows, y successes}). L2 on the
 * weights only (not the intercept). Solves the (k+1)x(k+1) system by Gaussian elimination with partial pivoting.
 */
export function fitLogisticMulti(groups: ReadonlyArray<{ x: readonly number[]; n: number; y: number }>, l2: number = V2_LINES.l2, iters: number = V2_LINES.iters): V2Fit {
  const k = groups[0]?.x.length ?? 0;
  const N = groups.reduce((s, g) => s + g.n, 0);
  const Y = groups.reduce((s, g) => s + g.y, 0);
  const beta = new Array<number>(k + 1).fill(0);
  if (N === 0) return { a: 0, w: beta.slice(1) };
  const p0 = Math.min(1 - 1e-9, Math.max(1e-9, Y / N));
  beta[0] = Math.log(p0 / (1 - p0));
  const d = k + 1;
  for (let it = 0; it < iters; it++) {
    const g = new Array<number>(d).fill(0);
    const H = Array.from({ length: d }, () => new Array<number>(d).fill(0));
    for (let j = 1; j < d; j++) {
      g[j] -= l2 * beta[j];
      H[j][j] += l2;
    }
    for (const grp of groups) {
      let z = beta[0];
      for (let j = 0; j < k; j++) z += beta[j + 1] * grp.x[j];
      const p = sigmoid(z);
      const r = grp.y - grp.n * p;
      const wgt = grp.n * p * (1 - p);
      g[0] += r;
      for (let j = 0; j < k; j++) g[j + 1] += r * grp.x[j];
      for (let i = 0; i < d; i++) {
        const xi = i === 0 ? 1 : grp.x[i - 1];
        if (xi === 0) continue;
        for (let j = i; j < d; j++) {
          const xj = j === 0 ? 1 : grp.x[j - 1];
          H[i][j] += wgt * xi * xj;
        }
      }
    }
    for (let i = 0; i < d; i++) for (let j = 0; j < i; j++) H[i][j] = H[j][i];
    const step = solve(H, g);
    if (!step) break;
    let max = 0;
    for (let j = 0; j < d; j++) {
      beta[j] += step[j];
      max = Math.max(max, Math.abs(step[j]));
    }
    if (max < 1e-9) break;
  }
  return { a: beta[0], w: beta.slice(1) };
}

function solve(A: number[][], bvec: number[]): number[] | null {
  const n = bvec.length;
  const M = A.map((row, i) => [...row, bvec[i]]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    if (!(Math.abs(M[piv][c]) > 1e-12)) return null;
    [M[c], M[piv]] = [M[piv], M[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      if (f === 0) continue;
      for (let j = c; j <= n; j++) M[r][j] -= f * M[c][j];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}

/** Groups rows with identical part vectors. `keep` filters rows; `ys` per row 0/1. */
export function groupRows(xs: ReadonlyArray<readonly number[]>, ys: ArrayLike<number>, keep?: (i: number) => boolean): Array<{ x: number[]; n: number; y: number }> {
  const m = new Map<string, { x: number[]; n: number; y: number }>();
  for (let i = 0; i < xs.length; i++) {
    if (keep && !keep(i)) continue;
    const key = xs[i].join(",");
    let g = m.get(key);
    if (!g) {
      g = { x: [...xs[i]], n: 0, y: 0 };
      m.set(key, g);
    }
    g.n++;
    g.y += ys[i];
  }
  return [...m.values()];
}

export const vectorOf = (p: V2Parts): number[] => PART_KEYS.map((k) => (p[k] ?? 0) as number);

export function linear(fit: V2Fit, x: readonly number[]): number {
  let z = fit.a;
  for (let j = 0; j < fit.w.length; j++) z += fit.w[j] * (x[j] ?? 0);
  return z;
}

export const predict = (fit: V2Fit, x: readonly number[]) => sigmoid(linear(fit, x));

/** The logit pushed by the SETUP parts and by the IGNITION parts (for the screen's two bars). */
export function split(fit: V2Fit, p: V2Parts): { setup: number; ignition: number } {
  let setup = 0;
  let ignition = 0;
  PART_KEYS.forEach((k, j) => {
    const v = (p[k] ?? 0) * (fit.w[j] ?? 0);
    if ((SETUP_KEYS as readonly string[]).includes(k)) setup += v;
    else ignition += v;
  });
  return { setup, ignition };
}

// ------------------------------------------------------------------ the history results file's shape

export type V2Target = {
  target: TargetId;
  predictions: number;
  months: number;
  baseRate: number | null;
  brier: { v2: number | null; v1: number | null; base: number | null };
  logLoss: { v2: number | null; v1: number | null; base: number | null };
  gainV1: { mean: number | null; t: number | null; p: number | null };
  gainBase: { mean: number | null; t: number | null; p: number | null };
  primaryP: number | null;
  bhP: number | null;
  early: { from: string | null; to: string | null; months: number; gainV1: number | null; gainBase: number | null };
  late: { from: string | null; to: string | null; months: number; gainV1: number | null; gainBase: number | null };
  calibration: { slope: number | null; intercept: number | null };
  placebo: { gainBase: number | null; t: number | null; early: number | null; late: number | null; passes: boolean };
  top20: { dates: number; v2: number | null; v1: number | null; base: number | null; recallV2: number | null; recallV1: number | null; v2BeatsV1: number | null };
  calTable: Array<{ bin: number; n: number; meanP: number | null; rate: number | null }>;
  lastFit: { month: string; a: number; w: number[] } | null;
  verdict: "passed" | "did not pass" | "too few to tell" | "void";
  why: string;
};

export type SqueezeV2History = {
  registerId: string;
  status: "pending" | "scored";
  generatedAt: string | null;
  entrySha256: string | null;
  verdict: "passed" | "passed in part" | "did not pass" | "too few to tell" | "void" | "pending";
  headline: string;
  answer: string;
  coverage: { stockDates: number; distinct: number; from: string | null; to: string | null; predictedFrom: string | null; predictedTo: string | null; formations: number };
  parts: readonly string[];
  targets: V2Target[];
  badges: Array<{ badge: StageBadge; n: number; rates: Array<number | null> }>;
  missing: string[];
  caveats: string[];
};

export type V2Reading = { target: TargetId; words: string; kind: "forecast" | "untested"; p: number | null; verdict: V2Target["verdict"] | "pending" };

/** Per target: v2's probability as a forecast only where that target passed; otherwise "untested" with its verdict (the raw fit is kept for the record, never shown as a chance). */
export function v2Readings(parts: V2Parts | null, h: Pick<SqueezeV2History, "targets" | "status">): V2Reading[] {
  return TARGETS.map((t) => {
    const row = h.status === "scored" ? h.targets.find((x) => x.target === t.id) ?? null : null;
    const scored = parts != null && v2Scored(parts);
    if (row && row.verdict === "passed" && row.lastFit && scored) return { target: t.id, words: t.words, kind: "forecast", p: predict(row.lastFit, vectorOf(parts!)), verdict: row.verdict };
    return { target: t.id, words: t.words, kind: "untested", p: null, verdict: row?.verdict ?? "pending" };
  });
}

/** The four frozen v2 probabilities for the forward record (null when a fit is missing or the stock is not scored). */
export function frozenV2(parts: V2Parts, h: Pick<SqueezeV2History, "targets" | "status">): [number, number, number, number] | null {
  if (h.status !== "scored" || !v2Scored(parts)) return null;
  const out: number[] = [];
  for (const t of TARGETS) {
    const row = h.targets.find((x) => x.target === t.id);
    if (!row?.lastFit) return null;
    out.push(Math.round(predict(row.lastFit, vectorOf(parts)) * 1e6) / 1e6);
  }
  return out as [number, number, number, number];
}

/** v1's frozen UP10_5 probability (the forward entry's coefficients, from squeeze-results.ts ARM A UP10_5 lastFit). */
export const V1_UP10_5 = Object.freeze({ a: -2.719172, b: 0.148305 });
export const v1Up10 = (score: number) => sigmoid(V1_UP10_5.a + V1_UP10_5.b * score);

// ------------------------------------------------------------------ live evidence (context; not in the score)

/** Nasdaq Trader / NYSE threshold list text ("Symbol|Security Name|Market Category|Reg SHO Threshold Flag|..." then a trailing yyyymmddhhmmss stamp). */
export function parseThresholdFile(text: string): { symbols: string[]; stamp: string | null } | null {
  if (typeof text !== "string") return null;
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length || !/^Symbol\|Security Name\|/i.test(lines[0])) return null;
  const symbols: string[] = [];
  let stamp: string | null = null;
  for (const l of lines.slice(1)) {
    if (/^\d{14}$/.test(l)) {
      stamp = l;
      continue;
    }
    const f = l.split("|");
    if (f.length < 4) continue;
    const s = f[0].trim().toUpperCase();
    if (s && /^[A-Z0-9.\-/]{1,12}$/.test(s) && f[3].trim().toUpperCase() === "Y") symbols.push(s);
  }
  return { symbols: [...new Set(symbols)].sort(), stamp };
}

export const THRESHOLD_HOSTS = { nasdaq: "www.nasdaqtrader.com", nyse: "www.nyse.com" } as const;
export const NYSE_MARKETS = ["NYSE", "NYSE American", "NYSE Arca"] as const;
export const thresholdUrlNasdaq = (day: string) => `https://${THRESHOLD_HOSTS.nasdaq}/dynamic/symdir/regsho/nasdaqth${day.replace(/-/g, "")}.txt`;
export const thresholdUrlNyse = (day: string, market: string) => `https://${THRESHOLD_HOSTS.nyse}/api/regulatory/threshold-securities/download?selectedDate=${day}&market=${encodeURIComponent(market)}`;

/** Threshold lists by day: day -> source -> symbols (null: that source had no file / was not read). */
export type ThresholdStore = { at: string; days: Array<{ day: string; nasdaq: string[] | null; nyse: string[] | null; nyseMarkets: number }> };

/** How many of the stored days (newest first) a symbol was on a list, and the newest day; null when no day was read. */
export function thresholdFor(sym: string, st: ThresholdStore | null): { on: boolean; days: number; read: number; newest: string | null; source: string | null } | null {
  const days = (st?.days ?? []).filter((d) => d.nasdaq != null || d.nyse != null).sort((a, b) => (a.day < b.day ? 1 : -1));
  if (!days.length) return null;
  const s = sym.toUpperCase();
  let n = 0;
  let src: string | null = null;
  for (const d of days) {
    const inN = d.nasdaq?.includes(s) ?? false;
    const inY = d.nyse?.includes(s) ?? false;
    if (inN || inY) {
      n++;
      src ??= inN ? "Nasdaq Trader" : "NYSE";
    }
  }
  const first = days[0];
  return { on: (first.nasdaq?.includes(s) ?? false) || (first.nyse?.includes(s) ?? false), days: n, read: days.length, newest: first.day, source: src };
}

/** Stored FINRA daily short-sale volume, cut to the squeeze rows: day -> symbol -> [short, total]. */
export type ShortVolStore = { at: string; days: Array<{ day: string; v: Record<string, [number, number]> | null }> };
export const SV_DAYS = 20;

/**
 * The squeeze watch's "Short-sale volume (5 files)" for a row that has no Under $10 digest (the Explosive rows, tabs3
 * A2): the volume-weighted short-sale share over the newest five stored files that hold data, from this same store.
 */
export function shortFiveFromStore(sym: string, st: ShortVolStore | null): { share: number; from: string; to: string } | null {
  const days = (st?.days ?? []).filter((d) => d.v).sort((a, b) => (a.day < b.day ? 1 : -1)).slice(0, 5);
  const s = sym.toUpperCase();
  let short = 0;
  let total = 0;
  const used: string[] = [];
  for (const d of days) {
    const r = d.v![s];
    if (!r || !(r[1] > 0) || !(r[0] >= 0)) continue;
    short += r[0];
    total += r[1];
    used.push(d.day);
  }
  if (!total) return null;
  used.sort();
  return { share: short / total, from: used[0], to: used[used.length - 1] };
}

/** Volume-weighted short-sale share over the newest 5 and the newest 20 stored files (a flow figure, not shorts held). */
export function shortVolTrend(sym: string, st: ShortVolStore | null): { r5: number; r20: number; n5: number; n20: number; from: string; to: string } | null {
  const days = (st?.days ?? []).filter((d) => d.v).sort((a, b) => (a.day < b.day ? 1 : -1)).slice(0, SV_DAYS);
  const s = sym.toUpperCase();
  let s5 = 0, t5 = 0, s20 = 0, t20 = 0, n5 = 0, n20 = 0;
  const used: string[] = [];
  days.forEach((d, i) => {
    const r = d.v![s];
    if (!r || !(r[1] > 0) || !(r[0] >= 0)) return;
    s20 += r[0];
    t20 += r[1];
    n20++;
    used.push(d.day);
    if (i < 5) {
      s5 += r[0];
      t5 += r[1];
      n5++;
    }
  });
  if (!t5 || !t20 || n20 < 10) return null;
  used.sort();
  return { r5: s5 / t5, r20: s20 / t20, n5, n20, from: used[0], to: used[used.length - 1] };
}

/** One evidence line on screen: what, the reading, its source and as-of, and whether it is in the v2 score. */
export type EvidenceLine = { key: string; label: string; value: string; tone: "for" | "against" | "neutral" | "missing"; source: string; asOf: string | null; inScore: boolean };

// One decimal under 1%: "+0% … (rising)" hid the change it described (dataaudit M29).
const pctS = (x: number, d = 0) => `${signedFixed(x * 100, d === 0 && x !== 0 && Math.abs(x) < 0.01 ? 1 : d)}%`;

export type V2Facts = {
  parts: V2Parts;
  si: { shares: number; previous: number | null; daysToCover: number | null; dtcBefore: number | null; settlement: string; priorSettlement: string | null } | null;
  chartDay: string | null;
  chartSource: string | null;
  threshold: ReturnType<typeof thresholdFor>;
  thresholdWhy: string | null;
  shortVol: ReturnType<typeof shortVolTrend>;
  shortVolWhy: string | null;
  pauses: { n: number; upDay: boolean | null; last: string | null } | null;
  calls: { topFifth: boolean } | null;
  catalyst: { date: string; what: string } | null;
};

/** Every evidence line, in a fixed order; "–" with the reason when missing. */
export function evidenceLines(f: V2Facts): EvidenceLine[] {
  const p = f.parts;
  const L: EvidenceLine[] = [];
  const finra = "FINRA short interest";
  if (f.si && f.si.previous != null && f.si.previous > 0) {
    const ch = f.si.shares / f.si.previous - 1;
    L.push({ key: "siChange", label: "Short interest change", value: `${pctS(ch)} vs the report before (${p.siJump === 1 ? "a jump of 20%+" : ch > 0 ? "rising" : "falling"})`, tone: ch > 0 ? "for" : "against", source: finra, asOf: f.si.settlement, inScore: true });
  } else L.push({ key: "siChange", label: "Short interest change", value: dash, tone: "missing", source: finra, asOf: f.si?.settlement ?? null, inScore: true });
  if (f.si?.daysToCover != null && f.si.dtcBefore != null) {
    const d = f.si.daysToCover - f.si.dtcBefore;
    L.push({ key: "dtcChange", label: "Days to cover change", value: `${f.si.dtcBefore.toFixed(1)} → ${f.si.daysToCover.toFixed(1)} (${signedFixed(d, 1)})`, tone: d > 0 ? "for" : "against", source: finra, asOf: `${f.si.priorSettlement ?? "?"} → ${f.si.settlement}`, inScore: true });
  } else L.push({ key: "dtcChange", label: "Days to cover change", value: `${dash} ${f.si ? (f.si.priorSettlement ? "(not in the report before)" : "(the report before is not stored yet)") : "(no FINRA row)"}`, tone: "missing", source: finra, asOf: f.si?.settlement ?? null, inScore: true });
  if (f.threshold) L.push({ key: "threshold", label: "Reg SHO threshold list", value: f.threshold.on ? `on the list (${f.threshold.days} of the last ${f.threshold.read} lists read): persistent fails to deliver` : f.threshold.days ? `off today; on ${f.threshold.days} of the last ${f.threshold.read} lists` : `not on the last ${f.threshold.read} lists`, tone: f.threshold.on ? "for" : "neutral", source: f.threshold.source ?? "Nasdaq Trader and NYSE threshold lists", asOf: f.threshold.newest, inScore: false });
  else L.push({ key: "threshold", label: "Reg SHO threshold list", value: `${dash} ${f.thresholdWhy ?? "(no list read yet)"}`, tone: "missing", source: "Nasdaq Trader and NYSE threshold lists", asOf: null, inScore: false });
  if (f.shortVol) L.push({ key: "svTrend", label: "Short-sale volume share, 5 vs 20 sessions", value: `${(f.shortVol.r5 * 100).toFixed(0)}% vs ${(f.shortVol.r20 * 100).toFixed(0)}% (${f.shortVol.r5 > f.shortVol.r20 ? "rising" : "falling"}; trading flow, not shorts held)`, tone: "neutral", source: "FINRA daily short-sale volume", asOf: f.shortVol.to, inScore: false });
  else L.push({ key: "svTrend", label: "Short-sale volume share, 5 vs 20 sessions", value: `${dash} ${f.shortVolWhy ?? "(fewer than 10 of 20 files stored for this stock)"}`, tone: "missing", source: "FINRA daily short-sale volume", asOf: null, inScore: false });
  const chart = f.chartSource ?? "daily chart";
  const ign = (key: "brk20" | "gap10" | "up3" | "up5", label: string) => {
    const v = p[key];
    L.push({ key, label, value: v == null ? `${dash} (not read)` : v ? "yes" : "no", tone: v == null ? "missing" : v ? "for" : "neutral", source: chart, asOf: f.chartDay, inScore: true });
  };
  ign("brk20", "Close above the 20-session high on 2x volume");
  ign("gap10", "Gap up 10%+ at the open");
  ign("up3", "Three up closes in a row");
  ign("up5", "Up 10%+ in 5 sessions");
  if (p.up3 === 1 && f.shortVol) L.push({ key: "covering", label: "Up days with short-sale share rising", value: f.shortVol.r5 > f.shortVol.r20 ? "yes: shorts selling into the rise (fighting it)" : "no: short-sale share falling while the price rises (consistent with covering)", tone: "neutral", source: "FINRA daily short-sale volume + daily chart", asOf: f.shortVol.to, inScore: false });
  if (f.pauses) L.push({ key: "luld", label: "Volatility pauses (LULD), last 5 sessions", value: f.pauses.n ? `${f.pauses.n} pause(s)${f.pauses.upDay ? " on a day the stock closed up" : f.pauses.upDay === false ? " (not on an up day)" : ""}` : "none", tone: f.pauses.n && f.pauses.upDay ? "for" : "neutral", source: "Nasdaq Trader halts feed", asOf: f.pauses.last, inScore: false });
  else L.push({ key: "luld", label: "Volatility pauses (LULD), last 5 sessions", value: `${dash} (halts store not read)`, tone: "missing", source: "Nasdaq Trader halts feed", asOf: null, inScore: false });
  L.push({ key: "calls", label: "Call volume", value: f.calls ? (f.calls.topFifth ? "calls-heavy (top fifth of the options read)" : "not calls-heavy") : `${dash} (not on the options readers' lists)`, tone: f.calls?.topFifth ? "for" : f.calls ? "neutral" : "missing", source: "options readers", asOf: f.chartDay, inScore: false });
  return L;
}

// ------------------------------------------------------------------ the forward record (2026-12-07-squeeze-v2-forward)

export type V2Day = {
  day: string;
  version: string;
  writtenAt: string;
  /** Frozen fits' months, for the record. */
  fits: string | null;
  /** [symbol, v1 UP10_5 p, v2 p x4, badge, close] */
  scored: Array<[string, number, number, number, number, number, StageBadge, number]>;
  notScored: Record<string, number>;
};

export type V2Outcome = { gradedAt: string; labels: Record<string, [0 | 1, 0 | 1, 0 | 1, 0 | 1]>; missing: number };

export const V2FWD = Object.freeze({ horizon: 20, minStocks: 20, minSessions: 60, nwLags: 5, passT: 2, endDay: "2027-12-31", placeboDraws: 200, placeboVoid: 0.1, giveUpDays: 60, top: 20 });

export type V2Session = { day: string; counts: boolean; n: number; diff: number | null; gains: Array<number | null>; top20: Array<number | null>; base: Array<number | null> };

export function v2Session(rec: V2Day, out: V2Outcome, shuffle?: () => number): V2Session {
  const rows: Array<{ v1: number; v2: number[]; l: [0 | 1, 0 | 1, 0 | 1, 0 | 1] }> = [];
  for (const r of rec.scored) {
    const l = out.labels[r[0]];
    if (l) rows.push({ v1: r[1], v2: [r[2], r[3], r[4], r[5]], l });
  }
  if (shuffle) {
    const ps = rows.map((r) => r.v2);
    for (let i = ps.length - 1; i > 0; i--) {
      const j = Math.floor(shuffle() * (i + 1));
      [ps[i], ps[j]] = [ps[j], ps[i]];
    }
    rows.forEach((r, i) => (r.v2 = ps[i]));
  }
  const n = rows.length;
  const counts = n >= V2FWD.minStocks;
  const mean = (f: (r: (typeof rows)[number]) => number) => (n ? rows.reduce((s, r) => s + f(r), 0) / n : null);
  const diff = counts ? mean((r) => brier(r.v1, r.l[0]) - brier(r.v2[0], r.l[0])) : null;
  const base = TARGETS.map((_, k) => mean((r) => r.l[k]));
  const gains = TARGETS.map((_, k) => (counts && base[k] != null ? mean((r) => brier(base[k]!, r.l[k]) - brier(r.v2[k], r.l[k])) : null));
  const top20 = TARGETS.map((_, k) => {
    if (!counts) return null;
    const top = [...rows].sort((a, b) => b.v2[k] - a.v2[k]).slice(0, V2FWD.top);
    return top.reduce((s, r) => s + r.l[k], 0) / top.length;
  });
  return { day: rec.day, counts, n, diff, gains, top20, base };
}

function judge(xs: readonly number[]): { n: number; mean: number | null; t: number | null; first: number | null; second: number | null; pass: boolean } {
  const n = xs.length;
  if (!n) return { n, mean: null, t: null, first: null, second: null, pass: false };
  const mean = xs.reduce((a, x) => a + x, 0) / n;
  const se = nwSe(xs, V2FWD.nwLags);
  const t = se ? mean / se : null;
  const h = Math.floor(n / 2);
  const first = meanOf(xs.slice(0, h));
  const second = meanOf(xs.slice(h));
  return { n, mean, t, first, second, pass: t != null && t >= V2FWD.passT && mean > 0 && (first ?? 0) > 0 && (second ?? 0) > 0 };
}

export type V2Tally = {
  registerId: string;
  asOf: string;
  written: number;
  graded: number;
  counted: number;
  judged: ReturnType<typeof judge>;
  targets: Array<{ target: TargetId; gain: number | null; top20: number | null; base: number | null }>;
  verdict: "COLLECTING" | "PASS" | "NO EDGE" | "TOO FEW TO TELL" | "VOID";
  note: string;
  skipped: Array<{ day: string; why: string }>;
};

export function v2Tally(days: ReadonlyArray<{ rec: V2Day; out: V2Outcome | null }>, today: string, withPlacebo = true): V2Tally {
  const graded = days.filter((d) => d.out != null) as Array<{ rec: V2Day; out: V2Outcome }>;
  const sessions = graded.map((d) => v2Session(d.rec, d.out));
  const counted = sessions.filter((s) => s.counts);
  const series = counted.map((s) => s.diff as number);
  const judged = judge(series);
  const barMet = series.length >= V2FWD.minSessions;
  const due = barMet || today >= V2FWD.endDay;
  let verdict: V2Tally["verdict"] = "COLLECTING";
  let note = `Filling in: ${series.length} counted sessions of ${V2FWD.minSessions} needed; judged then or on ${V2FWD.endDay}.`;
  if (due) {
    let passed = 0;
    if (withPlacebo) {
      const rnd = mulberry32(V2_SEED);
      for (let d = 0; d < V2FWD.placeboDraws; d++) {
        const xs = graded.map((g) => v2Session(g.rec, g.out, rnd)).filter((s) => s.counts).map((s) => s.diff as number);
        if (judge(xs).pass) passed++;
      }
    }
    // algo12: too few comes first, as the entry words its end date.
    if (!barMet) {
      verdict = "TOO FEW TO TELL";
      note = `Too few to tell on ${V2FWD.endDay}: ${series.length} counted sessions.`;
    } else if (withPlacebo && passed / V2FWD.placeboDraws > V2FWD.placeboVoid) {
      verdict = "VOID";
      note = `Void: ${passed} of ${V2FWD.placeboDraws} placebo draws passed.`;
    } else {
      verdict = judged.pass ? "PASS" : "NO EDGE";
      note = judged.pass ? "Passed forward: v2's +10%-in-5-sessions chances scored better (lower Brier) than v1's on the same stocks." : "No edge: v2's +10%-in-5-sessions chances did not beat v1's by the registered margin.";
    }
  }
  const avg = (f: (s: V2Session) => number | null) => meanOf(counted.map(f).filter((x): x is number => x != null));
  return {
    registerId: V2_FORWARD_ID,
    asOf: today,
    written: days.length,
    graded: graded.length,
    counted: counted.length,
    judged,
    targets: TARGETS.map((t, k) => ({ target: t.id, gain: avg((s) => s.gains[k]), top20: avg((s) => s.top20[k]), base: avg((s) => s.base[k]) })),
    verdict,
    note,
    skipped: sessions.filter((s) => !s.counts).map((s) => ({ day: s.day, why: `${s.n} stocks with outcomes (need ${V2FWD.minStocks})` })).slice(-20),
  };
}

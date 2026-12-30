// The catalysts5 explosion study, pure (no I/O). Scores two entries registered before this file existed:
//   2026-12-14-catalysts5-explosion-precursors-history  which event types are followed by an explosion onset (E5: +50%
//                                                        within 5 sessions) more often than matched stock-days
//   2026-12-14-catalysts5-setup-lift-history            which pre-event readings add to a 25%+ two-session move
// Every threshold below is copied from those entries; changing one is a new register entry, never an edit here.
// Run only by scripts/catalysts5-study.mjs inside GitHub Actions on rows exported from the deployed stores.
import { bollinger } from "../indicators.ts";

export const ADDENDUM_ID = "2026-12-14-catalysts5-precursors-control-addendum";
export const PRECURSORS_ID = "2026-12-14-catalysts5-explosion-precursors-history";
export const SETUP_ID = "2026-12-14-catalysts5-setup-lift-history";
export const STUDY_VERSION = 1;

export const RULE = {
  e5: { ratio: 1.5, within: 5 },
  e1: { ratio: 1.5 },
  e20: { ratio: 2.0, within: 20 },
  minPrice: 0.5,
  minHistory: 60,
  runGap: 20,
  window: 20,
  controlExclusion: 60,
  /** Registered addendum (2026-12-14-catalysts5-precursors-control-addendum): used only when no +-60 cell has minCell stock-days. */
  controlExclusionNear: 20,
  backwardSessions: 20,
  backwardNoOnset: 20,
  volumeFlag: 5,
  minCell: 30,
  pass: { n: 200, hits: 10, lift: 2.0, z: 2, halfLift: 1.5, q: 0.1 },
  setup: { nWith: 100, nWithout: 100, ratio: 1.5, z: 2, halfRatio: 1.2, q: 0.1, hit2: Math.log(1.25), drift: Math.log(1.1), volBuild: 2, squeezePct: 0.2, rs: 0.2, dtc: 5, siLagSessions: 8 },
  bootstrap: { draws: 1000, seed: 20261214 },
  sampleOnsets: 400,
} as const;

export const EVENT_TYPES = [
  "earnings", "agreement", "agreement-ended", "acquisition-done", "bankruptcy", "listing-notice", "unregistered-sale", "exec-change", "charter",
  "other-events", "offering", "activist", "passive-stake", "insider-cluster", "insider-buy", "reverse-split", "deal-strategic", "deal-financing",
  "congress-buy", "sympathy", "fomc", "halt", "short-fuel",
] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export const TYPE_WORDS: Record<EventType, string> = {
  earnings: "Earnings results (8-K item 2.02)",
  agreement: "Material agreement: contract, partnership or licence (8-K 1.01)",
  "agreement-ended": "Agreement ended (8-K 1.02)",
  "acquisition-done": "Acquisition completed or change in control (8-K 2.01 / 5.01)",
  bankruptcy: "Bankruptcy (8-K 1.03)",
  "listing-notice": "Delisting or listing-rule notice (8-K 3.01)",
  "unregistered-sale": "Unregistered share sale (8-K 3.02)",
  "exec-change": "Executive change (8-K 5.02)",
  charter: "Charter amendment, incl. reverse splits (8-K 5.03)",
  "other-events": "Other events / Reg FD (8-K 7.01 / 8.01)",
  offering: "Offering papers (S-1, S-3, 424B, F-1, F-3)",
  activist: "Activist stake (Schedule 13D)",
  "passive-stake": "Passive 5% stake (Schedule 13G)",
  "insider-cluster": "Insider filing cluster (3+ Form 4 in 10 sessions)",
  "insider-buy": "Insider open-market buy (Form 4 code P)",
  "reverse-split": "Reverse split",
  "deal-strategic": "Strategic deal (small-company deals)",
  "deal-financing": "Financing deal (small-company deals)",
  "congress-buy": "House member purchase disclosed",
  sympathy: "Same-industry stock exploded in the 2 sessions before",
  fomc: "FOMC decision day (market-wide)",
  halt: "Trading halt",
  "short-fuel": "Short interest: days to cover 5+",
};

/** The event types an SEC filing list row gives (form + 8-K items). Form 4 rows return [] (the cluster is derived). */
export function filingTypes(form: string, items: string): EventType[] {
  const f = form.trim().toUpperCase();
  const out: EventType[] = [];
  if (f === "8-K" || f === "8-K/A") {
    if (f === "8-K/A") return out;
    const it = new Set(items.split(/[,\s]+/).map((x) => x.trim()).filter(Boolean));
    if (it.has("2.02")) out.push("earnings");
    if (it.has("1.01")) out.push("agreement");
    if (it.has("1.02")) out.push("agreement-ended");
    if (it.has("2.01") || it.has("5.01")) out.push("acquisition-done");
    if (it.has("1.03")) out.push("bankruptcy");
    if (it.has("3.01")) out.push("listing-notice");
    if (it.has("3.02")) out.push("unregistered-sale");
    if (it.has("5.02")) out.push("exec-change");
    if (it.has("5.03")) out.push("charter");
    if (it.has("7.01") || it.has("8.01")) out.push("other-events");
    return out;
  }
  if (/^(S-1|S-3|F-1|F-3)(\/A)?$/.test(f) || /^424B/.test(f)) return ["offering"];
  if (/^SC 13D(\/A)?$/.test(f) || /^SCHEDULE 13D(\/A)?$/.test(f)) return ["activist"];
  if (/^SC 13G(\/A)?$/.test(f) || /^SCHEDULE 13G(\/A)?$/.test(f)) return ["passive-stake"];
  return out;
}

// ------------------------------------------------------------------ input rows (the export's shape)

/** One symbol's series and raw events, as the export route writes it. Days are YYYY-MM-DD New York sessions. */
export type StudySymbol = {
  s: string;
  /** "ms" Marketstack 15-year pack, "cd" closes_daily, "ti" Tiingo (includes delisted). */
  src: "ms" | "cd" | "ti";
  ind: string | null;
  d: string[];
  c: number[];
  v: Array<number | null> | null;
  /** Split factor per day where the source gives one (Marketstack): below 1 is a reverse split. */
  sf?: number[] | null;
  /** [event session day, type] already typed (filings via filingTypes, deals, halts, insider buys, congress). */
  ev: Array<[string, EventType]>;
  /** Form 4 filing sessions (the insider cluster is derived here). */
  f4?: string[];
  /** Short-interest reports: [settlement day, days to cover]. */
  si?: Array<[string, number | null]>;
};
export type StudyInput = { symbols: StudySymbol[]; spy: { d: string[]; c: number[] } | null; fomc: string[] };

// ------------------------------------------------------------------ per-series preparation

export type Prepared = {
  s: string;
  src: StudySymbol["src"];
  ind: string | null;
  d: string[];
  c: number[];
  v: Array<number | null> | null;
  /** E5 onset at index, null otherwise; the onset indexes in order. */
  e5: number[];
  /** The base close of each E5 onset (same order). */
  e5Base: number[];
  e1: number[];
  e20: number[];
  /** Index -> true when the stock-day is eligible (c(t-1) >= 0.50 and >= 60 earlier sessions). */
  eligible: Uint8Array;
  /** Price band of the stock-day by c(t-1): 0 under $1, 1 $1-5, 2 $5-10, 3 $10+; 255 when not eligible. */
  band: Uint8Array;
  splitDropped: number;
  /** Event indexes by type (deduplicated, sorted). */
  events: Map<EventType, number[]>;
  /** 20-session mean dollar volume ending t-1, or NaN. */
  dv: Float64Array;
  /** models9 companion (2026-12-14-m9-catalysts5-vol-companion): sd of the 20 daily log returns ending at close t-1, or NaN. */
  vol: Float64Array;
};

export const bandOf = (close: number): number => (close < 1 ? 0 : close < 5 ? 1 : close < 10 ? 2 : 3);
export const BAND_WORDS = ["under $1", "$1-$5", "$5-$10", "$10+"] as const;

function splitArtifact(c: number[], t: number): boolean {
  const r = c[t] / c[t - 1];
  const w = Math.round(r);
  if (w < 2 || w > 50) return false;
  if (Math.abs(r - w) / w > 0.03) return false;
  const after = c[t + 2];
  return after != null && after < 1.1 * c[t - 1];
}

/**
 * Onsets for one definition (placement per 2026-12-14-catalysts5-onset-day-addendum): the session the threshold is
 * reached, measured from the lowest close of the window before (E1: the close before). One per runGap sessions;
 * split artifacts dropped and counted. `base` holds the base close of each onset.
 */
export function onsets(c: number[], kind: "e1" | "e5" | "e20"): { at: number[]; base: number[]; dropped: number } {
  const at: number[] = [], base: number[] = [];
  let dropped = 0;
  let last = -Infinity;
  const within = kind === "e1" ? 1 : kind === "e5" ? RULE.e5.within : RULE.e20.within;
  const ratio = kind === "e1" ? RULE.e1.ratio : kind === "e5" ? RULE.e5.ratio : RULE.e20.ratio;
  for (let t = Math.max(within, RULE.minHistory); t < c.length; t++) {
    let low = Infinity;
    for (let k = t - within; k < t; k++) if (c[k] < low) low = c[k];
    if (!(low >= RULE.minPrice) || c[t] / low < ratio) continue;
    if (t - last < RULE.runGap) continue;
    last = t;
    if (splitArtifact(c, t)) { dropped++; continue; }
    at.push(t);
    base.push(low);
  }
  return { at, base, dropped };
}

/** Index of the first series day on or after `day`, or -1. */
export function indexOnOrAfter(d: readonly string[], day: string): number {
  let lo = 0, hi = d.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (d[m] < day) lo = m + 1;
    else hi = m;
  }
  return lo < d.length ? lo : -1;
}

export function prepare(x: StudySymbol): Prepared {
  const n = x.c.length;
  const e5 = onsets(x.c, "e5");
  const e1 = onsets(x.c, "e1");
  const e20 = onsets(x.c, "e20");
  const eligible = new Uint8Array(n);
  const band = new Uint8Array(n).fill(255);
  for (let t = RULE.minHistory; t < n; t++) {
    if (x.c[t - 1] >= RULE.minPrice) {
      eligible[t] = 1;
      band[t] = bandOf(x.c[t - 1]);
    }
  }
  const dv = new Float64Array(n).fill(Number.NaN);
  if (x.v) {
    let sum = 0, cnt = 0;
    const q: number[] = [];
    for (let t = 0; t < n; t++) {
      // dv[t] = mean of close x volume over t-20..t-1
      if (q.length === 20) dv[t] = cnt === 20 ? sum / 20 : Number.NaN;
      const vol = x.v[t];
      const val = vol != null && Number.isFinite(vol) ? x.c[t] * vol : Number.NaN;
      q.push(val);
      if (Number.isFinite(val)) { sum += val; cnt++; }
      if (q.length > 20) {
        const old = q.shift()!;
        if (Number.isFinite(old)) { sum -= old; cnt--; }
      }
    }
  }
  const vol = vol20(x.c);
  const events = new Map<EventType, number[]>();
  const add = (type: EventType, i: number) => {
    if (i < 0) return;
    const a = events.get(type) ?? [];
    a.push(i);
    events.set(type, a);
  };
  for (const [day, type] of x.ev) add(type, indexOnOrAfter(x.d, day));
  // insider cluster: 3 or more Form 4 filings within 10 sessions; the event is the third.
  if (x.f4?.length) {
    const idx = x.f4.map((day) => indexOnOrAfter(x.d, day)).filter((i) => i >= 0).sort((a, b) => a - b);
    let lastEvent = -Infinity;
    for (let k = 2; k < idx.length; k++) {
      if (idx[k] - idx[k - 2] <= 9 && idx[k] - lastEvent > 9) {
        add("insider-cluster", idx[k]);
        lastEvent = idx[k];
      }
    }
  }
  if (x.sf) for (let t = 0; t < n; t++) if (x.sf[t] > 0 && x.sf[t] < 1) add("reverse-split", t);
  if (x.si) {
    for (const [day, dtc] of x.si) {
      if (dtc == null || !(dtc >= RULE.setup.dtc)) continue;
      const i = indexOnOrAfter(x.d, day);
      if (i >= 0) add("short-fuel", i + RULE.setup.siLagSessions < n ? i + RULE.setup.siLagSessions : -1);
    }
  }
  for (const [k, a] of events) events.set(k, [...new Set(a)].sort((p, q) => p - q));
  return { s: x.s, src: x.src, ind: x.ind, d: x.d, c: x.c, v: x.v, e5: e5.at, e5Base: e5.base, e1: e1.at, e20: e20.at, eligible, band, splitDropped: e5.dropped, events, dv, vol };
}

/**
 * models9 companion (2026-12-14-m9-catalysts5-vol-companion): vol[t] = sample sd of the 20 daily log returns
 * ln(c[k] / c[k-1]) for k = t-20 .. t-1, the 20 returns ending at the close before t (never the session's own move);
 * NaN when t < 21 or a close is not positive.
 */
export function vol20(c: readonly number[]): Float64Array {
  const n = c.length;
  const out = new Float64Array(n).fill(Number.NaN);
  for (let t = 21; t < n; t++) {
    let sum = 0, sq = 0, ok = true;
    for (let k = t - 20; k <= t - 1; k++) {
      if (!(c[k] > 0) || !(c[k - 1] > 0)) { ok = false; break; }
      const r = Math.log(c[k] / c[k - 1]);
      sum += r; sq += r * r;
    }
    if (!ok) continue;
    const m = sum / 20;
    out[t] = Math.sqrt(Math.max(0, (sq - 20 * m * m) / 19));
  }
  return out;
}

/** Adds the market-wide and cross-sectional types (fomc, sympathy) once every series is prepared. */
export function addCrossTypes(all: Prepared[], fomc: readonly string[]): void {
  const onsetDays = new Map<string, Set<string>>();
  for (const p of all) {
    if (!p.ind) continue;
    for (const t of p.e5) {
      const k = `${p.ind}|${p.d[t]}`;
      const set = onsetDays.get(k) ?? new Set<string>();
      set.add(p.s);
      onsetDays.set(k, set);
    }
  }
  for (const p of all) {
    const fom: number[] = [];
    for (const day of fomc) {
      const i = indexOnOrAfter(p.d, day);
      if (i >= 0 && p.d[i] === day) fom.push(i);
    }
    if (fom.length) p.events.set("fomc", fom);
    if (!p.ind) continue;
    const symp: number[] = [];
    const own = p.e5;
    let oi = 0;
    for (let t = 2; t < p.d.length; t++) {
      while (oi < own.length && own[oi] < t - RULE.window) oi++;
      const ownRecent = oi < own.length && own[oi] < t;
      if (ownRecent) continue;
      const others = (day: string) => {
        const set = onsetDays.get(`${p.ind}|${day}`);
        return set ? set.size - (set.has(p.s) ? 1 : 0) : 0;
      };
      if (others(p.d[t - 1]) > 0 || others(p.d[t - 2]) > 0) symp.push(t);
    }
    // one event per 20 sessions (a run of sympathy days is one event)
    const kept: number[] = [];
    for (const t of symp) if (!kept.length || t - kept[kept.length - 1] >= RULE.window) kept.push(t);
    if (kept.length) p.events.set("sympathy", kept);
  }
}

// ------------------------------------------------------------------ statistics

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One-sided p from a z (upper tail), normal. */
export function pUpper(z: number): number {
  if (!Number.isFinite(z)) return z > 0 ? 0 : 1;
  // Abramowitz-Stegun 26.2.17
  const x = Math.abs(z);
  const t = 1 / (1 + 0.2316419 * x);
  const d = 0.3989422804014327 * Math.exp((-x * x) / 2);
  const p = d * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z >= 0 ? p : 1 - p;
}

/** Benjamini-Hochberg adjusted p-values, same order as the input. */
export function bh(ps: readonly number[]): number[] {
  const n = ps.length;
  const order = ps.map((p, i) => [p, i] as const).sort((a, b) => a[0] - b[0]);
  const adj = new Array<number>(n);
  let min = 1;
  for (let k = n - 1; k >= 0; k--) {
    const [p, i] = order[k];
    min = Math.min(min, (p * n) / (k + 1));
    adj[i] = min;
  }
  return adj;
}

/** Month-clustered z of observed minus expected: sum(O-E) / sqrt(sum (O_m - E_m)^2). */
export function clusterZ(byMonth: Map<string, { o: number; e: number }>): number {
  let num = 0, den = 0;
  for (const { o, e } of byMonth.values()) {
    num += o - e;
    den += (o - e) ** 2;
  }
  return den > 0 ? num / Math.sqrt(den) : 0;
}

/** Bootstrap interval (2.5%, 97.5%) of sum(O)/sum(E) by resampling months. */
export function liftInterval(byMonth: Map<string, { o: number; e: number }>, draws: number = RULE.bootstrap.draws, seed: number = RULE.bootstrap.seed): [number, number] | null {
  const months = [...byMonth.values()];
  if (months.length < 2) return null;
  const rnd = mulberry32(seed);
  const out: number[] = [];
  for (let b = 0; b < draws; b++) {
    let o = 0, e = 0;
    for (let k = 0; k < months.length; k++) {
      const m = months[Math.floor(rnd() * months.length)];
      o += m.o;
      e += m.e;
    }
    if (e > 0) out.push(o / e);
  }
  if (!out.length) return null;
  out.sort((a, b) => a - b);
  return [out[Math.floor(0.025 * (out.length - 1))], out[Math.floor(0.975 * (out.length - 1))]];
}

const median = (a: number[]): number | null => {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

// ------------------------------------------------------------------ control cells

/** Whether stock-day t of p has an onset (of the given list) in t..t+window-1. Needs window later sessions. */
function hitAt(onsetIdx: readonly number[], t: number, window: number): number {
  // first onset >= t
  let lo = 0, hi = onsetIdx.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (onsetIdx[m] < t) lo = m + 1;
    else hi = m;
  }
  return lo < onsetIdx.length && onsetIdx[lo] <= t + window - 1 ? onsetIdx[lo] : -1;
}

/** Whether a sorted index list holds a value in [a, b]. */
function anyIn(list: readonly number[] | undefined, a: number, b: number): boolean {
  if (!list?.length) return false;
  let lo = 0, hi = list.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (list[m] < a) lo = m + 1;
    else hi = m;
  }
  return lo < list.length && list[lo] <= b;
}

/** Dollar-volume tercile cut points per session day (across eligible stock-days with a 20-session dollar volume). */
export function tercileCuts(all: Prepared[], key: "dv" | "vol" = "dv"): Map<string, [number, number]> {
  const byDay = new Map<string, number[]>();
  for (const p of all) {
    for (let t = 0; t < p.d.length; t++) {
      const x = p[key][t];
      if (!Number.isFinite(x) || !p.eligible[t]) continue;
      const a = byDay.get(p.d[t]) ?? [];
      a.push(x);
      byDay.set(p.d[t], a);
    }
  }
  const out = new Map<string, [number, number]>();
  for (const [day, a] of byDay) {
    if (a.length < 3) continue;
    a.sort((x, y) => x - y);
    out.set(day, [a[Math.floor(a.length / 3)], a[Math.floor((2 * a.length) / 3)]]);
  }
  return out;
}

/** The calendar every cell is indexed by: each distinct session day and month across the series. */
export type Calendar = { day: Map<string, number>; month: Map<string, number>; monthOfDay: Int32Array };
export function calendarOf(all: Prepared[]): Calendar {
  const days = new Set<string>();
  for (const p of all) for (const d of p.d) days.add(d);
  const sorted = [...days].sort();
  const day = new Map(sorted.map((d, i) => [d, i]));
  const months = [...new Set(sorted.map((d) => d.slice(0, 7)))];
  const month = new Map(months.map((m, i) => [m, i]));
  const monthOfDay = new Int32Array(sorted.length);
  sorted.forEach((d, i) => (monthOfDay[i] = month.get(d.slice(0, 7))!));
  return { day, month, monthOfDay };
}

/** Per-stock-day cell coordinates, computed once: day index, band, tercile (0 none). */
export type Coords = { di: Int32Array; terc: Uint8Array };
export function coordsOf(p: Prepared, cal: Calendar, cuts: Map<string, [number, number]>, key: "dv" | "vol" = "dv"): Coords {
  const n = p.d.length;
  const di = new Int32Array(n), terc = new Uint8Array(n);
  for (let t = 0; t < n; t++) {
    di[t] = cal.day.get(p.d[t])!;
    const x = p[key][t];
    const c = cuts.get(p.d[t]);
    terc[t] = !Number.isFinite(x) || !c ? 0 : x < c[0] ? 1 : x < c[1] ? 2 : 3;
  }
  return { di, terc };
}

/** Counts at the three pooling levels: (day, band, tercile), (day, band), (month, band). n stock-days, k followed by an onset. */
export type Cells = { n1: Float64Array; k1: Float64Array; n2: Float64Array; k2: Float64Array; n3: Float64Array; k3: Float64Array };
function emptyCells(cal: Calendar): Cells {
  const D = cal.day.size, M = cal.month.size;
  return { n1: new Float64Array(D * 16), k1: new Float64Array(D * 16), n2: new Float64Array(D * 4), k2: new Float64Array(D * 4), n3: new Float64Array(M * 4), k3: new Float64Array(M * 4) };
}
function addCell(c: Cells, cal: Calendar, di: number, band: number, terc: number, hit: number, sign: number): void {
  const a = di * 16 + band * 4 + terc, b = di * 4 + band, m = cal.monthOfDay[di] * 4 + band;
  c.n1[a] += sign; c.n2[b] += sign; c.n3[m] += sign;
  if (hit) { c.k1[a] += sign; c.k2[b] += sign; c.k3[m] += sign; }
}
/** The control rate for a cell, pooled to (day, band) then (month, band) below minCell stock-days; null when none has enough. */
export function cellRate(c: Cells, cal: Calendar, di: number, band: number, terc: number): number | null {
  const a = di * 16 + band * 4 + terc, b = di * 4 + band, m = cal.monthOfDay[di] * 4 + band;
  if (terc > 0 && c.n1[a] >= RULE.minCell) return c.k1[a] / c.n1[a];
  if (c.n2[b] >= RULE.minCell) return c.k2[b] / c.n2[b];
  if (c.n3[m] >= RULE.minCell) return c.k3[m] / c.n3[m];
  return null;
}

/** Every eligible stock-day with RULE.window later sessions, for one onset list (the base before any exclusion). */
export function baseCells(all: Prepared[], coords: Coords[], cal: Calendar, which: "e5" | "e1" | "e20"): Cells {
  const cells = emptyCells(cal);
  all.forEach((p, i) => {
    const on = p[which];
    const last = p.d.length - RULE.window;
    for (let t = RULE.minHistory; t <= last; t++) {
      if (!p.eligible[t]) continue;
      addCell(cells, cal, coords[i].di[t], p.band[t], coords[i].terc[t], hitAt(on, t, RULE.window) >= 0 ? 1 : 0, 1);
    }
  });
  return cells;
}

/** The base minus every stock-day within +-exclusion sessions of an event of the type. */
export function controlCells(base: Cells, all: Prepared[], coords: Coords[], cal: Calendar, which: "e5" | "e1" | "e20", type: EventType, exclusion: number): Cells {
  const cells: Cells = { n1: base.n1.slice(), k1: base.k1.slice(), n2: base.n2.slice(), k2: base.k2.slice(), n3: base.n3.slice(), k3: base.k3.slice() };
  all.forEach((p, i) => {
    const ev = p.events.get(type);
    if (!ev?.length) return;
    const on = p[which];
    const last = p.d.length - RULE.window;
    let from = -1;
    for (const e of ev) {
      const a = Math.max(RULE.minHistory, e - exclusion, from + 1), b = Math.min(last, e + exclusion);
      for (let t = a; t <= b; t++) {
        if (!p.eligible[t]) continue;
        addCell(cells, cal, coords[i].di[t], p.band[t], coords[i].terc[t], hitAt(on, t, RULE.window) >= 0 ? 1 : 0, -1);
      }
      from = Math.max(from, b);
    }
  });
  return cells;
}

const monthOf = (day: string) => day.slice(0, 7);

// ------------------------------------------------------------------ 2a: forward from events

export type TypeRow = {
  type: EventType;
  label: string;
  n: number;
  hits: number;
  hitRate: number | null;
  expected: number;
  lift: number | null;
  interval: [number, number] | null;
  z: number;
  p: number;
  pAdj: number | null;
  halves: [number | null, number | null];
  leadMedian: number | null;
  peakMedian: number | null;
  volumeFlagShare: number | null;
  byBand: Array<{ band: string; n: number; hits: number; expected: number; lift: number | null }>;
  e1: { n: number; hits: number; expected: number; lift: number | null };
  e20: { n: number; hits: number; expected: number; lift: number | null };
  tiingo: { n: number; hits: number; expected: number; lift: number | null } | null;
  /** Events whose control came from the +-20 addendum (no +-60 cell large enough), and events with no control at all (left out). */
  controlNear: number;
  noControl: number;
  verdict: "passed" | "did not pass" | "too few to tell";
  firstDay: string | null;
  lastDay: string | null;
};

type Acc = { n: number; hits: number; expected: number };
const lift = (a: Acc) => (a.expected > 0 ? a.hits / a.expected : null);

export type Ctl = { e5: Cells; e1: Cells; e20: Cells; e5Near: Cells; e1Near: Cells; e20Near: Cells };

/** One type's events against matched controls (the +-60 rule; the registered +-20 addendum when no cell is large enough). */
export function scoreType(all: Prepared[], coords: Coords[], cal: Calendar, type: EventType, ctl: Ctl): Omit<TypeRow, "pAdj" | "verdict"> {
  const evs: Array<{ t: number; day: string; hit: number; exp: number }> = [];
  const e1: Acc = { n: 0, hits: 0, expected: 0 }, e20: Acc = { n: 0, hits: 0, expected: 0 }, ti: Acc = { n: 0, hits: 0, expected: 0 };
  const bands = [0, 1, 2, 3].map(() => ({ n: 0, hits: 0, expected: 0 }));
  const leads: number[] = [], peaks: number[] = [];
  let volFlag = 0, volKnown = 0, fallback = 0, noControl = 0;
  const rate = (c: Cells, near: Cells, di: number, band: number, terc: number): [number | null, boolean] => {
    const r = cellRate(c, cal, di, band, terc);
    if (r != null) return [r, false];
    const r2 = cellRate(near, cal, di, band, terc);
    return [r2, r2 != null];
  };
  all.forEach((p, i) => {
    const list = p.events.get(type);
    if (!list) return;
    for (const t of list) {
      if (t < RULE.minHistory || t + RULE.window > p.d.length || !p.eligible[t]) continue;
      const di = coords[i].di[t], terc = coords[i].terc[t], band = p.band[t];
      const [r, fb] = rate(ctl.e5, ctl.e5Near, di, band, terc);
      if (r == null) { noControl++; continue; }
      if (fb) fallback++;
      const on = hitAt(p.e5, t, RULE.window);
      const hit = on >= 0 ? 1 : 0;
      evs.push({ t, day: p.d[t], hit, exp: r });
      const bb = bands[band];
      bb.n++; bb.hits += hit; bb.expected += r;
      if (p.src === "ti") { ti.n++; ti.hits += hit; ti.expected += r; }
      if (hit) {
        leads.push(on - t);
        let peak = 0;
        const baseClose = p.e5Base[p.e5.indexOf(on)];
        for (let k = 0; k < RULE.window && on + k < p.c.length; k++) peak = Math.max(peak, p.c[on + k] / baseClose - 1);
        peaks.push(peak);
        if (p.v) {
          const vol = p.v[on];
          let sum = 0, cnt = 0;
          for (let k = on - 20; k < on; k++) { const x = p.v[k]; if (x != null && Number.isFinite(x)) { sum += x; cnt++; } }
          if (vol != null && cnt === 20) { volKnown++; if (vol >= RULE.volumeFlag * (sum / 20)) volFlag++; }
        }
      }
      const [r1] = rate(ctl.e1, ctl.e1Near, di, band, terc);
      if (r1 != null) { e1.n++; e1.expected += r1; if (hitAt(p.e1, t, RULE.window) >= 0) e1.hits++; }
      const [r20] = rate(ctl.e20, ctl.e20Near, di, band, terc);
      if (r20 != null) { e20.n++; e20.expected += r20; if (hitAt(p.e20, t, RULE.window) >= 0) e20.hits++; }
    }
  });
  const byMonth = new Map<string, { o: number; e: number }>();
  for (const x of evs) {
    const m = byMonth.get(monthOf(x.day)) ?? { o: 0, e: 0 };
    m.o += x.hit; m.e += x.exp;
    byMonth.set(monthOf(x.day), m);
  }
  const hits = evs.reduce((acc, x) => acc + x.hit, 0);
  const expected = evs.reduce((acc, x) => acc + x.exp, 0);
  const z = clusterZ(byMonth);
  const days = evs.map((x) => x.day).sort();
  const med = days.length ? days[days.length >> 1] : null;
  const half = (first: boolean) => {
    const part = evs.filter((x) => (first ? x.day < med! : x.day >= med!));
    const e = part.reduce((acc, x) => acc + x.exp, 0);
    return e > 0 ? part.reduce((acc, x) => acc + x.hit, 0) / e : null;
  };
  return {
    type, label: TYPE_WORDS[type], n: evs.length, hits, hitRate: evs.length ? hits / evs.length : null, expected,
    lift: expected > 0 ? hits / expected : null, interval: liftInterval(byMonth), z, p: pUpper(z),
    halves: med ? [half(true), half(false)] : [null, null],
    leadMedian: median(leads), peakMedian: median(peaks), volumeFlagShare: volKnown ? volFlag / volKnown : null,
    byBand: bands.map((x, k) => ({ band: BAND_WORDS[k], n: x.n, hits: x.hits, expected: x.expected, lift: lift(x) })),
    e1: { ...e1, lift: lift(e1) }, e20: { ...e20, lift: lift(e20) }, tiingo: ti.n ? { ...ti, lift: lift(ti) } : null,
    controlNear: fallback, noControl,
    firstDay: days[0] ?? null, lastDay: days[days.length - 1] ?? null,
  };
}

export function judgeTypes(rows: Array<Omit<TypeRow, "pAdj" | "verdict">>): TypeRow[] {
  const P = RULE.pass;
  const judged = rows.map((r, i) => ({ r, i })).filter(({ r }) => r.n >= P.n && r.hits >= P.hits);
  const adj = bh(judged.map(({ r }) => r.p));
  const byIndex = new Map(judged.map(({ i }, k) => [i, adj[k]]));
  return rows.map((r, i) => {
    const pAdj = byIndex.get(i) ?? null;
    if (pAdj == null) return { ...r, pAdj, verdict: "too few to tell" as const };
    const ok = (r.lift ?? 0) >= P.lift && r.z >= P.z && (r.halves[0] ?? 0) >= P.halfLift && (r.halves[1] ?? 0) >= P.halfLift && pAdj <= P.q;
    return { ...r, pAdj, verdict: ok ? ("passed" as const) : ("did not pass" as const) };
  });
}

// ------------------------------------------------------------------ 2b: backward from explosions

export type BackwardRow = { type: EventType; label: string; onsetShare: number; controlShare: number | null; ratio: number | null };
export type OnsetSample = { s: string; day: string; peak: number; band: string; volumeFlag: boolean | null; before: Array<{ type: EventType; day: string; sessionsBefore: number }> };

export function backward(all: Prepared[], coords: Coords[], cal: Calendar): { onsets: number; noEvent: number; rows: BackwardRow[]; sample: OnsetSample[] } {
  const B = RULE.backwardSessions;
  const D = cal.day.size;
  // control: per (day, band) the stock-days with no onset within +-20, and how many had each type in the 20 before.
  const ctlN = new Float64Array(D * 4);
  const ctlK = new Map<EventType, Float64Array>(EVENT_TYPES.map((t) => [t, new Float64Array(D * 4)]));
  all.forEach((p, i) => {
    const types = [...p.events.entries()];
    for (let t = RULE.minHistory; t < p.d.length; t++) {
      if (!p.eligible[t]) continue;
      if (anyIn(p.e5, t - RULE.backwardNoOnset, t + RULE.backwardNoOnset)) continue;
      const key = coords[i].di[t] * 4 + p.band[t];
      ctlN[key]++;
      for (const [type, list] of types) if (anyIn(list, t - B, t)) ctlK.get(type)![key]++;
    }
  });
  let count = 0, noEvent = 0;
  const share = new Map<EventType, number>(EVENT_TYPES.map((t) => [t, 0]));
  const ctlShare = new Map<EventType, { sum: number; n: number }>(EVENT_TYPES.map((t) => [t, { sum: 0, n: 0 }]));
  const sample: OnsetSample[] = [];
  all.forEach((p, i) => {
    p.e5.forEach((t, oi) => {
      if (!p.eligible[t]) return;
      count++;
      const key = coords[i].di[t] * 4 + p.band[t];
      const n = ctlN[key];
      let any = false;
      const before: OnsetSample["before"] = [];
      for (const type of EVENT_TYPES) {
        const list = p.events.get(type);
        if (anyIn(list, t - B, t)) {
          share.set(type, share.get(type)! + 1);
          any = true;
          for (const i of list!) if (i >= t - B && i <= t) before.push({ type, day: p.d[i], sessionsBefore: t - i });
        }
        if (n >= RULE.minCell) {
          const cs = ctlShare.get(type)!;
          cs.sum += ctlK.get(type)![key] / n;
          cs.n++;
        }
      }
      if (!any) noEvent++;
      let peak = 0;
      for (let k = 0; k < RULE.window && t + k < p.c.length; k++) peak = Math.max(peak, p.c[t + k] / p.e5Base[oi] - 1);
      let volumeFlag: boolean | null = null;
      if (p.v) {
        const vol = p.v[t];
        let s = 0, cnt = 0;
        for (let k = t - 20; k < t; k++) { const x = p.v[k]; if (x != null && Number.isFinite(x)) { s += x; cnt++; } }
        if (vol != null && cnt === 20) volumeFlag = vol >= RULE.volumeFlag * (s / 20);
      }
      sample.push({ s: p.s, day: p.d[t], peak, band: BAND_WORDS[p.band[t]], volumeFlag, before: before.sort((x, y) => x.sessionsBefore - y.sessionsBefore) });
    });
  });
  sample.sort((a, b) => b.peak - a.peak || a.s.localeCompare(b.s) || a.day.localeCompare(b.day));
  const rows = EVENT_TYPES.map((type) => {
    const cs = ctlShare.get(type)!;
    const onsetShare = count ? share.get(type)! / count : 0;
    const controlShare = cs.n ? cs.sum / cs.n : null;
    return { type, label: TYPE_WORDS[type], onsetShare, controlShare, ratio: controlShare ? onsetShare / controlShare : null };
  });
  return { onsets: count, noEvent, rows, sample: sample.slice(0, RULE.sampleOnsets) };
}

// ------------------------------------------------------------------ part 3: set-up lift

export const READINGS = ["drift", "volbuild", "bbsqueeze", "rs", "shortfuel"] as const;
export type Reading = (typeof READINGS)[number];
export const READING_WORDS: Record<Reading, string> = {
  drift: "Run-up of 10%+ in the 5 sessions before",
  volbuild: "Volume build: 5-session volume 2x its usual",
  bbsqueeze: "Tightest 20% of its Bollinger width",
  rs: "Strength: 63-session return 20+ points above SPY",
  shortfuel: "Short interest: days to cover 5+",
};

/** A reading at session d-1 for an event at index d: true, false, or null (not readable). */
export function readingAt(p: Prepared, d: number, r: Reading, spy: { d: string[]; c: number[] } | null, width: Array<number | null> | null, si: Array<[string, number | null]> | undefined): boolean | null {
  const S = RULE.setup;
  const c = p.c;
  if (r === "drift") return d - 6 >= 0 ? Math.log(c[d - 1] / c[d - 6]) >= S.drift : null;
  if (r === "volbuild") {
    if (!p.v || d - 60 < 0) return null;
    let a = 0, an = 0, b = 0, bn = 0;
    for (let k = d - 5; k <= d - 1; k++) { const x = p.v[k]; if (x != null && Number.isFinite(x)) { a += x; an++; } }
    for (let k = d - 60; k <= d - 6; k++) { const x = p.v[k]; if (x != null && Number.isFinite(x)) { b += x; bn++; } }
    if (an < 5 || bn < 40 || b <= 0) return null;
    return a / an >= S.volBuild * (b / bn);
  }
  if (r === "bbsqueeze") {
    if (!width) return null;
    const cur = width[d - 1];
    if (cur == null || d - 1 - 250 < 0) return null;
    let below = 0, cnt = 0;
    for (let j = d - 1 - 250; j < d - 1; j++) { const w = width[j]; if (w == null) continue; cnt++; if (w < cur) below++; }
    if (cnt < 250) return null;
    return below / cnt <= S.squeezePct;
  }
  if (r === "rs") {
    if (!spy || d - 64 < 0) return null;
    const a = indexOnOrAfter(spy.d, p.d[d - 1]), b = indexOnOrAfter(spy.d, p.d[d - 64]);
    if (a < 0 || b < 0 || spy.d[a] !== p.d[d - 1] || spy.d[b] !== p.d[d - 64]) return null;
    return Math.log(c[d - 1] / c[d - 64]) - Math.log(spy.c[a] / spy.c[b]) >= S.rs;
  }
  // shortfuel: the newest report settled at least 8 sessions before d
  if (!si?.length) return null;
  const limit = d - S.siLagSessions;
  if (limit < 0) return null;
  let best: [string, number | null] | null = null;
  for (const row of si) if (row[0] <= p.d[limit] && (!best || row[0] > best[0])) best = row;
  if (!best || best[1] == null) return null;
  return best[1] >= S.dtc;
}

export type SetupRow = { reading: Reading; label: string; population: "earnings" | "all events"; nWith: number; nWithout: number; hitWith: number | null; hitWithout: number | null; ratio: number | null; z: number; p: number; pAdj: number | null; halves: [number | null, number | null]; e5Ratio: number | null; unreadable: number; verdict: "passed" | "did not pass" | "too few to tell" };

export function mhRatio(items: Array<{ w: boolean; hit: number; band: number }>): number | null {
  let num = 0, den = 0;
  for (const b of [...new Set(items.map((x) => x.band))].sort((a, c) => a - c)) {
    const g = items.filter((x) => x.band === b);
    const n1 = g.filter((x) => x.w).length, n0 = g.length - n1;
    const a = g.filter((x) => x.w && x.hit).length, c0 = g.filter((x) => !x.w && x.hit).length;
    const N = g.length;
    if (!N) continue;
    num += (a * n0) / N;
    den += (c0 * n1) / N;
  }
  return den > 0 ? num / den : null;
}

export function setupLift(all: Prepared[], spy: { d: string[]; c: number[] } | null, siOf: (s: string) => Array<[string, number | null]> | undefined, strat: (p: Prepared, d: number) => number = (p, d) => p.band[d]): SetupRow[] {
  const S = RULE.setup;
  const rows: Array<Omit<SetupRow, "pAdj" | "verdict">> = [];
  type Item = { w: boolean; hit: number; e5: number; band: number; day: string };
  const pops: Array<["earnings" | "all events", (t: EventType) => boolean]> = [["earnings", (t) => t === "earnings"], ["all events", () => true]];
  for (const reading of READINGS) {
    for (const [population, keep] of pops) {
      const items: Item[] = [];
      let unreadable = 0;
      for (const p of all) {
        const width = reading === "bbsqueeze" ? bollinger(p.c, 20, 2).width : null;
        const seen = new Set<number>();
        for (const [type, list] of p.events) {
          if (!keep(type)) continue;
          for (const d of list) {
            if (seen.has(d)) continue;
            seen.add(d);
            if (d < RULE.minHistory || d + 1 >= p.c.length || !p.eligible[d]) continue;
            const w = readingAt(p, d, reading, spy, width, siOf(p.s));
            if (w == null) { unreadable++; continue; }
            const hit = Math.abs(Math.log(p.c[d + 1] / p.c[d - 1])) >= S.hit2 ? 1 : 0;
            const e5 = d + RULE.window <= p.d.length && hitAt(p.e5, d, RULE.window) >= 0 ? 1 : 0;
            items.push({ w, hit, e5, band: strat(p, d), day: p.d[d] });
          }
        }
      }
      const withG = items.filter((x) => x.w), without = items.filter((x) => !x.w);
      const ratio = mhRatio(items);
      const e5Ratio = mhRatio(items.map((x) => ({ ...x, hit: x.e5 })));
      // expected for each with-item: the without group's hit rate in its band
      const strata = [...new Set(items.map((x) => x.band))];
      const rateWithout = new Map(strata.map((b) => { const g = without.filter((x) => x.band === b); return [b, g.length ? g.filter((x) => x.hit).length / g.length : null] as const; }));
      const byMonth = new Map<string, { o: number; e: number }>();
      for (const x of withG) {
        const r = rateWithout.get(x.band) ?? null;
        if (r == null) continue;
        const m = byMonth.get(monthOf(x.day)) ?? { o: 0, e: 0 };
        m.o += x.hit; m.e += r;
        byMonth.set(monthOf(x.day), m);
      }
      const z = clusterZ(byMonth);
      const days = items.map((x) => x.day).sort();
      const med = days.length ? days[days.length >> 1] : null;
      const halves: [number | null, number | null] = med ? [mhRatio(items.filter((x) => x.day < med)), mhRatio(items.filter((x) => x.day >= med))] : [null, null];
      rows.push({
        reading, label: READING_WORDS[reading], population, nWith: withG.length, nWithout: without.length,
        hitWith: withG.length ? withG.filter((x) => x.hit).length / withG.length : null,
        hitWithout: without.length ? without.filter((x) => x.hit).length / without.length : null,
        ratio, z, p: pUpper(z), halves, e5Ratio, unreadable,
      });
    }
  }
  const judged = rows.map((r, i) => ({ r, i })).filter(({ r }) => r.nWith >= S.nWith && r.nWithout >= S.nWithout);
  const adj = bh(judged.map(({ r }) => r.p));
  const byIndex = new Map(judged.map(({ i }, k) => [i, adj[k]]));
  return rows.map((r, i) => {
    const pAdj = byIndex.get(i) ?? null;
    if (pAdj == null) return { ...r, pAdj, verdict: "too few to tell" as const };
    const ok = (r.ratio ?? 0) >= S.ratio && r.z >= S.z && (r.halves[0] ?? 0) >= S.halfRatio && (r.halves[1] ?? 0) >= S.halfRatio && pAdj <= S.q;
    return { ...r, pAdj, verdict: ok ? ("passed" as const) : ("did not pass" as const) };
  });
}

// ------------------------------------------------------------------ the whole run

export type StudyResults = {
  version: number;
  registered: [string, string];
  status: "scored";
  totals: { symbols: number; bySource: Record<string, number>; sessions: number; firstDay: string | null; lastDay: string | null; onsets: { e1: number; e5: number; e20: number }; splitDropped: number; events: Record<string, number> };
  types: TypeRow[];
  backward: ReturnType<typeof backward>;
  setup: SetupRow[];
  verdicts: { precursors: "passed in part" | "did not pass"; setup: "passed in part" | "did not pass" };
  /** models9 companion (2026-12-14-m9-catalysts5-vol-companion), computed in the same run; never changes the verdicts above. */
  volCompanion?: VolCompanion;
};

export const VOL_COMPANION_ID = "2026-12-14-m9-catalysts5-vol-companion";
export type VolCompanion = {
  registerId: string;
  /** Each type with the volatility tercile in place of the dollar-volume tercile (the parent's bars and BH). */
  types: TypeRow[];
  /** Each reading and population, Mantel-Haenszel over (price band x volatility tercile). */
  setup: SetupRow[];
  /** Per type: event stock-days in the top volatility tercile of their session, and without a volatility. */
  eventVol: Array<{ type: EventType; events: number; topTercile: number; noVol: number }>;
};

/** The companion, from the same prepared rows (the parent's pipeline with volatility coordinates). */
export function volCompanion(all: Prepared[], cal: Calendar, spy: StudyInput["spy"], siOf: (s: string) => Array<[string, number | null]> | undefined): VolCompanion {
  const cuts = tercileCuts(all, "vol");
  const coords = all.map((p) => coordsOf(p, cal, cuts, "vol"));
  const base = { e5: baseCells(all, coords, cal, "e5"), e1: baseCells(all, coords, cal, "e1"), e20: baseCells(all, coords, cal, "e20") };
  const rows = EVENT_TYPES.map((type) => scoreType(all, coords, cal, type, {
    e5: controlCells(base.e5, all, coords, cal, "e5", type, RULE.controlExclusion), e1: controlCells(base.e1, all, coords, cal, "e1", type, RULE.controlExclusion), e20: controlCells(base.e20, all, coords, cal, "e20", type, RULE.controlExclusion),
    e5Near: controlCells(base.e5, all, coords, cal, "e5", type, RULE.controlExclusionNear), e1Near: controlCells(base.e1, all, coords, cal, "e1", type, RULE.controlExclusionNear), e20Near: controlCells(base.e20, all, coords, cal, "e20", type, RULE.controlExclusionNear),
  }));
  const index = new Map(all.map((p, i) => [p, i]));
  const setup = setupLift(all, spy, siOf, (p, d) => p.band[d] * 4 + coords[index.get(p)!].terc[d]);
  const eventVol = EVENT_TYPES.map((type) => {
    let events = 0, topTercile = 0, noVol = 0;
    all.forEach((p, i) => {
      for (const t of p.events.get(type) ?? []) {
        if (t < RULE.minHistory || t + RULE.window > p.d.length || !p.eligible[t]) continue;
        events++;
        const k = coords[i].terc[t];
        if (k === 3) topTercile++;
        if (k === 0) noVol++;
      }
    });
    return { type, events, topTercile, noVol };
  });
  return { registerId: VOL_COMPANION_ID, types: judgeTypes(rows), setup, eventVol };
}

export function runStudy(input: StudyInput, log: (m: string) => void = () => {}): StudyResults {
  const all = input.symbols.filter((x) => x.c.length > RULE.minHistory + RULE.window && x.d.length === x.c.length && x.c.every((v) => v > 0)).map(prepare);
  addCrossTypes(all, input.fomc);
  const cuts = tercileCuts(all);
  const cal = calendarOf(all);
  const coords = all.map((p) => coordsOf(p, cal, cuts));
  log(`${all.length} series prepared; ${cal.day.size} sessions`);
  const base = { e5: baseCells(all, coords, cal, "e5"), e1: baseCells(all, coords, cal, "e1"), e20: baseCells(all, coords, cal, "e20") };
  const rows = EVENT_TYPES.map((type) => {
    const ctl: Ctl = {
      e5: controlCells(base.e5, all, coords, cal, "e5", type, RULE.controlExclusion), e1: controlCells(base.e1, all, coords, cal, "e1", type, RULE.controlExclusion), e20: controlCells(base.e20, all, coords, cal, "e20", type, RULE.controlExclusion),
      e5Near: controlCells(base.e5, all, coords, cal, "e5", type, RULE.controlExclusionNear), e1Near: controlCells(base.e1, all, coords, cal, "e1", type, RULE.controlExclusionNear), e20Near: controlCells(base.e20, all, coords, cal, "e20", type, RULE.controlExclusionNear),
    };
    const r = scoreType(all, coords, cal, type, ctl);
    log(`${type}: ${r.n} events, ${r.hits} hits, lift ${r.lift?.toFixed(2) ?? "-"}`);
    return r;
  });
  const types = judgeTypes(rows);
  const siMap = new Map(input.symbols.map((x) => [x.s, x.si]));
  const setup = setupLift(all, input.spy, (sym) => siMap.get(sym) ?? undefined);
  const companion = volCompanion(all, cal, input.spy, (sym) => siMap.get(sym) ?? undefined);
  log(`volatility companion: ${companion.types.filter((t) => t.verdict === "passed").length} types and ${companion.setup.filter((t) => t.verdict === "passed").length} readings pass`);
  const days = all.flatMap((p) => [p.d[0], p.d[p.d.length - 1]]).sort();
  const events: Record<string, number> = {};
  for (const p of all) for (const [t, l] of p.events) events[t] = (events[t] ?? 0) + l.length;
  const bySource: Record<string, number> = {};
  for (const p of all) bySource[p.src] = (bySource[p.src] ?? 0) + 1;
  return {
    version: STUDY_VERSION,
    registered: [PRECURSORS_ID, SETUP_ID],
    status: "scored",
    totals: {
      symbols: all.length, bySource, sessions: all.reduce((acc, p) => acc + p.d.length, 0), firstDay: days[0] ?? null, lastDay: days[days.length - 1] ?? null,
      onsets: { e1: all.reduce((acc, p) => acc + p.e1.length, 0), e5: all.reduce((acc, p) => acc + p.e5.length, 0), e20: all.reduce((acc, p) => acc + p.e20.length, 0) },
      splitDropped: all.reduce((acc, p) => acc + p.splitDropped, 0), events,
    },
    types,
    backward: backward(all, coords, cal),
    setup,
    verdicts: { precursors: types.some((t) => t.verdict === "passed") ? "passed in part" : "did not pass", setup: setup.some((t) => t.verdict === "passed") ? "passed in part" : "did not pass" },
    volCompanion: companion,
  };
}

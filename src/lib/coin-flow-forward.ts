// Register 2026-12-07-crypto-orderflow-forward, pure: the hourly record's shape, the frozen forecasts, the grading of
// one record from 5-minute candles, and the tally that judges the test. Every definition below is the register
// entry's (research/register.json); change one and it is a new version, not this test. The collector steps that
// write and grade the records are in coin-desk.server.ts.
import { takerImbalance, type Candle, priceAt } from "./coin-flow.ts";

export const FORWARD_ID = "2026-12-07-crypto-orderflow-forward";
export const RECORD_KIND = "coin-flow-hour";
export const VERSION = "orderflow-v1";
export const FIRST_HOUR = "2026-12-07T00:00:00.000Z";
export const JUDGE_DAY = "2027-03-07";
/** tabs7-b (dataaudit9 O4): the hours judged are those ending before this instant (90 days from 2026-12-07). */
export const JUDGE_CUTOFF_MS = Date.parse(`${JUDGE_DAY}T00:00:00Z`);
/** At the latest, judge this long after the judge day even if an hour is still ungraded (give-up 3 days + 24 hours). */
export const JUDGE_WAIT_MS = 4 * 86400_000;
/**
 * tabs7-b (O4): "Judged once, on 2027-03-07". Judge when the judge day has come and every hour before it is graded or
 * given up (`pendingBefore` = 0), or JUDGE_WAIT_MS after the judge day at the latest. The caller stores the verdict and
 * never recomputes it. Pure.
 */
export function judgeNow(nowMs: number, pendingBefore: number): boolean {
  return nowMs >= JUDGE_CUTOFF_MS && (pendingBefore === 0 || nowMs >= JUDGE_CUTOFF_MS + JUDGE_WAIT_MS);
}
/** The hours the verdict is judged on: those ending before JUDGE_CUTOFF_MS. Pure. */
export const beforeJudge = (hourEnd: string): boolean => Date.parse(hourEnd) < JUDGE_CUTOFF_MS;
export const HORIZONS = [4, 24] as const;
export type Horizon = (typeof HORIZONS)[number];
/** Write the record for hour E only between E + 2 minutes and E + 55 minutes; later is a missed hour (never backfilled). */
export const WRITE_FROM_MS = 2 * 60_000;
export const WRITE_UNTIL_MS = 55 * 60_000;
/** Records are kept 400 days, then deleted. */
export const KEEP_DAYS = 400;
/** Give up grading a horizon when its candle has not appeared within 3 days of the exit time. */
export const GIVE_UP_MS = 3 * 86400_000;
export const SCALE = 0.1;
export const MOMENTUM_FULL = 0.05;
export const PLACEBO_DRAWS = 200;
export const PLACEBO_SEED = 20261207;
export const MIN_DAYS = 60;

/** What is written for one coin and one closed hour. */
export type FlowRecord = {
  v: typeof VERSION;
  coin: string;
  /** End of the summarised hour E (ISO, on the hour). */
  hourEnd: string;
  /** When the record was written (A), the book read and the anchor price taken. */
  writtenAt: string;
  /** OKX spot taker volume for [E - 1h, E), coins. */
  takerBuy: number | null;
  takerSell: number | null;
  /** Coinbase book imbalance within 1% of the mid at A, (bid - ask) / (bid + ask) in dollars. */
  book1: number | null;
  book2: number | null;
  spreadBps: number | null;
  /** Coinbase mid at A: the anchor price P0. */
  mid: number | null;
  /** Coinbase hourly closes at E and at E - 24h. */
  closeE: number | null;
  closeE24: number | null;
};

export type Scores = { flow: number | null; pFlow: number | null; mom: number | null; pMom: number | null };

const clamp = (x: number, lo = -1, hi = 1) => Math.max(lo, Math.min(hi, x));

/** S = mean of the taker imbalance and the 1% book imbalance (both -1..1); null when either is missing. Frozen. */
export function scores(r: Pick<FlowRecord, "takerBuy" | "takerSell" | "book1" | "closeE" | "closeE24">): Scores {
  const ti = r.takerBuy != null && r.takerSell != null ? takerImbalance({ buy: r.takerBuy, sell: r.takerSell }) : null;
  const flow = ti != null && r.book1 != null ? (ti + r.book1) / 2 : null;
  const mom = r.closeE != null && r.closeE24 != null && r.closeE24 > 0 ? r.closeE / r.closeE24 - 1 : null;
  return {
    flow,
    pFlow: flow == null ? null : 0.5 + SCALE * clamp(flow),
    mom,
    pMom: mom == null ? null : 0.5 + SCALE * clamp(mom / MOMENTUM_FULL),
  };
}

/** The hour a write at `now` is for, or null outside the write window. */
export function hourToWrite(now: number): string | null {
  const e = Math.floor(now / 3600_000) * 3600_000;
  const late = now - e;
  if (late < WRITE_FROM_MS || late > WRITE_UNTIL_MS) return null;
  if (e < Date.parse(FIRST_HOUR)) return null;
  return new Date(e).toISOString();
}

export type Outcome = { p4: number | null; p24: number | null; r4: number | null; r24: number | null; gaveUp4?: boolean; gaveUp24?: boolean };

/** Exit prices from 5-minute candles: the open of the first candle at or after A + h (within 30 minutes). */
export function gradeRecord(rec: Pick<FlowRecord, "writtenAt" | "mid">, candles: readonly Candle[], now: number): Outcome | null {
  const a = Date.parse(rec.writtenAt);
  if (!Number.isFinite(a) || rec.mid == null || !(rec.mid > 0)) return { p4: null, p24: null, r4: null, r24: null, gaveUp4: true, gaveUp24: true };
  const out: Outcome = { p4: null, p24: null, r4: null, r24: null };
  for (const h of HORIZONS) {
    const exit = a + h * 3600_000;
    const p = priceAt(candles, exit);
    if (p != null) {
      out[`p${h}`] = p;
      out[`r${h}`] = p / rec.mid - 1;
    } else if (now > exit + GIVE_UP_MS) out[`gaveUp${h}`] = true;
  }
  // Not finished: a horizon with no price that has not been given up waits for the next pass.
  const done = HORIZONS.every((h) => out[`r${h}`] != null || out[`gaveUp${h}`] === true);
  return done ? out : null;
}

/** 5-minute candle windows (at most 300 candles = 25 h) that cover every exit of the given anchors. Pure. */
export function candleWindows(anchors: readonly number[]): Array<{ start: number; end: number }> {
  const exits = anchors.flatMap((a) => HORIZONS.map((h) => a + h * 3600_000)).sort((x, y) => x - y);
  const out: Array<{ start: number; end: number }> = [];
  const span = 24 * 3600_000;
  for (const x of exits) {
    const cur = out[out.length - 1];
    if (cur && x + 30 * 60_000 <= cur.end) continue;
    const start = x - 5 * 60_000;
    out.push({ start, end: start + span });
  }
  return out;
}

// ------------------------------------------------------------------ the tally

export type GradedRow = { coin: string; hourEnd: string; flow: number | null; pFlow: number | null; pMom: number | null; r4: number | null; r24: number | null };

const brier = (p: number, up: boolean) => (p - (up ? 1 : 0)) ** 2;

/** mulberry32, as in the register's placebo. */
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

/** Newey-West (Bartlett) t of a series' mean. */
export function nwT(xs: readonly number[], lags: number): number | null {
  const k = xs.length;
  if (k < 3) return null;
  const m = xs.reduce((s, x) => s + x, 0) / k;
  const d = xs.map((x) => x - m);
  let v = d.reduce((s, x) => s + x * x, 0) / k;
  for (let l = 1; l <= Math.min(lags, k - 1); l++) {
    let c = 0;
    for (let i = l; i < k; i++) c += d[i] * d[i - l];
    v += 2 * (1 - l / (lags + 1)) * (c / k);
  }
  const se = Math.sqrt(Math.max(v, 0) / k);
  return se > 0 ? m / se : null;
}

export type HorizonTally = {
  h: Horizon;
  rows: number;
  days: number;
  hitRate: number | null;
  /** Mean daily Brier gain of the flow forecast over 0.5 and over momentum (positive = flow better). */
  vsHalf: number | null; tHalf: number | null;
  vsMom: number | null; tMom: number | null;
  halves: [number | null, number | null];
  placeboPassShare: number | null;
  pass: boolean;
};

function dailyGains(rows: readonly GradedRow[], h: Horizon, flowP: (r: GradedRow, i: number) => number | null): { half: number[]; mom: number[]; days: string[] } {
  const byDay = new Map<string, { half: number[]; mom: number[] }>();
  rows.forEach((r, i) => {
    const ret = h === 4 ? r.r4 : r.r24;
    const p = flowP(r, i);
    if (ret == null || ret === 0 || p == null || r.pMom == null) return;
    const up = ret > 0;
    const day = r.hourEnd.slice(0, 10);
    const g = byDay.get(day) ?? { half: [], mom: [] };
    g.half.push(brier(0.5, up) - brier(p, up));
    g.mom.push(brier(r.pMom, up) - brier(p, up));
    byDay.set(day, g);
  });
  const days = [...byDay.keys()].sort();
  const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
  return { half: days.map((d) => mean(byDay.get(d)!.half)), mom: days.map((d) => mean(byDay.get(d)!.mom)), days };
}

const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
const LAGS: Record<Horizon, number> = { 4: 1, 24: 2 };

function passes(half: number[], mom: number[], h: Horizon): { pass: boolean; tHalf: number | null; tMom: number | null; halves: [number | null, number | null] } {
  const tHalf = nwT(half, LAGS[h]);
  const tMom = nwT(mom, LAGS[h]);
  const cut = Math.floor(half.length / 2);
  const halves: [number | null, number | null] = [mean(half.slice(0, cut)), mean(half.slice(cut))];
  const mh = mean(half), mm = mean(mom);
  const pass = mh != null && mm != null && mh > 0 && mm > 0 && (tHalf ?? 0) >= 2 && (tMom ?? 0) >= 2 && (halves[0] ?? 0) > 0 && (halves[1] ?? 0) > 0;
  return { pass, tHalf, tMom, halves };
}

/** One horizon's figures over the graded rows (forward coins only). */
export function tallyHorizon(rows: readonly GradedRow[], h: Horizon, draws = PLACEBO_DRAWS): HorizonTally {
  const use = rows.filter((r) => (r.coin === "BTC" || r.coin === "ETH" || r.coin === "SOL") && r.pFlow != null);
  const real = dailyGains(use, h, (r) => r.pFlow);
  const graded = use.filter((r) => (h === 4 ? r.r4 : r.r24) != null && (h === 4 ? r.r4 : r.r24) !== 0 && r.pMom != null);
  const hits = graded.filter((r) => r.flow != null && r.flow !== 0 && Math.sign(r.flow) === Math.sign((h === 4 ? r.r4 : r.r24)!)).length;
  const signed = graded.filter((r) => r.flow != null && r.flow !== 0).length;
  const p = passes(real.half, real.mom, h);
  // Placebo: within each day, the flow forecasts are shuffled among that day's rows; the same pass rule is applied.
  let placeboPassShare: number | null = null;
  if (real.days.length >= 3 && draws > 0) {
    const rnd = mulberry32(PLACEBO_SEED + h);
    let passed = 0;
    const byDay = new Map<string, number[]>();
    use.forEach((r, i) => {
      const d = r.hourEnd.slice(0, 10);
      byDay.set(d, [...(byDay.get(d) ?? []), i]);
    });
    for (let k = 0; k < draws; k++) {
      const perm = new Map<number, number>();
      for (const idx of byDay.values()) {
        const sh = [...idx];
        for (let i = sh.length - 1; i > 0; i--) {
          const j = Math.floor(rnd() * (i + 1));
          [sh[i], sh[j]] = [sh[j], sh[i]];
        }
        idx.forEach((from, i) => perm.set(from, sh[i]));
      }
      const g = dailyGains(use, h, (_r, i) => use[perm.get(i) ?? i].pFlow);
      if (passes(g.half, g.mom, h).pass) passed++;
    }
    placeboPassShare = passed / draws;
  }
  return { h, rows: graded.length, days: real.days.length, hitRate: signed ? hits / signed : null, vsHalf: mean(real.half), tHalf: p.tHalf, vsMom: mean(real.mom), tMom: p.tMom, halves: p.halves, placeboPassShare, pass: p.pass };
}

export type Verdict = "filling in" | "PASS" | "NO EDGE" | "VOID" | "TOO FEW TO TELL";

/** The verdict per horizon: nothing is judged before JUDGE_DAY. */
export function verdictOf(t: HorizonTally, today: string): Verdict {
  if (today < JUDGE_DAY) return "filling in";
  if (t.days < MIN_DAYS) return "TOO FEW TO TELL";
  if (t.placeboPassShare != null && t.placeboPassShare > 0.1) return "VOID";
  return t.pass ? "PASS" : "NO EDGE";
}

/** The label every order-flow reading carries on screen. */
export function flowLabel(verdicts: readonly Verdict[]): string {
  return verdicts.includes("PASS") ? `Passed its forward test (${FORWARD_ID}) on at least one horizon; still not advice.` : "Untested — shown as context, not used in any score.";
}

// buys1 item 4: the stricter stock BUY's forward record, in shadow (register 2026-12-27-buys1-strict-buy-forward, written
// before this file; every number here is fixed there). Pure parts: the rule, the comparison group, one session's grade
// and the block statistic a sequential look reads. Nothing here is shown on a page.
import { costOf } from "../learn/wl-model.ts";
import { fnv1a } from "../signals/forward.ts";
import { tToZ } from "../bp7/sequential.ts";
import { nw6 } from "../ratings6/study.ts";

export const STRICT_ID = "2026-12-27-buys1-strict-buy-forward";
export const STRICT_KIND = "buys1-strict-day";
export const STRICT_KIND_20 = "buys1-strict-20";
export const STRICT_CARD_KEY = "buys1-strict-card";
export const S1 = { version: "strict-v1", close: 5, dv: 2e7, nearHigh: 0.05, bars: 252, sma: 200, base: 200, seed: 20270104, h: 20, block: 20, minBlockSessions: 5, decided: 0.9, waitSessions: 3 } as const;

/** One Screener row of the session (stocks and ADRs, any reading). */
export type StrictInput = { symbol: string; verdict: number | null; close: number; dollarVol: number | null; dvBasis: string | null; laggard: boolean };
export const easyToTrade = (x: StrictInput): boolean => x.close >= S1.close && x.dvBasis === "usual" && (x.dollarVol ?? 0) >= S1.dv && !x.laggard;

/** Within 5% of the highest of the last 252 closes, the newest included; null with fewer closes. */
export function nearHigh(closes: readonly number[]): boolean | null {
  const w = closes.slice(-S1.bars);
  if (w.length < S1.bars || w.some((c) => !(c > 0))) return null;
  return w[w.length - 1] / Math.max(...w) - 1 >= -S1.nearHigh;
}
/** Closer to its average than this, SPY is level with it: adding 200 closes leaves a rounding of about 1e-15 of the sum (audit31: 200 closes of 738.58 average 738.5799999999998). */
export const LEVEL = 1e-9;
/** SPY's close above its own 200-session average; null with fewer closes. */
export function marketUp(spy: readonly number[]): boolean | null {
  const w = spy.slice(-S1.sma);
  if (w.length < S1.sma || w.some((c) => !(c > 0))) return null;
  return w[w.length - 1] > (w.reduce((a, b) => a + b, 0) / w.length) * (1 + LEVEL);
}

export type StrictDetail = {
  registerId: string; version: string; day: string; marketUp: boolean;
  names: Array<[symbol: string, close: number]>; base: Array<[symbol: string, close: number]>;
  /** Counts at the write: strong and easy to trade, easy to trade in all, left out for a short or split history. */
  strong: number; easy: number; unread: number;
};
export function strictRecordOf(day: string, rows: readonly StrictInput[], up: boolean, high: ReadonlyMap<string, boolean | null>): StrictDetail {
  const easy = rows.filter(easyToTrade);
  const strong = easy.filter((x) => x.verdict === 2);
  const base = [...easy].sort((a, b) => fnv1a(`${a.symbol}|${day}`, S1.seed) - fnv1a(`${b.symbol}|${day}`, S1.seed) || (a.symbol < b.symbol ? -1 : 1)).slice(0, S1.base);
  return {
    registerId: STRICT_ID, version: S1.version, day, marketUp: up,
    names: up ? strong.filter((x) => high.get(x.symbol) === true).map((x) => [x.symbol, x.close]) : [],
    base: base.map((x) => [x.symbol, x.close]),
    strong: strong.length, easy: easy.length, unread: up ? strong.filter((x) => high.get(x.symbol) == null).length : 0,
  };
}

type Arm = { n: number; mean: number | null; hits: number };
export type StrictOutcome = { registerId: string; day: string; horizonDay: string; spy: number; rule: Arm; base: Arm; unlabelled: number };
export function gradeStrict(d: StrictDetail, horizonDay: string, closes: ReadonlyMap<string, [number | null, number | null]>, spyCloses: [number | null, number | null]): StrictOutcome | null {
  if (!(Number(spyCloses[0]) > 0) || !(Number(spyCloses[1]) > 0)) return null;
  const spy = Number(spyCloses[1]) / Number(spyCloses[0]) - 1;
  const arm = (list: StrictDetail["names"]): Arm => {
    const xs: number[] = [];
    for (const [s, c0] of list) {
      const c = closes.get(s);
      if (c && Number(c[0]) > 0 && Number(c[1]) > 0) xs.push(Number(c[1]) / Number(c[0]) - 1 - spy - costOf(c0));
    }
    return { n: xs.length, mean: xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null, hits: xs.filter((x) => x > 0).length };
  };
  const rule = arm(d.names), base = arm(d.base);
  return { registerId: STRICT_ID, day: d.day, horizonDay, spy, rule, base, unlabelled: d.names.length - rule.n };
}

export type StrictLook = { rows: number; z: number | null; otherBarsOk: boolean; vsSpy: number | null; vsBase: number | null };
/** The registered statistic. `at`: whole NYSE sessions from the first written session to an outcome's own. */
export function strictLook(outs: readonly StrictOutcome[], at: (day: string) => number): StrictLook {
  const by = new Map<number, Array<[number, number]>>();
  for (const o of outs) {
    if (o.rule.mean == null || o.base.mean == null) continue;
    const b = Math.floor(at(o.day) / S1.block);
    by.set(b, [...(by.get(b) ?? []), [o.rule.mean, o.rule.mean - o.base.mean]]);
  }
  const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  const blocks = [...by.entries()].filter(([, v]) => v.length >= S1.minBlockSessions).sort((a, b) => a[0] - b[0]).map(([, v]) => [mean(v.map((x) => x[0]))!, mean(v.map((x) => x[1]))!] as const);
  const cut = Math.floor(blocks.length / 2);
  const col = (k: 0 | 1) => {
    const xs = blocks.map((b) => b[k]), t = nw6(xs, 1).t;
    return { mean: mean(xs), z: t == null ? null : tToZ(t, blocks.length), halves: cut > 0 && mean(xs.slice(0, cut))! > 0 && mean(xs.slice(cut))! > 0 };
  };
  const [spy, base] = [col(0), col(1)];
  return { rows: blocks.length, z: spy.z == null || base.z == null ? null : Math.min(spy.z, base.z), otherBarsOk: spy.halves && base.halves, vsSpy: spy.mean, vsBase: base.mean };
}

/** What may be read before a look: counts only, never a return. */
export type StrictCard = { registerId: string; written: number; firstDay: string | null; lastDay: string | null; graded: number; noCall: number; names: { mean: number | null; median: number | null } };
export function strictCardOf(days: ReadonlyArray<{ day: string; names: number }>, graded: number): StrictCard {
  const n = days.map((d) => d.names).sort((a, b) => a - b), sorted = days.map((d) => d.day).sort();
  return { registerId: STRICT_ID, written: days.length, firstDay: sorted[0] ?? null, lastDay: sorted.at(-1) ?? null, graded, noCall: n.filter((x) => !x).length, names: { mean: n.length ? n.reduce((a, b) => a + b, 0) / n.length : null, median: n.length ? n[n.length >> 1] : null } };
}

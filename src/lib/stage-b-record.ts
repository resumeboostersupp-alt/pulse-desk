// models5 stage B forward records (pure). Register 2026-12-13-m5-vol-forward-pages (the swing forecast, written when a
// stock's "Where prices are heading" block is read) and the market-state part of 2026-12-13-m5-stage-b-forward.
import { onTime } from "./sig6/on-time.ts";
import { REGIME_ID, STAGE_B_FWD_ID, VOL_PAGES_FWD_ID, type MarketState } from "./vol-panel.ts";

export const VOL_FWD_FROM = "2026-12-13T18:07:00Z";
export const VOL_READ_AT = { rows: 300, sessions: 20 };
export const REGIME_READ_WEEKS = 20;

export type VolDetail = { v: 1; test: string; day: string; close: number; tryId: string; f: { v5: number; v20: number; e5: number; e20: number }; madeAt: string };
export type VolOutcome = { rv5: number; rv20: number; out5: string; out20: string };
export type RegimeDetail = { v: 1; test: string; day: string; state: MarketState; pct: number; breadth: number; stocks: number; madeAt: string };

export const qlike = (rv: number, f: number): number | null => (rv > 0 && f > 0 ? rv / f - Math.log(rv / f) - 1 : null);

/** Realised variance over the sessions after `day`, from stored closes; null when a close is missing. */
export function realised(closes: { d: string[]; c: number[] }, day: string, h: number): number | null {
  const i = closes.d.indexOf(day);
  if (i < 0 || i + h >= closes.d.length) return null;
  let s = 0;
  for (let k = i + 1; k <= i + h; k++) {
    const a = closes.c[k - 1], b = closes.c[k];
    if (!(a > 0 && b > 0)) return null;
    s += Math.log(b / a) ** 2;
  }
  return s;
}

/**
 * tests2 (register 2026-12-29-tests2-swing-forecast-rows-on-time): a row counts only when it was made before 13:30 UTC on
 * the session after the one it stands for. A time that cannot be read does not count.
 */
export const rowOnTime = (d: Pick<VolDetail, "day" | "madeAt">): boolean => onTime(d.day, d.madeAt || null).onTime === true;

export type VolForward = { h: number; n: number; sessions: number; stocks: number; gain: number | null; t: number | null; verdict: "holding" | "not holding" | "too few to tell"; line: string };

/** Per horizon: QLIKE gain of the try against EWMA, clustered by session. */
export function scoreVolForward(rows: Array<{ subject: string; madeAt: string; d: VolDetail; o: VolOutcome }>, nw: (xs: number[], lag: number) => { mean: number; t: number }): VolForward[] {
  const kept = rows.filter((r) => Date.parse(r.madeAt) >= Date.parse(VOL_FWD_FROM) && rowOnTime(r.d));
  return ([5, 20] as const).map((h) => {
    const by = new Map<string, number[]>();
    const stocks = new Set<string>();
    for (const r of kept) {
      const rv = h === 5 ? r.o.rv5 : r.o.rv20;
      const a = qlike(rv, h === 5 ? r.d.f.e5 : r.d.f.e20), b = qlike(rv, h === 5 ? r.d.f.v5 : r.d.f.v20);
      if (a == null || b == null) continue;
      const list = by.get(r.d.day) ?? [];
      list.push(a - b);
      by.set(r.d.day, list);
      stocks.add(r.subject);
    }
    const days = [...by.keys()].sort();
    const per = days.map((d) => { const l = by.get(d)!; return l.reduce((s, x) => s + x, 0) / l.length; });
    const n = days.reduce((s, d) => s + by.get(d)!.length, 0);
    if (n < VOL_READ_AT.rows || days.length < VOL_READ_AT.sessions) return { h, n, sessions: days.length, stocks: stocks.size, gain: null, t: null, verdict: "too few to tell", line: `Recorded live on ${n.toLocaleString("en-US")} stock-sessions graded so far (${days.length} sessions); read at ${VOL_READ_AT.rows} over ${VOL_READ_AT.sessions} sessions.` };
    const r = nw(per, 4);
    const verdict = r.mean > 0 && r.t >= 2 ? "holding" : r.mean <= 0 ? "not holding" : "too few to tell";
    return { h, n, sessions: days.length, stocks: stocks.size, gain: r.mean, t: r.t, verdict, line: `Live, ${h} sessions: ${verdict === "holding" ? "beating" : verdict === "not holding" ? "not beating" : "not yet clearly beating"} the plain swing on ${n.toLocaleString("en-US")} stock-sessions (gain ${r.mean.toFixed(3)}, t ${r.t.toFixed(1)}). Stocks people opened, not a random sample.` };
  });
}

export type RegimeForward = { weeks: Record<MarketState, number>; held: Record<MarketState, { h5: { n: number; held: number }; h20: { n: number; held: number } }>; line: string };

export function regimeForward(rows: Array<{ d: RegimeDetail; c5: { n: number; held: number } | null; c20: { n: number; held: number } | null }>): RegimeForward {
  const weeks = { calm: 0, mixed: 0, stressed: 0 } as Record<MarketState, number>;
  const z = () => ({ h5: { n: 0, held: 0 }, h20: { n: 0, held: 0 } });
  const held = { calm: z(), mixed: z(), stressed: z() } as RegimeForward["held"];
  for (const r of rows) {
    weeks[r.d.state]++;
    if (r.c5) { held[r.d.state].h5.n += r.c5.n; held[r.d.state].h5.held += r.c5.held; }
    if (r.c20) { held[r.d.state].h20.n += r.c20.n; held[r.d.state].h20.held += r.c20.held; }
  }
  const total = Object.values(weeks).reduce((s, x) => s + x, 0);
  const line = total ? `${total} week${total === 1 ? "" : "s"} labelled live (${weeks.calm} calm, ${weeks.mixed} mixed, ${weeks.stressed} stressed); coverage by state is read at ${REGIME_READ_WEEKS} weeks in a state.` : "No week labelled live yet.";
  return { weeks, held, line };
}

export type StageBRecord = { at: string; vol: VolForward[]; regime: RegimeForward; now: { day: string; state: MarketState; pct: number; breadth: number; stocks: number } | null; tests: string[] };
export const STAGE_B_TESTS = [VOL_PAGES_FWD_ID, STAGE_B_FWD_ID, REGIME_ID];

// buys8 item 2: the strict BUY's own lists graded with companies that stop trading left in, at their last stored close
// (register 2026-12-28-buys8-strict-buy-stopped-forward, written before this file; every number is fixed there). The
// lists are buys1's (kind buys1-strict-day), the stopped-company rule is buys7's (accel.ts gradeCompany), neither
// changed. Pure. Shadow: nothing is shown on a page.
import { costOf } from "../learn/wl-model.ts";
import { S1, type StrictDetail, type StrictOutcome } from "../buys1/strict.ts";
import { gradeCompany, type How, type Window } from "../buys7/accel.ts";

export const TWIN_ID = "2026-12-28-buys8-strict-buy-stopped-forward";
export const TWIN_KIND = "buys8-strict-stopped-20";
export const TWIN_CARD_KEY = "buys8-strict-stopped-card";

type Counts = Record<How | "split", number>;
export type TwinArm = { n: number; mean: number | null; hits: number; meanStoppedAtZero: number | null; counts: Counts };
export type TwinOutcome = Omit<StrictOutcome, "rule" | "base"> & { rule: TwinArm; base: TwinArm };

/** One session's grade. strictLook (buys1) reads it as it stands: the block statistic is the same. */
export function gradeTwin(d: StrictDetail, horizonDay: string, windows: ReadonlyMap<string, Window>, spyCloses: readonly [number | null, number | null]): TwinOutcome | null {
  if (!(Number(spyCloses[0]) > 0) || !(Number(spyCloses[1]) > 0)) return null;
  const spy = Number(spyCloses[1]) / Number(spyCloses[0]) - 1;
  const arm = (list: StrictDetail["names"]): TwinArm => {
    const counts: Counts = { "at H": 0, renamed: 0, stopped: 0, gap: 0, deal: 0, "left out": 0, split: 0 };
    const xs: number[] = [], zero: number[] = [];
    for (const [s, c0] of list) {
      const g = gradeCompany(windows.get(s) ?? null, c0, d.day, horizonDay);
      counts[g.how]++;
      if (g.split) counts.split++;
      if (g.ret == null) continue;
      xs.push(g.ret - spy - costOf(c0));
      zero.push((g.how === "stopped" ? -1 : g.ret) - spy - costOf(c0));
    }
    const mean = (v: readonly number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null);
    return { n: xs.length, mean: mean(xs), hits: xs.filter((x) => x > 0).length, meanStoppedAtZero: mean(zero), counts };
  };
  const rule = arm(d.names), base = arm(d.base);
  return { registerId: TWIN_ID, day: d.day, horizonDay, spy, rule, base, unlabelled: d.names.length - rule.n };
}

/** The share of the names with a close at the horizon (the grading wait); 1 on a session without a name. */
export const twinShare = (d: StrictDetail, horizonDay: string, windows: ReadonlyMap<string, Window>): number =>
  d.names.length ? d.names.filter(([s]) => windows.get(s)?.closes.some(([x]) => x === horizonDay)).length / d.names.length : 1;
export const twinWaits = (share: number, sessionsPast: number): boolean => share < S1.decided && sessionsPast < S1.waitSessions;

/** What may be read before a look: counts only, never a return. */
export type TwinCard = { registerId: string; graded: number; stopped: number; renamed: number; leftOut: number; stoppedInBase: number };

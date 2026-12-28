// sentiment7 item 1: the media tone a market page SHOWS, as a forward record per asset class (register
// 2026-12-22-sentiment7-live-record, written before the recorder, the grader or any record existed). Pure: no
// database, no network, no clock. The writer and the grader are in live.server.ts (its own job, /api/jobs?mode=
// sentiment7-live, sentiment7-live.yml; never the collector's grade lane).
//
// What a row records is what the page says at D's close: the score (sentiment5/score.ts, the page's stance reader v4),
// its counted stories, the age of its newest dated counted story, and its STATE: shown (worded), no-tone (the no-lean
// rule of 2026-12-22-sentiment7-no-lean-and-v3), not-worded (the stance gate), stale (the stale guard), none (no score).
// The grade is the excess return over the next 5 sessions; a cell is the per-session mean of sign(score) x return,
// net of one round trip, over shown rows with |score| >= 20. Expected answer, written down first: no edge anywhere.
import type { AssetClass } from "../sentiment-core/relevance.ts";
import { neweyWestT } from "../harness.ts";
import { mulberry32 } from "../breakout-stats.ts";

export const LIVE_KIND = "sentiment7-live";
export const LIVE_TEST_ID = "2026-12-22-sentiment7-live-record";
export const LIVE_TALLY_KEY = "sentiment7-live-tally";
export const LIVE_RULE = Object.freeze({
  firstDay: "2026-12-28",
  /** The first session whose 5-session grade exists: 2026-12-28 plus five sessions (nyse-calendar; checked in live.test.ts). */
  firstGrade: "2027-01-05",
  /** Written from D's close plus 30 minutes and before 13:30 UTC on the next session. */
  settleMinutes: 30,
  writeByUtc: "13:30",
  lean: 20,
  horizon: 5,
  /** Round trip, as fractions, by price source: stocks and funds, coins, futures. */
  cost: { e: 0.002, c: 0.004, f: 0.0005 } as Record<PriceKind, number>,
  minRows: 5,
  minSessions: 60,
  passT: 2.4,
  lateDays: 10,
  draws: 200,
  seed: 20261228,
  voidShare: 0.05,
  judgeOn: "2027-06-30",
  recordsBy: "2027-05-31",
});

export type LiveState = "shown" | "no-tone" | "not-worded" | "stale" | "none";
/** Where a row's closes come from: e screen_days (SPY the benchmark), c the breakout records (BTC-USD the benchmark but for bitcoin), f the breakout records raw. */
export type PriceKind = "e" | "c" | "f";
/** [symbol, relevance class, score (-100..100 or null), counted stories in 37 days, hours from the newest dated counted story to D's close (null with none), state, price kind] */
export type LiveRow = [string, AssetClass, number | null, number, number | null, LiveState, PriceKind];
export type LiveDay = { day: string; writtenAt: string; version: 1; rows: LiveRow[]; skipped?: string; notes?: string[] };
export type LiveOutcome = { gradedAt: string; r5: Record<string, number>; dropped: string[] };
export const LIVE_CLASSES: readonly AssetClass[] = ["equity", "crypto", "commodity", "index", "fx", "rates"];

/** What the page says about a score: the no-lean rule first, then the stance gate, then the stale guard. */
export function liveState(a: { score: number | null; toneShown: boolean; worded: boolean; stale: boolean }): LiveState {
  if (a.score == null) return "none";
  if (!a.toneShown) return "no-tone";
  if (!a.worded) return "not-worded";
  if (a.stale) return "stale";
  return "shown";
}

const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** Per counted session: mean over the picked rows (|score| >= 20) of sign(score) x 5-session excess return, net of a round trip; null under 5 rows. */
export function sessionValue(rows: readonly LiveRow[], out: LiveOutcome, pick: (r: LiveRow) => boolean, signs?: (i: number, r: LiveRow) => number): number | null {
  const xs: number[] = [];
  let i = 0;
  for (const r of rows) {
    if (r[2] == null || Math.abs(r[2]) < LIVE_RULE.lean || !pick(r)) continue;
    const ret = out.r5[r[0]];
    if (ret == null || !Number.isFinite(ret)) continue;
    const s = signs ? signs(i++, r) : Math.sign(r[2]);
    xs.push(s * ret - LIVE_RULE.cost[r[6]]);
  }
  return xs.length >= LIVE_RULE.minRows ? mean(xs) : null;
}

export type LiveCell = { cell: string; cls: AssetClass; shadow: boolean; sessions: number; rows: number; mean: number | null; t: number | null; halves: [number | null, number | null]; placeboShare: number | null; verdict: "collecting" | "MEETS THE BAR BEFORE THE CORRECTION" | "FAIL" | "TOO FEW TO TELL" | "VOID" | "reported" };
export type LiveTally = { asOf: string; status: "collecting" | "judged"; records: number; graded: number; skipped: number; states: Record<string, Record<LiveState, number>>; cells: LiveCell[] };

const hidden = (r: LiveRow) => r[5] === "no-tone" || r[5] === "not-worded" || r[5] === "stale";

/**
 * What an address may show: until the judging day the counts only, never a mean, a t or a half (algo14). A cell that met
 * its bar is not a pass until scripts/whole-register.mjs has taken the entry's whole-register step.
 */
export const shownTally = (t: LiveTally): LiveTally => (t.status === "judged" ? t : { ...t, cells: t.cells.map((c): LiveCell => ({ ...c, mean: null, t: null, halves: [null, null], placeboShare: null })) });

/** The tally of every graded record; judged once on and after the judging day (records written by recordsBy only). */
export function liveTally(days: ReadonlyArray<{ rec: LiveDay; out: LiveOutcome | null }>, nowDay: string): LiveTally {
  const due = nowDay >= LIVE_RULE.judgeOn;
  const use = days.filter((d) => !d.rec.skipped && (!due || d.rec.day <= LIVE_RULE.recordsBy)).sort((a, b) => (a.rec.day < b.rec.day ? -1 : 1));
  const states: LiveTally["states"] = {};
  for (const d of use) for (const r of d.rec.rows) {
    states[r[1]] ??= { shown: 0, "no-tone": 0, "not-worded": 0, stale: 0, none: 0 };
    states[r[1]][r[5]]++;
  }
  const cells: LiveCell[] = [];
  for (const cls of LIVE_CLASSES) {
    for (const shadow of [false, true]) {
      const pick = (r: LiveRow) => r[1] === cls && (shadow ? hidden(r) : r[5] === "shown");
      const graded = use.filter((d) => d.out);
      const xs: number[] = [];
      let rows = 0;
      for (const d of graded) {
        const v = sessionValue(d.rec.rows, d.out!, pick);
        if (v == null) continue;
        xs.push(v);
        rows += d.rec.rows.filter((r) => pick(r) && r[2] != null && Math.abs(r[2]) >= LIVE_RULE.lean && d.out!.r5[r[0]] != null).length;
      }
      const nw = neweyWestT(xs, LIVE_RULE.horizon);
      const k = Math.floor(xs.length / 2);
      const halves: [number | null, number | null] = [mean(xs.slice(0, k)), mean(xs.slice(k))];
      let placeboShare: number | null = null;
      let verdict: LiveCell["verdict"] = shadow ? "reported" : "collecting";
      if (!shadow && due) {
        if (xs.length < LIVE_RULE.minSessions) verdict = "TOO FEW TO TELL";
        else {
          const rnd = mulberry32(LIVE_RULE.seed + LIVE_CLASSES.indexOf(cls));
          let reach = 0;
          for (let i = 0; i < LIVE_RULE.draws; i++) {
            const ys: number[] = [];
            for (const d of graded) {
              // The session's own signs, shuffled among its rows (the count of positive and negative leans kept).
              const signs = d.rec.rows.filter((r) => pick(r) && r[2] != null && Math.abs(r[2]) >= LIVE_RULE.lean && d.out!.r5[r[0]] != null).map((r) => Math.sign(r[2]!));
              for (let j = signs.length - 1; j > 0; j--) {
                const k = Math.floor(rnd() * (j + 1));
                [signs[j], signs[k]] = [signs[k], signs[j]];
              }
              const v = sessionValue(d.rec.rows, d.out!, pick, (n) => signs[n] ?? 0);
              if (v != null) ys.push(v);
            }
            const t = neweyWestT(ys, LIVE_RULE.horizon).t;
            if (t != null && nw.t != null && t >= nw.t) reach++;
          }
          placeboShare = reach / LIVE_RULE.draws;
          const passes = nw.t != null && nw.mean != null && nw.mean > 0 && nw.t >= LIVE_RULE.passT && (halves[0] ?? 0) > 0 && (halves[1] ?? 0) > 0;
          verdict = placeboShare > LIVE_RULE.voidShare && passes ? "VOID" : passes ? "MEETS THE BAR BEFORE THE CORRECTION" : "FAIL";
        }
      }
      cells.push({ cell: `${shadow ? "H5" : "L5"}(${cls})`, cls, shadow, sessions: xs.length, rows, mean: nw.mean, t: nw.t, halves, placeboShare, verdict });
    }
  }
  return { asOf: nowDay, status: due ? "judged" : "collecting", records: use.length, graded: use.filter((d) => d.out).length, skipped: days.filter((d) => d.rec.skipped).length, states, cells };
}

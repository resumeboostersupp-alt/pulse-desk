// The forward record 2026-12-07-news-press-events-forward: its fixed numbers and its arithmetic. Pure.
// The rows are written and graded by news-pipeline.server.ts; the register entry holds the same rule in words.
//
// QUESTION. Is a press-release or regulator item of kind contract/award, FDA, or offering, tagged to a stock with high
// confidence, followed over 1, 5 and 20 sessions by a different return than the stock's own usual move?
// ENTRY is the close of the session in which the item appeared (it was public before that close), so the move on the
// day of the news itself is not counted: this asks what follows once the news is out, not whether the news moved it.
// EXCESS = the row's return less the stock's mean h-session return over its stored sessions before the event (at least
// 60 of them). Rows are averaged within each session first, then t over sessions (a busy day counts once).

export type RecordKind = "contract" | "fda" | "offering";

export const EVENT_RECORD_ID = "2026-12-07-news-press-events-forward";

export const EVENT_RECORD_RULE = Object.freeze({
  firstSession: "2026-12-08",
  kinds: ["contract", "fda", "offering"] as const satisfies readonly RecordKind[],
  horizons: [1, 5, 20] as const,
  baseSessions: 250,
  minBaseReturns: 60,
  /** Judged once, per kind and horizon, when the 20-session horizon has this many graded rows with a base, or on endDay. */
  decideAt: 100,
  endDay: "2027-12-31",
  minSessions: 30,
  passT: 2,
});

export type EventRecordRow = {
  day: string;
  symbol: string;
  kind: RecordKind;
  item: string;
  source: string;
  at: string;
  writtenAt: string;
  r1?: number;
  r5?: number;
  r20?: number;
  b1?: number;
  b5?: number;
  b20?: number;
  /** A horizon with no stored close five sessions after it was due. */
  m1?: boolean;
  m5?: boolean;
  m20?: boolean;
  noPrice?: boolean;
  done?: boolean;
};

export type Cell = { kind: RecordKind; h: 1 | 5 | 20; rows: number; sessions: number; meanExcess: number | null; t: number | null; firstHalf: number | null; secondHalf: number | null; verdict: "running" | "passed" | "did not pass" | "too few to tell" };
export type EventTally = { written: number; sessions: number; graded20: number; noPrice: number; cells: Cell[]; judged: boolean };

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** One cell: session means of excess return, their mean, t, and each half's mean (halves split at the median session). */
export function cell(rows: readonly EventRecordRow[], kind: RecordKind, h: 1 | 5 | 20, judge: boolean): Cell {
  const bySession = new Map<string, number[]>();
  let n = 0;
  for (const r of rows) {
    if (r.kind !== kind) continue;
    const ret = r[`r${h}`];
    const base = r[`b${h}`];
    if (typeof ret !== "number" || typeof base !== "number") continue;
    n++;
    const list = bySession.get(r.day) ?? [];
    list.push(ret - base);
    bySession.set(r.day, list);
  }
  const days = [...bySession.keys()].sort();
  const means = days.map((d) => mean(bySession.get(d)!) as number);
  const m = mean(means);
  let t: number | null = null;
  if (means.length >= 3 && m != null) {
    const sd = Math.sqrt(means.reduce((a, x) => a + (x - m) ** 2, 0) / (means.length - 1));
    t = sd > 0 ? m / (sd / Math.sqrt(means.length)) : null;
  }
  const half = Math.floor(means.length / 2);
  const firstHalf = mean(means.slice(0, half));
  const secondHalf = mean(means.slice(half));
  let verdict: Cell["verdict"] = "running";
  if (judge) {
    if (means.length < EVENT_RECORD_RULE.minSessions) verdict = "too few to tell";
    else if (t != null && Math.abs(t) >= EVENT_RECORD_RULE.passT && firstHalf != null && secondHalf != null && Math.sign(firstHalf) === Math.sign(secondHalf) && Math.sign(firstHalf) === Math.sign(m ?? 0)) verdict = "passed";
    else verdict = "did not pass";
  }
  return { kind, h, rows: n, sessions: means.length, meanExcess: m, t, firstHalf, secondHalf, verdict };
}

/** The record's tally; `judgeNow` is true once a kind's 20-session cell reaches decideAt rows, or on the end day. */
export function eventTally(rows: readonly EventRecordRow[], sessionsWritten: number, today?: string): EventTally {
  const graded20 = rows.filter((r) => typeof r.r20 === "number" && typeof r.b20 === "number").length;
  const cells: Cell[] = [];
  for (const kind of EVENT_RECORD_RULE.kinds) {
    const kindRows = rows.filter((r) => r.kind === kind);
    const judge = kindRows.filter((r) => typeof r.r20 === "number" && typeof r.b20 === "number").length >= EVENT_RECORD_RULE.decideAt || (today != null && today >= EVENT_RECORD_RULE.endDay);
    for (const h of EVENT_RECORD_RULE.horizons) cells.push(cell(rows, kind, h, judge));
  }
  return { written: rows.length, sessions: sessionsWritten, graded20, noPrice: rows.filter((r) => r.noPrice).length, cells, judged: cells.some((c) => c.verdict !== "running") };
}

// The forward record of the Politicians' trades score (register 2026-12-12-congress-lean-forward, written with the
// history entry before any writer existed; built by the backlog round 2026-12-14 from congress4-design.md). Pure: no
// request, no database. The server half (congress-lean-forward.server.ts) reads the stored rows and closes.
//
// WRITING. Once a week, on the first collector run on or after Monday (New York), the score's two lists as the tab
// ranks them unfiltered (leanLists(leanScores(rows, that day)), 10 names each) are stored with rank and score, before
// any later close is read. A week is written once and never rewritten.
// ENTRY. Each name enters at its close on the first NYSE session strictly after the writing day; when that close is
// not stored, at its first stored close within the next 5 sessions (SPY on the same day); none in 5 sessions = "not
// entered". Written once.
// EXIT. The closes 21, 63 and 126 sessions after a name's entry day. Returns are read from the split-basis closes
// (screen_days_adj) at exit time for both ends, so a split between entry and exit does not read as a move. Excess =
// stock return - 0.30% - SPY return. Each horizon is written once when due; a close still missing 10 sessions after it
// was due is recorded as missing.
// Nothing here judges: the pass rule (52 graded weeks or 2028-06-30, Newey-West t) is applied only at judging time.
import { nextSession } from "./nyse-calendar.ts";
import { LEAN_FORWARD_ID, LEAN_VERSION, type StockLean } from "./congress-lean.ts";

export const KIND = "congress-lean-week";
export const FORWARD_ID = LEAN_FORWARD_ID;
export const HORIZONS = [21, 63, 126] as const;
export type Horizon = (typeof HORIZONS)[number];
export const COST = 0.003;
export const ENTRY_WITHIN = 5;
export const EXIT_GIVE_UP = 10;
export const JUDGE_WEEKS = 52;
export const JUDGE_BY = "2028-06-30";

/** [ticker, rank (1 = first), score] */
export type ListName = [string, number, number];
export type LeanWeek = { registerId: string; version: number; week: string; writtenOn: string; bought: ListName[]; sold: ListName[] };
export type Entry = { day: string; px: number; spy: number };
export type HorizonResult = { names: Record<string, number>; missing: string[] };
export type LeanOutcome = { entries?: Record<string, Entry>; notEntered?: string[]; entryDone?: boolean; exits?: Partial<Record<`${Horizon}`, HorizonResult>> };

/** Monday of the week containing `day` (YYYY-MM-DD, a New York date). */
export function mondayOf(day: string): string {
  const t = Date.parse(`${day}T00:00:00Z`);
  const dow = new Date(t).getUTCDay(); // 0 Sunday
  return new Date(t - ((dow + 6) % 7) * 86400_000).toISOString().slice(0, 10);
}

export function sessionsAfter(day: string, n: number): string {
  let d = day;
  for (let k = 0; k < n; k++) d = nextSession(d);
  return d;
}

/** The week's record from the unfiltered lists (pure). */
export function weekRecord(writtenOn: string, lists: { bought: StockLean[]; sold: StockLean[] }): LeanWeek {
  const names = (xs: StockLean[]): ListName[] => xs.slice(0, 10).map((s, i) => [s.ticker, i + 1, Math.round(s.score * 1000) / 1000]);
  return { registerId: FORWARD_ID, version: LEAN_VERSION, week: mondayOf(writtenOn), writtenOn, bought: names(lists.bought), sold: names(lists.sold) };
}

export const tickersOf = (w: LeanWeek): string[] => [...new Set([...w.bought, ...w.sold].map((n) => n[0]))];

/** A close lookup: the stored close for a symbol on a day, or undefined. Symbols in the scan's spelling (BRK-B). */
export type Closes = (symbol: string, day: string) => number | undefined;
export const scanSymbol = (ticker: string) => ticker.replace(/\./g, "-");

/**
 * Entries for a written week (pure). `lastStored`: the newest session whose closes are stored. Returns null while
 * the first entry session is not yet stored; otherwise every name entered or, once ENTRY_WITHIN sessions have passed
 * with no close, not entered. done: every name is settled one way or the other.
 */
export function entriesFor(w: LeanWeek, closes: Closes, spy: Closes, lastStored: string): { entries: Record<string, Entry>; notEntered: string[]; done: boolean } | null {
  const first = nextSession(w.writtenOn);
  if (lastStored < first) return null;
  const entries: Record<string, Entry> = {};
  const notEntered: string[] = [];
  let waiting = 0;
  for (const t of tickersOf(w)) {
    let d = first;
    let got: Entry | null = null;
    for (let k = 0; k < ENTRY_WITHIN && d <= lastStored; k++, d = nextSession(d)) {
      const px = closes(scanSymbol(t), d);
      const s = spy("SPY", d);
      if (px != null && px > 0 && s != null && s > 0) {
        got = { day: d, px, spy: s };
        break;
      }
    }
    if (got) entries[t] = got;
    else if (sessionsAfter(first, ENTRY_WITHIN - 1) <= lastStored) notEntered.push(t);
    else waiting++;
  }
  return { entries, notEntered, done: waiting === 0 };
}

/**
 * One horizon's excess per entered name (pure), read on one basis at exit time: `closes` must give split-basis closes
 * for both the entry and the exit day. null while any name's exit day is not yet stored and not yet past give-up.
 */
export function horizonFor(h: Horizon, entries: Record<string, Entry>, closes: Closes, spy: Closes, lastStored: string): HorizonResult | null {
  const names: Record<string, number> = {};
  const missing: string[] = [];
  for (const [t, e] of Object.entries(entries)) {
    const exitDay = sessionsAfter(e.day, h);
    if (exitDay > lastStored) return null;
    const a = closes(scanSymbol(t), e.day), b = closes(scanSymbol(t), exitDay);
    const sa = spy("SPY", e.day), sb = spy("SPY", exitDay);
    if (a && b && sa && sb && a > 0 && b > 0 && sa > 0 && sb > 0) names[t] = Math.round((b / a - 1 - COST - (sb / sa - 1)) * 1e6) / 1e6;
    else if (sessionsAfter(exitDay, EXIT_GIVE_UP) <= lastStored) missing.push(t);
    else return null;
  }
  return { names, missing };
}

export type ListTally = { horizon: Horizon; weeks: number; names: number; meanWeekly: number | null };
export type LeanTally = { written: number; first: string | null; entered: number; notEntered: number; bought: ListTally[]; sold: ListTally[]; judgeWeeks: number; judgeBy: string };

/** Weeks written, names entered and, per list and horizon, graded weeks and the mean of weekly mean excess (pure; nothing judged). */
export function tally(rows: Array<{ week: LeanWeek; outcome: LeanOutcome | null }>): LeanTally {
  let entered = 0;
  let notEntered = 0;
  const per = (side: "bought" | "sold"): ListTally[] =>
    HORIZONS.map((h) => {
      const weekly: number[] = [];
      let names = 0;
      for (const r of rows) {
        const res = r.outcome?.exits?.[`${h}`];
        if (!res) continue;
        const xs = r.week[side].map((n) => res.names[n[0]]).filter((x): x is number => typeof x === "number");
        if (!xs.length) continue;
        names += xs.length;
        weekly.push(xs.reduce((s, x) => s + x, 0) / xs.length);
      }
      return { horizon: h, weeks: weekly.length, names, meanWeekly: weekly.length ? weekly.reduce((s, x) => s + x, 0) / weekly.length : null };
    });
  for (const r of rows) {
    entered += Object.keys(r.outcome?.entries ?? {}).length;
    notEntered += r.outcome?.notEntered?.length ?? 0;
  }
  const weeks = rows.map((r) => r.week.week).sort();
  return { written: rows.length, first: weeks[0] ?? null, entered, notEntered, bought: per("bought"), sold: per("sold"), judgeWeeks: JUDGE_WEEKS, judgeBy: JUDGE_BY };
}

/** The tab's line for the record (pure): counts only until it is judged. */
export function tallyWords(t: LeanTally | null): string {
  if (!t) return "its rows could not be read just now";
  if (!t.written) return "the first week is written on the first collector run on or after Monday (New York)";
  const g21b = t.bought[0], g21s = t.sold[0];
  const pct = (x: number | null) => (x == null ? "" : `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(1)}%`);
  const graded = g21b.weeks || g21s.weeks ? ` At 21 sessions, ${g21b.weeks} ${g21b.weeks === 1 ? "week" : "weeks"} graded so far: most bought ${pct(g21b.meanWeekly)}, most sold ${pct(g21s.meanWeekly)} against SPY after costs (a running figure, not a verdict).` : " None graded yet: the first 21-session exit is about a month after entry.";
  return `${t.written} ${t.written === 1 ? "week" : "weeks"} written since ${t.first}, ${t.entered} names entered${t.notEntered ? `, ${t.notEntered} not entered` : ""}.${graded} Judged at ${t.judgeWeeks} graded weeks or on ${t.judgeBy}.`;
}

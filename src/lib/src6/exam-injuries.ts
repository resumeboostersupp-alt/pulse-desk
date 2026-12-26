// src6 (free sources round 6 of 10, 2026-12-26; register 2026-12-26-src6-props-exam-injury-site-read, amending
// 2026-12-26-models8-props-gate-exam-reader (b)): the props gate's EXAM weeks' injury lists, read by the site itself.
// Pure: no server, no network, no clock (the caller passes every time).
//
// The rows are the ones models8's hand script keeps (scripts/props-exam-injuries.mjs): nflverse injuries_<season>
// (CC BY 4.0), season 2026, regular season, report_status Out or Doubtful, by "week|team" with the season file's team
// codes (LA -> LAR, WAS -> WSH), each list sorted by name then status. Append-only: a kept week is never rewritten.
import type { RowSink } from "../nfl-data.ts";

export const EXAM_INJ_REGISTER_ID = "2026-12-26-src6-props-exam-injury-site-read";
export const EXAM_INJ_KEY = "props-exam-injuries";
export const EXAM_INJ_SWITCH = "src6-exam-injuries";
export const EXAM_SEASON = 2026;
export const EXAM_FIRST_WEEK = 13;
export const LAST_REG_WEEK = 18;
export const EXAM_INJ_SOURCE = "nflverse injuries_2026 (github.com/nflverse/nflverse-data, CC BY 4.0), final report, Out or Doubtful";
/** At most one read every 20 hours (one a week in practice: a read is due only when a completed week is missing). */
export const EXAM_INJ_EVERY_MS = 20 * 3600_000;

export type ListRow = { name: string; status: string };
export type Lists = Record<string, ListRow[]>;
/** One read that added weeks: when, the file's Last-Modified (null when not given), and how many rows each added week had in the file. */
export type ExamRead = { readAt: string; lastModified: string | null; weeks: number[]; rowsByWeek: Record<string, number> };
export type ExamStore = {
  registerId: string;
  source: string;
  frozenAt: string;
  reads: ExamRead[];
  weeks: number[];
  lists: Lists;
  /** Kept weeks a later read found different (team-weeks differing), newest read only; the kept list stays. */
  differs?: { readAt: string; byWeek: Record<string, number> } | null;
  /** The last read tried (ok or not), for the 20-hour spacing; and the shared pause's status when one was set. */
  triedAt?: number;
  note?: string;
};

/** nflverse -> the season file's abbreviations (scripts/nfl-season-lib.mjs TO_SEASON). */
const TO_SEASON: Record<string, string> = { LA: "LAR", WAS: "WSH" };
export const seasonTeam = (t: string) => TO_SEASON[t] ?? t;
/** models7/props-model.ts isOutStatus: the final report says Out or Doubtful (exactly). */
export const isOutStatus = (s: string | null | undefined) => /^(out|doubtful)$/i.test(String(s ?? "").trim());

/** What one read of the file holds for the exam: every regular-season row count by week, and the Out or Doubtful lists. */
export type FileRead = { rowsByWeek: Record<string, number>; lists: Lists };

/** The injuries file's rows for the exam (season 2026, REG, week 13 to 18). Never stops early: the file is not in week order. */
export function examSink(into: FileRead, season = EXAM_SEASON): RowSink {
  return (col) => {
    const c = { season: col("season"), type: col("game_type"), team: col("team"), week: col("week"), name: col("full_name"), status: col("report_status") };
    return (r) => {
      const week = Number(r[c.week]);
      if (Number(r[c.season]) !== season || r[c.type] !== "REG" || !Number.isInteger(week) || week < EXAM_FIRST_WEEK || week > LAST_REG_WEEK) return;
      into.rowsByWeek[String(week)] = (into.rowsByWeek[String(week)] ?? 0) + 1;
      const status = (r[c.status] ?? "").trim();
      const team = (r[c.team] ?? "").trim();
      if (!team || !isOutStatus(status)) return;
      (into.lists[`${week}|${seasonTeam(team)}`] ??= []).push({ name: r[c.name] ?? "", status });
    };
  };
}

const weekOfKey = (k: string) => Number(k.split("|")[0]);
const sortLists = (l: Lists): Lists => {
  for (const k of Object.keys(l)) l[k].sort((a, b) => a.name.localeCompare(b.name) || a.status.localeCompare(b.status));
  return Object.fromEntries(Object.keys(l).sort((a, b) => weekOfKey(a) - weekOfKey(b) || a.localeCompare(b)).map((k) => [k, l[k]]));
};
export const listsOfWeek = (l: Lists, w: number): Lists => Object.fromEntries(Object.entries(l).filter(([k]) => weekOfKey(k) === w));
/** A list's content without its order. */
const canon = (l: ListRow[] | undefined) => JSON.stringify([...(l ?? [])].map((r) => `${r.name}|${r.status}`).sort());
/** Team-weeks of week `w` whose lists differ between two documents. */
export function differingTeamWeeks(a: Lists, b: Lists, w: number): number {
  const x = listsOfWeek(a, w);
  const y = listsOfWeek(b, w);
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].filter((k) => canon(x[k]) !== canon(y[k])).length;
}

/** The NFL desk's figures the due rule needs (kv nfl-desk-core: season and the first week with a game not final). */
export type DeskWeek = { season: number; week: number; lastPlayedWeek: number | null };

/**
 * Exam weeks complete on the desk's figures: regular-season weeks 13 to 18 strictly before the desk's current week (the
 * first week with a game not final, so every game of an earlier week is final). Week 18 counts once the schedule holds a
 * playoff game not yet played (nflverse numbers them 19 on), which it does from the night week 18 ends.
 */
export function completeWeeks(desk: DeskWeek | null, season = EXAM_SEASON): number[] {
  if (!desk || desk.season !== season || !Number.isInteger(desk.week)) return [];
  const out: number[] = [];
  for (let w = EXAM_FIRST_WEEK; w <= LAST_REG_WEEK; w++) if (w < desk.week) out.push(w);
  return out;
}

export type DueArgs = { now: number; frozenAt: string | null; switchOn: boolean; desk: DeskWeek | null; store: ExamStore | null; paused: boolean };
export type Due = { due: true; weeks: number[] } | { due: false; why: string };

/** Whether the step reads the file now, and for which weeks (the register's three conditions plus the spacing). */
export function dueRead(a: DueArgs): Due {
  const frozen = a.frozenAt ? Date.parse(a.frozenAt) : NaN;
  if (!Number.isFinite(frozen)) return { due: false, why: "the props gate is not frozen (kv props-gate-frozen missing)" };
  if (!(a.now > frozen)) return { due: false, why: "before the freeze" };
  if (!a.switchOn) return { due: false, why: "switch off" };
  const kept = new Set(a.store?.weeks ?? []);
  const weeks = completeWeeks(a.desk).filter((w) => !kept.has(w));
  if (!weeks.length) return { due: false, why: "no completed exam week is missing" };
  if (a.store?.triedAt != null && a.now - a.store.triedAt < EXAM_INJ_EVERY_MS) return { due: false, why: "read less than 20 hours ago" };
  if (a.paused) return { due: false, why: "github.com is paused after a refusal" };
  return { due: true, weeks };
}

export const emptyStore = (frozenAt: string): ExamStore => ({ registerId: EXAM_INJ_REGISTER_ID, source: EXAM_INJ_SOURCE, frozenAt, reads: [], weeks: [], lists: {}, differs: null });

/**
 * Append-only merge of one read: weeks in `want` that the file holds (at least one row) and the store does not keep are
 * added; kept weeks are compared and counted, never rewritten. Returns the new store and what changed.
 */
export function mergeRead(store: ExamStore, read: FileRead, want: number[], readAt: string, lastModified: string | null): { store: ExamStore; added: number[]; absent: number[]; differs: Record<string, number> } {
  const kept = new Set(store.weeks);
  const fresh = sortLists(structuredClone(read.lists));
  const lists: Lists = { ...store.lists };
  const added: number[] = [];
  const absent: number[] = [];
  const differs: Record<string, number> = {};
  for (const w of [...new Set([...want, ...store.weeks])].sort((a, b) => a - b)) {
    if (kept.has(w)) {
      const n = (read.rowsByWeek[String(w)] ?? 0) > 0 ? differingTeamWeeks(store.lists, fresh, w) : 0;
      if (n) differs[String(w)] = n;
      continue;
    }
    if (!want.includes(w)) continue;
    if (!((read.rowsByWeek[String(w)] ?? 0) > 0)) {
      absent.push(w);
      continue;
    }
    Object.assign(lists, listsOfWeek(fresh, w));
    added.push(w);
  }
  const reads = added.length ? [...store.reads, { readAt, lastModified, weeks: added, rowsByWeek: Object.fromEntries(added.map((w) => [String(w), read.rowsByWeek[String(w)] ?? 0])) }] : store.reads;
  const next: ExamStore = { ...store, reads, weeks: [...new Set([...store.weeks, ...added])].sort((a, b) => a - b), lists: sortLists(lists), differs: Object.keys(differs).length ? { readAt, byWeek: differs } : (store.differs ?? null) };
  return { store: next, added, absent, differs };
}

/** models8's committed document's shape (src/lib/props-exam/injuries-exam-2026.ts) and the exam reader's input shape. */
export type ExamDoc = { weeks: number[]; reads: Array<{ readAt: string; weeks: number[] }>; lists: Lists };

/**
 * The union the exam reader uses: committed weeks first and never replaced; a week only the site's store holds is taken
 * from it. Where both hold a week, the team-weeks that differ are counted and the committed list is kept.
 */
export function unionDoc(committed: ExamDoc, stored: ExamStore | null): ExamDoc & { fromSite: number[]; bothDiffer: Record<string, number> } {
  const have = new Set(committed.weeks);
  const fromSite = (stored?.weeks ?? []).filter((w) => !have.has(w));
  const bothDiffer: Record<string, number> = {};
  for (const w of (stored?.weeks ?? []).filter((x) => have.has(x))) {
    const n = differingTeamWeeks(committed.lists, stored!.lists, w);
    if (n) bothDiffer[String(w)] = n;
  }
  const lists: Lists = { ...committed.lists };
  for (const w of fromSite) Object.assign(lists, listsOfWeek(stored!.lists, w));
  const siteReads = (stored?.reads ?? []).map((r) => ({ readAt: r.readAt, weeks: r.weeks.filter((w) => fromSite.includes(w)) })).filter((r) => r.weeks.length);
  return { weeks: [...committed.weeks, ...fromSite].sort((a, b) => a - b), reads: [...committed.reads, ...siteReads], lists: sortLists(lists), fromSite, bothDiffer };
}

/** The Props page's line: weeks kept, team-weeks, players, the newest read and the source. Null when nothing is kept. */
export function examInjuryLine(v: unknown): { weeks: number[]; teamWeeks: number; players: number; asOf: string; source: string; differing: number } | null {
  const o = v && typeof v === "object" ? (v as Partial<ExamStore>) : null;
  if (!o || !Array.isArray(o.weeks) || !o.weeks.length || !o.lists || typeof o.lists !== "object" || !Array.isArray(o.reads) || !o.reads.length) return null;
  const asOf = o.reads[o.reads.length - 1]?.readAt;
  if (typeof asOf !== "string" || !Number.isFinite(Date.parse(asOf))) return null;
  const lists = Object.values(o.lists as Lists);
  const differing = o.differs?.byWeek ? Object.values(o.differs.byWeek).reduce((s, n) => s + (Number(n) || 0), 0) : 0;
  return { weeks: [...o.weeks].sort((a, b) => a - b), teamWeeks: lists.length, players: lists.reduce((s, l) => s + (Array.isArray(l) ? l.length : 0), 0), asOf, source: typeof o.source === "string" ? o.source : EXAM_INJ_SOURCE, differing };
}

/** Weeks as words: "13 to 16" for a run, else "13, 15". */
export function weeksWords(ws: number[]): string {
  if (!ws.length) return "none";
  const s = [...ws].sort((a, b) => a - b);
  const run = s.every((w, i) => i === 0 || w === s[i - 1] + 1);
  return run && s.length > 1 ? `${s[0]} to ${s[s.length - 1]}` : s.join(", ");
}

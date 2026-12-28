// sig6: read-only check, /api/jobs?mode=sig6-on-time (database window only). For each buy-side forward record, every
// slot's first write time against the cut-off before the session (or month) its grade starts from
// (src/lib/sig6/on-time.ts). Nothing is written and no outside host is asked.
import type { Sql } from "../db.ts";
import { lastFullMonth } from "../buy-window.ts";
import { isSession } from "../nyse-calendar.ts";
import { factorTally, monthDeadline, onTime, type OnTime } from "./on-time.ts";

/** Month-end records (slot "YYYY-MM", graded from the month-end close). */
export const MONTH_KINDS = ["model-portfolio", "factor", "picks-list", "rule-flag"] as const;
/** Session records (slot "YYYY-MM-DD", graded from the session's close or the next open). */
export const SESSION_KINDS = [
  "screener4-best-day",
  "screener3-opps-day",
  "screener2-wide-day",
  "signals1-day",
  "learn1-wl-day",
  "learn5-formula-day",
  "buys1-strict-day",
  "buys7-accel-list",
  "buys13-steady-day",
  "ratings4-challenger-day",
  "breakout-day",
  "squeeze-watch-day",
  "squeeze-v2-day",
  "squeeze-v3-day",
  "under10-setup-day",
  "explosive-top-day",
  "explosive4-day",
  "swing-setups-day",
  "swing2-top20-day",
  "confluence-day",
  "explosive-direction-day",
  // Slot "<session>|<signal>": the session is read from the first ten characters.
  "buying-window",
  "cheap-a",
  "cheap-b",
] as const;

export type KindOnTime = { kind: string; slots: number; late: OnTime[]; unread: number; newest: string | null; /** Session records only: slots dated on a day with no NYSE session (a weekend or a holiday). */ notSession: string[] };

/** Pure: the per-kind summary from (kind, slot, first made_at) rows. */
export function summarise(rows: ReadonlyArray<{ kind: string; slot: string; made_at: string | Date | null }>, kinds: readonly string[]): KindOnTime[] {
  return kinds.map((kind) => {
    const mine = rows.filter((r) => r.kind === kind).map((r) => onTime(String(r.slot).slice(0, 10), r.made_at));
    return {
      kind,
      slots: mine.length,
      late: mine.filter((r) => r.onTime === false),
      unread: mine.filter((r) => r.onTime == null).length,
      newest: mine.map((r) => r.slot).sort().at(-1) ?? null,
      notSession: mine.map((r) => r.slot).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !isSession(d)).sort(),
    };
  });
}

export async function onTimeCheck(sql: Sql, now: Date = new Date()): Promise<{ ok: true; registerId: string; kinds: KindOnTime[]; late: number; notSession: number; monthEnd: Awaited<ReturnType<typeof monthEndCheck>>; note: string }> {
  const kinds = [...MONTH_KINDS, ...SESSION_KINDS];
  const rows = await sql<{ kind: string; slot: string; made_at: string | Date | null }>`
    select kind, slot::text as slot, min(made_at) as made_at from estimates where kind = any(${kinds}::text[]) group by kind, slot`;
  const out = summarise(rows, kinds);
  const late = out.reduce((n, k) => n + k.late.length, 0);
  const off = out.reduce((n, k) => n + k.notSession.length, 0);
  return {
    ok: true,
    registerId: "2026-12-24-sig6-monthly-on-time",
    kinds: out,
    late,
    notSession: off,
    monthEnd: await monthEndCheck(sql, now),
    note: `${late} slot${late === 1 ? "" : "s"} first written later than the cut-off (13:30 UTC on the next NYSE session, or the next month's first session for a month-end) across ${out.length} buy-side records. A month-end record's late month is shown but not counted (model portfolio, Plays); a session record's late slot is reported only. ${off} session slot${off === 1 ? "" : "s"} dated on a day with no NYSE session. Read-only.`,
  };
}

/** The Plays page's top-tenth record (plays.functions.ts), every row read and tallied with the on-time rule. */
export async function factorRecord(sql: Sql): Promise<ReturnType<typeof factorTally>> {
  const rows = await sql<{ slot: string; made_at: string | Date | null; hit: boolean | null; graded: boolean; top: number | null; all: number | null }>`
    select slot::text as slot, made_at, hit, graded_at is not null as graded, (outcome->>'top')::float8 as top, (outcome->>'all')::float8 as "all"
    from estimates where kind = 'factor'`;
  return factorTally(rows);
}

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const nextMonthOf = (m: string) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 1)).toISOString().slice(0, 7);

/** Pure: the model portfolio's and the Plays step's own notes in a collector run's joined note. */
export function monthEndNotes(note: string): string[] {
  return (note.match(/\b(?:model portfolio|plays)\b[^·]*/g) ?? []).map((x) => x.trim()).filter((x) => !/^plays fresh$|^plays wait for the close$|^model portfolio done for/.test(x));
}

/**
 * The next month-end of the model portfolio and the Plays list (brief item 5, for 31 December to 4 January): the month
 * due, when its rows may be written (from 00:00 UTC on the 1st to the cut-off), whether each row exists and was on
 * time, the model portfolio's last try and refusal pause, and the two steps' own notes in the last 48 runs. Read-only.
 */
export async function monthEndCheck(sql: Sql, now: Date = new Date()) {
  const kv = async <T,>(key: string): Promise<{ value: T; at: string } | null> => {
    const [r] = await sql<{ value: unknown; at: string }>`select value, at::text as at from kv where key = ${key}`;
    return r ? { value: asJson<T>(r.value), at: String(r.at) } : null;
  };
  const ended = lastFullMonth(now);
  const row = async (kind: string, slot: string) => {
    const [r] = await sql<{ made_at: string | Date | null; graded: boolean }>`select min(made_at) as made_at, bool_or(graded_at is not null) as graded from estimates where kind = ${kind} and slot = ${slot} having count(*) > 0`;
    return r ? { ...onTime(slot, r.made_at), graded: Boolean(r.graded) } : null;
  };
  const [mpEnded, playsEnded] = [await row("model-portfolio", ended), await row("factor", ended)];
  // The month due: the one just ended until both rows exist, then the next.
  const month = mpEnded && playsEnded ? nextMonthOf(ended) : ended;
  const portfolio = await kv<{ asOf?: string }>("model-portfolio");
  const tried = await kv<{ month?: string; at?: string }>("model-portfolio-try");
  const refusal = await kv<{ status?: number; at?: string }>("model-portfolio-refusal");
  const plays = await kv<{ asOf?: string }>("plays");
  const runs = await sql<{ at: string; note: string | null }>`select at::text as at, note from collector_runs where note is not null and note <> 'started' order by id desc limit 48`;
  const notes = runs.map((r) => ({ at: String(r.at), notes: monthEndNotes(String(r.note)) })).filter((r) => r.notes.length);
  const refusalUntil = refusal?.value?.at && Number.isFinite(Date.parse(refusal.value.at)) ? new Date(Date.parse(refusal.value.at) + 24 * 3_600_000).toISOString() : null;
  const opens = `${nextMonthOf(month)}-01T00:00:00.000Z`;
  const deadline = monthDeadline(month);
  return {
    month,
    window: { opens, deadline, hours: deadline ? Math.round(((Date.parse(deadline) - Date.parse(opens)) / 3_600_000) * 10) / 10 : null },
    modelPortfolio: { asOf: portfolio?.value?.asOf ?? null, row: await row("model-portfolio", month), lastTry: tried?.value ?? null, refusalUntil, refusalCoversWindowOpen: refusalUntil != null && refusalUntil > opens },
    plays: { asOf: plays?.value?.asOf ?? null, rankedAt: plays?.at ?? null, row: await row("factor", month) },
    collector: { runsRead: runs.length, withNote: notes.length, notes: notes.slice(0, 12) },
  };
}

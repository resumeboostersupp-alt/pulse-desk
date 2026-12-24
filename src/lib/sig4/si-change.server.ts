// sig4 (register 2026-12-24-sig4-si-change-forward): the short-interest change record's writer (called from the squeeze
// step: one kv read when nothing is due, store only) and its read-only grade for the integrator (no write).
import type { Sql } from "../db.ts";
import { addDays } from "../nyse-calendar.ts";
import { sessionAfter } from "../signals/forward.ts";
import { gradeSiChange, judgeSiChange, placeboArm, primaryOf, siChangeRecord, volOf, JUDGE_ON, PLACEBO_PATHS, SI_CHANGE_FROM_SEEN, SI_CHANGE_KIND, SI_HORIZON, type SiChangeDetail, type SiGrade } from "./si-change.ts";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
type Meta = { date: string; firstSeen: string; complete: boolean };
type Rows = Record<string, [number, number | null, number | null, number | null, number, string]>;

/** Writes the record of each fully read settlement date first seen after the entry, once. Returns a short note. */
export async function writeSiChange(sql: Sql, now: Date): Promise<string> {
  const [idx] = await sql<{ value: unknown }>`select value from kv where key = 'short-interest-index'`;
  const dates = (asJson<{ dates?: Meta[] }>(idx?.value ?? null)?.dates ?? []).filter((d) => d && typeof d.date === "string").sort((a, b) => (a.date < b.date ? -1 : 1));
  const due = dates.filter((d) => d.complete && Date.parse(d.firstSeen) > Date.parse(SI_CHANGE_FROM_SEEN));
  if (!due.length) return "";
  const had = new Set((await sql<{ slot: string }>`select slot from estimates where kind = ${SI_CHANGE_KIND} and subject = 'stocks' and slot = any(${due.map((d) => d.date)}::text[])`).map((r) => String(r.slot)));
  let wrote = "";
  for (const d of due) {
    if (had.has(d.date)) continue;
    const [r] = await sql<{ value: unknown }>`select value from kv where key = ${`short-interest:${d.date}`}`;
    const rows = r ? asJson<Rows>(r.value) : null;
    if (!rows) continue;
    const i = dates.findIndex((x) => x.date === d.date);
    const rec = siChangeRecord(d.date, i > 0 ? dates[i - 1].date : null, rows, now.getTime());
    if (!rec.rise.length) continue;
    const dueAt = `${addDays(sessionAfter(rec.entry, SI_HORIZON), 1)}T00:00:00Z`;
    const ins = await sql<{ id: number }>`insert into estimates (kind, subject, slot, due_at, quoted, detail)
      values (${SI_CHANGE_KIND}, 'stocks', ${d.date}, ${dueAt}::timestamptz, ${rec.names.length}::float8, ${JSON.stringify(rec)}::jsonb)
      on conflict (kind, subject, slot) do nothing returning id`;
    if (ins.length) wrote += `; short-interest change record for ${d.date} written (${rec.names.length} names, entry ${rec.entry})`;
  }
  return wrote;
}

/** Read-only: every record, and for those whose horizon close is stored, the grade and the primary as registered. */
export async function siChangeDryRun(sql: Sql, now: Date = new Date()) {
  const recs = (await sql<{ slot: string; detail: unknown }>`select slot, detail from estimates where kind = ${SI_CHANGE_KIND} and subject = 'stocks' order by slot`).map((r) => asJson<SiChangeDetail>(r.detail));
  const [spy] = await sql<{ day: string | null }>`select max(day)::text as day from closes_daily where symbol = 'SPY'`;
  const stored = spy?.day ? String(spy.day).slice(0, 10) : null;
  const grades: SiGrade[] = [];
  const placebo: number[][] = [];
  const waiting: Array<{ date: string; entry: string; horizon: string }> = [];
  const { closesForAll } = await import("../close-series.server.ts");
  for (const d of recs) {
    const h = sessionAfter(d.entry, SI_HORIZON);
    if (!stored || h > stored) {
      waiting.push({ date: d.date, entry: d.entry, horizon: h });
      continue;
    }
    const series = await closesForAll(sql, addDays(d.entry, -100), h);
    const at = (s: string, day: string) => series.get(s)?.find((p) => p.day === day)?.close ?? null;
    const ret = (s: string) => { const a = at(s, d.entry); const b = at(s, h); return a && b ? b / a - 1 : null; };
    const vol = (s: string) => volOf((series.get(s) ?? []).filter((p) => p.day <= d.entry).map((p) => p.close));
    // sig5 amendment 2026-12-24-sig5-si-change-cost-close: the cost bracket reads the entry close as stored that day.
    const raw = new Map((await sql<{ symbol: string; close: number }>`select symbol, close from closes_daily where day = ${d.entry}::date and symbol = any(${d.names.map((x) => x[0])}::text[])`).map((x) => [x.symbol, Number(x.close)]));
    const close = (s: string) => raw.get(s) ?? at(s, d.entry);
    grades.push(gradeSiChange(d, ret, vol, close));
    placebo.push(Array.from({ length: PLACEBO_PATHS }, (_, k) => gradeSiChange(d, ret, vol, close, placeboArm(d, k)).rise ?? NaN));
  }
  const paths = Array.from({ length: PLACEBO_PATHS }, (_, k) => primaryOf(grades.map((g, i) => ({ ...g, rise: Number.isFinite(placebo[i][k]) ? placebo[i][k] : null }))).t);
  const today = now.toISOString().slice(0, 10);
  return {
    ok: true as const, registerId: "2026-12-24-sig4-si-change-forward", dryRun: true, stored,
    records: recs.map((d) => ({ date: d.date, prior: d.prior, writtenAt: d.writtenAt, entry: d.entry, names: d.names.length, rise: d.rise.length, fall: d.fall.length })),
    grades, waiting, primary: primaryOf(grades),
    judgement: today >= JUDGE_ON ? judgeSiChange(grades, paths) : null,
    note: `${recs.length} records, ${grades.filter((g) => g.graded).length} gradable, ${waiting.length} waiting for their 20th session; judged once from ${JUDGE_ON} (20 or more graded reports). Read-only: nothing is written.`,
  };
}

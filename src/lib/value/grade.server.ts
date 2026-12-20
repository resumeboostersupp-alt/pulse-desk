// The forward test of the Undervalued list, server part (register 2026-12-14-value1-value-score-forward). Its own job:
// /api/jobs?mode=value1-grade, called by .github/workflows/value1-grade.yml inside the database's write window. Not a
// collector step, so the grade lane is untouched. Store only: no outside host is asked.
//
// Each run:
//   1. keeps the benchmark closes the swing steps already store (kv swing-spy for SPY; the swing candidates' context
//      charts in kv swing2-stage for SPY and the 11 SPDR sector funds) in kv "value1-bench", so a formation day's fund
//      close is still on file when its window closes three months later;
//   2. grades each monthly record (estimates kind 'value1-month') whose 63rd session has a stored close: stock closes
//      from closes_daily x adj_factor (filled from screen_days_adj; close-series.server.ts closesForAll), labels and cells
//      as grade.ts says; the cohort's result is written once into the record's outcome (graded_at set, never rewritten);
//   3. judges the graded cohorts (grade.ts judge) into kv "value1-verdict"; once due, the first judgement is also kept
//      in kv "value1-judged" and never rewritten.
// Amendment 2026-12-20-value1-value-score-forward-december-marks (described, never judged): the December 2026 record
// was formed before the share-count fix. Before grading, each run marks that record's names (grade.ts markCount) into
// kv "value1-count-marks:2026-12" until every name is marked; a marked name is never re-marked. When the December
// cohort is graded, it is also graded with its wrong-count names dropped (outcome.withoutWrongCount), and the verdict
// carries the three extra reads (grade.ts decemberReads) beside the judgement, which they never change.
import type { Sql } from "../db.ts";
import { closesForAll } from "../close-series.server.ts";
import { MARKS, decemberReads, dropNames, gradeCohort, judge, markCount, type CohortResult, type CountMark, type Judgement, type MarksSummary } from "./grade.ts";
import type { Fundamentals } from "../outside/sec-facts.ts";
import type { Split } from "./score.ts";
import { RECORD_KIND, type MonthRecord } from "./view.ts";

export const BENCH_KEY = "value1-bench";
export const VERDICT_KEY = "value1-verdict";
export const JUDGED_KEY = "value1-judged";
export const MARKS_KEY = `value1-count-marks:${MARKS.month}`;
/** A window whose SPY close is still missing waits this many days past its horizon before it is graded as it stands. */
const WAIT_DAYS = 15;
const KEEP_DAYS = 800;
export const BENCH_SYMBOLS = ["SPY", "XLK", "XLV", "XLF", "XLE", "XLI", "XLY", "XLP", "XLU", "XLRE", "XLC", "XLB"] as const;

type Bench = { at: string; closes: Record<string, Record<string, number>> };
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const dayOf = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? "").slice(0, 10));
async function kvGet<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return row ? asJson<T>(row.value) : null;
}
async function kvSet(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

/** Merges the swing steps' stored benchmark closes into the kept copy (older days stay; a re-read day is replaced). */
export async function keepBench(sql: Sql, now: Date): Promise<Bench> {
  const kept = (await kvGet<Bench>(sql, BENCH_KEY).catch(() => null)) ?? { at: now.toISOString(), closes: {} };
  const put = (s: string, days: readonly unknown[], closes: readonly unknown[]) => {
    const m = (kept.closes[s] ??= {});
    for (let i = 0; i < days.length; i++) {
      const c = Number(closes[i]);
      if (Number.isFinite(c) && c > 0) m[dayOf(days[i])] = c;
    }
  };
  const spy = await kvGet<{ days?: unknown[]; closes?: unknown[] }>(sql, "swing-spy").catch(() => null);
  if (spy?.days && spy.closes) put("SPY", spy.days, spy.closes);
  const [stage] = await sql<{ b: unknown }>`select jsonb_object_agg(k, value->'bars'->k) as b from kv, jsonb_object_keys(case when jsonb_typeof(value->'bars') = 'object' then value->'bars' else '{}'::jsonb end) as k where key = 'swing2-stage' and k = any(${[...BENCH_SYMBOLS]}::text[])`.catch(() => []);
  const bars = stage?.b ? asJson<Record<string, { days?: unknown[]; close?: unknown[] }>>(stage.b) : {};
  for (const [s, b] of Object.entries(bars ?? {})) if (b?.days && b.close) put(s, b.days, b.close);
  const cut = new Date(now.getTime() - KEEP_DAYS * 86_400_000).toISOString().slice(0, 10);
  for (const m of Object.values(kept.closes)) for (const d of Object.keys(m)) if (d < cut) delete m[d];
  kept.at = now.toISOString();
  await kvSet(sql, BENCH_KEY, kept);
  return kept;
}

async function stockCloses(sql: Sql, day: string): Promise<Map<string, number>> {
  const all = await closesForAll(sql, day, day);
  const out = new Map<string, number>();
  for (const [s, pts] of all) {
    const p = pts.find((x) => x.day === day);
    if (p) out.set(s, p.close);
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ December marks

/** The kept marks: wrong and unknown names with their figures, right names by symbol only. */
export type KeptMarks = {
  registerId: string; month: string; day: string; formedAt: string; startedAt: string; at: string; done: boolean;
  wrong: Record<string, [number | null, number | null, number | null, string, string]>;
  unknown: Record<string, string>;
  right: string[];
  reRead: number;
};
const SEC = "sec-fundamentals:";
const chunk = <T,>(xs: readonly T[], n: number): T[][] => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

/** The kept SEC copies' share count and periods (with the figures classSafeShares checks the diluted average by), and when each was read. */
async function copiesFor(sql: Sql, symbols: readonly string[]): Promise<Map<string, { fund: Pick<Fundamentals, "shares" | "quarters" | "years"> | null; readAt: string | null }>> {
  const out = new Map<string, { fund: Pick<Fundamentals, "shares" | "quarters" | "years"> | null; readAt: string | null }>();
  for (const part of chunk(symbols, 400)) {
    const rows = await sql<{ key: string; at: unknown; sh: unknown; q: unknown; y: unknown }>`
      select key, (value->>'at')::float8 as at, value->'data'->'shares' as sh,
        coalesce((select jsonb_agg(jsonb_build_object('end', q.e->'end', 'dilutedShares', q.e->'dilutedShares', 'netIncome', q.e->'netIncome', 'epsDiluted', q.e->'epsDiluted'))
          from jsonb_array_elements(case when jsonb_typeof(value->'data'->'quarters') = 'array' then value->'data'->'quarters' else '[]'::jsonb end) as q(e)), '[]'::jsonb) as q,
        coalesce((select jsonb_agg(jsonb_build_object('end', y.e->'end', 'dilutedShares', y.e->'dilutedShares', 'netIncome', y.e->'netIncome', 'epsDiluted', y.e->'epsDiluted'))
          from jsonb_array_elements(case when jsonb_typeof(value->'data'->'years') = 'array' then value->'data'->'years' else '[]'::jsonb end) as y(e)), '[]'::jsonb) as y
      from kv where key = any(${part.map((x) => `${SEC}${x}`)}::text[])`;
    for (const r of rows) {
      const at = Number(r.at);
      const sh = r.sh == null ? null : asJson<Fundamentals["shares"]>(r.sh);
      out.set(r.key.slice(SEC.length), {
        fund: { shares: sh ?? null, quarters: asJson<Fundamentals["quarters"]>(r.q) ?? [], years: asJson<Fundamentals["years"]>(r.y) ?? [] },
        readAt: Number.isFinite(at) && at > 0 ? new Date(at).toISOString() : null,
      });
    }
  }
  return out;
}

/** Splits as the list reads them: the Dividends reader's (dividend_profiles) and those found in the stored closes (price_adjustments). */
async function splitsFor(sql: Sql, symbols: readonly string[]): Promise<Map<string, Split[]>> {
  const out = new Map<string, Split[]>();
  const add = (s: string, x: Split) => (out.get(s) ?? out.set(s, []).get(s)!).push(x);
  for (const part of chunk(symbols, 800)) {
    const prof = await sql<{ symbol: string; splits: unknown }>`select symbol, splits from dividend_profiles where symbol = any(${[...part]}::text[])`.catch(() => []);
    for (const r of prof) for (const x of asJson<Array<{ day: string; ratio: number }>>(r.splits) ?? []) if (x && typeof x.day === "string" && Number(x.ratio) > 0) add(r.symbol, { day: x.day.slice(0, 10), ratio: Number(x.ratio) });
    const adj = await sql<{ symbol: string; effective: unknown; factor: number }>`select symbol, effective, factor from price_adjustments where kind = 'split' and symbol = any(${[...part]}::text[])`.catch(() => []);
    for (const r of adj) if (Number(r.factor) > 0) add(r.symbol, { day: dayOf(r.effective), ratio: 1 / Number(r.factor) });
  }
  return out;
}

/** Folds marks into the kept object (a marked name is never re-marked). Pure. */
export function foldMarks(kept: KeptMarks, marks: readonly CountMark[]): KeptMarks {
  const seen = new Set([...Object.keys(kept.wrong), ...Object.keys(kept.unknown), ...kept.right]);
  for (const m of marks) {
    if (seen.has(m.s)) continue;
    seen.add(m.s);
    if (m.mark === "unknown") kept.unknown[m.s] = m.why;
    else {
      if (m.basis === "copy re-read since formation") kept.reRead++;
      if (m.mark === "wrong") kept.wrong[m.s] = [m.formationValue, m.safeValue, m.gap, m.basis, m.why];
      else kept.right.push(m.s);
    }
  }
  return kept;
}
export const summaryOf = (k: KeptMarks | null): MarksSummary | null =>
  k ? { month: k.month, taken: k.done, wrong: Object.keys(k.wrong).length, right: k.right.length, unknown: Object.keys(k.unknown).length, reRead: k.reRead, wrongNames: Object.keys(k.wrong).sort() } : null;

/** Marks the December record's names not yet marked, within the budget; done once every name is marked. */
export async function keepMarks(sql: Sql, now: Date, until: number): Promise<KeptMarks | null> {
  const kept = await kvGet<KeptMarks>(sql, MARKS_KEY).catch(() => null);
  if (kept?.done) return kept;
  const [row] = await sql<{ detail: unknown; made_at: unknown }>`select detail, made_at from estimates where kind = ${RECORD_KIND} and subject = 'stocks' and slot = ${MARKS.month}`.catch(() => []);
  if (!row) return kept;
  const rec = asJson<MonthRecord>(row.detail);
  if (!rec?.names?.length) return kept;
  const formedAt = row.made_at instanceof Date ? row.made_at.toISOString() : new Date(String(row.made_at)).toISOString();
  const k: KeptMarks = kept ?? { registerId: MARKS.registerId, month: MARKS.month, day: rec.day, formedAt, startedAt: now.toISOString(), at: now.toISOString(), done: false, wrong: {}, unknown: {}, right: [], reRead: 0 };
  const seen = new Set([...Object.keys(k.wrong), ...Object.keys(k.unknown), ...k.right]);
  const todo = rec.names.filter((x) => !seen.has(x[0]));
  for (const part of chunk(todo, 400)) {
    if (Date.now() > until) break;
    const syms = part.map((x) => x[0]);
    const [copies, splits] = await Promise.all([copiesFor(sql, syms), splitsFor(sql, syms)]);
    foldMarks(k, part.map((x) => markCount(x, rec.day, copies.get(x[0]) ?? null, splits.get(x[0]) ?? [], formedAt)));
  }
  const right = new Set(k.right);
  k.done = rec.names.every((x) => x[0] in k.wrong || x[0] in k.unknown || right.has(x[0]));
  k.at = now.toISOString();
  // Once done the kept copy is final: a later run reads it and returns above.
  await kvSet(sql, MARKS_KEY, k);
  return k;
}

export type GradeRun = { ok: true; ran: boolean; graded: number; waiting: number; note: string; judgement: Pick<Judgement, "due" | "cohorts" | "headline"> | null; marks?: Omit<MarksSummary, "wrongNames"> | null };

export async function runValueGrade(sql: Sql, opts: { now?: Date; budgetMs?: number } = {}): Promise<GradeRun> {
  const now = opts.now ?? new Date();
  const until = Date.now() + (opts.budgetMs ?? 40_000);
  const bench = await keepBench(sql, now);
  const marks = await keepMarks(sql, now, until).catch(() => null);
  const q = await sql<{ day: string | null }>`select value->>'day' as day from kv where key = 'day-quotes'`.catch(() => []);
  const latest = q[0]?.day ?? now.toISOString().slice(0, 10);
  const open = await sql<{ slot: string; detail: unknown }>`select slot, detail from estimates where kind = ${RECORD_KIND} and subject = 'stocks' and graded_at is null order by slot`.catch(() => []);
  let graded = 0;
  let waiting = 0;
  for (const r of open) {
    const rec = asJson<MonthRecord>(r.detail);
    if (!rec?.horizonDay || rec.horizonDay > latest) { waiting++; continue; }
    if (Date.now() > until) { waiting++; continue; }
    const spyMissing = !bench.closes.SPY?.[rec.day] || !bench.closes.SPY?.[rec.horizonDay];
    const late = Date.parse(`${now.toISOString().slice(0, 10)}T00:00:00Z`) - Date.parse(`${rec.horizonDay}T00:00:00Z`) > WAIT_DAYS * 86_400_000;
    if (spyMissing && !late) { waiting++; continue; }
    const [atD, atH] = [await stockCloses(sql, rec.day), await stockCloses(sql, rec.horizonDay)];
    const px = (s: string, d: string) => (d === rec.day ? atD.get(s) : d === rec.horizonDay ? atH.get(s) : undefined) ?? null;
    const bx = (s: string, d: string) => bench.closes[s]?.[d] ?? null;
    const res: CohortResult = gradeCohort(rec, px, bx);
    if (rec.month === MARKS.month) {
      // The amendment's read (c): the same cohort with its names formed on a wrong share count dropped (marks taken).
      const drop = marks?.done ? new Set(Object.keys(marks.wrong)) : null;
      res.withoutWrongCount = drop ? { ...gradeCohort(dropNames(rec, drop), px, bx), dropped: drop.size } : null;
    }
    const wrote = await sql`update estimates set graded_at = ${now.toISOString()}::timestamptz, hit = ${res.a.mean != null ? res.a.mean > 0 : null}, outcome = ${JSON.stringify(res)}::jsonb
      where kind = ${RECORD_KIND} and subject = 'stocks' and slot = ${r.slot} and graded_at is null returning slot`;
    if (wrote.length) graded++;
  }
  const done = await sql<{ outcome: unknown }>`select outcome from estimates where kind = ${RECORD_KIND} and subject = 'stocks' and graded_at is not null and outcome is not null order by slot`.catch(() => []);
  const cohorts = done.map((d) => asJson<CohortResult>(d.outcome)).filter((c) => c && c.a);
  const j = judge(cohorts, now.toISOString().slice(0, 10));
  // The amendment's reads sit beside the judgement and never change it.
  const sum = summaryOf(marks);
  const december = decemberReads(cohorts, sum);
  await kvSet(sql, VERDICT_KEY, { at: now.toISOString(), ...j, december });
  if (j.due) await sql`insert into kv (key, value, at) values (${JUDGED_KEY}, ${JSON.stringify({ at: now.toISOString(), ...j, december })}::jsonb, now()) on conflict (key) do nothing`;
  const markNote = sum ? `; December marks ${sum.taken ? "taken" : "in progress"}: ${sum.wrong} on a wrong share count, ${sum.right} right, ${sum.unknown} unknown (${sum.reRead} from a copy re-read since formation)` : "; no December record to mark";
  const note = `value1 grade: ${graded} cohort${graded === 1 ? "" : "s"} graded, ${waiting} waiting, ${cohorts.length} graded in all; ${j.headline}${markNote}`;
  return { ok: true, ran: true, graded, waiting, note, judgement: { due: j.due, cohorts: j.cohorts, headline: j.headline }, marks: sum ? { month: sum.month, taken: sum.taken, wrong: sum.wrong, right: sum.right, unknown: sum.unknown, reRead: sum.reRead } : null };
}

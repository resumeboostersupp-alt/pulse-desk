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
import type { Sql } from "../db.ts";
import { closesForAll } from "../close-series.server.ts";
import { gradeCohort, judge, type CohortResult, type Judgement } from "./grade.ts";
import { RECORD_KIND, type MonthRecord } from "./view.ts";

export const BENCH_KEY = "value1-bench";
export const VERDICT_KEY = "value1-verdict";
export const JUDGED_KEY = "value1-judged";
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

export type GradeRun = { ok: true; ran: boolean; graded: number; waiting: number; note: string; judgement: Pick<Judgement, "due" | "cohorts" | "headline"> | null };

export async function runValueGrade(sql: Sql, opts: { now?: Date; budgetMs?: number } = {}): Promise<GradeRun> {
  const now = opts.now ?? new Date();
  const until = Date.now() + (opts.budgetMs ?? 40_000);
  const bench = await keepBench(sql, now);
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
    const res = gradeCohort(rec, (s, d) => (d === rec.day ? atD.get(s) : d === rec.horizonDay ? atH.get(s) : undefined) ?? null, (s, d) => bench.closes[s]?.[d] ?? null);
    const wrote = await sql`update estimates set graded_at = ${now.toISOString()}::timestamptz, hit = ${res.a.mean != null ? res.a.mean > 0 : null}, outcome = ${JSON.stringify(res)}::jsonb
      where kind = ${RECORD_KIND} and subject = 'stocks' and slot = ${r.slot} and graded_at is null returning slot`;
    if (wrote.length) graded++;
  }
  const done = await sql<{ outcome: unknown }>`select outcome from estimates where kind = ${RECORD_KIND} and subject = 'stocks' and graded_at is not null and outcome is not null order by slot`.catch(() => []);
  const cohorts = done.map((d) => asJson<CohortResult>(d.outcome)).filter((c) => c && c.a);
  const j = judge(cohorts, now.toISOString().slice(0, 10));
  await kvSet(sql, VERDICT_KEY, { at: now.toISOString(), ...j });
  if (j.due) await sql`insert into kv (key, value, at) values (${JUDGED_KEY}, ${JSON.stringify({ at: now.toISOString(), ...j })}::jsonb, now()) on conflict (key) do nothing`;
  const note = `value1 grade: ${graded} cohort${graded === 1 ? "" : "s"} graded, ${waiting} waiting, ${cohorts.length} graded in all; ${j.headline}`;
  return { ok: true, ran: true, graded, waiting, note, judgement: { due: j.due, cohorts: j.cohorts, headline: j.headline } };
}

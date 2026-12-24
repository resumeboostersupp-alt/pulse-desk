// sig5 (brief item 3): the grading job of the short-interest change record (register 2026-12-24-sig4-si-change-forward,
// with 2026-12-24-sig5-si-change-cost-close). Its own job (/api/jobs?mode=sig5-si-change-grade, si-change-grade.yml),
// because the collector's grade lane is full. Rules are sig4's (si-change.ts), unchanged:
//   - a record is graded once its 20th session's close is stored (SPY's newest stored close says how far the store
//     reaches); when fewer than 90% of its RISE names are labelled it waits up to 3 more sessions for late closes,
//     then is written as not graded (counted, never dropped);
//   - each name's cost bracket uses its entry session's close as stored that day, not the split basis (sig5 amendment);
//   - each record's outcome keeps its 200 placebo RISE means, so the judgement reads only stored outcomes;
//   - the judgement is written once (kv sig5-si-change-verdict, on conflict nothing), at the first run on or after
//     2027-12-31. `dry: true` computes everything and writes nothing.
import type { Sql } from "../db.ts";
import { addDays, sessionsBetween } from "../nyse-calendar.ts";
import { sessionAfter } from "../signals/forward.ts";
import { gradeSiChange, judgeSiChange, placeboArm, primaryOf, volOf, JUDGE_ON, PLACEBO_PATHS, SI_CHANGE_ID, SI_CHANGE_KIND, SI_HORIZON, type SiChangeDetail, type SiGrade } from "../sig4/si-change.ts";

export const SI_VERDICT_KEY = "sig5-si-change-verdict";
/** Sessions a record whose RISE names are under 90% labelled waits for late closes before it is written as not graded. */
export const SI_LATE_WAIT = 3;
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const r6 = (x: number) => Math.round(x * 1e6) / 1e6;

export type SiOutcome = SiGrade & { registerId: string; horizon: string; placebo: Array<number | null>; costBasis: "entry close as stored"; costFallback: number };

/** Pure: a record's outcome from its series. `raw` is each name's entry close as stored that day (cost bracket). */
export function siOutcome(d: SiChangeDetail, h: string, series: ReadonlyMap<string, ReadonlyArray<{ day: string; close: number }>>, raw: ReadonlyMap<string, number>): SiOutcome {
  const at = (s: string, day: string) => series.get(s)?.find((p) => p.day === day)?.close ?? null;
  const ret = (s: string) => {
    const a = at(s, d.entry);
    const b = at(s, h);
    return a && b ? b / a - 1 : null;
  };
  const vol = (s: string) => volOf((series.get(s) ?? []).filter((p) => p.day <= d.entry).map((p) => p.close));
  let costFallback = 0;
  const close = (s: string) => {
    const c = raw.get(s);
    if (c != null && c > 0) return c;
    const adj = at(s, d.entry);
    if (adj != null) costFallback++;
    return adj;
  };
  const g = gradeSiChange(d, ret, vol, close);
  const placebo = Array.from({ length: PLACEBO_PATHS }, (_, k) => {
    const x = gradeSiChange(d, ret, vol, close, placeboArm(d, k)).rise;
    return x == null ? null : r6(x);
  });
  return { ...g, registerId: SI_CHANGE_ID, horizon: h, placebo, costBasis: "entry close as stored", costFallback };
}

/** Pure: the placebo's t per path over stored outcomes (the graded ones), as judgeSiChange reads them. */
export function placeboTs(outcomes: readonly SiOutcome[]): Array<number | null> {
  const g = outcomes.filter((o) => o.graded);
  return Array.from({ length: PLACEBO_PATHS }, (_, k) => primaryOf(g.map((o) => ({ ...o, rise: o.placebo[k] ?? null }))).t);
}

export async function gradeSiChangeJob(sql: Sql, opts: { now?: Date; dry?: boolean; budgetMs?: number } = {}) {
  const now = opts.now ?? new Date();
  const until = Date.now() + (opts.budgetMs ?? 45_000);
  const [spy] = await sql<{ day: string | null }>`select max(day)::text as day from closes_daily where symbol = 'SPY'`;
  const stored = spy?.day ? String(spy.day).slice(0, 10) : null;
  const rows = await sql<{ id: number; slot: string; detail: unknown; outcome: unknown; graded: boolean }>`
    select id, slot::text as slot, detail, outcome, graded_at is not null as graded from estimates where kind = ${SI_CHANGE_KIND} and subject = 'stocks' order by slot`;
  const { closesForAll } = await import("../close-series.server.ts");
  const outcomes: SiOutcome[] = rows.filter((r) => r.graded && r.outcome).map((r) => asJson<SiOutcome>(r.outcome));
  const wrote: Array<{ date: string; graded: boolean; rise: number | null }> = [];
  const waiting: Array<{ date: string; horizon: string; why: string }> = [];
  for (const r of rows) {
    if (r.graded) continue;
    const d = asJson<SiChangeDetail>(r.detail);
    const h = sessionAfter(d.entry, SI_HORIZON);
    if (!stored || h > stored) {
      waiting.push({ date: d.date, horizon: h, why: "the 20th session's close is not stored yet" });
      continue;
    }
    if (Date.now() > until) {
      waiting.push({ date: d.date, horizon: h, why: "out of time this run" });
      continue;
    }
    const series = await closesForAll(sql, addDays(d.entry, -100), h);
    const symbols = d.names.map((x) => x[0]);
    const raw = new Map((await sql<{ symbol: string; close: number }>`select symbol, close from closes_daily where day = ${d.entry}::date and symbol = any(${symbols}::text[])`).map((x) => [x.symbol, Number(x.close)]));
    const out = siOutcome(d, h, series, raw);
    if (!out.graded && sessionsBetween(h, stored) < SI_LATE_WAIT) {
      waiting.push({ date: d.date, horizon: h, why: `${out.riseUnlabelled} of ${out.riseN} risers unlabelled; waits up to ${SI_LATE_WAIT} sessions for late closes` });
      continue;
    }
    if (!opts.dry) {
      const hit = out.graded && out.rise != null ? out.rise < 0 : null;
      await sql`update estimates set graded_at = now(), hit = ${hit}, outcome = ${JSON.stringify(out)}::jsonb where id = ${r.id} and graded_at is null`;
    }
    outcomes.push(out);
    wrote.push({ date: d.date, graded: out.graded, rise: out.rise });
  }
  const today = now.toISOString().slice(0, 10);
  const [had] = await sql<{ value: unknown }>`select value from kv where key = ${SI_VERDICT_KEY}`;
  let verdict = had ? asJson<ReturnType<typeof judgeSiChange> & { judgedOn: string }>(had.value) : null;
  let judgedNow = false;
  if (!verdict && today >= JUDGE_ON) {
    verdict = { ...judgeSiChange(outcomes, placeboTs(outcomes)), judgedOn: today };
    judgedNow = true;
    if (!opts.dry) await sql`insert into kv (key, value, at) values (${SI_VERDICT_KEY}, ${JSON.stringify(verdict)}::jsonb, now()) on conflict (key) do nothing`;
  }
  const primary = primaryOf(outcomes);
  return {
    ok: true as const, registerId: SI_CHANGE_ID, dry: !!opts.dry, stored, records: rows.length,
    graded: outcomes.filter((o) => o.graded).length, notGraded: outcomes.filter((o) => !o.graded).length,
    wrote, waiting, primary, verdict, judgedNow,
    note: `short-interest change (${SI_CHANGE_ID}): ${rows.length} record(s), ${wrote.length} ${opts.dry ? "would be" : ""} written now, ${waiting.length} waiting; ${outcomes.filter((o) => o.graded).length} graded in all${verdict ? `; judged ${verdict.judgedOn}: ${verdict.verdict}` : `; judged once from ${JUDGE_ON}`}${opts.dry ? ". Dry run: nothing written." : "."}`,
  };
}

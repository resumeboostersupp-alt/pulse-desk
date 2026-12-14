// learn1: the grading job of register 2026-12-14-learn1-wl-model-forward (/api/jobs?mode=learn1-grade, the first call
// of learn1-ratings.yml, inside the database's write window). Not a collector step. Store only: closes_daily
// (close x adj_factor) for the labels and the estimates rows the rating job wrote. Each recorded session is graded
// once its 20th later NYSE session is stored; the judgement is written ONCE into kv "learn1-wl-verdict" when due.
import type { Sql } from "../db.ts";
import { sessionAfter } from "../signals/forward.ts";
import { WL_DAY_KIND } from "./ratings.server.ts";
import { HORIZON, gradeWlSession, isDue, judgeWl, type WlJudgement, type WlOutcome, type WlRow } from "./wl-forward.ts";

export const WL_VERDICT_KEY = "learn1-wl-verdict";
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

export async function runWlGrade(sql: Sql, opts: { now?: Date; budgetMs?: number; max?: number } = {}): Promise<{ ok: true; graded: number; waiting: number; judged: string | null; note: string }> {
  const now = opts.now ?? new Date();
  const until = Date.now() + (opts.budgetMs ?? 40_000);
  const [latest] = await sql<{ day: string | null }>`select max(day)::text as day from closes_daily where symbol = 'SPY'`;
  const stored = latest?.day ? String(latest.day).slice(0, 10) : null;
  const open = await sql<{ id: number; detail: unknown }>`select id, detail from estimates where kind = ${WL_DAY_KIND} and subject = 'stocks' and graded_at is null order by slot limit ${opts.max ?? 10}`;
  let graded = 0, waiting = 0;
  for (const row of open) {
    const d = asJson<{ day: string; rows: WlRow[] }>(row.detail);
    const h = sessionAfter(d.day, HORIZON);
    if (!stored || h > stored) { waiting++; continue; }
    if (Date.now() > until) break;
    const symbols = [...new Set([...d.rows.map((r) => r[0]), "SPY"])];
    const got = await sql<{ symbol: string; day: string; c: number }>`select symbol, day::text as day, close * adj_factor as c from closes_daily where symbol = any(${symbols}::text[]) and day = any(${[d.day, h]}::date[])`;
    const by = new Map<string, [number | null, number | null]>(symbols.map((s) => [s, [null, null]]));
    for (const r of got) { const k = by.get(r.symbol)!; if (String(r.day).slice(0, 10) === d.day) k[0] = Number(r.c); else k[1] = Number(r.c); }
    const out = gradeWlSession(d.day, d.rows, by);
    if (!out) { waiting++; continue; }
    await sql`update estimates set graded_at = now(), outcome = ${JSON.stringify(out)}::jsonb where id = ${row.id} and graded_at is null`;
    graded++;
  }
  let judged: string | null = null;
  const [have] = await sql<{ value: unknown }>`select value from kv where key = ${WL_VERDICT_KEY}`;
  if (!have) {
    const [{ n }] = await sql<{ n: number }>`select count(*)::int as n from estimates where kind = ${WL_DAY_KIND} and subject = 'stocks' and graded_at is not null`;
    const today = now.toISOString().slice(0, 10);
    if (isDue(today, Number(n))) {
      const all = await sql<{ outcome: unknown }>`select outcome from estimates where kind = ${WL_DAY_KIND} and subject = 'stocks' and graded_at is not null order by slot`;
      const j = judgeWl(all.map((r) => asJson<WlOutcome>(r.outcome)), today);
      await sql`insert into kv (key, value, at) values (${WL_VERDICT_KEY}, ${JSON.stringify(j)}::jsonb, now()) on conflict (key) do nothing`;
      judged = j.verdict;
    }
  }
  return { ok: true, graded, waiting, judged, note: `learn1 grade: ${graded} session(s) graded, ${waiting} waiting${judged ? `; judged once: ${judged}` : ""}` };
}

export async function readWlVerdict(sql: Sql): Promise<WlJudgement | null> {
  const [r] = await sql<{ value: unknown }>`select value from kv where key = ${WL_VERDICT_KEY}`;
  return r ? asJson<WlJudgement>(r.value) : null;
}

// signals1 stage 2: the grading job of register 2026-12-14-signals1-indicator-rule-forward, run as its own /api/jobs
// mode (mode=signals1-grade, .github/workflows/signals1-grade.yml, once a day inside the database's write window). It
// is NOT a collector step and takes no time from the grade lane. Store only: closes_daily (close x adj_factor) for the
// labels, the estimates rows the collector step "signals today" wrote. No outside host.
//
// Each call grades, oldest first, every recorded session whose 20th later NYSE session is stored (at most `max` a call
// and within `budgetMs`), writing its outcome once (graded_at set; a graded row is never rewritten). Then, when the
// entry is due (2027-06-30, or 60 graded sessions), it writes the judgement ONCE into kv "signals1-forward-verdict"
// and never again.
import type { Sql } from "../db.ts";
import { ASSETS_KEY, DAY_KIND } from "./today.server.ts";
import { sessionsBetween } from "../nyse-calendar.ts";
import { FORWARD_ID, HORIZON, describeAssets, gradeSession, isDue, judge, readyToGrade, sessionAfter, type AssetArchive, type Judgement, type RecordRow, type SessionOutcome } from "./forward.ts";

export const VERDICT_KEY = "signals1-forward-verdict";
/** The coins' and futures' readings, one row per stored day (kv signals1-assets keeps only the newest), described only. */
export const ASSETS_KIND = "signals1-assets-day";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

type Detail = { registerId: string; day: string; rows: RecordRow[] };

async function closesOn(sql: Sql, symbols: readonly string[], days: readonly string[]): Promise<Map<string, Map<string, number>>> {
  const rows = await sql<{ symbol: string; day: string; c: number }>`
    select symbol, day::text as day, close * adj_factor as c from closes_daily
    where symbol = any(${[...symbols]}::text[]) and day = any(${[...days]}::date[])`;
  const out = new Map<string, Map<string, number>>();
  for (const r of rows) {
    const m = out.get(r.symbol) ?? new Map<string, number>();
    m.set(String(r.day).slice(0, 10), Number(r.c));
    out.set(r.symbol, m);
  }
  return out;
}

export type GradeRun = { ran: true; graded: number; waiting: number; skippedNoSpy: number; judged: Judgement["verdict"] | null; note: string };

export async function runSignalsGrade(sql: Sql, opts: { now?: Date; budgetMs?: number; max?: number } = {}): Promise<GradeRun> {
  const now = opts.now ?? new Date();
  const until = Date.now() + (opts.budgetMs ?? 40_000);
  const max = opts.max ?? 10;
  const [latest] = await sql<{ day: string | null }>`select max(day)::text as day from closes_daily where symbol = 'SPY'`;
  const stored = latest?.day ? String(latest.day).slice(0, 10) : null;
  const open = await sql<{ id: number; slot: string; detail: unknown }>`
    select id, slot, detail from estimates where kind = ${DAY_KIND} and subject = 'stocks' and graded_at is null order by slot limit ${max}`;
  // Keep today's coins and futures readings (described only at the judgement; never graded or judged, so the row is
  // written closed: the Track record never lists it as waiting).
  const [assets] = await sql<{ value: unknown }>`select value from kv where key = ${ASSETS_KEY}`;
  const a = assets ? asJson<{ day?: string; rows?: AssetArchive["rows"] }>(assets.value) : null;
  if (a?.day && a.rows?.length)
    await sql`insert into estimates (kind, subject, slot, due_at, graded_at, quoted, detail) values (${ASSETS_KIND}, 'assets', ${a.day}, now(), now(), null, ${JSON.stringify({ registerId: FORWARD_ID, day: a.day, rows: a.rows.map((x) => ({ s: x.s, r: x.r, close: x.close, day: x.day })) })}::jsonb) on conflict (kind, subject, slot) do nothing`;
  let graded = 0;
  let waiting = 0;
  let skippedNoSpy = 0;
  for (const row of open) {
    const d = asJson<Detail>(row.detail);
    const h = sessionAfter(d.day, HORIZON);
    if (!stored || h > stored) {
      waiting++;
      continue;
    }
    if (Date.now() > until) break;
    const symbols = [...new Set([...d.rows.map((r) => r[0]), "SPY"])];
    const got = await closesOn(sql, symbols, [d.day, h]);
    const closes = new Map<string, [number | null, number | null]>(symbols.map((s) => [s, [got.get(s)?.get(d.day) ?? null, got.get(s)?.get(h) ?? null]]));
    // dataaudit10 F6: wait while the store still lacks the horizon close of too many names (they would go unlabelled for good).
    if (!readyToGrade(d.rows, closes, sessionsBetween(h, stored))) {
      waiting++;
      continue;
    }
    const out = gradeSession(d.day, d.rows, closes);
    if (!out) {
      skippedNoSpy++; // SPY's closes are not both stored: tried again on the next call
      continue;
    }
    await sql`update estimates set graded_at = now(), hit = null, outcome = ${JSON.stringify(out)}::jsonb where id = ${row.id} and graded_at is null`;
    graded++;
  }
  // The judgement, once.
  let judged: Judgement["verdict"] | null = null;
  const [have] = await sql<{ value: unknown }>`select value from kv where key = ${VERDICT_KEY}`;
  if (!have) {
    const [{ n }] = await sql<{ n: number }>`select count(*)::int as n from estimates where kind = ${DAY_KIND} and subject = 'stocks' and graded_at is not null`;
    const today = now.toISOString().slice(0, 10);
    if (isDue(today, Number(n))) {
      const all = await sql<{ outcome: unknown }>`select outcome from estimates where kind = ${DAY_KIND} and subject = 'stocks' and graded_at is not null order by slot`;
      const archived = await sql<{ detail: unknown }>`select detail from estimates where kind = ${ASSETS_KIND} and subject = 'assets' order by slot`;
      const [{ written }] = await sql<{ written: number }>`select count(*)::int as written from estimates where kind = ${DAY_KIND} and subject = 'stocks'`;
      const j = { ...judge(all.map((r) => asJson<SessionOutcome>(r.outcome)), today), written: Number(written), assets: describeAssets(archived.map((r) => asJson<AssetArchive>(r.detail))) };
      // on conflict nothing: a judgement is written once and never replaced.
      await sql`insert into kv (key, value, at) values (${VERDICT_KEY}, ${JSON.stringify(j)}::jsonb, now()) on conflict (key) do nothing`;
      judged = j.verdict;
    }
  }
  const note = `signals1 grade (${FORWARD_ID}): ${graded} session(s) graded, ${waiting} waiting for their 20th session${skippedNoSpy ? `, ${skippedNoSpy} waiting for SPY's closes` : ""}${judged ? `; judged once: ${judged}` : have ? "; already judged" : ""}`;
  return { ran: true, graded, waiting, skippedNoSpy, judged, note };
}

/** The stored judgement, or null until the entry is judged. */
export async function readSignalsVerdict(sql: Sql): Promise<Judgement | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${VERDICT_KEY}`;
  return row ? asJson<Judgement>(row.value) : null;
}

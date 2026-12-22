// bets13: the server side of the coverage-spike grader (pure rules in coverage-grade.ts; register
// 2026-12-08-coverage-spike-forward with 2026-12-22-bets13-coverage-spike-grader-readings). Store only: reads the
// coverage-spike-day records (estimates), SPY's stored sessions and the judged companies' stored closes (closes_daily),
// writes each record's outcome once, the tally (kv coverage-spike-tally) and the verdict once (kv coverage-spike-verdict).
// Run as /api/jobs?mode=bets13-coverage-grade in the write window (signals1-grade.yml). dry=1 writes nothing.
import type { Sql } from "../db.ts";
import { COVERAGE_GRADE, coverageTally, gradeRecord, sessionsFor, type CoverageOutcome, type CoverageRec, type CoverageTally } from "./coverage-grade.ts";

export const KIND = "coverage-spike-day";
export const TALLY_KEY = "coverage-spike-tally";
export const VERDICT_KEY = "coverage-spike-verdict";
const ACCEL_TALLY_KEY = "sentiment-v2-tally";
const DAY = 86400_000;

const asJson = <T,>(v: unknown): T | null => {
  if (v == null) return null;
  if (typeof v !== "string") return v as T;
  try {
    return JSON.parse(v) as T;
  } catch {
    return null;
  }
};

type Detail = { day?: string; spikes?: Array<{ symbol?: string }>; judged?: string[] };

export type CoverageRun = { ok: boolean; ran: boolean; dry: boolean; graded: number; waiting: number; note: string; tally?: CoverageTally };

export async function runCoverageGrade(sql: Sql, opts: { dry?: boolean; now?: number } = {}): Promise<CoverageRun> {
  const now = opts.now ?? Date.now();
  try {
    const rows = (await sql.query(`select id, slot, extract(epoch from made_at) * 1000 as made, detail, outcome, graded_at is not null as graded from estimates where kind = $1 order by slot`, [KIND])) as Array<{ id: number; slot: string; made: number; detail: unknown; outcome: unknown; graded: boolean }>;
    const recs = rows.map((r) => {
      const d = asJson<Detail>(r.detail) ?? {};
      const rec: CoverageRec = { day: String(d.day ?? r.slot), madeAt: Number(r.made), spikes: (d.spikes ?? []).map((x) => String(x?.symbol ?? "")).filter(Boolean), judged: Array.isArray(d.judged) ? d.judged.map(String) : [] };
      return { id: r.id, rec, out: r.graded ? asJson<CoverageOutcome>(r.outcome) : null };
    });
    const first = recs[0]?.rec.day ?? new Date(now).toISOString().slice(0, 10);
    const sessions = ((await sql.query(`select day::text as day from closes_daily where symbol = 'SPY' and day >= $1::date order by day`, [first])) as Array<{ day: string }>).map((r) => r.day);
    let graded = 0;
    let waiting = 0;
    for (const r of recs) {
      if (r.out) continue;
      const s = sessionsFor(r.rec.madeAt, sessions);
      if (!s || !s.exit1 || !s.exit5 || now < Date.parse(`${s.exit5}T00:00:00Z`) + COVERAGE_GRADE.lateDays * DAY) {
        waiting += 1;
        continue;
      }
      const got = (await sql.query(
        `select symbol, day::text as day, close * adj_factor as close from closes_daily where symbol = any($1::text[]) and day = any($2::date[])`,
        [r.rec.judged, [s.entry, s.exit1, s.exit5]],
      )) as Array<{ symbol: string; day: string; close: number }>;
      const closes = new Map<string, Map<string, number>>();
      for (const g of got) {
        const m = closes.get(g.symbol) ?? new Map<string, number>();
        m.set(g.day, Number(g.close));
        closes.set(g.symbol, m);
      }
      r.out = gradeRecord(r.rec, { entry: s.entry, exit1: s.exit1, exit5: s.exit5 }, closes);
      if (!opts.dry) await sql.query(`update estimates set graded_at = now(), outcome = $2::jsonb where id = $1 and graded_at is null`, [r.id, JSON.stringify({ test: "2026-12-08-coverage-spike-forward", ...r.out })]);
      graded += 1;
    }
    const [accel] = (await sql.query(`select value from kv where key = $1`, [ACCEL_TALLY_KEY])) as Array<{ value: unknown }>;
    const accelT = asJson<{ accel?: { t?: number | null } }>(accel?.value)?.accel?.t;
    const days: Array<{ rec: CoverageRec; out: CoverageOutcome }> = [];
    for (const r of recs) if (r.out) days.push({ rec: r.rec, out: r.out });
    const tally = coverageTally(recs.map((r) => r.rec), days, now, typeof accelT === "number" && Number.isFinite(accelT) ? accelT : null);
    if (!opts.dry) {
      await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [TALLY_KEY, JSON.stringify(tally)]);
      if (tally.status === "judged") await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do nothing`, [VERDICT_KEY, JSON.stringify(tally)]);
    }
    return { ok: true, ran: true, dry: !!opts.dry, graded, waiting, note: `${opts.dry ? "dry run, nothing written: " : ""}${graded} graded now, ${waiting} waiting; ${tally.note}`, tally };
  } catch (error) {
    return { ok: false, ran: false, dry: !!opts.dry, graded: 0, waiting: 0, note: `coverage spike grade failed: ${error instanceof Error ? error.message.slice(0, 200) : "unknown"}` };
  }
}

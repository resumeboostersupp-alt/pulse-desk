// sig9 (G2, focus 2026-12-25: "make sure every grading path runs on time and reads right"): one read-only pass over the
// five buy records' grade paths, printed by /api/jobs?mode=sig4-best-first-grade under `paths` (the sig4 check's own
// route, so no route file changes). Nothing is written, graded or asked of an outside host; the store only.
//
// Per record, what its grader would do on its next run with what is stored now, in the grader's own gate order:
//   bestBuys       5-session grade (screener-best.server.ts gradeBestRecords, screener-grade.yml 13:03 UTC)
//   opportunities  20-session grade (screener-opps.server.ts gradeOppsRecords, the same job), with the grade it would
//                  write when every gate is open (gradeOpps, the same pure function)
//   undervalued    the monthly list at its 63rd session (value/grade.server.ts runValueGrade, value1-grade.yml 23:03 UTC)
//   portfolio      the model portfolio's month (model-portfolio.server.ts gradeModelPortfolio, a collector step)
//   picks          the Picks month-end lists (picks.server.ts gradePicks, a collector step)
// Each row says its first grade day, whether the inputs it waits on are stored, and its state.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import { sessionsBetween } from "../nyse-calendar.ts";
import { sessionAfter } from "../signals/forward.ts";
import { decidedShare, type LabelMap } from "../sig2/pack-splits.ts";
import { OPPS_KIND, gradeOpps, type OppRecordRow } from "../screener-opps.ts";
import { counted, monthDeadline, onTime } from "../sig6/on-time.ts";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const dayOf = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? "").slice(0, 10));

export type SessionGate = "already graded" | "horizon close not stored" | "waits for 95% of the names" | "no SPY close" | "would grade";

/**
 * Pure: the session graders' gates in their order (gradeBestRecords and gradeOppsRecords read the same): the horizon
 * day's SPY close stored, then 95% of the names labelled (or 3 sessions' wait), then SPY's two closes.
 */
export function sessionGate(o: { graded: boolean; horizonDay: string; stored: string | null; decided: number | null; names: number; spy: [number | null, number | null] }): SessionGate {
  if (o.graded) return "already graded";
  if (!o.stored || o.horizonDay > o.stored) return "horizon close not stored";
  if (o.names && (o.decided ?? 0) < 0.95 && sessionsBetween(o.horizonDay, o.stored) < 3) return "waits for 95% of the names";
  if (!(Number(o.spy[0]) > 0) || !(Number(o.spy[1]) > 0)) return "no SPY close";
  return "would grade";
}

/** Pure: the next month label after "YYYY-MM". */
export const monthAfter = (m: string): string => {
  const [y, mo] = m.split("-").map(Number);
  return new Date(Date.UTC(y, mo, 1)).toISOString().slice(0, 7);
};

export type MonthGate = "already graded" | "waits for the next month-end" | "would grade at the next step";

/**
 * Pure: the monthly graders (model portfolio, Picks). A month M is scored once the month after it has been stepped,
 * which stores M's returns (model portfolio: kv model-portfolio-month with from = M; Picks: kv picks-returns:M). The
 * next month-end can run from 00:00 UTC on the 1st of M + 2 until monthDeadline(M + 1).
 */
export function monthGate(o: { month: string; graded: boolean; returnsStored: boolean }): { state: MonthGate; stepFrom: string; stepBy: string | null } {
  const next = monthAfter(o.month);
  const stepFrom = `${monthAfter(next)}-01T00:00:00.000Z`;
  return { state: o.graded ? "already graded" : o.returnsStored ? "would grade at the next step" : "waits for the next month-end", stepFrom, stepBy: monthDeadline(next) };
}

type Deps = {
  /** Each name's label closes on two days (screener-forward.server.ts labelCloses); tests inject it. */
  closesFor?: (symbols: readonly string[], a: string, b: string) => Promise<LabelMap>;
  spyFor?: (days: readonly string[]) => Promise<Map<string, number>>;
};

export async function gradePaths(sql: Sql, deps: Deps = {}) {
  const fwd = deps.closesFor && deps.spyFor ? null : await import("../screener-forward.server.ts");
  const closesFor = deps.closesFor ?? ((s: readonly string[], a: string, b: string) => fwd!.labelCloses(sql, s, a, b));
  const spyFor = deps.spyFor ?? ((d: readonly string[]) => fwd!.spyOn(sql, d));
  const [spy] = await sql<{ day: string | null }>`select max(day)::text as day from closes_daily where symbol = 'SPY'`;
  const stored = spy?.day ? String(spy.day).slice(0, 10) : null;

  // Best buys at 5 sessions: the gates only (e2e3's best-grade dry route prints the grade itself).
  const best5 = new Set((await sql<{ slot: string }>`select slot::text as slot from estimates where kind = 'screener4-best-5' and subject = 'stocks'`).map((r) => dayOf(r.slot)));
  const bestRows = (await sql<{ slot: string; top: unknown }>`select slot::text as slot, detail->'top' as top from estimates where kind = 'screener4-best-day' and subject = 'stocks' order by slot desc limit 10`).reverse();
  const bestBuys = [];
  for (const r of bestRows) {
    const day = dayOf(r.slot);
    const h = sessionAfter(day, 5);
    const names = (asJson<Array<[string]> | null>(r.top) ?? []).map((t) => String(t[0]));
    const open = !best5.has(day) && !!stored && h <= stored;
    const closes = open && names.length ? await closesFor(names, day, h) : null;
    const decided = closes ? Math.round(decidedShare(names, closes, (closes.split ?? []).filter((s) => names.includes(s))) * 1000) / 1000 : null;
    const s = open ? await spyFor([day, h]) : new Map<string, number>();
    bestBuys.push({ day, horizonDay: h, decided, state: sessionGate({ graded: best5.has(day), horizonDay: h, stored, decided, names: names.length, spy: [s.get(day) ?? null, s.get(h) ?? null] }) });
  }

  // Opportunities at 20 sessions, with the grade it would write.
  const oppRows = (await sql<{ id: number; slot: string; graded: boolean }>`select id, slot::text as slot, graded_at is not null as graded from estimates where kind = ${OPPS_KIND} and subject = 'stocks' order by slot desc limit 10`).reverse();
  const opportunities = [];
  for (const r of oppRows) {
    const day = dayOf(r.slot);
    const h = sessionAfter(day, 20);
    const open = !r.graded && !!stored && h <= stored;
    let decided: number | null = null;
    let would: unknown = null;
    let spyPair: [number | null, number | null] = [null, null];
    let rows: OppRecordRow[] = [];
    if (open) {
      const [d] = await sql<{ detail: unknown }>`select detail from estimates where id = ${r.id}`;
      rows = d ? (asJson<{ rows?: OppRecordRow[] }>(d.detail).rows ?? []) : [];
      const closes = await closesFor(rows.map((x) => x[0]), day, h);
      decided = rows.length ? Math.round(decidedShare(rows.map((x) => x[0]), closes, closes.split ?? []) * 1000) / 1000 : null;
      const s = await spyFor([day, h]);
      spyPair = [s.get(day) ?? null, s.get(h) ?? null];
      const out = gradeOpps(day, h, rows, closes, spyPair);
      would = out ? { read: out.read, unlabelled: out.unlabelled, agree: out.agree, alone: out.alone, placebo: out.placebo, spy: out.spy } : null;
    }
    const state = sessionGate({ graded: r.graded, horizonDay: h, stored, decided, names: rows.length, spy: spyPair });
    opportunities.push({ day, horizonDay: h, decided, state, wouldGrade: state === "would grade" ? would : null });
  }

  // Undervalued: each monthly list at its 63rd session (the grader's own horizonDay), against kv day-quotes' day and the
  // kept benchmark's SPY closes (kv value1-bench).
  const [dq] = await sql<{ day: string | null }>`select value->>'day' as day from kv where key = 'day-quotes'`;
  const quotesDay = dq?.day ? String(dq.day).slice(0, 10) : null;
  const [bench] = await sql<{ spy: unknown }>`select value->'closes'->'SPY' as spy from kv where key = 'value1-bench'`;
  const benchSpy = bench?.spy ? asJson<Record<string, number>>(bench.spy) : {};
  const undervalued = (await sql<{ slot: string; day: string | null; h: string | null; graded: boolean }>`select slot::text as slot, detail->>'day' as day, detail->>'horizonDay' as h, graded_at is not null as graded from estimates where kind = 'value1-month' order by slot`).map((r) => {
    const h = r.h ? String(r.h).slice(0, 10) : r.day ? sessionAfter(String(r.day).slice(0, 10), 63) : null;
    const spyBoth = !!(r.day && benchSpy[String(r.day).slice(0, 10)] > 0 && h && benchSpy[h] > 0);
    const state = r.graded ? "already graded" : !h || !quotesDay || h > quotesDay ? "horizon session not reached" : spyBoth ? "would grade" : "waits for SPY in value1-bench (up to 15 days, then graded as it stands)";
    return { month: String(r.slot), formedOn: r.day ? String(r.day).slice(0, 10) : null, horizonDay: h, spyOnFormationKept: !!(r.day && benchSpy[String(r.day).slice(0, 10)] > 0), state };
  });

  // Model portfolio and Picks: the month after each row must be stepped first.
  const [mpm] = await sql<{ from: string | null; to: string | null }>`select value->>'from' as from, value->>'to' as to from kv where key = 'model-portfolio-month'`;
  const portfolio = (await sql<{ slot: string; made_at: string | null; graded: boolean }>`select slot::text as slot, made_at::text as made_at, graded_at is not null as graded from estimates where kind = 'model-portfolio' order by slot`).map((r) => {
    const g = monthGate({ month: String(r.slot), graded: r.graded, returnsStored: mpm?.from === String(r.slot) });
    return { month: String(r.slot), counted: counted(onTime(String(r.slot), r.made_at)), ...g };
  });
  const lists = await sql<{ slot: string; graded: number; n: number }>`select slot::text as slot, count(*) filter (where graded_at is not null)::int as graded, count(*)::int as n from estimates where kind = 'picks-list' group by slot order by slot`;
  const picks = [];
  for (const r of lists) {
    const [k] = await sql<{ n: number }>`select count(*)::int as n from kv where key = ${`picks-returns:${r.slot}`}`;
    picks.push({ month: String(r.slot), lists: r.n, ...monthGate({ month: String(r.slot), graded: r.n > 0 && r.graded === r.n, returnsStored: Number(k?.n ?? 0) > 0 }) });
  }

  const first = (xs: Array<{ state: string; horizonDay?: string | null; stepFrom?: string }>) => xs.find((x) => x.state !== "already graded") ?? null;
  return {
    spyStored: stored,
    quotesDay,
    bestBuys,
    opportunities,
    undervalued,
    portfolio,
    picks,
    note: [
      `Best buys: next 5-session grade ${first(bestBuys)?.horizonDay ?? "none"} (${first(bestBuys)?.state ?? "nothing open"})`,
      `Opportunities: next 20-session grade ${first(opportunities)?.horizonDay ?? "none"} (${first(opportunities)?.state ?? "nothing open"})`,
      `Undervalued: next 63-session grade ${first(undervalued)?.horizonDay ?? "none"} (${first(undervalued)?.state ?? "nothing open"})`,
      `model portfolio: ${portfolio.filter((x) => x.state !== "already graded").map((x) => `${x.month} ${x.state}${x.counted ? "" : " (written late, not counted)"}`).join("; ") || "nothing open"}`,
      `Picks: ${picks.filter((x) => x.state !== "already graded").map((x) => `${x.month} ${x.state}, step from ${x.stepFrom.slice(0, 10)} to ${x.stepBy ?? "?"}`).join("; ") || "no list written yet"}`,
    ].join(". ") + ". Read-only.",
  };
}

// audit23 (G2, register 2026-12-25-audit23-settlement-cross-check): the read-only route
// (/api/collect?only=audit23&step=settle): the kept tally, and every graded BUY verdict and Best bets row graded again
// by its own rule from bet_results as it stands now. Selects only; nothing is re-scored or rewritten.
import type { Sql } from "../db.ts";
import { gradeRow } from "../bet-verdict-job.server.ts";
import { BEST_KIND, gradeBestPick, type BestPickDetail } from "../best-bets-record.ts";
import { KEEP_EXAMPLES, type SettleTally } from "./settle-check.ts";
import { readSettleTally } from "./settle-check.server.ts";

const num = (x: unknown): number | null => (x == null || x === "" ? null : Number.isFinite(Number(x)) ? Number(x) : null);
const near = (a: number | null, b: number | null) => (a == null && b == null) || (a != null && b != null && Math.abs(a - b) < 1e-9);

export type Regrade = { rows: number; same: number; differ: number; examples: Array<{ key: string; stored: string; now: string }> };

/** Every graded BUY verdict (bet_verdicts) graded again from bet_results as it stands now, by its own rule (gradeRow). */
export function regradeVerdicts(rows: ReadonlyArray<Record<string, unknown>>): Regrade {
  const out: Regrade = { rows: 0, same: 0, differ: 0, examples: [] };
  for (const o of rows) {
    out.rows += 1;
    const yes = o.has ? (o.yes == null ? null : o.yes === true) : undefined;
    const otherYes = o.other_has ? (o.other_yes == null ? null : o.other_yes === true) : undefined;
    const g = gradeRow({ kind: String(o.kind), side: String(o.side), cost: Number(o.cost), other_side: o.other_side == null ? null : String(o.other_side), other_cost: num(o.other_cost), placebo_cost: num(o.placebo_cost) }, yes, otherYes);
    const storedVoid = o.voided === true;
    const storedResult = num(o.result);
    const same = g != null && g.voided === storedVoid && near(g.voided ? null : g.result, storedVoid ? null : storedResult);
    if (same) out.same += 1;
    else {
      out.differ += 1;
      if (out.examples.length < KEEP_EXAMPLES) out.examples.push({ key: `${o.venue}|${o.id}|${o.kind}|${o.side}`, stored: storedVoid ? "void" : `result ${storedResult}`, now: g == null ? "no result stored now" : g.voided ? "void" : `result ${g.result}` });
    }
  }
  return out;
}

/** Every graded Best bets row graded again from bet_results as it stands now, by its own rule (gradeBestPick). */
export function regradeBest(rows: ReadonlyArray<{ id: unknown; detail: BestPickDetail | null; late: boolean; outcome: Record<string, unknown> | null }>, results: ReadonlyMap<string, boolean | null>): Regrade {
  const out: Regrade = { rows: 0, same: 0, differ: 0, examples: [] };
  for (const r of rows) {
    if (!r.detail || r.detail.v !== 1) continue;
    out.rows += 1;
    const g = gradeBestPick(r.detail, (venue, id) => {
      const v = results.get(`${venue}|${id}`);
      return v === null ? (r.late ? null : undefined) : v;
    }, r.late);
    const storedVoid = r.outcome?.void === true;
    const storedResult = num(r.outcome?.result);
    const same = g.state === "void" ? storedVoid : g.state === "graded" ? !storedVoid && near(g.outcome.result, storedResult) && g.outcome.hit === r.outcome?.hit : false;
    if (same) out.same += 1;
    else {
      out.differ += 1;
      if (out.examples.length < KEEP_EXAMPLES) out.examples.push({ key: String(r.id), stored: storedVoid ? "void" : `result ${storedResult}`, now: g.state === "wait" ? "no result stored now" : g.state === "void" ? "void" : `result ${g.outcome.result}` });
    }
  }
  return out;
}

/** The read-only route: the kept tally, and every graded bet record graded again from today's stored results. */
export async function readSettleCheck(sql: Sql): Promise<{ at: string; tally: SettleTally | null; verdicts: Regrade; best: Regrade; storedVoids: Array<{ venue: string; reason: string; n: number }> }> {
  const tally = await readSettleTally(sql);
  const vrows = (await sql.query(
    `select v.venue, v.id, v.kind, v.side, v.cost, v.other_side, v.other_cost, v.placebo_cost, v.result, v.voided,
            r.yes as yes, r.venue is not null as has, o.yes as other_yes, o.venue is not null as other_has
       from bet_verdicts v
       left join bet_results r on r.venue = v.venue and r.id = v.id
       left join bet_results o on o.venue = v.other_venue and o.id = v.other_id
      where v.graded_at is not null`,
  )) as Array<Record<string, unknown>>;
  const brows = (await sql.query(`select id, detail, outcome, graded_at - due_at > interval '30 days' as late from estimates where kind = $1 and graded_at is not null`, [BEST_KIND])) as Array<Record<string, unknown>>;
  const parse = <T>(x: unknown): T | null => {
    if (x == null) return null;
    if (typeof x === "string") {
      try {
        return JSON.parse(x) as T;
      } catch {
        return null;
      }
    }
    return x as T;
  };
  const best = brows.map((r) => ({ id: r.id, detail: parse<BestPickDetail>(r.detail), late: r.late === true, outcome: parse<Record<string, unknown>>(r.outcome) }));
  const want = new Map<string, { venue: string; id: string }>();
  for (const b of best) {
    if (!b.detail || !b.detail.gradable) continue;
    for (const l of [...b.detail.legs, ...(b.detail.other ? [b.detail.other] : [])]) want.set(`${l.venue}|${l.id}`, { venue: l.venue, id: l.id });
  }
  const results = new Map<string, boolean | null>();
  if (want.size) {
    const ks = [...want.values()];
    for (const r of (await sql.query(`select r.venue, r.id, r.yes from bet_results r join unnest($1::text[], $2::text[]) as k(venue, id) on r.venue = k.venue and r.id = k.id`, [ks.map((k) => k.venue), ks.map((k) => k.id)])) as Array<Record<string, unknown>>) {
      results.set(`${r.venue}|${r.id}`, r.yes == null ? null : r.yes === true);
    }
  }
  const voids = (await sql.query(`select venue, coalesce(reason, 'exchange said void') as reason, count(*)::int as n from bet_results where yes is null group by 1, 2 order by 1, 2`)) as Array<{ venue: string; reason: string; n: number }>;
  return { at: new Date().toISOString(), tally, verdicts: regradeVerdicts(vrows), best: regradeBest(best, results), storedVoids: voids.map((v) => ({ venue: String(v.venue), reason: String(v.reason), n: Number(v.n) })) };
}

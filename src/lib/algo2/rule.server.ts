// algo2 (register 2026-12-27-algo2-learning-rule-forward, version algo-rule-v1): the learning rule's nightly shadow.
// Once a UTC night, per group, one update (table algo_rule_weights) and the blend of every first crowd row made since
// the rule's start that has none yet (table algo_rule_blend), from the newest update strictly before the row's write.
// Stored beside our own chance, never shown: no page, card or pick reads these tables. The read selects subject,
// made_at, due_at, graded_at, hit and detail's group and ours only: never the price, never a challenger field.
// Store only: no outside host is asked.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import { learningRule as R } from "./params.ts";
import { blendFor, nightUpdate, type RuleRow, type RuleState } from "./rule.ts";

type FirstDb = { subject: string; group: string; made: string; due: string; graded: string | null; ours: number; hit: boolean | null };

/** The first crowd row per subject of the rule's groups with ours a number (bp2's first-row rule), with its grade time. */
export async function readFirstRows(sql: Sql): Promise<Map<string, RuleRow[]>> {
  const rows = await sql<FirstDb>`
    select * from (
      select distinct on (subject) subject, detail->>'group' as "group",
        to_char(made_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as made,
        to_char(due_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as due,
        to_char(graded_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as graded,
        case when jsonb_typeof(detail->'ours') = 'number' then (detail->>'ours')::float8 end as ours, hit
      from estimates where kind = 'crowd'
      order by subject, made_at
    ) f where "group" = any(${[...R.groups]}::text[]) and ours is not null`;
  const out = new Map<string, RuleRow[]>(R.groups.map((g) => [g, []]));
  for (const r of rows) out.get(r.group)?.push({ subject: r.subject, made: r.made, due: r.due, graded: r.graded, ours: Number(r.ours), y: r.hit == null ? null : r.hit ? 1 : 0 });
  return out;
}

type StateDb = { grp: string; night: string; at: string; weights: unknown; base: number; recal: unknown; rows_used: number; graded_through: string | null };

export async function readStates(sql: Sql): Promise<RuleState[]> {
  const rows = await sql<StateDb>`select grp, night::text as night, to_char(at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as at, weights, base, recal, rows_used,
      to_char(graded_through at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as graded_through
    from algo_rule_weights where version = ${R.version} order by grp, night`;
  const arr = (v: unknown) => (typeof v === "string" ? JSON.parse(v) : v);
  return rows.map((r) => ({ group: r.grp, night: r.night, at: r.at, weights: (arr(r.weights) as number[]).map(Number), base: Number(r.base), recal: (arr(r.recal) as [number, number] | null) ?? null, rowsUsed: Number(r.rows_used), gradedThrough: r.graded_through }));
}

/** Tonight's update per group and the blends it would write, computed and not written. */
export async function ruleNight(sql: Sql, now: number) {
  const night = new Date(now).toISOString().slice(0, 10);
  const at = new Date(now).toISOString();
  const [first, states] = [await readFirstRows(sql), await readStates(sql)];
  const have = new Set((await sql<{ subject: string }>`select subject from algo_rule_blend where version = ${R.version}`).map((r) => r.subject));
  const out: Array<{ state: RuleState; done: boolean; blends: Array<{ subject: string; made: string; ours: number; blend: number; night: string }> }> = [];
  for (const g of R.groups) {
    const mine = states.filter((s) => s.group === g);
    const done = mine.some((s) => s.night === night);
    const prev = mine.filter((s) => s.night < night).pop() ?? null;
    const state = done ? mine.find((s) => s.night === night)! : nightUpdate(g, night, at, first.get(g) ?? [], prev);
    const all = done ? mine : [...mine, state];
    const blends = [];
    for (const r of first.get(g) ?? []) {
      if (have.has(r.subject) || Date.parse(r.made) > now) continue;
      const b = blendFor(r, all);
      if (b) blends.push({ subject: r.subject, made: r.made, ours: r.ours, blend: b.blend, night: b.night });
    }
    out.push({ state, done, blends });
  }
  return { night, at, groups: out };
}

/** The nightly write: one update per group (once a night) and the new blends. Returns counts. */
export async function ruleRun(sql: Sql, now: number) {
  const r = await ruleNight(sql, now);
  const wrote: Record<string, { update: boolean; blends: number; weights: number[] }> = {};
  for (const g of r.groups) {
    if (!g.done) {
      const s = g.state;
      await sql`insert into algo_rule_weights (grp, night, at, version, weights, base, recal, rows_used, graded_through)
        values (${s.group}, ${s.night}::date, ${s.at}::timestamptz, ${R.version}, ${JSON.stringify(s.weights)}::jsonb, ${s.base}, ${JSON.stringify(s.recal)}::jsonb, ${s.rowsUsed}, ${s.gradedThrough}::timestamptz)
        on conflict (grp, night, version) do nothing`;
    }
    // One statement per 500 blends (a night holds about 400 Props and 42 Weather first rows).
    for (let i = 0; i < g.blends.length; i += 500) {
      const part = g.blends.slice(i, i + 500);
      await sql`insert into algo_rule_blend (subject, grp, made_at, version, night, ours, blend)
        select s, ${g.state.group}, m::timestamptz, ${R.version}, n::date, o, b
        from unnest(${part.map((b) => b.subject)}::text[], ${part.map((b) => b.made)}::text[], ${part.map((b) => b.night)}::text[], ${part.map((b) => b.ours)}::float8[], ${part.map((b) => b.blend)}::float8[]) as t(s, m, n, o, b)
        on conflict (subject, version) do nothing`;
    }
    wrote[g.state.group] = { update: !g.done, blends: g.blends.length, weights: g.state.weights.map((w) => Math.round(w * 1e4) / 1e4) };
  }
  return { night: r.night, wrote };
}

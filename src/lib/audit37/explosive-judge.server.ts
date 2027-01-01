// audit37: the judge of the five "explosive moves" forward tests (explosive.ts), read by /api/jobs?mode=looks. Each opens
// at its own count or on its last day, and is read once; all five stand in one correction. Before that only counts are
// read: how many firings have an outcome, never which. Two programs; where they part nothing is kept. Store only.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import { keptLook, type Counts } from "../algo7/looks.server.ts";
import type { OnceCell } from "../algo11/cells.ts";
import { num, obj, once } from "../algo11/eight.server.ts";
import type { KeptOnce, OnceEntry } from "../algo11/once.server.ts";
import { algo11Params } from "../algo11/params.ts";
import { r6, same } from "../audit36/sums.ts";
import { H2_RVOL, H5 } from "../explosive-forward.ts";
import { enough, explosiveAgain, explosiveAlso, explosiveRead, familyAgain, familyOf, ID_OF, lastRow, MEMBERS, RULES, type CallRow, type CoinStore, type DayRec, type Member, type Store } from "./explosive.ts";

const DAY = "explosive-day:", CALLS = "explosive-h3", COINS = "explosive-h8";
const rounded = <T,>(x: T): T => (typeof x === "number" ? r6(x) : Array.isArray(x) ? x.map(rounded) : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, rounded(v)])) : x) as T;
const list = (path: string) => `jsonb_array_elements(case when jsonb_typeof(${path}) = 'array' then ${path} else '[]'::jsonb end)`;
const isNum = (k: string) => `jsonb_typeof(x->'${k}') = 'number'`;
const over = (k: string, op: string, v: number) => `(case when ${isNum(k)} then (x->>'${k}')::float8 ${op} ${v} else false end)`;

async function countsOf(sql: Sql, m: Member): Promise<Counts> {
  const last = lastRow[m], ask = async (q: string) => { const [c] = await sql.query<Record<string, number>>(q, [last]); return { units: Number(c?.units ?? 0), graded: Number(c?.graded ?? 0), dueDays: Number(c?.days ?? 0), other: Number(c?.other ?? 0) }; };
  const day = `from kv, ${list("value->'rows'")} x where key like '${DAY}%' and substr(key, ${DAY.length + 1}) <= $1`;
  if (m === "h2") {
    const f = `x->'catalyst' = 'true'::jsonb and ${over("rvol5", ">", H2_RVOL)} and jsonb_typeof(x->'ex') = 'boolean'`;
    const { other: _, ...c } = await ask(`select count(*)::int as units, count(*) filter (where ${f})::int as graded, count(distinct key) filter (where ${f})::int as days ${day}`);
    return { ...c, note: "units are stock-sessions watched; graded is firings with an outcome" };
  }
  if (m === "h5") {
    const gap = `${over("gap", ">=", H5.gap)} and ${isNum("rvol5")} and ${isNum("ret935")} and ${isNum("cost")}`, [high, low] = [`${gap} and ${over("rvol5", ">=", H5.high)}`, `${gap} and ${over("rvol5", "<", H5.low)}`];
    const c = await ask(`select count(*) filter (where ${gap})::int as units, count(*) filter (where ${high})::int as graded, count(*) filter (where ${low})::int as other, count(distinct key) filter (where ${high} or ${low})::int as days ${day}`);
    return { units: c.units, graded: Math.min(c.graded, c.other), dueDays: c.dueDays, note: `units are gap-ups; graded is the smaller group (high volume ${c.graded}, low ${c.other})` };
  }
  if (m === "h4") {
    const c = await ask(`select count(*)::int as units, count(*) filter (where x.value->'hasOi' = 'true'::jsonb)::int as other from kv, jsonb_each(case when jsonb_typeof(kv.value->'chains') = 'object' then kv.value->'chains' else '{}'::jsonb end) x where kv.key like '${DAY}%' and substr(kv.key, ${DAY.length + 1}) <= $1`);
    return { units: c.units, graded: 0, dueDays: 0, note: `never collected: ${c.other} of ${c.units} stored chains carry open interest, and no dealer share is worked out` };
  }
  if (m === "h3") {
    const f = "x->'firing' = 'true'::jsonb and jsonb_typeof(x->'hit') = 'boolean'";
    const { other: _, ...c } = await ask(`select count(*)::int as units, count(*) filter (where ${f})::int as graded, count(distinct x->>'day') filter (where ${f})::int as days from kv, ${list("value->'rows'")} x where key = '${CALLS}' and x->>'day' <= $1`);
    return { ...c, note: "units are stock-sessions with enough past; graded is firings with an outcome" };
  }
  const f = "c.value->'onset' = 'true'::jsonb and jsonb_exists(value->'grades'->d.key, c.key)";
  const { other: _, ...c } = await ask(`select count(*)::int as units, count(*) filter (where ${f})::int as graded, count(distinct d.key) filter (where ${f})::int as days from kv, jsonb_each(value->'days') d, jsonb_each(d.value) c where kv.key = '${COINS}' and d.key <= $1`.replaceAll("(value->", "(kv.value->"));
  return { ...c, note: "units are coin-days written; graded is onsets with an outcome" };
}

async function storeOf(sql: Sql): Promise<Store> {
  const rows = await sql<{ key: string; value: unknown }>`select key, value from kv where key like ${`${DAY}%`} or key in (${CALLS}, ${COINS})`, of = (k: string) => obj(rows.find((r) => r.key === k)?.value);
  return {
    days: rows.filter((r) => r.key.startsWith(DAY)).map((r) => { const v = obj(r.value) as unknown as DayRec; return { ...v, day: r.key.slice(DAY.length), rows: v.rows ?? [] }; }),
    calls: (of(CALLS).rows ?? []) as CallRow[], coins: { days: (of(COINS).days ?? {}) as CoinStore["days"], grades: (of(COINS).grades ?? {}) as CoinStore["grades"] },
  };
}

export type SecondExplosive = { read?: typeof explosiveAgain; family?: typeof familyAgain };
export function explosiveJudges(sql: Sql, now: number, second: SecondExplosive = {}): OnceEntry[] {
  const today = new Date(now).toISOString().slice(0, 10);
  const store = once(() => storeOf(sql));
  const reads = once(async () => { const s = await store(), a = explosiveRead(s, today); same(a, (second.read ?? explosiveAgain)(s, today)); return a; });
  /** The p each test was given at its own look: it stands in every later correction. */
  const kept = once(async () => {
    const out: Partial<Record<Member, number>> = {};
    for (const m of MEMBERS) { const p = num((await keptLook<KeptOnce>(sql, `${algo11Params.keyPrefix}${ID_OF[m]}:0`))?.cell.p); if (p != null) out[m] = p; }
    return out;
  });
  const family = async (m: Member) => { const [r, k] = [await reads(), await kept()], a = familyOf(m, r, k); same(a, (second.family ?? familyAgain)(m, r, k)); if (!a) throw new Error("its count is not reached on the rows read"); return a; };
  return MEMBERS.map((m): OnceEntry => {
    const rule = RULES[m];
    return {
      id: ID_OF[m], date: rule.on, bar: "own", count: { needs: rule.at, unit: m === "h5" ? "gap-ups in each group" : m === "h8" ? "onsets with an outcome" : "firings with an outcome" },
      early: (c) => c.graded >= rule.at, counts: () => countsOf(sql, m),
      cell: async (): Promise<OnceCell> => {
        const r = (await reads())[m], f = await family(m), ok = enough(m, r);
        // p is kept unrounded: a later test's correction takes it from here.
        return { rows: r.firings, dueDays: (await countsOf(sql, m)).dueDays, meanD: r6(r.effect), t: r6(r.t, 3), z: null, halves: r.halves.map((h) => r6(h)), p: ok ? r.p : 1, enough: ok, barsOk: f.verdict === "passes", own: { verdict: f.verdict } };
      },
      also: async () => {
        const r = (await reads())[m], f = await family(m);
        return { note: "meanD is the firings' rate less the base rate (h5: the high group's mean after costs less the low one's). One correction over the tests that had reached their decision point by this one's day; p = 1 for one with too few. A test decided earlier keeps its verdict: its line here is only what its adjusted p would be now", read: rounded(r), correction: Object.fromEntries(Object.entries(f.members).map(([k, v]) => [k, rounded(v)])), ...rounded(explosiveAlso(m, await store(), r)) };
      },
    };
  });
}

// audit34: the one call that scores the two readings kept beside the outside view's history (combination.ts says which).
//
//   /api/jobs?mode=outside-history-rest         counts, and what is missing; no figure
//   /api/jobs?mode=outside-history-rest&go=1    scores both once and keeps the answer (kv outside-history-rest)
//
// It waits for the history's own judge (view.server.ts judgeViewTests, on or after 2026-12-31) and reads the same marks and
// results. If the events it finds are not the events that judge counted, it refuses. The weight is kept before a row of the
// later half is scored, and both programs must agree before the answer is kept. Store only; no outside request.
import type { Sql } from "../db.ts";
import type { LadderMark } from "../outside1/ladder.ts";
import type { FamilyInputs } from "../outside3/family.ts";
import { AGE_SPLIT_ID, COMBINATION_ID, countsOf, othersOf, scoreA, unitsOf, weightOf, type Inputs, type Scored, type Weight } from "./combination.ts";
import { scoreB } from "./combination-b.ts";
import { differences } from "./agree.ts";

export const ANSWER_KEY = "outside-history-rest";
export const WEIGHT_KEY = "outside-history-rest-weight";
type Answer = { registerIds: string[]; scoredAt: string; registerEntries: number; counts: ReturnType<typeof countsOf> } & Scored;
const parsed = <T,>(v: unknown): T => (typeof v === "string" ? JSON.parse(v) : v) as T;

async function kept<T>(sql: Sql, key: string): Promise<T | null> {
  const [r] = (await sql.query(`select value from kv where key = $1`, [key])) as Array<{ value: unknown }>;
  return r ? parsed<T>(r.value) : null;
}
const keepOnce = (sql: Sql, key: string, value: unknown) => sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do nothing`, [key, JSON.stringify(value)]);

async function load(sql: Sql): Promise<Inputs> {
  const [{ historyRows, resultsFor, VIEW_JUDGE }, { RECORD_SQL }, { marksFromRecord }] = await Promise.all([import("../bet-outside/view.server.ts"), import("../bet-value.server.ts"), import("../outside1/ladder.server.ts")]);
  const { marks, refs, crowds } = await historyRows(sql);
  const keys = [...new Map(marks.map((m) => [`${m.venue}|${m.outcomeId}`, { venue: m.venue, id: m.outcomeId }])).values()];
  const results = await resultsFor(sql, keys);
  // The category as the exchange gave it, from the bet's own daily marks, else from the kept list of bets.
  const cats = keys.length ? ((await sql.query(
    `select k.venue, k.id, coalesce((select m.category from bet_marks m where m.venue = k.venue and m.id = k.id and m.category <> '' order by m.day limit 1), (select b.category from bets b where b.venue = k.venue and b.id = k.id)) as category
     from unnest($1::text[], $2::text[]) as k(venue, id)`, [keys.map((k) => k.venue), keys.map((k) => k.id)])) as Array<{ venue: string; id: string; category: string | null }>) : [];
  const settled: LadderMark[] = marksFromRecord((await sql.query(RECORD_SQL)) as Array<Record<string, unknown>>);
  return { marks, refs, crowds, results, settled, categories: new Map(cats.flatMap((c) => (c.category ? [[`${c.venue}|${c.id}`, c.category] as const] : []))), marksBy: VIEW_JUDGE.history.marksBy, settledBy: VIEW_JUDGE.history.settledBy };
}

/** The other p values, from the register as it stands and the stored results. */
export async function familyOf(register?: Array<{ family?: unknown }>): Promise<{ others: number[]; entries: number }> {
  const [{ m6RegisterFdr }, { ladderHistory }, { classHistory }, { edgeCheck }] = await Promise.all([import("../m6-register-fdr-results.ts"), import("../outside1/ladder-results.ts"), import("../outside2/class-results.ts"), import("../outside3/edge-results.ts")]);
  const reg = register ?? (JSON.parse((await import("../../../research/register.json?raw")).default as string) as { entries: Array<{ family?: unknown }> }).entries;
  return {
    entries: reg.length,
    others: othersOf({ entries: reg, m6: m6RegisterFdr, outside1: ladderHistory.cells as unknown as FamilyInputs["outside1"], outside2: classHistory as unknown as FamilyInputs["outside2"], scored: (edgeCheck.cells as unknown as ReadonlyArray<{ p: number | null }>).map((c) => c.p) }),
  };
}

export async function outsideHistoryRest(sql: Sql, opts: { now?: number; go?: boolean; others?: { others: number[]; entries: number }; /** a second program with a planted mistake, for the test */ second?: typeof scoreB } = {}): Promise<Record<string, unknown>> {
  const now = opts.now ?? Date.now();
  const { VIEW_JUDGE } = await import("../bet-outside/view.server.ts");
  const base = { registerIds: [COMBINATION_ID, AGE_SPLIT_ID], from: VIEW_JUDGE.history.judgeOn };
  if (new Date(now).toISOString().slice(0, 10) < base.from) return { ok: false, ...base, refused: `Not before ${base.from}. Nothing was read.` };
  const had = await kept<Answer>(sql, ANSWER_KEY);
  if (had) return { ok: true, ...base, already: true, stored: had };
  const judged = await kept<{ cells?: Array<{ id: string; n: number }> }>(sql, VIEW_JUDGE.history.key);
  if (!judged) return { ok: false, ...base, refused: "The outside view's history has not judged itself yet (kv bet-view-grade-history). It does so in the next bets run; this waits for it." };
  const x = await load(sql), units = unitsOf(x), counts = countsOf(units);
  const theirs = judged.cells?.find((c) => c.id === "V1")?.n ?? null;
  const seen = {
    marks: x.marks.length, settledBetsForBaseRates: x.settled.length, counts, eventsTheHistoryCounted: theirs, sameEvents: theirs === units.length,
    missing: { noBaseRate: units.filter((u) => u.c == null).length, noCategory: units.length ? [...new Set(x.marks.map((m) => `${m.venue}|${m.outcomeId}`))].filter((k) => !x.categories.has(k)).length : 0, ageNotStored: counts.byAge["age not stored"] },
    enough: { C1andC2: counts.laterWithBoth >= 300 },
  };
  if (!seen.sameEvents) return { ok: false, ...base, refused: "These are not the events the history's judge counted, so nothing is scored.", seen };
  if (!opts.go) return { ok: true, ...base, next: "Look at the counts, then call again with &go=1, once.", seen };
  // The weight first, from the earlier half alone; a weight kept by an earlier try stands.
  await keepOnce(sql, WEIGHT_KEY, { at: new Date(now).toISOString(), events: units.length, weight: weightOf(units) });
  const w = await kept<{ events: number; weight: Weight | null }>(sql, WEIGHT_KEY);
  if (!w || w.events !== units.length) return { ok: false, ...base, refused: "A weight was kept from other events. Nothing is scored.", seen };
  const { others, entries } = opts.others ?? (await familyOf());
  const a = scoreA(units, w.weight, others);
  const differ = differences(units, a, (opts.second ?? scoreB)(x, others));
  if (differ.length) return { ok: false, ...base, refused: "The two programs do not agree. Nothing is kept.", differ, seen };
  const answer: Answer = { registerIds: base.registerIds, scoredAt: new Date(now).toISOString(), registerEntries: entries, counts, ...a };
  await keepOnce(sql, ANSWER_KEY, answer);
  return { ok: true, ...base, already: false, stored: await kept<Answer>(sql, ANSWER_KEY) };
}

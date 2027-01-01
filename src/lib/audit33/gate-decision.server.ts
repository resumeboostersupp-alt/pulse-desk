// audit33: the step that decides the props gate (register 2026-12-02-props-model-gate, chances built as
// 2026-12-26-models8-props-gate-exam-reader wrote down). The rule was in the code (props-gate.ts decideGate) and so were
// the chances (props-exam/exam.ts), but nothing ever put the two together, so the gate could not be decided on its day, and
// four other tests wait for it. No choice is made here.
//
//   /api/jobs?mode=props-gate-decide         what the decision would rest on: counts and a hash, never a score
//   /api/jobs?mode=props-gate-decide&go=1    decides once, from 2027-02-16 10:00 UTC, and keeps the answer (kv props-gate-decision)
//
// Before that moment it refuses without reading the store. It refuses while a week's injury report is missing, and when the
// chances come out differently on two reads (the reader entry's own kill rule).
import type { Sql } from "../db.ts";
import { DECIDE_AT_SUPER_BOWL, decideGate, REGISTER_ID, type GateDecision } from "../props-gate.ts";
import { models8ExamCheck, type ExamCheckOpts } from "../props-exam/check.server.ts";
import { forDecision, readyToDecide, type ExamRow, type ExamUnit } from "../props-exam/exam.ts";

export const DECISION_KEY = "props-gate-decision";
export type StoredDecision = { decidedAt: string; b: number; hash: string; decision: GateDecision };

async function stored(sql: Sql): Promise<StoredDecision | null> {
  const [r] = await sql<{ value: unknown }>`select value from kv where key = ${DECISION_KEY}`;
  return r ? ((typeof r.value === "string" ? JSON.parse(r.value) : r.value) as StoredDecision) : null;
}

export async function decidePropsGate(sql: Sql, opts: { now?: number; go?: boolean; exam?: ExamCheckOpts } = {}): Promise<Record<string, unknown>> {
  const now = opts.now ?? Date.now();
  const base = { registerId: REGISTER_ID, from: new Date(DECIDE_AT_SUPER_BOWL).toISOString() };
  if (now < DECIDE_AT_SUPER_BOWL) return { ok: false, ...base, refused: "The gate is decided after the Super Bowl. Nothing was read." };
  const had = await stored(sql);
  if (had) return { ok: true, ...base, already: true, stored: had };
  const read = async () => {
    const got: { rows: ExamRow[]; units: ExamUnit[] } = { rows: [], units: [] };
    const seen = await models8ExamCheck(sql, { ...opts.exam, atDecision: true, take: (rows, units) => { got.rows = rows; got.units = units; } });
    return { ...got, seen };
  };
  const a = await read();
  if (a.seen.ok !== true) return { ...a.seen, ok: false, ...base };
  // audit36: without a week's box scores every unit of that week would quietly keep the crowd's chance.
  const missing = (a.seen.seasonRecord as { examWeeksMissing: number[] }).examWeeksMissing;
  if (missing.length) return { ok: false, ...base, refused: `The season record holds no game of week ${missing.join(", ")} yet, so nothing is decided.`, seen: a.seen };
  if (!readyToDecide(a.units)) return { ok: false, ...base, refused: "A week's injury report has not been read yet, so nothing is decided.", seen: a.seen };
  if (!opts.go) return { ok: true, ...base, next: "Look at events and units: every game must be in. Then call again with &go=1, once.", seen: a.seen };
  const b = await read();
  if (b.seen.hash !== a.seen.hash) return { ok: false, ...base, refused: "Two reads built different chances: the reader is wrong or a unit was just added. Nothing is decided.", hashes: [a.seen.hash, b.seen.hash] };
  const decision = decideGate({ units: forDecision(a.rows, a.units), frozen: true, now });
  // Not decided (too few units: the entry then waits for week 8 of 2027): nothing is kept, and no score is printed.
  if (!decision.decided) return { ok: true, ...base, decided: false, examUnits: decision.examUnits, reason: decision.reason };
  const value: StoredDecision = { decidedAt: new Date(now).toISOString(), b: Number((a.seen.frozen as { b: number }).b), hash: String(a.seen.hash), decision };
  await sql`insert into kv (key, value, at) values (${DECISION_KEY}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do nothing`;
  return { ok: true, ...base, already: false, stored: await stored(sql) };
}

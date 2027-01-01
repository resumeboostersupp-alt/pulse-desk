// audit33: the step that decides the props gate. Made-up games and prices only; no real unit's ending is in this file.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Sql } from "../db.ts";
import { GATE_PARAMS_HASH } from "../models7/params.ts";
import type { MGame, Pos } from "../models7/props-model.ts";
import { DECIDE_AT_SUPER_BOWL, DECIDE_EXTENDED, REGISTER_ID } from "../props-gate.ts";
import { migratedDb } from "../test-pglite.ts";
import { models8ExamCheck, type ExamCheckOpts } from "../props-exam/check.server.ts";
import type { ExamUnit } from "../props-exam/exam.ts";
import { DECISION_KEY, decidePropsGate } from "./gate-decision.server.ts";

const dayOf = (w: number) => new Date(Date.UTC(2026, 8, 13 + 7 * (w - 1))).toISOString().slice(0, 10);
const ROSTER: ReadonlyArray<readonly [slot: string, pos: Pos, ra: number, tgt: number]> = [["QB", "QB", 3, 0], ["RB1", "RB", 15, 3], ["RB2", "RB", 7, 2], ["WR1", "WR", 0, 9], ["WR2", "WR", 0, 7], ["TE1", "TE", 0, 5]];
/** Two teams that meet every week, with volumes that move a little. */
function season(): { year: number; games: MGame[]; pos: Record<string, Pos> } {
  const pos: Record<string, Pos> = {}, games: MGame[] = [];
  for (let w = 1; w <= 14; w++) {
    const lines: MGame["lines"] = [];
    for (const t of ["KC", "DEN"]) for (const [slot, p, ra, tgt] of ROSTER) {
      const pid = `${t}-${slot}`, k = (w * 7 + slot.length) % 3;
      pos[pid] = p;
      lines.push({ pid, name: `${t} ${slot} Player`, team: t, ra: ra ? ra + k : 0, ry: ra * 4 + k * 5, tgt: tgt ? tgt + k : 0, rec: Math.max(0, tgt - 2 + k), recy: tgt * 8 + k * 6 });
    }
    games.push({ id: `g${w}`, week: w, home: "KC", away: "DEN", date: dayOf(w), lines });
  }
  return { year: 2026, games, pos };
}
const exam = (weeks: number[]) => ({ season: season(), examInjuries: { weeks, reads: [{ readAt: "2026-12-26T07:37:16Z", weeks }], lists: {} } });
async function store(): Promise<Sql> {
  const sql = (await migratedDb()) as Sql;
  await sql`insert into kv (key, value, at) values ('props-gate-frozen', ${JSON.stringify({ frozenAt: "2026-12-26T07:31:08.511Z", b: 0.0677, version: "gate-v1", paramsHash: GATE_PARAMS_HASH, hash: "h", n: 1792 })}::jsonb, now())`;
  for (const [i, slot] of ["RB1", "RB2", "WR1", "WR2"].entries())
    await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail, graded_at, hit, outcome) values ('props-gate', ${`u${i}`}, 'T-6h', now(), 0.45,
      ${JSON.stringify({ game: "G13", stat: slot.startsWith("RB") ? "rush" : "recyds", season: 2026, week: 13, phase: "exam", player: `KC ${slot} Player`, threshold: 40, kickoffDay: dayOf(13), t6: `${dayOf(13)}T11:00:00.000Z`, crowd: 0.45, wide: false })}::jsonb, now(), true, '{"result":"yes"}'::jsonb)`;
  return sql;
}
const kept = async (sql: Sql) => (await sql`select 1 from kv where key = ${DECISION_KEY}`).length;

test("before its day it refuses and does not touch the store", async () => {
  const none = Object.assign(async () => assert.fail("the store was read"), { query: async () => assert.fail("the store was read") }) as unknown as Sql;
  for (const go of [false, true]) {
    const out = await decidePropsGate(none, { now: DECIDE_AT_SUPER_BOWL - 1, go });
    assert.equal(out.ok, false);
    assert.equal(out.from, "2027-02-16T10:00:00.000Z");
  }
});

test("on its day: a missing injury report refuses; a look scores nothing; too few units wait for the extension and nothing is kept", async () => {
  const sql = await store(), now = DECIDE_AT_SUPER_BOWL;
  assert.match(String((await decidePropsGate(sql, { now, go: true, exam: exam([14]) })).refused), /injury report/);
  const look = await decidePropsGate(sql, { now, exam: exam([13, 14]) });
  assert.equal(look.ok, true);
  assert.doesNotMatch(JSON.stringify(look), /brier|"passed"|did not pass|"yes"/i);
  const out = await decidePropsGate(sql, { now, go: true, exam: exam([13, 14]) });
  assert.equal(out.decided, false);
  assert.equal(out.examUnits, 4, "the frozen units reach the rule");
  assert.match(String(out.reason), /extended through 2027 week 8/);
  assert.equal(await kept(sql), 0);
});

test("once decided it is kept once and given back unchanged", async () => {
  const sql = await store();
  const first = await decidePropsGate(sql, { now: DECIDE_EXTENDED, go: true, exam: exam([13, 14]) });
  const got = first.stored as { b: number; decidedAt: string; decision: { registerId: string; verdict: string; decided: boolean } };
  assert.deepEqual([first.already, got.decision.registerId, got.decision.verdict, got.decision.decided, got.b], [false, REGISTER_ID, "void", true, 0.0677], "four units are far under the 2,000 the entry asks for");
  const again = await decidePropsGate(sql, { now: DECIDE_EXTENDED + 86_400_000, go: true, exam: exam([13, 14]) });
  assert.equal(again.already, true);
  assert.deepEqual(again.stored, got);
  assert.equal(await kept(sql), 1);
});

test("audit36: playoff units, which no stored injury report or box score covers, keep the crowd's chance and do not hold the decision up", async () => {
  const sql = await store(), now = DECIDE_AT_SUPER_BOWL;
  for (const week of [19, 23])
    await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail, graded_at, hit, outcome) values ('props-gate', ${`p${week}`}, 'T-6h', now(), 0.45,
      ${JSON.stringify({ game: `G${week}`, stat: "rush", season: 2026, week, phase: "exam", player: "KC RB1 Player", threshold: 40, kickoffDay: dayOf(week), t6: `${dayOf(week)}T11:00:00.000Z`, crowd: 0.45, wide: false })}::jsonb, now(), true, '{"result":"yes"}'::jsonb)`;
  const built = async (o: ExamCheckOpts) => { let u: ExamUnit[] = []; await models8ExamCheck(sql, { ...o, take: (_, x) => { u = x; } }); return u.filter((x) => x.week > 18).map((x) => [x.state, x.stackedChance, x.laggedChance, x.shuffledChances]); };
  const crowd = [["built", 0.45, 0.45, null], ["built", 0.45, 0.45, null]];
  assert.deepEqual((await built(exam([13, 14]))).map((x) => x[0]), ["waiting", "waiting"], "before the decision they are counted as waiting, as before");
  assert.deepEqual(await built({ ...exam([13, 14]), atDecision: true }), crowd);
  const read = exam([13, 14, 19, 23]);
  assert.deepEqual(await built({ ...read, examInjuries: { ...read.examInjuries, lists: { "19|KC": [{ name: "KC RB1 Player", status: "Out" }] } } }), crowd, "a report for those weeks would change no chance");
  const out = await decidePropsGate(sql, { now, go: true, exam: exam([13, 14]) });
  assert.deepEqual([out.ok, out.decided, out.examUnits], [true, false, 6]);
});

test("audit36: a regular week without its box scores refuses by name", async () => {
  const sql = await store(), had = exam([13, 14]);
  const out = await decidePropsGate(sql, { now: DECIDE_AT_SUPER_BOWL, go: true, exam: { ...had, season: { ...had.season, games: had.season.games.filter((g) => g.week !== 13) } } });
  assert.match(String(out.refused), /no game of week 13/);
});

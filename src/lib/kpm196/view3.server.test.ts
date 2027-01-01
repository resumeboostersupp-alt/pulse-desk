// kpm196 against an in-memory Postgres with every migration: version 3 is made beside versions 1 and 2 and leaves both as they were; off it
// makes and keeps nothing; the page shows it only from its start; its rows are written once; its judge reads no ending before its day.
import test from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import type { Sql } from "../db.ts";
import { faceOf } from "../kpm164/words.ts";

aliasImports();
const v2 = await import("../kpm156/view2.server.ts");
const v3 = await import("./view3.server.ts");
const { setSwitch } = await import("../kpm156/reading.server.ts");

// 15:00 UTC tomorrow, and never before the start: the store's own now() is the real one, and the hour of the run must not matter.
const DAY = new Date(Math.max(Date.now(), Date.parse("2027-01-04")) + 86_400_000).toISOString().slice(0, 10), NOW = Date.parse(`${DAY}T15:00:00Z`);
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString(), later = (days: number) => new Date(NOW + days * 86_400_000).toISOString();
const kv = (sql: Sql, key: string, value: unknown) => sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [key, JSON.stringify(value)]);
async function bet(sql: Sql, id: string, outcome: string, mid: number, half: number) {
  await sql.query(`insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, volume_day, volume, closes_at, url, match_key, fee_rate, settles, bid_size, ask_size, change_day, exclusive, seen_at)
    values ('polymarket', $1, 'RACE', 'Who wins the race?', $2, 'Politics', $3, $4, $5, 5000, 5000, $6, '', '', 0, '', 300, 300, null, true, $7)`, [id, outcome, mid, mid - half, mid + half, later(40), ago(6)]);
}
async function seeded(): Promise<Sql> {
  const sql = await migratedDb();
  await bet(sql, "ANN", "Ann", 0.002, 0.0005);
  await bet(sql, "BOB", "Bob", 0.5, 0.005);
  const row = (id: string, theirs: string, chance: number) => ({ source: "predictit", sourceName: "PredictIt", kind: "crowd", relation: "same", why: "", question: "Who wins the race?", url: "u/race", asOf: ago(20), pairs: [{ outcomeId: id, label: "", theirs, chance }], chance: null, note: "", traders: null });
  await sql.query(`insert into bet_outside (venue, event_id, read) values ('polymarket', 'RACE', $1::jsonb)`, [JSON.stringify({ v: 1, at: ago(1), family: "politics", familyLabel: "Politics", where: [], state: "same", consensus: null, whyNone: null, checked: { crowdMarkets: 0, crowdSources: [], crowdAt: null }, line: "", rows: [row("ANN", "Ann", 0.01), row("BOB", "Bob", 0.7)] })]);
  await kv(sql, "predictit-fields", { "u/race": { at: ago(20), choices: [["Ann", 0.01], ["Bob", 0.7], ["Cat", 0.25]].map(([name, chance]) => ({ name, chance, how: "mid" })) } });
  return sql;
}
const dump = async (sql: Sql) => JSON.stringify([await sql.query(`select key, value from kv where key not like '%-3%' order by key`), await sql.query(`select venue, outcome_id, chance_two, lean_two from outside_view2_marks order by outcome_id`)]);

test("off: nothing is made or kept; a dry run counts the change; on: version 2's stored things do not move", async () => {
  const sql = await seeded();
  await v2.makeView2(sql, NOW);
  const before = await dump(sql);
  assert.equal((await v3.makeView3(sql, NOW)).on, false);
  const dry = (await v3.makeView3(sql, NOW, { dry: true })) as { counts: import("./view3.server.ts").View3Counts; changes: import("./view3.server.ts").Change[] };
  assert.deepEqual(dry.counts.leans, { two: 2, three: 1, same: 1, went: 1, came: 0, otherSide: 0 });
  assert.deepEqual([dry.changes.map((c) => [c.name, c.two, c.three, c.why]), dry.counts.programs, dry.counts.known["not stored"]], [[["Who wins the race?: Ann", "yes", null, "lowest or highest price"]], { same: 2, different: 0 }, 2]);
  assert.equal((await sql.query(`select 1 from kv where key like '%-3%'`)).length, 0);
  await setSwitch(sql, v3.VIEW3_SWITCH_KEY, true, NOW - 1000);
  const run = await v3.makeView3(sql, NOW);
  assert.deepEqual([run.wrote, run.day], [2, DAY]);
  assert.equal((await v3.makeView3(sql, NOW + 60_000)).wrote, 0);
  assert.equal(await dump(sql), before);
  const marks = await sql.query(`select outcome_id, sort, lean_two, lean_three, why, low, high from outside_view3_marks order by outcome_id`) as Array<Record<string, unknown>>;
  assert.deepEqual(marks.map((m) => [m.outcome_id, m.sort, m.lean_two, m.lean_three, m.why, Number(m.low) < Number(m.high)]), [["ANN", "any", "yes", null, "lowest or highest price", true], ["BOB", "any", "yes", "yes", null, true]]);
});

test("the page shows version 3 from its start, with what belongs to it, and version 2 when its picture is old or its switch is off", async () => {
  const sql = await seeded();
  await v2.makeView2(sql, NOW);
  await setSwitch(sql, v2.VIEW2_SWITCH_KEY, true, NOW - 5000);
  await setSwitch(sql, "best-bets-one-switch", true, NOW - 5000);
  assert.equal((await v3.shownView(sql, NOW)).two?.view, 2);
  await setSwitch(sql, v3.VIEW3_SWITCH_KEY, true, NOW - 1000);
  assert.equal((await v3.shownView(sql, NOW)).two?.view, 2, "no picture yet");
  await v3.makeView3(sql, NOW);
  const { two, added } = await v3.shownView(sql, NOW);
  assert.deepEqual([two?.view, added?.of === two?.at, two?.rows.map((r) => r.leg.id)], [3, true, ["BOB"]]);
  const bob = two!.rows[0];
  assert.match(bob.reason.sentence, /One outside source puts Yes at no less than \d+% \(PredictIt \d+%\)/);
  assert.ok(bob.said!.some((s) => /1 other choice is at the lowest or highest price/.test(s)) && bob.said!.some((s) => /not stored/.test(s)), bob.said!.join("\n"));
  assert.deepEqual([bob.orMore, bob.outside], [true, { n: 1, unsure: true }]);
  const face = faceOf({ ...bob, one: { limit: { is: "upTo", most: 0.6 } } }, NOW)!.lines.map((l) => l.text).join(" ");
  assert.match(face, /One other source says Yes is right at least \d+ times in 100.*We could not check that the other source asks the very same question\. You can lose all you pay\./);
  assert.equal(bob.tested.testId, "2027-01-01-kpm196-outside-view-v3-forward");
  assert.equal((await v3.shownView(sql, NOW + 61 * 60_000)).two, null, "both pictures are old");
  await setSwitch(sql, v3.VIEW3_SWITCH_KEY, true, NOW + 1000);
  await setSwitch(sql, v3.VIEW3_SWITCH_KEY, false);
  assert.equal((await v3.shownView(sql, NOW)).two?.view, 2);
  const early = Date.parse("2027-01-02T15:00:00Z");
  await setSwitch(sql, v3.VIEW3_SWITCH_KEY, true, early - 1000);
  await v3.makeView3(sql, early);
  assert.equal(await v3.shownView3(sql, early + 1000), null, "switched on before its day, it is made and not shown");
  assert.equal(((await sql.query(`select count(*)::int as n from outside_view3_marks where day < '2027-01-03'`)) as Array<{ n: number }>)[0].n, 0);
});

test("the judge asks for no ending before its day, and never for a bet other tests hold", async () => {
  const sql = await seeded(), asked: string[] = [];
  const heard = { ...sql, query: (q: string, a?: unknown[]) => { asked.push(q); return sql.query(q, a as never); } } as unknown as Sql;
  assert.equal(await v3.judgeView3(heard, Date.parse("2027-12-30T23:59:00Z")), null);
  assert.equal(asked.length, 0);
  assert.equal(await v3.judgeView3(heard, Date.parse("2027-12-31T14:00:00Z")), "too few to tell");
  assert.ok(asked.some((q) => /m\.sort = 'any' and r\.venue/.test(q)));
  assert.equal(await v3.judgeView3(heard, Date.parse("2027-12-31T15:00:00Z")), null, "once");
  const status = await v3.view3Status(sql, NOW);
  assert.deepEqual([status.on, (status.record as { rows: number }).rows], [false, 0]);
});

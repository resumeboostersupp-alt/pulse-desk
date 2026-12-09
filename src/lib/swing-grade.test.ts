// The swing graders close a session only when every row is graded or settled with a reason, and never grade a row
// across a recorded split (graderfix, 2026-12-09). Fixtures only: an in-memory database with every migration applied.
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "./test-pglite.ts";
import { nextSession } from "./nyse-calendar.ts";
import { HELD_SPLIT, HELD_UNCHECKED, judgeRow, splitBetween, ungradedNote, type SplitFacts } from "./swing-grade.ts";

aliasImports();
const { gradeSwing, readSwing, DAY_KIND } = await import("./swing.server.ts");
const { gradeSwing2, readSwing2, DAY2_KIND } = await import("./swing2.server.ts");

type Db = Awaited<ReturnType<typeof migratedDb>>;
const D = "2026-12-09";
function sessionsFrom(day: string, n: number): string[] {
  const out = [day];
  while (out.length < n) out.push(nextSession(out[out.length - 1]));
  return out;
}
const DAYS = sessionsFrom(D, 30);
const facts = (f: Partial<SplitFacts>): SplitFacts => ({ effective: [], factor: new Map(), realMove: new Set(), ...f });
const flat = (n: number, v = 100) => Array.from({ length: n }, () => v);
const spyAll = new Map(DAYS.map((d) => [d, 400]));

async function closes(sql: Db, symbol: string, days: readonly string[], values: readonly number[]) {
  await sql.query(`insert into screen_days (symbol, day, close, ret1, ret5, ret20, z, surge, plunge, high63, low63) values ${days.map((d, i) => `('${symbol}', '${d}', ${values[i]}, 0, 0, 0, 0, false, false, false, false)`).join(",")} on conflict do nothing`);
}
async function spy(sql: Db, days: readonly string[]) {
  await sql`insert into kv (key, value, at) values ('swing-spy', ${JSON.stringify({ days, closes: days.map(() => 400) })}::jsonb, now()) on conflict (key) do update set value = excluded.value`;
}
async function record(sql: Db, kind: string, detail: unknown) {
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${kind}, 'day', ${D}, ${`${D}T00:00:00Z`}::timestamptz, 1, ${JSON.stringify(detail)}::jsonb)`;
}
const outcomeOf = async (sql: Db, kind: string) => {
  const [r] = await sql<{ graded_at: string | null; outcome: unknown }>`select graded_at, outcome from estimates where kind = ${kind}`;
  const o = r.outcome == null ? null : ((typeof r.outcome === "string" ? JSON.parse(r.outcome) : r.outcome) as { trades: unknown[][]; missing: number; ungraded?: Array<[string, string | number, string]> });
  return { gradedAt: r.graded_at, out: o };
};

test("a row waits while its window, its own day or SPY is not stored; a bad record row is settled at once", () => {
  const base = { recDay: D, atr: 2, hold: 5, spy: spyAll, pastGiveUp: false };
  assert.deepEqual(judgeRow({ ...base, days: DAYS.slice(0, 4), closes: flat(4) }), { state: "wait", why: "its window has not ended in the stored closes" });
  assert.equal(judgeRow({ ...base, days: DAYS.slice(0, 7), closes: flat(7) }).state, "graded");
  assert.equal(judgeRow({ ...base, days: DAYS.slice(1, 9), closes: flat(8) }).state, "wait", "the record's own day is missing");
  assert.equal(judgeRow({ ...base, days: [], closes: [] }).state, "wait");
  assert.deepEqual(judgeRow({ ...base, days: DAYS.slice(0, 7), closes: flat(7), spy: new Map() }), { state: "wait", why: "SPY's close for its entry or exit day is not stored" });
  assert.deepEqual(judgeRow({ ...base, atr: 0, days: DAYS.slice(0, 7), closes: flat(7) }), { state: "none", why: "no usable ATR on the record" });
  assert.equal(judgeRow({ ...base, hold: undefined, days: DAYS.slice(0, 7), closes: flat(7) }).state, "none");
  // After the give-up day every wait is settled with its reason.
  const late = { ...base, pastGiveUp: true };
  assert.deepEqual(judgeRow({ ...late, days: DAYS.slice(0, 4), closes: flat(4) }), { state: "none", why: "its window was never covered by stored closes" });
  assert.deepEqual(judgeRow({ ...late, days: DAYS.slice(0, 7), closes: flat(7), spy: new Map() }), { state: "none", why: "no SPY close for its entry or exit day" });
  assert.deepEqual(judgeRow({ ...late, days: [], closes: [] }), { state: "none", why: "no stored close on its own day" });
});

test("a recorded split inside the trade holds the row; one after the exit does not; an unchecked split-sized jump waits", () => {
  const base = { recDay: D, atr: 2, hold: 5, spy: spyAll, pastGiveUp: false };
  // A 2-for-1 on the third session: the stored close halves. Ungated, the row would be graded as a stop at -50%.
  const halved = [100, 100, 100, 50, 50, 50, 50];
  const days = DAYS.slice(0, 7);
  assert.equal(judgeRow({ ...base, days, closes: halved, facts: facts({ realMove: new Set([days[3]]) }) }).state, "graded", "with no split on record and the jump checked as real, it is the registered trade");
  assert.deepEqual(judgeRow({ ...base, days, closes: halved, facts: facts({ effective: [days[3]] }) }), { state: "held", why: HELD_SPLIT });
  assert.deepEqual(judgeRow({ ...base, days, closes: halved, facts: facts({ factor: new Map([[days[0], 0.5], [days[2], 0.5], [days[3], 1]]) }) }), { state: "held", why: HELD_SPLIT }, "the closes_daily factor change counts too");
  assert.deepEqual(judgeRow({ ...base, days, closes: halved }), { state: "wait", why: "a split-sized jump in its window is not checked yet" });
  assert.deepEqual(judgeRow({ ...base, pastGiveUp: true, days, closes: halved }), { state: "held", why: HELD_UNCHECKED });
  // The trade reached its target (entry 100, target 106) on the third session; a split recorded after that day does not touch it.
  const early = [100, 100, 107, 107, 107, 107, 107];
  assert.equal(judgeRow({ ...base, days, closes: early, facts: facts({ effective: [days[4]] }) }).state, "graded");
  assert.deepEqual(judgeRow({ ...base, days, closes: early, facts: facts({ effective: [days[2]] }) }), { state: "held", why: HELD_SPLIT });
  // A split effective on the record's own day is already in every stored close of the row.
  assert.equal(splitBetween(facts({ effective: [D] }), D, days[6]), false);
  assert.equal(splitBetween(facts({ effective: [days[1]] }), D, days[6]), true);
  assert.equal(ungradedNote([["A", "P", HELD_SPLIT], ["B", "P", HELD_SPLIT], ["C", "M", "no entry close"]]), `; not graded: 2 ${HELD_SPLIT}, 1 no entry close`);
});

test("gradeSwing: a session with one early exit and one unfinished window stays open, then grades both", async () => {
  const sql = await migratedDb();
  // EARLY (5-session pullback family) is over after 6 sessions; LONG (20-session leader family) needs 21.
  await record(sql, DAY_KIND, { day: D, version: 1, writtenAt: `${D}T22:00:00Z`, rows: [["EARLY", "P", 100, 2, "Tech"], ["LONG", "RS", 100, 2, "Tech"]], skippedOpen: 0, notRead: 0 });
  await closes(sql, "EARLY", DAYS.slice(0, 10), [100, 100, 100, 95, 95, 95, 95, 95, 95, 95]);
  await closes(sql, "LONG", DAYS.slice(0, 10), flat(10));
  await spy(sql, DAYS);
  const first = await gradeSwing(sql, { now: new Date(`${DAYS[10]}T03:00:00Z`) });
  assert.match(first, /graded 0 sessions; 1 due session kept open for 1 row whose window is not stored yet/);
  let o = await outcomeOf(sql, DAY_KIND);
  assert.equal(o.gradedAt, null, "before the fix this session was closed here with LONG counted missing for good");
  assert.equal(o.out, null);
  assert.equal((await readSwing(sql)).track.find((t) => t.s === "LONG")?.status, "open");
  await closes(sql, "LONG", DAYS.slice(10, 23), flat(13));
  assert.match(await gradeSwing(sql, { now: new Date(`${DAYS[23]}T03:00:00Z`) }), /graded 1 session; 2 trades graded of 2 written/);
  o = await outcomeOf(sql, DAY_KIND);
  assert.ok(o.gradedAt);
  assert.deepEqual(o.out!.trades.map((t) => `${t[0]}:${t[4]}`).sort(), ["EARLY:S", "LONG:W"]);
  assert.equal(o.out!.missing, 0);
});

test("gradeSwing: a row across a recorded split is held with its reason, the rest of the session is graded", async () => {
  const sql = await migratedDb();
  await record(sql, DAY_KIND, { day: D, version: 1, writtenAt: `${D}T22:00:00Z`, rows: [["SPLT", "P", 100, 2, "Tech"], ["JUMP", "P", 100, 2, "Tech"], ["FINE", "P", 100, 2, "Tech"], ["ZERO", "P", 100, 0, "Tech"]], skippedOpen: 0, notRead: 0 });
  const halved = [100, 100, 100, 50, 50, 50, 50, 50];
  for (const s of ["SPLT", "JUMP"]) await closes(sql, s, DAYS.slice(0, 8), halved);
  for (const s of ["FINE", "ZERO"]) await closes(sql, s, DAYS.slice(0, 8), flat(8));
  await sql`insert into price_adjustments (symbol, effective, factor, kind, ratio, source) values ('SPLT', ${DAYS[3]}::date, 0.5, 'split', '2:1', 'test')`;
  await spy(sql, DAYS);
  // JUMP's fall is split-sized and nobody has checked it: the session waits for the "price adjustments" step.
  assert.match(await gradeSwing(sql, { now: new Date(`${DAYS[8]}T03:00:00Z`) }), /graded 0 sessions; 1 due session kept open for 1 row/);
  await sql`insert into kv (key, value, at) values ('price-adjust:state', ${JSON.stringify({ checked: { [`JUMP|${DAYS[3]}`]: "no split" } })}::jsonb, now())`;
  const note = await gradeSwing(sql, { now: new Date(`${DAYS[8]}T04:00:00Z`) });
  assert.match(note, /graded 1 session; not graded: 1 held: split in window, 1 no usable ATR on the record; 2 trades graded of 4 written/);
  const o = await outcomeOf(sql, DAY_KIND);
  assert.deepEqual(o.out!.trades.map((t) => `${t[0]}:${t[4]}`).sort(), ["FINE:W", "JUMP:S"], "a real fall is a real stop; the split row is not a trade");
  assert.deepEqual(o.out!.ungraded, [["SPLT", "P", HELD_SPLIT], ["ZERO", "P", "no usable ATR on the record"]]);
  assert.equal(o.out!.missing, 2);
  const track = (await readSwing(sql)).track;
  assert.equal(track.find((t) => t.s === "SPLT")?.why, HELD_SPLIT);
  assert.equal(track.find((t) => t.s === "SPLT")?.status, "no close");
});

test("gradeSwing: after the give-up day a row that never got its window is settled with the reason, not left open", async () => {
  const sql = await migratedDb();
  await record(sql, DAY_KIND, { day: D, version: 1, writtenAt: `${D}T22:00:00Z`, rows: [["GONE", "P", 100, 2, "Tech"], ["FINE", "P", 100, 2, "Tech"]], skippedOpen: 0, notRead: 0 });
  await closes(sql, "GONE", DAYS.slice(0, 3), flat(3));
  await closes(sql, "FINE", DAYS.slice(0, 8), flat(8));
  await spy(sql, DAYS);
  assert.match(await gradeSwing(sql, { now: new Date(Date.parse(`${D}T00:00:00Z`) + 59 * 86400_000) }), /graded 0 sessions; 1 due session kept open/);
  assert.match(await gradeSwing(sql, { now: new Date(Date.parse(`${D}T00:00:00Z`) + 61 * 86400_000) }), /graded 1 session; not graded: 1 its window was never covered by stored closes/);
  const o = await outcomeOf(sql, DAY_KIND);
  assert.deepEqual(o.out!.ungraded, [["GONE", "P", "its window was never covered by stored closes"]]);
  assert.equal(o.out!.trades.length, 1);
});

test("gradeSwing2: the same two rules on the top-20 record", async () => {
  const sql = await migratedDb();
  const row = (s: string, top: 0 | 1) => [s, top, 0.5, 100, 2, "Tech", 3, 0.4];
  await record(sql, DAY2_KIND, { day: D, version: 1, writtenAt: `${D}T22:00:00Z`, model: "2026-11", rows: [row("STOP", 1), row("FULL", 1), row("SPLT", 1)], notRead: 0 });
  // STOP hits its stop on its third session and SPLT halves on a recorded 2-for-1; both have all 22 closes. FULL's
  // scan rows stop one session short (the nightly scan had not stored its last close when the grader ran).
  await closes(sql, "STOP", DAYS.slice(0, 23), [100, 100, 100, ...flat(20, 95)]);
  await closes(sql, "FULL", DAYS.slice(0, 21), flat(21));
  await closes(sql, "SPLT", DAYS.slice(0, 23), [100, 100, 100, ...flat(20, 50)]);
  await sql`insert into price_adjustments (symbol, effective, factor, kind, ratio, source) values ('SPLT', ${DAYS[3]}::date, 0.5, 'split', '2:1', 'test')`;
  await spy(sql, DAYS);
  assert.match(await gradeSwing2(sql, { now: new Date(`${DAYS[22]}T03:00:00Z`) }), /graded 0 sessions; 1 due session kept open for 1 row whose window is not stored yet; 0 of 1 sessions graded/);
  assert.equal((await outcomeOf(sql, DAY2_KIND)).gradedAt, null, "before the fix this session was closed here on STOP alone, FULL lost for good and SPLT graded as a 50% stop");
  await closes(sql, "FULL", DAYS.slice(21, 23), flat(2));
  assert.match(await gradeSwing2(sql, { now: new Date(`${DAYS[23]}T03:00:00Z`) }), /graded 1 session; not graded: 1 held: split in window; 1 of 1 sessions graded/);
  const o = await outcomeOf(sql, DAY2_KIND);
  assert.deepEqual(o.out!.trades.map((t) => `${t[0]}:${t[4]}`).sort(), ["FULL:W", "STOP:S"]);
  assert.deepEqual(o.out!.ungraded, [["SPLT", 1, HELD_SPLIT]]);
  const track = (await readSwing2(sql)).track;
  assert.equal(track.find((t) => t.s === "SPLT")?.why, HELD_SPLIT);
});

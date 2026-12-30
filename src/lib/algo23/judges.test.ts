// algo23: the seven judges over made-up records: one short of each count, at it and past it, the switch, the one read,
// and that no answer is selected before a look is open. In-memory Postgres, injected clocks, no network.
import { aliasImports } from "../test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Sql } from "../db.ts";
import type { OnceCell } from "../algo11/cells.ts";
import { DAY, freshStore, iso, spied, stream, withoutCounts } from "../algo11/made-up.ts";
import { nextSession } from "../nyse-calendar.ts";
import { ids } from "./ids.ts";
import { PRICE_FAULTS } from "./price-faults.ts";

aliasImports();
const { algo11Looks } = await import("../algo11/looks.server.ts");
const { setJudge, SWITCHED } = await import("../algo21/switch.server.ts");
globalThis.fetch = (async (input: unknown) => { throw new Error(`no network in this test (asked ${String(input)})`); }) as typeof fetch;

const NOW = Date.parse("2027-07-01T12:00:00Z"), LAST = Date.parse("2027-12-31T12:00:00Z");
type Kept = { cell: OnceCell; also: Record<string, unknown> } | null;
const read = async (sql: Sql, id: string, o: { part?: string; dry?: boolean; now?: number } = {}) => { const e = (await algo11Looks(sql, o.now ?? NOW, { only: id, dry: o.dry })).entries.find((x) => (x as { part?: string }).part === o.part)!; return { ...e, look: e.look as Kept }; };
/** Whether a statement takes anything of an outcome beyond the counts. */
const readsAnswer = (q: string) => /outcome/.test(withoutCounts(q));
const SESSIONS = (() => { const out = ["2026-12-15"]; while (out.length < 90) out.push(nextSession(out[out.length - 1])); return out; })();
type Rec = { kind: string; subject: string; slot: string; detail: unknown; outcome?: unknown; graded?: boolean; made?: string; due?: string };
async function put(sql: Sql, rows: readonly Rec[]) {
  await sql.query(`insert into estimates (kind, subject, slot, made_at, due_at, detail, outcome, graded_at) select kind, subject, slot, made, due, detail, outcome, case when graded then due end
    from jsonb_to_recordset($1::jsonb) as x(kind text, subject text, slot text, made timestamptz, due timestamptz, detail jsonb, outcome jsonb, graded boolean)`,
    [JSON.stringify(rows.map((r) => ({ graded: r.outcome != null, made: `${r.slot}T22:30:00Z`, due: iso(Date.parse(r.slot) + 16 * DAY), ...r })))]);
}
const names = (n: number, at = 0) => Array.from({ length: n }, (_, i) => `M${String(at + i).padStart(3, "0")}`);
/** Off: counts only and nothing kept. On: read once, and never again. */
async function offThenOnce(sql: Sql, id: string, part?: string) {
  const { spy, asked } = spied(sql), off = await read(spy, id, { part });
  assert.deepEqual([off.gate.open, off.look], [false, null], id); assert.match(off.gate.why, /switched off/); assert.deepEqual(asked.filter(readsAnswer), [], id);
  await setJudge(sql, id, true);
  const first = spied(sql), k = (await read(first.spy, id, { part })).look!;
  assert.ok(first.asked.some(readsAnswer), `${id}: the open look is what reads the answers`);
  assert.doesNotMatch(JSON.stringify(k), /NaN|Infinity/);
  // A second read takes the kept answer and asks for no other.
  const again = spied(sql);
  assert.deepEqual((await read(again.spy, id, { part })).look, k, `${id}: the first reading stands`); assert.deepEqual(again.asked.filter(readsAnswer), [], id);
  return k;
}
const early = async (sql: Sql, id: string, part?: string) => { const { spy, asked } = spied(sql), a = await read(spy, id, { part, dry: true }); assert.equal(a.gate.open, false, `${id} ${a.gate.why}`); assert.deepEqual(asked.filter(readsAnswer), [], id); return a.counts; };

test("all seven have a switch, and the statement run by hand is the judges' own", () => {
  for (const id of Object.values(ids)) assert.ok(SWITCHED.includes(id), id);
  assert.ok(readFileSync(new URL("../../../research/algo23/counts.sql", import.meta.url), "utf8").includes(PRICE_FAULTS.replace("$1::text[]", "array['explosive4-day','drivers-day','drivers-readings-day','under10-setup-day','explosive-top-day','explosive-spark-day']").replace("$2::text[] is null or e.slot = any($2::text[])", "true")));
});

const e4 = (day: string, subject: string, n: number, o: Partial<Rec> & { implied?: boolean } = {}): Rec => {
  const ids4 = names(n), { implied, ...rest } = o;
  return { kind: "explosive4-day", subject, slot: day, detail: { day, group: subject, v: "2026-11", rows: ids4.map((s, i) => [s, s, i % 4 === 0 ? 0.3 : 0.05, implied ? (i % 4 === 0 ? 0.2 : 0.06) : null, 0.25, day]) }, outcome: { gradedAt: "x", big: Object.fromEntries(ids4.map((s, i) => [s, i % 4 === 0 ? ((i / 4 + Number(day.slice(-1))) % 3 === 0 ? 1 : 0) : 0])), missing: 0 }, ...rest };
};
test("explosive4: 60 sessions and 3,000 rows a group; a late session is left out, an open one holds the rest, a closed one does not", async () => {
  const sql = await freshStore();
  await put(sql, SESSIONS.slice(0, 59).map((d) => e4(d, "stocks", 60)));
  await put(sql, [e4(SESSIONS[59], "stocks", 60, { made: `${SESSIONS[60]}T18:00:00Z` }), e4(SESSIONS[60], "stocks", 60, { outcome: { noPrice: true } }), e4(SESSIONS[61], "stocks", 60, { outcome: null }), e4(SESSIONS[62], "stocks", 60), e4(SESSIONS[0], "coins", 20)]);
  const c = await early(sql, ids.explosive4, "stocks");
  assert.deepEqual([c.units, c.graded, c.dueDays], [63, 3540, 59]); assert.match(String(c.note), /1 first written after the next open, left out; 1 closed without prices; 1 graded ones wait behind an older one/);
  assert.equal((await early(sql, ids.explosive4, "coins")).graded, 20);
  await sql`update estimates set outcome = '{"noPrice": true}'::jsonb, graded_at = now() where slot = ${SESSIONS[61]}`;
  const k = await offThenOnce(sql, ids.explosive4, "stocks"), also = k.also as { baseRate: number; sessions: { read: number; last: string; writtenLate: string[] }; prices: { faults: unknown[]; writtenBeforePipeline9: number } };
  assert.deepEqual([k.cell.rows, also.sessions.read, also.sessions.last, also.sessions.writtenLate, also.baseRate], [3600, 60, SESSIONS[62], [SESSIONS[59]], 0.041314]);
  assert.equal(also.prices.writtenBeforePipeline9, SESSIONS.filter((d) => d < "2026-12-21").length); assert.equal(also.prices.faults.length, 2);
});
test("explosive4: a record of a month with no stored base rate stops the reading and says so", async () => {
  const sql = await freshStore();
  await put(sql, [{ ...e4(SESSIONS[0], "coins", 20), detail: { ...(e4(SESSIONS[0], "coins", 20).detail as object), v: "2027-01" } }]);
  await setJudge(sql, ids.explosive4, true);
  const a = await read(sql, ids.explosive4, { part: "coins", now: LAST });
  assert.equal(a.look, null); assert.match(a.gate.why, /could not be read: coins: no stored base rate for the fit of 2027-01/);
});
test("implied chance: stocks and coins of a date are one session, futures and rows without one do not count, and the last day reads what there is", async () => {
  const sql = await freshStore();
  await put(sql, SESSIONS.slice(0, 39).flatMap((d) => [e4(d, "stocks", 12, { implied: true }), e4(d, "coins", 2, { implied: true }), e4(d, "futures", 9, { implied: true })]));
  await put(sql, [e4(SESSIONS[39], "stocks", 30)]);
  const c = await early(sql, ids.implied);
  assert.deepEqual([c.units, c.graded], [40, 39 * 14]); assert.match(String(c.note), /^156 plays; 39 sessions hold both kinds/);
  assert.equal((await read(sql, ids.implied, { dry: true, now: LAST })).gate.open, false, "off, even on its last day");
  await put(sql, [e4(SESSIONS[40], "stocks", 12, { implied: true })]);
  const k = await offThenOnce(sql, ids.implied), also = k.also as { plays: { rows: number }; coins: { rows: number } };
  assert.deepEqual([k.cell.rows, k.cell.dueDays, also.plays.rows, also.coins.rows], [39 * 14 + 12, 40, 159, 78]);
});
const drivers = (day: string, n: number, r: () => number): Rec => {
  const ps = Array.from({ length: n }, () => 0.3 + r() * 0.4), ys = ps.map(() => (r() < 0.5 ? 1 : 0)), gain = (m: number) => ys.reduce<number>((a, y, i) => a + (m - y) ** 2 - (ps[i] - y) ** 2, 0) / n;
  return { kind: "drivers-day", subject: "drivers", slot: day, detail: { day, b: 0.5, rows: names(n).map((s) => ({ s, close: 5, p: 0.5, m: 0.5, filled: ["ret5"] })) }, outcome: { n, gainBase: gain(0.5), gainMom: gain(0.52), ys, ps } };
};
test("drivers ensemble: a session of 19 stocks is not counted, 60 and 3,000 open it", async () => {
  const sql = await freshStore(), r = stream(4);
  await put(sql, [...SESSIONS.slice(0, 59).map((d) => drivers(d, 55, r)), drivers(SESSIONS[59], 19, r), { ...drivers(SESSIONS[60], 55, r), outcome: { gaveUp: true } }]);
  const c = await early(sql, ids.ensemble);
  assert.deepEqual([c.units, c.graded], [61, 59]); assert.match(String(c.note), /^3245 stock-sessions; .*1 closed without prices/);
  await put(sql, [drivers(SESSIONS[62], 55, r)]);
  const k = await offThenOnce(sql, ids.ensemble), also = k.also as { filledFeaturesAStock: number; sessions: { noRecord: string[] }; stocksASession: unknown };
  assert.deepEqual([k.cell.rows, k.cell.dueDays, also.filledFeaturesAStock, also.sessions.noRecord, also.stocksASession], [3300, 60, 1, [SESSIONS[61]], { fewest: 19, most: 55 }]);
});
const reading = (day: string, i: number, flagged = 6): Rec => ({ kind: "drivers-readings-day", subject: "drivers-readings", slot: day, detail: { day, rows: [{ s: "M000", close: 5, leans: [["gap", 1]] }] }, outcome: { day, n: 90, keys: { gap: [{ h: 5, flagged, d: 0.02 + (i % 3) / 1000 }, { h: 20, flagged, d: 0 }], yoy: [{ h: 5, flagged: 9, d: 0 }, { h: 20, flagged: 4, d: null }], made: [{ h: 5, flagged: 9, d: 0 }] } } });
test("drivers readings: each by itself, at 60 sessions of both horizons, and a reading with no judge is named", async () => {
  const sql = await freshStore();
  await put(sql, SESSIONS.slice(0, 60).map((d, i) => reading(d, i, i === 30 ? 4 : 6)));
  const c = await early(sql, ids.readings, "gap"); assert.equal(c.graded, 59); assert.match(String(c.note), /readings with no judge: made/);
  await put(sql, [reading(SESSIONS[60], 60)]);
  assert.equal((await read(sql, ids.readings, { part: "yoy", dry: true })).gate.checkpoint, null, "one horizon short");
  const k = await offThenOnce(sql, ids.readings, "gap");
  assert.deepEqual([k.cell.own, k.cell.dueDays], [{ verdict: "PASSED at 5 sessions" }, 60]);
});
const setup = (day: string, i: number, h60: boolean): Rec => {
  const s = (n: number, mean: number) => ({ n, mean }), v = ((i * 7) % 11) / 1000, at = iso(Date.parse(day) + 40 * DAY);
  return { kind: "under10-setup-day", subject: "wide", slot: day, graded: h60, detail: { day, v: 1, members: 20, rows: names(20).map((x, k) => [x, k < 5 ? 1.5 : 6, "ffnnuu", k % 5, k % 2]) }, outcome: { h20: { gradedAt: at, top: s(4, 0.05 + v), rest: s(16, 0), random: s(4, v - 0.005), randomRest: s(16, 0), avoid: s(i === 3 ? 9 : 10, 0.1 + v), other: s(10, 0.1), stopped: 1, unlabelled: 0 }, ...(h60 ? { h60: { gradedAt: at, top: s(4, 0.1 + v), rest: s(16, 0), stopped: 1, unlabelled: 0 } } : {}) } };
};
test("the Under $10 count: its three cells are due apart, and a flagged group of nine does not count", async () => {
  const sql = await freshStore();
  await put(sql, SESSIONS.slice(0, 59).map((d, i) => setup(d, i, i < 20)));
  assert.equal((await early(sql, ids.under10, "a20")).graded, 59);
  await put(sql, [setup(SESSIONS[59], 59, false)]);
  assert.equal((await read(sql, ids.under10, { part: "a20", dry: true })).gate.checkpoint, 0); assert.equal((await early(sql, ids.under10, "a60")).graded, 20); assert.equal((await early(sql, ids.under10, "b20")).graded, 59);
  const k = await offThenOnce(sql, ids.under10, "a20"), also = k.also as { eligibleASession: number; partsRead: Record<string, number>; topUnder2: number; stoppedEarly: number };
  assert.deepEqual([k.cell.own, k.cell.rows, also.eligibleASession, also.partsRead.business, also.partsRead.insider, also.stoppedEarly], [{ verdict: "PASSES" }, 240, 20, 1, 0, 60]); assert.ok(also.topUnder2 > 0 && also.topUnder2 < 1);
});
const listed = (day: string, i: number): Rec => { const a = (n: number, big: number) => ({ n, big, rate: big / n, meanMax: 0.2, withCloses: n }); return { kind: "explosive-top-day", subject: "stocks", slot: day, detail: { day, n: 150, model10: names(10), model50: names(50), swings10: names(10, 5), swings50: names(50, 5), random10: names(10, 90), shared10: 5, under10: { model: 0.5, swings: 0.6 }, under2: { model: 0.1, swings: 0.2 } }, outcome: { gradedAt: "x", unlabelled: 1, model10: a(10, 5 + (i % 2)), swings10: a(10, 3), random10: a(10, 1), model50: a(50, 10 + (i % 3)), swings50: a(50, 12), all: a(150, 20) } }; };
const sparked = (day: string, i: number): Rec => ({ kind: "explosive-spark-day", subject: "stocks", slot: day, detail: { day, n: 150, top: names(15).map((s, k) => [s, 0.3, k < 4 ? 1 : 0]), restWithReport: 7 }, outcome: { gradedAt: "x", unlabelled: 0, with: { n: 4, big: 3, meanP: 0.3, rate: 0.75 }, without: { n: 11, big: 3, meanP: 0.3, rate: 0.27 }, d: i % 2 ? null : 0.3 + (i % 3) / 20 } });
test("the top lists and the report: 60 graded sessions, and one whose labels never came does not hold the rest", async () => {
  for (const [id, made] of [[ids.top10, listed], [ids.spark, sparked]] as const) {
    const sql = await freshStore();
    await put(sql, [...SESSIONS.slice(0, 59).map(made), { ...made(SESSIONS[59], 59), outcome: null }, made(SESSIONS[60], 60)]);
    const c = await early(sql, id); assert.deepEqual([c.units, c.graded], [61, 59]); assert.match(String(c.note), /1 graded ones wait/);
    await put(sql, [e4(SESSIONS[59], "stocks", 5, { outcome: { noPrice: true } })]);
    const k = await offThenOnce(sql, id), also = k.also as Record<string, never>;
    if (id === ids.top10) assert.deepEqual([k.cell.own, (also.lists as Record<string, { names: number }>).model50.names, also.unlabelled], [{ "top 10": "PASSES", "top 50": "NO EDGE OVER VOLATILITY ALONE" }, 3000, 60]);
    else assert.deepEqual([k.cell.own, also.counting, also.othersWithReport], [{ verdict: "ADDS" }, 31, { names: 420, moved: "not known: only their count was stored" }]);
  }
});
test("prices that need care are counted by record, and nothing is left out for them", async () => {
  const sql = await freshStore(), r = stream(8);
  await put(sql, [drivers(SESSIONS[0], 20, r), drivers(SESSIONS[1], 20, r), listed(SESSIONS[0], 0), sparked(SESSIONS[0], 0)]);
  await sql`insert into marketstack_splits (symbol, day, factor) values ('M001', ${SESSIONS[1]}::date, 0.1), ('M002', ${SESSIONS[0]}::date, 2), ('M003', '2027-06-01'::date, 2)`;
  await sql`insert into kv (key, value, at) values ('pipeline7-scan-repair', ${JSON.stringify({ changes: [{ symbol: "M004", day: SESSIONS[0] }, { symbol: "M004", day: SESSIONS[0] }, { symbol: "ZZZ", day: SESSIONS[0] }] })}::jsonb, now())`;
  // The statement stops at today; the made-up days may lie ahead of it, so only the shape and the rewritten ones are fixed.
  const got = await sql.query<Record<string, unknown>>(PRICE_FAULTS, [["drivers-day", "explosive-top-day", "explosive-spark-day"], null]);
  assert.deepEqual(got.map((x) => [x.record, x.sessions, x.names, x.rewritten]), [["drivers-day", 2, 40, 1], ["explosive-spark-day", 1, 15, 1], ["explosive-top-day", 1, 65, 1]]);
  // The file run by hand: both of its statements run, and the second names the stored closes that lack a session.
  await put(sql, [setup(SESSIONS[0], 0, false)]);
  await sql`insert into closes_daily (symbol, day, close) values ('M000', '2026-06-04'::date, 1)`;
  const file = readFileSync(new URL("../../../research/algo23/counts.sql", import.meta.url), "utf8").split(/;\s*(?:\n|$)/).filter((x) => /select/.test(x));
  assert.equal(file.length, 2); assert.equal((await sql.query(file[0])).length, 4);
  assert.deepEqual((await sql.query<{ day: string; names: number; lacking: number }>(file[1])).map((x) => [x.day, Number(x.names), Number(x.lacking)]).slice(0, 3), [["2026-06-03", 20, 20], ["2026-06-04", 20, 19], ["2026-06-09", 20, 20]]);
  const past = await sql.query<{ split: number }>(PRICE_FAULTS.replace("current_date", "'2027-12-31'::date"), [["drivers-day"], null]);
  assert.equal(Number(past[0].split), 1, "a split on the session itself, or after the grade, is not between them");
});

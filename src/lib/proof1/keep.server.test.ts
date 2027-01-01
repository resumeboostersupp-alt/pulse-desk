// proof1 against an in-memory Postgres with every migration, all rows made up: off writes nothing; on, each list is kept once as it
// stood, whatever the page says later; the four sessions still in the store are saved before they fall out; no statement takes a result
// or a later price, and turning every stored result round changes no count.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Sql } from "../db.ts";
import { aliasImports, migratedDb } from "../test-pglite.ts";

aliasImports();
const keep = await import("./keep.server.ts"), { pickCounts } = await import("./counts.server.ts"), { STRICT_DAYS_KEY } = await import("../buys6/shown.ts");
/** 15:00 UTC on Wednesday 6 January 2027: the newest closed session is the 5th. */
const NOW = Date.parse("2027-01-06T15:00:00Z");
/** What a judge fills in, and the stores of later prices. */
const RESULT = /\boutcome\b|\bhit\b|graded_at|closes_daily|price_points|marketstack_(bars|eod)|screen_days|last_close|tally/i;
const strict = (day: string, names: string[], o: object = {}) => ({ day, at: `${day}T23:30:00.000Z`, up: true, laggard: null, names: names.map((s, i) => [s, `${s} Inc`, 20 + i]), missed: {}, other: [], ...o });
const kv = (sql: Sql, key: string, value: unknown) => sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value`, [key, JSON.stringify(value)]);
const est = (sql: Sql, kind: string, subject: string, slot: string, at: string, detail: unknown, quoted: number | null = null) =>
  sql.query(`insert into estimates (kind, subject, slot, made_at, due_at, quoted, detail) values ($1, $2, $3, $4::timestamptz, $4::timestamptz, $5, $6::jsonb)`, [kind, subject, slot, at, quoted, JSON.stringify(detail)]);

async function filled(): Promise<Sql> {
  const sql = await migratedDb();
  await kv(sql, STRICT_DAYS_KEY, [strict("2027-01-05", ["AAA", "BRK.B"]), strict("2027-01-04", ["AAA"]), strict("2026-12-31", [], { up: false }), strict("2026-12-30", ["AAA", "CCC"])]);
  await est(sql, "explosive-top-day", "stocks", "2027-01-05", "2027-01-06T01:00:00Z", { day: "2027-01-05", model10: ["XXX", "YYY"] });
  await kv(sql, "explosive-today-view", { day: "2027-01-05", rows: [{ id: "XXX", price: 4.2, p: 0.31, reasons: ["swings a lot", "results soon"], risks: ["thin trading"] }, { id: "ZZZ", price: 1, p: 0.1, reasons: [], risks: [] }] });
  await est(sql, "explosive-board-day", "day", "2027-01-05", "2027-01-06T01:10:00Z", { day: "2027-01-05", arm: [["QQQX", "under10", 7.5]], panel: [["PPP", "under10", 3]] });
  await kv(sql, "explosive-board", { day: "2027-01-04", rows: [{ s: "QQQX", price: 99, lined: true, ingredients: [{ part: "fuel", text: "another day's" }] }] });
  await est(sql, "swing2-top20-day", "day", "2027-01-05", "2027-01-06T02:00:00Z", { rows: [["SSS", 1, 0.5, 33, 1, "Tech", 9, 0.4], ["TTT", 0, 0.4, 12, 1, "Tech", 5, 0.4]] });
  return sql;
}
/** Every statement asked, with its values. */
function spied(sql: Sql) {
  const asked: Array<{ q: string; v: unknown[] }> = [];
  const spy = Object.assign((s: TemplateStringsArray, ...v: unknown[]) => (asked.push({ q: s.join("?"), v }), sql(s, ...v)), { query: (q: string, v: unknown[] = []) => (asked.push({ q, v }), sql.query(q, v)) }) as unknown as Sql;
  return { spy, asked };
}
type Row = { list: string; day: string; n: number; late: boolean; words: string; names: Array<[string, number | null, string]>; seen: string };
const stored = async (sql: Sql) => (await sql.query(`select list, day::text as day, n, late, words, names, to_char(seen_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI') as seen from pick_days order by list, day`)) as unknown as Row[];

test("off: nothing is kept, and the Screener's note says nothing", async () => {
  const sql = await filled();
  assert.deepEqual(await keep.keepPicks(sql, NOW), { on: false, kept: {}, failed: [] });
  assert.equal(await keep.keepNote(sql, NOW), "");
  const dry = await keep.keepPicks(sql, NOW, { dry: true });
  assert.equal(dry.kept["explosive-ten"], "2027-01-05: 2");
  assert.equal((await stored(sql)).length, 0);
});

test("on: each list as it stood, once, with its price and reasons; old sessions saved and marked late", async () => {
  const sql = await filled();
  await keep.setKeep(sql, true);
  const run = await keep.keepPicks(sql, NOW);
  assert.deepEqual(run.failed, []);
  const rows = await stored(sql), of = (list: string, day = "2027-01-05") => rows.find((r) => r.list === list && r.day === day)!;
  assert.deepEqual(rows.filter((r) => r.list === "buy").map((r) => [r.day, r.n, r.late]), [["2026-12-30", 2, true], ["2026-12-31", 0, true], ["2027-01-04", 1, true], ["2027-01-05", 2, false]]);
  assert.deepEqual(of("buy").names, [["AAA", 20, ""], ["BRK-B", 21, ""]]);
  assert.match(of("buy").words, /^BUY\. Stock calls use a stricter rule/);
  assert.deepEqual(of("explosive-ten").names, [["XXX", 4.2, "chance 31 in 100; swings a lot; results soon; thin trading"], ["YYY", null, ""]]);
  assert.equal(of("explosive-ten").seen, "2027-01-06T01:00");
  // A page's view of another session lends neither its price nor its reasons.
  assert.deepEqual(of("board").names, [["QQQX", 7.5, ""]]);
  assert.deepEqual(of("swing-top").names, [["SSS", 33, ""]]);
  // The page changes its mind; what was kept stands.
  await kv(sql, STRICT_DAYS_KEY, [strict("2027-01-05", ["NEW"])]);
  await keep.keepPicks(sql, NOW + 3600_000);
  assert.deepEqual(await stored(sql), rows);
});

test("a session still being checked is not kept, and one reader that fails leaves the others", async () => {
  const sql = await filled();
  await keep.setKeep(sql, true);
  await kv(sql, STRICT_DAYS_KEY, [strict("2027-01-05", ["AAA"], { open: true }), strict("2027-01-04", ["AAA"])]);
  await sql.query("drop table value_rows");
  const run = await keep.keepPicks(sql, NOW);
  assert.ok(run.failed.some((x) => x.startsWith("value:")));
  assert.deepEqual((await stored(sql)).filter((r) => r.list === "buy").map((r) => [r.day, r.late]), [["2027-01-04", false]]);
  assert.ok(run.kept["swing-top"]);
});

test("before its migration the switch does not turn on", async () => {
  const sql = await filled();
  await sql.query("drop table pick_days");
  assert.equal((await keep.setKeep(sql, true)).ok, false);
  const c = await pickCounts(sql);
  assert.deepEqual([c.copies.table, c.keeping, c.lists.find((l) => l.id === "buy")!.lists], [false, false, 0]);
});

test("counts: picks by list and day; no statement takes a result or a later price, and results turned round change nothing", async () => {
  const sql = await filled();
  await keep.setKeep(sql, true);
  await est(sql, "explosive-top-day", "stocks", "2027-01-04", "2027-01-05T01:00:00Z", { day: "2027-01-04", model10: ["XXX", "WWW"] });
  for (const [s, rank] of [["CH1", 1], ["CH2", 11]] as const) await est(sql, "cheap-b", s, "2027-01-04", "2027-01-05T01:00:00Z", { rank, close: 3 }, 3);
  await est(sql, "buying-window", "AAPL", "2027-01-04|dip", "2027-01-05T01:00:00Z", {});
  const { spy, asked } = spied(sql);
  await keep.keepPicks(spy, NOW);
  const c = await pickCounts(spy);
  assert.deepEqual(asked.filter((x) => RESULT.test(x.q)).map((x) => x.q.slice(0, 200)), []);
  // Whole stored values are read for the switch and the shown BUYs: never a list's report card or tally. The third is the page's own
  // ranking of Best buys, which asks whether the rating rule has been judged; none of it is kept or returned.
  assert.deepEqual([...new Set(asked.filter((x) => /\bvalue from kv/.test(x.q)).map((x) => String(x.v[0])))].sort(), [STRICT_DAYS_KEY, keep.KEEP_SWITCH, "learn1-wl-verdict,learn1-ratings"].sort());
  assert.deepEqual(c.failed, []);
  const ten = c.lists.find((l) => l.id === "explosive-ten")!;
  assert.deepEqual([ten.lists, ten.picks, ten.stocks, ten.alreadyThere, ten.stillOn, ten.days], [2, 3, 3, 2, 3, [["2027-01-04", 2, 2], ["2027-01-05", 2, 1]]]);
  assert.deepEqual(c.lists.find((l) => l.id === "under10-ten")!.days, [["2027-01-04", 1, 1]]);
  assert.equal(c.windows.openings, 1);
  const buy = c.lists.find((l) => l.id === "buy")!;
  assert.deepEqual([buy.lists, buy.picks, buy.withPrice], [4, 3, 3]);
  await sql.query(`update estimates set graded_at = now(), hit = not coalesce(hit, false), outcome = '{"big":{"XXX":1},"names":[["XXX",9]]}'::jsonb`);
  assert.deepEqual(await pickCounts(sql), c);
});

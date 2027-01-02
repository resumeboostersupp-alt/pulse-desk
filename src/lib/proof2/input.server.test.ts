// proof2's read-only route against an in-memory Postgres with every migration, all rows made up: nothing is written, no statement takes
// a judge's result, the counts say how old picks are and never which way one went, and the pages together give back what was stored.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Sql } from "../db.ts";
import { aliasImports, migratedDb } from "../test-pglite.ts";

aliasImports();
const { pickInput } = await import("./input.server.ts"), { pickCounts } = await import("../proof1/counts.server.ts");
const NOW = Date.parse("2026-12-17T03:00:00Z"), D = ["2026-12-09", "2026-12-10", "2026-12-11", "2026-12-14", "2026-12-15", "2026-12-16"];
type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const ask = async (sql: Sql, what: string, o: object = {}) => (await pickInput(sql, { what, after: null, symbols: null, ...o }, NOW)) as Any;
async function filled() {
  const sql = await migratedDb();
  const est = (kind: string, subject: string, slot: string, at: string, detail: unknown, quoted: number | null = null) => sql.query(`insert into estimates (kind, subject, slot, made_at, due_at, quoted, detail) values ($1, $2, $3, $4::timestamptz, $4::timestamptz, $5, $6::jsonb)`, [kind, subject, slot, at, quoted, JSON.stringify(detail)]);
  await est("explosive-board-day", "day", "2026-12-07", "2026-12-08T01:00:00Z", { version: "board-v1", arm: [["FIRSTV", "under10", 5]] });
  await est("explosive-board-day", "day", D[0], `${D[1]}T01:00:00Z`, { version: "board-v2", arm: [["BRK.B", "over10", 20], ["UPUP", "under10", 5]] });
  await est("buying-window", "UPUP", `${D[0]}|dip`, `${D[0]}T23:00:00Z`, {}, 5);
  for (const [i, d] of D.entries()) {
    await sql.query(`insert into marketstack_eod (symbol, day, open, high, low, close) values ('BRK.B', $1::date, 20, 21, 19, 20), ('UPUP', $1::date, $2, 99, 1, $2)`, [d, 5 + 2 * i]);
    await sql.query(`insert into closes_daily (symbol, day, close, read_at) values ('BRK-B', $1::date, 20, $2::timestamptz)`, [d, `${new Date(Date.parse(d) + 86_400_000).toISOString().slice(0, 10)}T01:00:00Z`]);
  }
  await sql.query(`insert into price_adjustments (symbol, effective, factor) values ('BRK-B', '2026-12-10', 0.25)`);
  await sql.query(`insert into listing_events (day, symbol, event, detail) values ('2026-12-11', 'AAA', 'ticker-change', '{"to":"BBB"}'), ('2026-12-11', 'CCC', 'renamed', '{}')`);
  await sql.query(`insert into stopped_listings (symbol, left_on, page_symbol, last_day, ending) values ('DD.A', '2026-12-14', 'DD-A', '2026-12-11', 'bought')`);
  return sql;
}

test("reads only, no judge's result, and the first version of the board is no list of ours", async () => {
  const sql = await filled(), asked: string[] = [];
  const spy = Object.assign((s: TemplateStringsArray, ...v: unknown[]) => (asked.push(s.join("?")), sql(s, ...v)), { query: (q: string, v: unknown[] = []) => (asked.push(q), sql.query(q, v)) }) as unknown as Sql;
  for (const what of ["coverage", "picks"]) await ask(spy, what);
  await ask(spy, "prices", { symbols: "UPUP" });
  assert.deepEqual(asked.filter((q) => !/^\s*select\b/i.test(q) || /\b(outcome|hit|graded_at|insert|update|delete)\b/i.test(q)), []);
  assert.equal((await pickCounts(sql)).lists.find((l) => l.id === "board")!.first, D[0]);
});
test("coverage: how many are old enough, by list; nothing about a rise or a fall", async () => {
  const c = await ask(await filled(), "coverage"), board = c.lists.find((l: Any) => l.list === "board");
  assert.deepEqual([c.through, c.openChecked, c.failed], [D[5], true, []]);
  assert.deepEqual([board.picks, board.atOpen, board.atClose, board.noCloseOnNewest, board.oldEnough], [2, 2, 0, 0, { 1: 2, 5: 2, 21: 0, 63: 0 }]);
  assert.equal(c.lists.find((l: Any) => l.list === "buying-window").picks, 1);
  assert.doesNotMatch(JSON.stringify(c), /"(up|down|best|worst|newest|neither|gaveBack)"/);
});
test("the pages: picks with the listing changes, then a stock's stored rows under the page's own spelling", async () => {
  const sql = await filled(), p = await ask(sql, "picks");
  assert.deepEqual(p.picks.map((x: Any) => [x.list, x.symbol, x.written]), [["board", "BRK-B", `${D[1]}T01:00:00.000Z`], ["board", "UPUP", `${D[1]}T01:00:00.000Z`], ["buying-window", "UPUP", `${D[0]}T23:00:00.000Z`]]);
  assert.deepEqual([p.next, p.total, p.events, p.left], [null, 3, [{ day: D[2], symbol: "AAA", event: "ticker-change", to: "BBB" }], [{ symbol: "DD-A", leftOn: D[3], lastDay: D[2], stoppedOn: null, why: "bought" }]]);
  const { stocks: [b] } = await ask(sql, "prices", { symbols: "BRK-B" });
  assert.deepEqual([b.s, b.eod.length, b.daily[0], b.found], ["BRK-B", 6, [D[0], 20, D[0]], [[D[1], 4]]]);
  for (const symbols of [null, "'; drop", Array.from({ length: 151 }, (_, i) => `S${i}`).join(",")]) assert.equal((await ask(sql, "prices", { symbols })).ok, false);
  assert.equal((await ask(sql, "x")).ok, false);
});

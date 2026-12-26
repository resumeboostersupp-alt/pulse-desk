// sig14 (buy signals round 14 of 40, 2026-12-26; focus G2 and G4): the squeeze session record's read input
// (register 2026-12-26-sig14-sessions-read-v1-stocks) and the Best buys dry grade's trust-band names (graded as written).
//   node --experimental-strip-types --test src/lib/sig14/sig14.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import type { SessionsRow } from "../e2e4/squeeze-sessions.ts";

aliasImports();
const { readSessionsRecord, readShares, readLine } = await import("./sessions-read.ts");
const { trustHeld } = await import("./trust-held.ts");

// [symbol, list, above20 pos, ABOVE20_S, up5 pos, UP5_S, v1 score, v1 score with ABOVE20_S]
const u = (s: string, a: boolean, as: boolean | null, score = 1.5, sScore: number | null = score): SessionsRow => [s, "under10", a, as, false, false, score, sScore];
const b = (s: string, a: boolean, score = 2): SessionsRow => [s, "explosive", a, null, false, null, score, null];

test("the 2026-12-24 shape: only v1's stocks are read, and its board rows (no session part) are left out", () => {
  const rows = [u("A", true, true), u("B", false, false), b("C", true), u("X1", true, true), b("X2", false), b("X3", true)];
  const l = readSessionsRecord({ day: "2026-12-24", rows }, ["A", "B", "C"]);
  assert.deepEqual([l.stored, l.keptByV1, l.notInV1, l.v1Missing, l.boardBeforeParts, l.read, l.allBoardUnread], [6, 3, { explosive: 2, under10: 1 }, 0, 1, 2, true]);
  assert.deepEqual(l.above20, { agree: 2, differ: 0, notBySession: 0 });
  assert.deepEqual(l.byList.explosive, { rows: 0, above20Off: 0, up5Off: 0 });
  assert.match(readLine(l), /^2026-12-24: 6 rows stored, 3 of squeeze-v1's stocks; 3 left out as stocks v1 did not score \(1 Under \$10, 2 board\); 1 board rows left out \(board built before the session parts\); 2 read$/);
});

test("another session: board rows with no session part are reported and read as stored; differ, not read and watch calls tally", () => {
  const rows: SessionsRow[] = [u("A", true, false, 2.6, 2.4), u("B", true, null), b("C", true), [..."D".split(""), "explosive", true, true, false, false, 2.6, 2.6, true, false, 0, 2.4] as unknown as SessionsRow];
  const l = readSessionsRecord({ day: "2027-01-05", rows }, ["A", "B", "C", "D", "E"]);
  assert.equal(l.boardBeforeParts, 0);
  assert.equal(l.allBoardUnread, false, "D carries its parts");
  assert.equal(l.read, 4);
  assert.equal(l.v1Missing, 1);
  assert.deepEqual(l.above20, { agree: 1, differ: 1, notBySession: 2 });
  assert.deepEqual(l.watchChanged, ["A"]);
  assert.deepEqual([l.withE2e6, l.rvol2, l.watchChangedBoth], [1, { agree: 0, differ: 1, notBySession: 0 }, ["D"]]);
  const sh = readShares([l]);
  assert.deepEqual([sh.under10.rows, sh.under10.above20Off, sh.under10.above20Share], [2, 2, 1]);
  assert.deepEqual([sh.explosive.rows, sh.explosive.above20Off, sh.explosive.above20Share], [2, 1, 0.5]);
  const only = readSessionsRecord({ day: "2027-01-06", rows: [b("C", true)] }, ["C"]);
  assert.equal(only.allBoardUnread, true);
  assert.equal(only.read, 1, "read as stored: no rule is made from one case");
  assert.match(readLine(only), /every board row has no session part \(reported, read as stored\)/);
  const none = readSessionsRecord({ day: "2027-01-07", rows }, null);
  assert.deepEqual([none.noV1, none.read], [true, 0]);
  assert.match(readLine(none), /no squeeze-v1 record of the session: not read$/);
});

test("trustHeld: a blank-check name at a recorded close of $9.50 to $12.50, in the top or the pool; funds and unnamed flat names are not", () => {
  const names = new Map([["NTWO", "Newbury Street II Acquisition Corp"], ["EVC", "Entravision Communications Corporation"], ["AFND", "Acquisition Income Fund"], ["BIG", "Big Acquisition Corp"]]);
  const h = trustHeld({ top: [["EVC", "b", 2, 10.1], ["BIG", "b", 2, 14]], pool: [["NTWO", 11.08], ["EVC", 10.1], ["AFND", 10], ["ZZZ", 10.5], ["BIG", 14]] }, names);
  assert.deepEqual(h, { top: [], pool: [["NTWO", "Newbury Street II Acquisition Corp", 11.08]], inBandNotNamed: 2, noName: ["ZZZ"] });
});

async function screenerRow(sql: Awaited<ReturnType<typeof migratedDb>>, symbol: string, name: string, close: number) {
  const cols = (await sql.query(`select column_name as c, data_type as t from information_schema.columns where table_name = 'screener_rows' and is_nullable = 'NO' and column_default is null`)) as unknown as Array<{ c: string; t: string }>;
  const want = new Map<string, unknown>([["symbol", symbol], ["name", name], ["close", close], ["kind", "stock"], ["day", "2026-12-24"]]);
  const all = [...new Set([...cols.map((x) => x.c), ...want.keys()])];
  const val = (c: string) => (want.has(c) ? want.get(c) : /bool/.test(cols.find((x) => x.c === c)?.t ?? "") ? false : /char|text/.test(cols.find((x) => x.c === c)?.t ?? "") ? "" : 0);
  await sql.query(`insert into screener_rows (${all.join(", ")}) values (${all.map((_, i) => `$${i + 1}`).join(", ")})`, all.map(val));
}

test("the dry Best buys grade names the trust-band listings a record written before the rule holds (graded as written)", async () => {
  const sql = await migratedDb();
  const { bestGradeDry } = await import("../e2e3/best-grade-dry.server.ts");
  const day = "2026-12-22";
  const detail = { registerId: "2026-12-21-screener4-best-buys-forward", day, top: [["AAPL", "b", 0.9, 200, 1e9, "usual"]], pool: [["AAPL", 200], ["NTWO", 11.05], ["EVC", 10.24]] };
  await sql.query(`insert into estimates (kind, subject, slot, due_at, quoted, detail) values ('screener4-best-day', 'stocks', $1, now(), 1, $2::jsonb)`, [day, JSON.stringify(detail)]);
  await screenerRow(sql, "NTWO", "Newbury Street II Acquisition Corp", 11.13);
  await screenerRow(sql, "EVC", "Entravision Communications Corporation", 10.2);
  const dry = (await bestGradeDry(sql, { day })) as { trustBand?: { top: unknown[]; pool: unknown[]; inBandNotNamed: number; line: string } };
  assert.ok(dry.trustBand, "the dry read says which written names the trust-band rule marks");
  assert.deepEqual(dry.trustBand.top, []);
  assert.deepEqual(dry.trustBand.pool, [["NTWO", "Newbury Street II Acquisition Corp", 11.05]], "the close the record holds, not today's");
  assert.equal(dry.trustBand.inBandNotNamed, 1);
  assert.match(dry.trustBand.line, /^Written before the trust-band rule: top 0, pool 1 \(NTWO\); graded as written$/);
});

test("step=sessions-read: every stored session record against squeeze-v1's stored stocks of its slot", async () => {
  const sql = await migratedDb();
  const { runE2e4 } = await import("../e2e4/checks.server.ts");
  const put = (kind: string, slot: string, detail: unknown) => sql.query(`insert into estimates (kind, subject, slot, due_at, quoted, detail) values ($1, 'day', $2, now(), 0, $3::jsonb)`, [kind, slot, JSON.stringify(detail)]);
  await put("squeeze-watch-day", "2026-12-24", { day: "2026-12-24", scored: [["A", 1.5, 0, 3], ["C", 2, 0, 20]], notScored: {} });
  await put("squeeze-sessions-day", "2026-12-24", { day: "2026-12-24", version: "s1", rows: [u("A", true, true), b("C", true), u("X1", true, true)], counts: { rows: 3 } });
  await put("squeeze-sessions-day", "2026-12-28", { day: "2026-12-28", version: "s1", rows: [u("Q", true, true)], counts: { rows: 1 } });
  const r = (await runE2e4(sql, new URLSearchParams("step=sessions-read"))) as { records: Array<{ day: string; read: number; keptByV1: number; noV1: boolean }>; lines: string[]; shares: { under10: { rows: number } } };
  assert.deepEqual(r.records.map((x) => [x.day, x.keptByV1, x.read, x.noV1]), [["2026-12-24", 2, 1, false], ["2026-12-28", 0, 0, true]]);
  assert.equal(r.shares.under10.rows, 1);
  assert.match(r.lines[0], /^2026-12-24: 3 rows stored, 2 of squeeze-v1's stocks; 1 left out/);
  const { readFileSync } = await import("node:fs");
  assert.doesNotMatch(readFileSync(new URL("./sessions-read.ts", import.meta.url), "utf8"), /\b(insert|update|delete)\s+(into|from)?\s*\w/i);
});

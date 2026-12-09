// The explosive4 forward grader keeps its place between runs, grades coins and futures apart from stocks, and never
// counts a symbol as read when its closes did not come back (graderfix, 2026-12-09). In-memory database, fake Yahoo.
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "./test-pglite.ts";
import { nextSession } from "./nyse-calendar.ts";
import { E4_DAY_KIND, type E4Day, type E4Outcome, type E4RecRow } from "./explosive4.ts";

aliasImports();
const { gradeExplosive4, E4_GRADE_KEY, E4_GRADE_CHUNKS_PER_RUN } = await import("./explosive4.server.ts");

type Db = Awaited<ReturnType<typeof migratedDb>>;
const D = "2026-12-09";
const DAYS = [D];
while (DAYS.length < 16) DAYS.push(nextSession(DAYS[DAYS.length - 1]));
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

/** A spark answer: every asked symbol flat at 100 from D for `bars` sessions, except `big` (up 30% on the second bar) and `absent` (left out). */
function yahoo(opts: { asked: string[][]; bars?: number; big?: string[]; absent?: string[]; failOn?: (call: number) => number | null }) {
  let call = 0;
  return async (url: string) => {
    call++;
    const syms = decodeURIComponent(new URL(url).searchParams.get("symbols") ?? "").split(",");
    opts.asked.push(syms);
    const status = opts.failOn?.(call) ?? null;
    if (status) return new Response(status === 429 ? "slow down" : "oops", { status, headers: { "content-type": "application/json" } });
    const days = DAYS.slice(0, opts.bars ?? 14);
    const result = syms.filter((s) => !opts.absent?.includes(s)).map((s) => ({ symbol: s, response: [{ timestamp: days.map((d) => Date.parse(`${d}T21:00:00Z`) / 1000), indicators: { quote: [{ close: days.map((_, i) => (opts.big?.includes(s) && i >= 2 ? 130 : 100)) }] } }] }));
    return new Response(JSON.stringify({ spark: { result } }), { status: 200, headers: { "content-type": "application/json" } });
  };
}
const rows = (n: number, prefix: string): E4RecRow[] => Array.from({ length: n }, (_, i) => [`${prefix}${i}`, `${prefix}${i}`, 0.2, null, 0.2, D]);
async function record(sql: Db, group: "stocks" | "coins" | "futures", list: E4RecRow[], due = `${DAYS[11]}T21:00:00Z`) {
  const rec: E4Day = { day: D, group, v: "t", rows: list };
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${E4_DAY_KIND}, ${group}, ${D}, ${due}::timestamptz, ${list.length}::float8, ${JSON.stringify(rec)}::jsonb)`;
}
const state = async (sql: Db, group: string) => {
  const [r] = await sql<{ graded_at: string | null; outcome: unknown }>`select graded_at, outcome from estimates where kind = ${E4_DAY_KIND} and subject = ${group}`;
  return { gradedAt: r.graded_at, out: r.outcome == null ? null : asJson<E4Outcome & { noPrice?: boolean }>(r.outcome) };
};
const NOW = new Date(`${DAYS[12]}T02:00:00Z`);

test("a 150-stock record is finished over two runs from where the first stopped, never from zero", async () => {
  const sql = await migratedDb();
  await record(sql, "stocks", rows(150, "S"));
  const asked: string[][] = [];
  const fetch = yahoo({ asked, big: ["S3"] });
  const first = await gradeExplosive4(sql, { now: NOW, fetch, pauseMs: 0 });
  assert.match(first, /stocks 2026-12-09: 100 of 150 read, the rest next run/);
  assert.equal(asked.length, E4_GRADE_CHUNKS_PER_RUN, "bounded work a run");
  assert.equal((await state(sql, "stocks")).gradedAt, null);
  const [kept] = await sql<{ value: unknown }>`select value from kv where key = ${E4_GRADE_KEY}`;
  assert.equal(Object.values(asJson<Record<string, { read: string[] }>>(kept.value))[0].read.length, 100, "the place is kept");
  const second = await gradeExplosive4(sql, { now: new Date(NOW.getTime() + 1800_000), fetch, pauseMs: 0 });
  assert.match(second, /stocks 2026-12-09 graded \(150 of 150 priced\)/);
  assert.equal(asked.length, 8, "8 requests of 20 in all: the second run asked only for the 50 left (before the fix it began again at the first)");
  assert.equal(new Set(asked.flat()).size, 150);
  assert.equal(asked.flat().length, 150, "no symbol asked twice");
  const s = await state(sql, "stocks");
  assert.equal(Object.keys(s.out!.big).length, 150);
  assert.equal(s.out!.big.S3, 1);
  assert.equal(s.out!.big.S4, 0);
  assert.equal(s.out!.missing, 0);
  const [gone] = await sql<{ value: unknown }>`select value from kv where key = ${E4_GRADE_KEY}`;
  assert.deepEqual(asJson(gone.value), {}, "a closed record's progress is dropped");
});

test("coins and futures are graded in their own pass, ahead of a stock record that cannot finish", async () => {
  const sql = await migratedDb();
  await record(sql, "stocks", rows(150, "S"));
  await record(sql, "coins", rows(12, "C"));
  await record(sql, "futures", rows(9, "F"));
  const asked: string[][] = [];
  const note = await gradeExplosive4(sql, { now: NOW, fetch: yahoo({ asked }), pauseMs: 0 });
  assert.match(note, /coins 2026-12-09 graded \(12 of 12 priced\); futures 2026-12-09 graded \(9 of 9 priced\); stocks 2026-12-09: 100 of 150 read/);
  assert.ok((await state(sql, "coins")).gradedAt && (await state(sql, "futures")).gradedAt);
  assert.equal(asked[0][0], "C0", "before the fix one record was taken a run, the oldest of any group");
  // With no time at all for stocks the coin and futures records are still not behind them.
  const sql2 = await migratedDb();
  await record(sql2, "stocks", rows(150, "S"));
  await record(sql2, "coins", rows(12, "C"));
  let n = 0;
  const slowStocks = async (url: string) => {
    n++;
    return yahoo({ asked: [] })(url);
  };
  await gradeExplosive4(sql2, { now: NOW, fetch: slowStocks, pauseMs: 0, budgetMs: 15_000 });
  assert.ok((await state(sql2, "coins")).gradedAt);
  assert.ok(n >= 2);
});

test("a failed request reads nothing: its rows are asked again, not closed as missing", async () => {
  const sql = await migratedDb();
  await record(sql, "coins", rows(30, "C"));
  const asked: string[][] = [];
  // The second request of the first run answers 500.
  const failing = yahoo({ asked, failOn: (call) => (call === 2 ? 500 : null) });
  const first = await gradeExplosive4(sql, { now: NOW, fetch: failing, pauseMs: 0 });
  assert.match(first, /coins 2026-12-09: 20 of 30 read/);
  assert.equal((await state(sql, "coins")).gradedAt, null, "before the fix the record closed here with 10 rows missing for good");
  const second = await gradeExplosive4(sql, { now: new Date(NOW.getTime() + 7 * 3600_000), fetch: yahoo({ asked }), pauseMs: 0 });
  assert.match(second, /coins 2026-12-09 graded \(30 of 30 priced\)/);
});

test("a symbol Yahoo never answers for is asked again every 6 hours, then closed as missing with the reason after the grace", async () => {
  const sql = await migratedDb();
  await record(sql, "coins", rows(5, "C"));
  const asked: string[][] = [];
  const fetch = yahoo({ asked, absent: ["C2"] });
  assert.match(await gradeExplosive4(sql, { now: NOW, fetch, pauseMs: 0 }), /coins 2026-12-09: 4 of 5 read, 1 without a price asked again for up to 5 days/);
  await gradeExplosive4(sql, { now: new Date(NOW.getTime() + 1800_000), fetch, pauseMs: 0 });
  assert.equal(asked.length, 2, "the first retry is at once (nothing was retried yet)");
  await gradeExplosive4(sql, { now: new Date(NOW.getTime() + 3600_000), fetch, pauseMs: 0 });
  assert.equal(asked.length, 2, "then not again within 6 hours");
  await gradeExplosive4(sql, { now: new Date(NOW.getTime() + 8 * 3600_000), fetch, pauseMs: 0 });
  assert.equal(asked.length, 3);
  assert.deepEqual(asked[2], ["C2"]);
  assert.equal((await state(sql, "coins")).gradedAt, null);
  const late = await gradeExplosive4(sql, { now: new Date(Date.parse(`${DAYS[11]}T21:00:00Z`) + 6 * 86400_000), fetch, pauseMs: 0 });
  assert.match(late, /coins 2026-12-09 graded \(4 of 5 priced\)/);
  const s = await state(sql, "coins");
  assert.equal(s.out!.missing, 1);
  assert.deepEqual(s.out!.noLabel, { C2: "no closes came back for it" });
});

test("a refusal stops the pass, is written for the other Yahoo readers, and keeps what was read", async () => {
  const sql = await migratedDb();
  await record(sql, "coins", rows(30, "C"));
  const asked: string[][] = [];
  const note = await gradeExplosive4(sql, { now: NOW, fetch: yahoo({ asked, failOn: (c) => (c === 2 ? 429 : null) }), pauseMs: 0 });
  assert.match(note, /grading stopped/);
  const [kept] = await sql<{ value: unknown }>`select value from kv where key = ${E4_GRADE_KEY}`;
  assert.equal(Object.values(asJson<Record<string, { read: string[] }>>(kept.value))[0].read.length, 20);
  assert.match(await gradeExplosive4(sql, { now: new Date(NOW.getTime() + 1800_000), fetch: async () => { throw new Error("must not be asked"); }, pauseMs: 0 }), /grading paused/);
});

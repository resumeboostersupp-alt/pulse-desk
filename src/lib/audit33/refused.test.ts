// audit33: what the SEC refuses (403) must not be asked first again after every pause, and a limit (429) sets nothing
// aside. Three readers: the Under $10 lists' context, the check of their figures, the quarterly data sets. No real request.
import assert from "node:assert/strict";
import { test } from "node:test";
import { aliasImports, DB_STUB, migratedDb } from "../test-pglite.ts";

aliasImports({ "@/lib/db": DB_STUB });
const { collectSecCheck, REFUSED_KEY, SEC_FACTS } = await import("../sec-check.server.ts");
const { nextFile, refusedFiles, newState, REFUSED_FILE_MS } = await import("../revgrowth-history.ts");
type Sql = Parameters<typeof collectSecCheck>[0];
const HOUR = 3600_000, DAY = 24 * HOUR, NOW = Date.parse("2026-12-15T17:00:00Z");
const put = (sql: Sql, key: string, value: unknown, at: number) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, ${new Date(at).toISOString()}::timestamptz) on conflict (key) do update set value = excluded.value, at = excluded.at`;
const keys = async (sql: Sql) => (await sql<{ key: string }>`select key from kv order by key`).map((r) => r.key);

test("the check of figures: a refused company waits a week, the next one is read, and nothing is claimed about it", async () => {
  process.env.SEC_CONTACT = "Pulse Desk test tester@example.com"; // made up for this process; no request leaves it
  const sql = (await migratedDb()) as unknown as Sql;
  await put(sql, "sec-ciks", { AAA: "0000000011", BBB: "0000000012" }, NOW);
  const asked: string[] = [];
  let status = 403;
  const serve = (async (u: string | URL | Request) => {
    const cik = /CIK(\d+)/.exec(String(u))?.[1] ?? "list";
    asked.push(cik);
    return cik.endsWith("11") ? new Response("no", { status }) : new Response("{}", { status: 200 });
  }) as typeof fetch;
  const run = (at: number) => collectSecCheck(sql, ["AAA", "BBB"], new Date(at), serve);
  assert.match(await run(NOW), /paused for a day/);
  assert.match(await run(NOW + 2 * HOUR), /paused until/);
  assert.deepEqual(asked, ["0000000011"], "the pause is kept as before");
  assert.match(await run(NOW + 25 * HOUR), /sec check: 0 read, 1 with nothing usable/);
  assert.deepEqual(asked, ["0000000011", "0000000012"]);
  assert.ok(!(await keys(sql)).includes(`${SEC_FACTS}AAA`), "no row says the SEC holds nothing on it");
  await run(NOW + 8 * DAY);
  assert.equal(asked.filter((a) => a === "0000000011").length, 2, "asked again after a week");

  const other = (await migratedDb()) as unknown as Sql;
  await put(other, "sec-ciks", { AAA: "0000000011" }, NOW);
  status = 429;
  await collectSecCheck(other, ["AAA"], new Date(NOW), serve);
  assert.ok(!(await keys(other)).includes(REFUSED_KEY), "a limit says nothing about one company");
});

test("the check of figures: a refused ticker list is not asked for first every day; the older copy answers", async () => {
  process.env.SEC_CONTACT = "Pulse Desk test tester@example.com";
  const sql = (await migratedDb()) as unknown as Sql, asked: string[] = [];
  await put(sql, "sec-ciks", { BBB: "0000000012" }, NOW - 9 * DAY);
  const serve = (async (u: string | URL | Request) => {
    const list = String(u).includes("company_tickers");
    asked.push(list ? "list" : "facts");
    return list ? new Response("no", { status: 403 }) : new Response("{}", { status: 200 });
  }) as typeof fetch;
  await collectSecCheck(sql, ["BBB"], new Date(NOW), serve);
  await collectSecCheck(sql, ["BBB"], new Date(NOW + 25 * HOUR), serve);
  assert.deepEqual(asked, ["list", "facts"]);
});

test("the quarterly files: a refused one waits three days, the others are read, and the work never goes on without it", () => {
  const s = { ...newState(), files: ["2012q1", "2012q2", "2012q3"], missing: ["2012q3"], refused: { "2012q1": NOW } };
  assert.equal(nextFile(s, NOW + 25 * HOUR), "2012q2");
  assert.deepEqual(refusedFiles(s, NOW + 25 * HOUR), []);
  s.done["2012q2"] = { filings: 1, facts: 1, bytes: 1, ms: 1 };
  assert.equal(nextFile(s, NOW + 25 * HOUR), null);
  assert.deepEqual(refusedFiles(s, NOW + 25 * HOUR), ["2012q1"]);
  assert.equal(nextFile(s, NOW + REFUSED_FILE_MS), "2012q1");
});

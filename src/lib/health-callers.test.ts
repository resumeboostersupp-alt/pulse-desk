import { closeAfter } from "./test-pglite.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { answerKind, callerKind, hourOf } from "./health-callers.ts";
import { readFileSync } from "node:fs";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

/** PGlite with migration 0286 only (the one table this file writes). */
async function memoryDb(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec(readFileSync(new URL("../../migrations/0286_health_callers.sql", import.meta.url), "utf8"));
  const sql = (async () => {
    throw new Error("not used");
  }) as unknown as Sql;
  sql.query = (async (text: string, params: unknown[] = []) => (await pg.query(text, params)).rows) as Sql["query"];
  return sql;
}

const h = (o: Record<string, string>) => new Headers(o);

test("callerKind: the site's own pages, GitHub jobs, robots, command-line clients and other browsers, from headers alone", () => {
  const chrome = "Mozilla/5.0 (Macintosh) AppleWebKit/537.36 Chrome/131 Safari/537.36";
  assert.equal(callerKind(h({ "user-agent": chrome, "sec-fetch-site": "same-origin" })), "site page");
  assert.equal(callerKind(h({ "user-agent": chrome })), "other browser");
  assert.equal(callerKind(h({ "user-agent": "github-actions-health-alert" })), "github job");
  assert.equal(callerKind(h({ "user-agent": "curl/8.7.1" })), "command line");
  assert.equal(callerKind(h({ "user-agent": "Mozilla/5.0 (compatible; Googlebot/2.1)" })), "robot");
  assert.equal(callerKind(h({ "user-agent": "Mozilla/5.0 (compatible; UptimeRobot/2.0)" })), "robot");
  assert.equal(callerKind(h({ "user-agent": "Vercel-Screenshot HeadlessChrome" })), "robot");
  assert.equal(callerKind(h({})), "unknown");
  assert.equal(answerKind(new URL("https://x/api/health?chip=1")), "chip");
  assert.equal(answerKind(new URL("https://x/api/health?detail=1")), "detail");
  assert.equal(answerKind(new URL("https://x/api/health")), "plain");
  assert.equal(hourOf(Date.UTC(2026, 11, 20, 3, 59, 59)), "2026-12-20T03:00:00.000Z");
});

test("health calls are counted in memory and added to the table every ten minutes, never per call", async () => {
  const sql = await memoryDb();
  const { countHealthCall, flushHealthCalls, healthCallers } = await import("./health-callers.server.ts");
  const t0 = Math.floor(Date.now() / 1_800_000) * 1_800_000; // a :00 or :30, where the write window opens
  const req = (q: string, ua: string) => new Request(`https://x/api/health${q}`, { headers: { "user-agent": ua } });
  await flushHealthCalls(sql, t0);
  await countHealthCall(req("?chip=1", "Mozilla/5.0"), async () => sql, t0 + 1);
  await countHealthCall(req("", "curl/8"), async () => sql, t0 + 2);
  assert.deepEqual(await healthCallers(sql), [], "nothing written before ten minutes");
  await countHealthCall(req("", "curl/8"), async () => sql, t0 + 15 * 60_000);
  assert.deepEqual(await healthCallers(sql), [], "nothing written outside the write window (:15)");
  await countHealthCall(req("", "curl/8"), async () => sql, t0 + 30 * 60_000 + 3);
  const got = await healthCallers(sql);
  assert.deepEqual(got.map((r) => [r.caller, r.kind, r.n]), [["command line", "plain", 3], ["other browser", "chip", 1]]);
});

test("the header chips share one read of ?chip=1 a minute wide, across a move to another tab", async () => {
  const { readHealthChip, CHIP_URL } = await import("./health-chip-client.ts");
  const asked: string[] = [];
  const get = (async (url: string) => (asked.push(url), new Response(JSON.stringify({ ok: true, checks: [] }), { status: 200 }))) as unknown as typeof fetch;
  const a = await readHealthChip(1_000_000, get);
  const b = await readHealthChip(1_002_000, get);
  assert.deepEqual(asked, [CHIP_URL]);
  assert.equal(a, b);
  await readHealthChip(1_061_000, get);
  assert.equal(asked.length, 2);
});

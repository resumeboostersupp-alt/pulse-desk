// node --experimental-strip-types --test src/lib/client-errors.server.test.ts
// clientwatch (2026-12-14): the POST /api/client-errors store step with a fake database.
import { test } from "node:test";
import assert from "node:assert/strict";
import { acceptReport, browserHash, clientErrorsBlock, resetClientErrorLimits } from "./client-errors.server.ts";
import { SERVER_PER_MIN } from "./client-errors.ts";

function fakeSql(opts: { fail?: boolean; rows?: unknown[] } = {}) {
  const calls: Array<{ text: string; params: unknown[] }> = [];
  const sql = { query: async (text: string, params: unknown[] = []) => { calls.push({ text, params }); if (opts.fail) throw new Error("connect ECONNREFUSED"); return text.startsWith("select") ? (opts.rows ?? []) : []; } };
  return { calls, get: async () => sql as never };
}
const UA = "Mozilla/5.0 (Macintosh) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36";
const report = (extra: Record<string, unknown> = {}) => JSON.stringify({ kind: "error", build: "abc1234", path: "/", tab: "today", message: "TypeError: boom", stack: "", sw: true, signedIn: false, client: "0b9c2f5e-1111-4222-8333-444455556666", at: Date.now(), ...extra });

test("a good report is stored with the browser id hashed and the user agent cut to its family", async () => {
  resetClientErrorLimits();
  const db = fakeSql();
  const out = await acceptReport(report(), { ua: UA, address: "203.0.113.5", now: Date.now(), sql: db.get });
  assert.equal(out.status, 204);
  const insert = db.calls.find((c) => c.text.startsWith("insert"))!;
  assert.ok(insert);
  assert.equal(insert.params[7], "Chrome desktop");
  assert.equal(insert.params[10], browserHash("0b9c2f5e-1111-4222-8333-444455556666"));
  assert.match(String(insert.params[10]), /^[0-9a-f]{16}$/);
  assert.ok(!insert.params.includes("0b9c2f5e-1111-4222-8333-444455556666"), "the raw id is never stored");
  assert.ok(db.calls.some((c) => c.text.startsWith("delete from client_errors where at <")), "the 30-day trim runs");
});

test("oversized, malformed and unknown reports are refused; the database being down is a 503", async () => {
  resetClientErrorLimits();
  const db = fakeSql();
  const ctx = { ua: UA, address: "203.0.113.6", now: Date.now(), sql: db.get };
  assert.equal((await acceptReport("x".repeat(9000), ctx)).status, 413);
  assert.equal((await acceptReport("{not json", ctx)).status, 400);
  assert.equal((await acceptReport(report({ kind: "other" }), ctx)).status, 400);
  assert.equal(db.calls.length, 0);
  assert.equal((await acceptReport(report(), { ...ctx, sql: fakeSql({ fail: true }).get })).status, 503);
});

test("at most twenty a minute from one address and from one browser id", async () => {
  resetClientErrorLimits();
  const db = fakeSql();
  const now = Date.now();
  const codes: number[] = [];
  for (let i = 0; i < SERVER_PER_MIN + 5; i++) codes.push((await acceptReport(report({ message: `m${i}` }), { ua: UA, address: "203.0.113.7", now, sql: db.get })).status);
  assert.equal(codes.filter((c) => c === 204).length, SERVER_PER_MIN);
  assert.equal(codes.filter((c) => c === 429).length, 5);
  // A minute later the window turns.
  assert.equal((await acceptReport(report(), { ua: UA, address: "203.0.113.7", now: now + 61_000, sql: db.get })).status, 204);
  // One browser id from many addresses is limited too.
  resetClientErrorLimits();
  const spread: number[] = [];
  for (let i = 0; i < SERVER_PER_MIN + 3; i++) spread.push((await acceptReport(report(), { ua: UA, address: `198.51.100.${i}`, now, sql: db.get })).status);
  assert.equal(spread.filter((c) => c === 429).length, 3);
});

test("the block reads the last day and says when it could not", async () => {
  const now = Date.parse("2026-12-14T18:00:00Z");
  const rows = ["a", "b", "c", "d", "e"].map((b) => ({ at: new Date(now - 60_000), kind: "hydration", build: "abc", message: "the page had not started", browser: b, path: "/", tab: "today", ua: "Chrome desktop", sw: true }));
  const block = await clientErrorsBlock((await fakeSql({ rows }).get()) as never, now);
  assert.equal(block.level, "amber");
  assert.equal(block.groups[0].sw, 5);
  const down = await clientErrorsBlock((await fakeSql({ fail: true }).get()) as never, now);
  assert.equal(down.level, "green");
  assert.match(down.unavailable ?? "", /ECONNREFUSED/);
});

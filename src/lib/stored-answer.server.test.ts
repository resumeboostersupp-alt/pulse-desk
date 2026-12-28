// Stored answers (latency round 2026-12-07): fresh, stale with one background refresh, a failed refresh keeping the
// old copy and its old time, single flight across server instances, and the server-time counts. PGLite, no network.
//
//   node --experimental-strip-types --test src/lib/stored-answer.server.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, DB_STUB, migratedDb } from "./test-pglite.ts";

aliasImports({ "@/lib/db": DB_STUB });
const sql = await migratedDb();
(globalThis as Record<string, unknown>).__testSql__ = sql;

const S = await import("./stored-answer.server.ts");
const L = await import("./latency.ts");

type Answer = { readAt: string; n: number };
const T0 = Date.parse("2026-12-07T15:00:00Z");

function harness(name: string) {
  let calls = 0;
  let fail = false;
  let gate: Promise<void> | null = null;
  const deferred: Promise<unknown>[] = [];
  let now = T0;
  const spec: import("./stored-answer.server.ts").AnswerSpec<Answer> = {
    name,
    refreshMs: 10 * 60_000,
    compute: async () => {
      calls++;
      if (gate) await gate;
      if (fail) throw new Error("host down");
      return { readAt: new Date(now).toISOString(), n: calls };
    },
    keep: (a) => a.n > 0,
  };
  const deps = { sql, clock: () => now, defer: (p: Promise<unknown>) => void deferred.push(p) };
  return {
    spec,
    deps,
    calls: () => calls,
    setFail: (v: boolean) => (fail = v),
    setGate: (g: Promise<void> | null) => (gate = g),
    advance: (ms: number) => (now += ms),
    settle: async () => {
      await Promise.all(deferred.splice(0));
    },
  };
}

test("no stored copy: the first visitor's answer is read inline and stored with its read time", async () => {
  S.resetStoredAnswers();
  const h = harness("t-first");
  const r = await S.storedAnswerWithState(h.spec, h.deps);
  assert.equal(r.state, "inline");
  assert.equal(r.data.n, 1);
  const [row] = await sql<{ value: { at: number; data: Answer } }>`select value from kv where key = 'page:t-first'`;
  assert.equal(row.value.at, T0);
  assert.equal(row.value.data.readAt, new Date(T0).toISOString());
});

test("fresh copy: answered from the store, the source is not asked", async () => {
  S.resetStoredAnswers();
  const h = harness("t-fresh");
  await S.storedAnswer(h.spec, h.deps);
  h.advance(5 * 60_000);
  const r = await S.storedAnswerWithState(h.spec, h.deps);
  assert.equal(r.state, "fresh");
  assert.equal(h.calls(), 1);
  await h.settle();
  assert.equal(h.calls(), 1, "no background read for a fresh copy");
});

test("stale copy: the old answer at once (old read time), then exactly one background refresh", async () => {
  S.resetStoredAnswers();
  const h = harness("t-stale");
  await S.storedAnswer(h.spec, h.deps);
  h.advance(11 * 60_000);
  const r = await S.storedAnswerWithState(h.spec, h.deps);
  assert.equal(r.state, "stale");
  assert.equal(r.data.readAt, new Date(T0).toISOString(), "the stale copy keeps its own read time");
  await h.settle();
  assert.equal(h.calls(), 2, "one refresh ran after the answer");
  const again = await S.storedAnswerWithState(h.spec, h.deps);
  assert.equal(again.state, "fresh");
  assert.equal(again.data.n, 2);
  assert.equal(again.data.readAt, new Date(T0 + 11 * 60_000).toISOString());
});

test("a failed refresh keeps the old copy and its old time; the next try waits for the lock to expire", async () => {
  S.resetStoredAnswers();
  const h = harness("t-fail");
  await S.storedAnswer(h.spec, h.deps);
  h.advance(11 * 60_000);
  h.setFail(true);
  const r = await S.storedAnswerWithState(h.spec, h.deps);
  assert.equal(r.state, "stale");
  await h.settle();
  assert.equal(h.calls(), 2);
  const [row] = await sql<{ value: { at: number; data: Answer } }>`select value from kv where key = 'page:t-fail'`;
  assert.equal(row.value.at, T0, "the store still holds the first read and its time");
  assert.equal(row.value.data.n, 1);
  // Inside the lock's life no second refresh starts.
  h.advance(30_000);
  await S.storedAnswerWithState(h.spec, h.deps);
  await h.settle();
  assert.equal(h.calls(), 2);
  // After it expires, the next request tries again, and a good read replaces the copy.
  h.setFail(false);
  h.advance(S.ANSWER_LOCK_MS);
  await S.storedAnswerWithState(h.spec, h.deps);
  await h.settle();
  assert.equal(h.calls(), 3);
  const fresh = await S.storedAnswerWithState(h.spec, h.deps);
  assert.equal(fresh.state, "fresh");
  assert.equal(fresh.data.n, 3);
});

test("single flight: many stale requests across instances start one refresh", async () => {
  S.resetStoredAnswers();
  const h = harness("t-flight");
  await S.storedAnswer(h.spec, h.deps);
  h.advance(11 * 60_000);
  let open!: () => void;
  h.setGate(new Promise<void>((r) => (open = r)));
  const answers = await Promise.all(Array.from({ length: 8 }, () => S.storedAnswerWithState(h.spec, h.deps)));
  assert.ok(answers.every((a) => a.state === "stale"));
  // A second server instance (no in-process memory) is turned away by the kv lock.
  assert.equal(await S.takeAnswerLock(sql, "t-flight", T0 + 11 * 60_000 + 1), false);
  open();
  await h.settle();
  assert.equal(h.calls(), 2, "one refresh for eight viewers");
});

test("an empty read is not stored; the old copy stays", async () => {
  S.resetStoredAnswers();
  const h = harness("t-empty");
  const spec = { ...h.spec, keep: (a: Answer) => a.n === 1 };
  await S.storedAnswer(spec, h.deps);
  h.advance(11 * 60_000);
  await S.storedAnswer(spec, h.deps);
  await h.settle();
  const [row] = await sql<{ value: { data: Answer } }>`select value from kv where key = 'page:t-empty'`;
  assert.equal(row.value.data.n, 1);
});

test("a per-answer refresh age: a partial read is refreshed after a minute", async () => {
  S.resetStoredAnswers();
  const h = harness("t-partial");
  const spec = { ...h.spec, refreshFor: () => 60_000 };
  await S.storedAnswer(spec, h.deps);
  h.advance(61_000);
  assert.equal((await S.storedAnswerWithState(spec, h.deps)).state, "stale");
});

test("the collector's warm-up reads a missing or due copy and leaves a fresh one alone", async () => {
  S.resetStoredAnswers();
  const h = harness("t-warm");
  assert.equal(await S.warmAnswer(h.spec, h.deps), "t-warm stored");
  assert.equal(await S.warmAnswer(h.spec, h.deps), "t-warm fresh");
  h.advance(9 * 60_000);
  assert.equal(await S.warmAnswer(h.spec, { ...h.deps, earlyMs: 2 * 60_000 }), "t-warm stored", "within two minutes of due: read early");
  h.setFail(true);
  h.advance(11 * 60_000);
  assert.match(await S.warmAnswer(h.spec, h.deps), /^t-warm not read \(old copy kept\)$/);
});

test("server times: counted per function and day, merged in kv across flushes, read back as p50/p95", async () => {
  S.resetStoredAnswers();
  const day = L.latencyDay(T0);
  for (const ms of [40, 80, 90, 120, 250]) S.noteLatency("t-lat", ms, undefined, undefined, T0);
  assert.equal(await S.flushLatency(sql), 1);
  for (const ms of [2600, 6000]) S.noteLatency("t-lat", ms, undefined, undefined, T0);
  await S.flushLatency(sql);
  const stored = (await S.readLatency(sql, [day])).filter((r) => r.fn === "t-lat");
  assert.equal(stored.length, 1);
  assert.equal(stored[0].hist.n, 7);
  const [row] = L.latencyRows(stored);
  assert.equal(row.p50, 200);
  assert.equal(row.p95, 8000);
});

test("priced answers (exchange prices beside context): never served past their keep time; refresh starts at half of it", async () => {
  S.resetStoredAnswers();
  const h = harness("t-priced");
  const spec = { ...h.spec, priced: true };
  await S.storedAnswer(spec, h.deps);
  h.advance(4 * 60_000);
  assert.equal((await S.storedAnswerWithState(spec, h.deps)).state, "fresh");
  h.advance(2 * 60_000);
  const mid = await S.storedAnswerWithState(spec, h.deps);
  assert.equal(mid.state, "stale", "past half its age: still inside the old keep time, served, refresh started");
  await h.settle();
  assert.equal(h.calls(), 2);
  // A copy past its keep time is never shown: the answer is read while the visitor waits, as before the change.
  h.advance(10 * 60_000 + 1);
  h.setFail(false);
  const late = await S.storedAnswerWithState(spec, h.deps);
  assert.equal(late.state, "inline");
  assert.equal(late.data.n, 3);
});

test("e2e13: a fresh copy made by another build is shown once, and refreshed at once, not after its refresh age", async () => {
  S.resetStoredAnswers();
  const h = harness("t-build");
  await S.storedAnswer(h.spec, { ...h.deps, build: "aaa" });
  h.advance(60_000);
  assert.equal((await S.storedAnswerWithState(h.spec, { ...h.deps, build: "aaa" })).state, "fresh");
  const first = await S.storedAnswerWithState(h.spec, { ...h.deps, build: "bbb" });
  assert.equal(first.data.n, 1, "the visitor does not wait");
  await h.settle();
  assert.equal(h.calls(), 2, "one refresh, started by the deploy alone");
  const second = await S.storedAnswerWithState(h.spec, { ...h.deps, build: "bbb" });
  assert.equal(second.state, "fresh");
  assert.equal(second.data.n, 2);
  // The collector's warm-up does the same, and a server with no build id (tests, local) never counts a copy as another's.
  assert.equal(await S.warmAnswer(h.spec, { ...h.deps, build: "ccc" }), "t-build stored");
  assert.equal(await S.warmAnswer(h.spec, { ...h.deps, build: "ccc" }), "t-build fresh");
  assert.equal(await S.warmAnswer(h.spec, h.deps), "t-build fresh");
});

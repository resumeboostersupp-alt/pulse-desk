// node --experimental-strip-types --test src/lib/deadline.test.ts
// clientwatch (2026-12-14): a read that never answers turns into an honest message instead of "Reading…" for good.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DeadlineError, failedWords, isDeadlineError, withDeadline } from "./deadline.ts";

test("a read that never settles rejects with a plain sentence once its deadline passes", async () => {
  const never = new Promise<number>(() => {});
  await assert.rejects(withDeadline(never, 20, "What changed"), (e: unknown) => {
    assert.ok(isDeadlineError(e));
    assert.equal((e as Error).message, "What changed did not answer in 0 s");
    return true;
  });
  assert.equal(failedWords(new DeadlineError("My day", 25_000), "fallback"), "My day did not answer in 25 s");
  assert.equal(failedWords(new Error("boom"), "fallback"), "fallback");
});

test("an answer or an error inside the deadline passes through unchanged, and the timer is cleared", async () => {
  let cleared = 0;
  const timers = { set: (fn: () => void, ms: number) => setTimeout(fn, ms), clear: (id: unknown) => { cleared++; clearTimeout(id as ReturnType<typeof setTimeout>); } };
  assert.equal(await withDeadline(Promise.resolve(7), 1000, "x", timers), 7);
  await assert.rejects(withDeadline(Promise.reject(new Error("db down")), 1000, "x", timers), /db down/);
  assert.equal(cleared, 2);
});

test("a late answer after the deadline changes nothing", async () => {
  let resolve!: (v: number) => void;
  const late = new Promise<number>((r) => (resolve = r));
  const p = withDeadline(late, 10, "late");
  await assert.rejects(p, /did not answer/);
  resolve(1); // no throw, no second settle
});

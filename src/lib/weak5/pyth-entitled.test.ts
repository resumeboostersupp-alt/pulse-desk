// weak5 W4: the Pyth entitled feed list shared through kv inside the database window, as the token is (weak3/weak4).
// Instances are simulated by forgetting the in-memory caches; no network (a fake list service) and no database (a fake
// store; outside the window the real store answers null before it would import the database).
import assert from "node:assert/strict";
import { test } from "node:test";
import { ENTITLED_KEEP_MS, entitledFeedIds, resetPythTokenCache, sharedEntitledStore, type EntitledStore } from "../pyth.server.ts";

const T0 = Date.parse("2026-12-24T09:02:00Z");

async function withKey<T>(fn: () => Promise<T>): Promise<T> {
  const prior = process.env.PYTH_DATA_KEY;
  process.env.PYTH_DATA_KEY = "test-key-not-real";
  try {
    return await fn();
  } finally {
    if (prior == null) delete process.env.PYTH_DATA_KEY;
    else process.env.PYTH_DATA_KEY = prior;
    resetPythTokenCache();
  }
}

function lister() {
  const box = { calls: 0, f: null as unknown as typeof fetch };
  box.f = (async () => {
    box.calls++;
    return new Response(JSON.stringify([{ pyth_lazer_id: 1, state: "stable" }, { pyth_lazer_id: 2, state: "stable" }, { pyth_lazer_id: 3, state: "coming_soon" }]), { status: 200 });
  }) as typeof fetch;
  return box;
}

function fakeStore(seed: { ids: number[]; at: number } | null = null) {
  let kept = seed;
  const box = { puts: 0, store: { get: async () => kept, put: async (v: { ids: number[]; at: number }) => ((kept = v), void box.puts++) } as EntitledStore };
  return box;
}

test("before (shared off): three fresh instances ask Pyth for the list three times", () =>
  withKey(async () => {
    const l = lister();
    const s = fakeStore();
    for (let i = 0; i < 3; i++) {
      resetPythTokenCache();
      assert.deepEqual(await entitledFeedIds({ now: T0 + i * 60_000, fetch: l.f, shared: false, store: async () => s.store }), [1, 2]);
    }
    assert.equal(l.calls, 3);
    assert.equal(s.puts, 0);
  }));

test("after (on, inside the window): three fresh instances share one list, asked once", () =>
  withKey(async () => {
    const l = lister();
    const s = fakeStore();
    for (let i = 0; i < 3; i++) {
      resetPythTokenCache();
      assert.deepEqual(await entitledFeedIds({ now: T0 + i * 60_000, fetch: l.f, store: async () => s.store }), [1, 2]);
    }
    assert.equal(l.calls, 1);
    assert.equal(s.puts, 1);
  }));

test("a kept list over an hour old is asked again; outside the window (no store) an instance asks as before", () =>
  withKey(async () => {
    const l = lister();
    const s = fakeStore({ ids: [9], at: T0 - ENTITLED_KEEP_MS });
    resetPythTokenCache();
    assert.deepEqual(await entitledFeedIds({ now: T0, fetch: l.f, store: async () => s.store }), [1, 2]);
    assert.equal(l.calls, 1);
    resetPythTokenCache();
    assert.deepEqual(await entitledFeedIds({ now: T0, fetch: l.f, store: async () => null }), [1, 2]);
    assert.equal(l.calls, 2);
    assert.equal(await sharedEntitledStore(Date.parse("2026-12-24T09:15:00Z")), null);
  }));

test("a refused list read keeps no list and stores nothing", () =>
  withKey(async () => {
    const s = fakeStore();
    resetPythTokenCache();
    const refused = (async () => new Response("no", { status: 403 })) as unknown as typeof fetch;
    assert.equal(await entitledFeedIds({ now: T0, fetch: refused, store: async () => s.store }), null);
    assert.equal(s.puts, 0);
  }));

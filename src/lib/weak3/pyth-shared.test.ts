// weak3 (W4): the Pyth browser token shared by every server instance through kv, behind PYTH_SHARED_TOKEN_ON (on since the owner's 2026-12-24 decision; off =
// one token per instance, as before). Instances are simulated by forgetting the in-memory token between
// calls. No network: the token service is a fake; no database: the store is a fake, and outside the window the real
// store answers null before it would import the database.
import assert from "node:assert/strict";
import { test } from "node:test";
import { browserToken, PYTH_SHARED_TOKEN_ON, resetPythTokenCache, sharedTokenStore, type BrowserToken, type SharedStore } from "../pyth.server.ts";

const T0 = Date.parse("2026-12-23T14:02:00Z");

function fakeStore(): { store: SharedStore; puts: number } {
  let kept: BrowserToken | null = null;
  const box = { puts: 0, store: { get: async () => kept, put: async (t: BrowserToken) => ((kept = t), void box.puts++) } as SharedStore };
  return box;
}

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

function minter() {
  const box = { calls: 0, f: null as unknown as typeof fetch };
  box.f = (async () => {
    box.calls++;
    return new Response(JSON.stringify({ access_token: `t${box.calls}`, expires_at: new Date(T0 + 900_000).toISOString() }), { status: 200 });
  }) as typeof fetch;
  return box;
}

test("on by default since the owner's decision of 2026-12-24 (weak4)", () => {
  assert.equal(PYTH_SHARED_TOKEN_ON, true);
});

test("before (off): three instances mint three tokens", () =>
  withKey(async () => {
    const m = minter();
    const s = fakeStore();
    for (let i = 0; i < 3; i++) {
      resetPythTokenCache();
      // The flag off (shared: false): the old per-instance path still mints one token each.
      await browserToken({ now: T0 + i * 60_000, fetch: m.f, shared: false, store: async () => s.store });
    }
    assert.equal(m.calls, 3);
    assert.equal(s.puts, 0);
  }));

test("after (on, inside the window): three instances share one token, minted once", () =>
  withKey(async () => {
    const m = minter();
    const s = fakeStore();
    const got: string[] = [];
    for (let i = 0; i < 3; i++) {
      resetPythTokenCache();
      got.push((await browserToken({ now: T0 + i * 60_000, fetch: m.f, shared: true, store: async () => s.store }))!.token);
    }
    assert.deepEqual(got, ["t1", "t1", "t1"]);
    assert.equal(m.calls, 1);
    assert.equal(s.puts, 1);
    // A shared token within two minutes of expiry is replaced.
    resetPythTokenCache();
    assert.equal((await browserToken({ now: T0 + 900_000 - 60_000, fetch: m.f, shared: true, store: async () => s.store }))!.token, "t2");
  }));

test("on, outside the window (no store): an instance mints as today, and the database is never imported", () =>
  withKey(async () => {
    const m = minter();
    assert.equal(await sharedTokenStore(Date.parse("2026-12-23T14:15:00Z")), null);
    resetPythTokenCache();
    assert.equal((await browserToken({ now: T0, fetch: m.f, shared: true, store: async () => null }))!.token, "t1");
    assert.equal(m.calls, 1);
  }));

test("on, a failing store is a miss, never an error", () =>
  withKey(async () => {
    const m = minter();
    resetPythTokenCache();
    const bad: SharedStore = { get: async () => null, put: async () => {} };
    assert.equal((await browserToken({ now: T0, fetch: m.f, shared: true, store: async () => { throw new Error("db down"); } }))!.token, "t1");
    resetPythTokenCache();
    assert.equal((await browserToken({ now: T0, fetch: m.f, shared: true, store: async () => bad }))!.token, "t2");
  }));

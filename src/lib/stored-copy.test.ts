import { test } from "node:test";
import assert from "node:assert/strict";
import { DAY_MS, MAX_COPIES, PREFIX, VERSION, readCopy, writeCopy } from "./stored-copy.ts";

function mem(limit = Infinity) {
  const m = new Map<string, string>();
  return {
    m,
    get length() { return m.size; },
    key: (i: number) => [...m.keys()][i] ?? null,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => {
      const used = [...m.entries()].filter(([kk]) => kk !== k).reduce((n, [, vv]) => n + vv.length, 0);
      if (used + v.length > limit) throw new Error("QuotaExceeded");
      m.set(k, v);
    },
    removeItem: (k: string) => void m.delete(k),
  };
}

test("a kept copy reads back with its time", () => {
  const s = mem();
  assert.ok(writeCopy(s, "spikes", { rows: [1, 2] }, 1000));
  assert.deepEqual(readCopy(s, "spikes", 2000), { at: 1000, value: { rows: [1, 2] } });
});

test("a copy older than a day, from the future, or of another format is not shown", () => {
  const s = mem();
  writeCopy(s, "a", 1, 0);
  assert.equal(readCopy(s, "a", DAY_MS + 1), null);
  writeCopy(s, "b", 1, 10 * 60_000);
  assert.equal(readCopy(s, "b", 0), null);
  s.setItem(PREFIX + "c", JSON.stringify({ v: VERSION + 1, at: 0, value: 1 }));
  assert.equal(readCopy(s, "c", 1), null);
  s.setItem(PREFIX + "d", "not json");
  assert.equal(readCopy(s, "d", 1), null);
});

test("a copy too big to keep is not kept and removes the old one", () => {
  const s = mem();
  writeCopy(s, "big", "x", 0);
  assert.equal(writeCopy(s, "big", "y".repeat(1000), 1, 500), false);
  assert.equal(readCopy(s, "big", 2), null);
});

test("only the newest copies are kept", () => {
  const s = mem();
  for (let i = 0; i < MAX_COPIES + 3; i++) writeCopy(s, `k${i}`, i, i);
  assert.equal(s.length, MAX_COPIES);
  assert.equal(readCopy(s, "k0", 100), null);
  assert.ok(readCopy(s, `k${MAX_COPIES + 2}`, 100));
});

test("a full store drops other copies, never other settings", () => {
  const s = mem(400);
  s.setItem("pulse-desk-holdings", "h".repeat(100));
  writeCopy(s, "one", "a".repeat(150), 0);
  assert.ok(writeCopy(s, "two", "b".repeat(200), 1));
  assert.equal(s.getItem("pulse-desk-holdings")?.length, 100);
  assert.equal(readCopy(s, "one", 2), null);
  assert.ok(readCopy(s, "two", 2));
});

test("no store (server, private window) reads nothing and keeps nothing", () => {
  assert.equal(readCopy(null, "x", 0), null);
  assert.equal(writeCopy(null, "x", 1, 0), false);
});

// node --experimental-strip-types --test src/lib/visible-poll.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { WINDOW_READ_MINUTE, alignToWindow, createPoller, nextDueAt, readDue, type PollDeps } from "./visible-poll.ts";

/** A fake clock, timers and page visibility. */
function harness() {
  let now = 0;
  let visible = true;
  let id = 0;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const listeners = new Set<() => void>();
  const deps: PollDeps = {
    now: () => now,
    setTimer: (fn, ms) => {
      timers.set(++id, { at: now + ms, fn });
      return id;
    },
    clearTimer: (h) => void timers.delete(h as number),
    visible: () => visible,
    onVisibility: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
  const flush = () => new Promise((r) => setImmediate(r));
  return {
    deps,
    /** Move the clock on, firing due timers in order. */
    async advance(ms: number) {
      const end = now + ms;
      for (;;) {
        const next = [...timers.entries()].sort((a, b) => a[1].at - b[1].at)[0];
        if (!next || next[1].at > end) break;
        timers.delete(next[0]);
        now = next[1].at;
        next[1].fn();
        await flush();
      }
      now = end;
    },
    async setVisible(v: boolean) {
      visible = v;
      for (const l of listeners) l();
      await flush();
    },
    timers,
    flush,
  };
}

test("due: never read, or a cadence old", () => {
  assert.equal(readDue(null, 0, 1000), true);
  assert.equal(readDue(0, 999, 1000), false);
  assert.equal(readDue(0, 1000, 1000), true);
});

test("one shared poll per key: two watchers, one read per cadence, both see the answer", async () => {
  const h = harness();
  const p = createPoller(h.deps);
  let reads = 0;
  const read = async () => ++reads;
  const a: unknown[] = [];
  const b: unknown[] = [];
  p.subscribe("k", read, 60_000, (v) => a.push(v));
  p.subscribe("k", read, 60_000, (v) => b.push(v));
  await h.flush();
  assert.equal(reads, 1, "the second watcher shares the first read");
  await h.advance(60_000);
  assert.equal(reads, 2);
  assert.deepEqual(a, [1, 2]);
  assert.deepEqual(b.at(-1), 2);
  assert.equal(p.running(), 1, "one timer for the key");
});

test("the poll pauses while the tab is hidden and catches up when it is shown", async () => {
  const h = harness();
  const p = createPoller(h.deps);
  let reads = 0;
  p.subscribe("k", async () => ++reads, 60_000, () => undefined);
  await h.flush();
  assert.equal(reads, 1);
  await h.setVisible(false);
  assert.equal(p.running(), 0, "no timer while hidden");
  await h.advance(10 * 60_000);
  assert.equal(reads, 1, "nothing read while hidden");
  await h.setVisible(true);
  assert.equal(reads, 2, "a read was due: it runs at once on show");
  await h.advance(30_000);
  await h.setVisible(false);
  await h.setVisible(true);
  assert.equal(reads, 2, "shown again inside the cadence: no extra read");
});

test("a failed read keeps the last answer; the last watcher leaving stops the timer", async () => {
  const h = harness();
  const p = createPoller(h.deps);
  let fail = false;
  const seen: unknown[] = [];
  const stop = p.subscribe("k", async () => (fail ? null : "ok"), 1000, (v) => seen.push(v));
  await h.flush();
  fail = true;
  await h.advance(1000);
  assert.deepEqual(seen, ["ok", "ok"]);
  stop();
  assert.equal(p.running(), 0);
  // A new watcher sees the kept answer at once.
  const late: unknown[] = [];
  p.subscribe("k", async () => "new", 1000, (v) => late.push(v));
  assert.equal(late[0], "ok");
});

test("a first read that fails with nothing kept is null, never undefined forever", async () => {
  const h = harness();
  const p = createPoller(h.deps);
  const seen: unknown[] = [];
  p.subscribe("k", async () => {
    throw new Error("down");
  }, 1000, (v) => seen.push(v));
  await h.flush();
  assert.deepEqual(seen, [null]);
});

test("stored lists: the poll is aligned to the database window, so it never wakes the database on its own", () => {
  const at = (iso: string) => Date.parse(iso);
  assert.equal(WINDOW_READ_MINUTE, 11);
  assert.equal(alignToWindow(at("2026-12-14T15:02:00Z")), at("2026-12-14T15:11:00Z"));
  assert.equal(alignToWindow(at("2026-12-14T15:11:00Z")), at("2026-12-14T15:11:00Z"));
  assert.equal(alignToWindow(at("2026-12-14T15:12:00Z")), at("2026-12-14T15:41:00Z"));
  // Read at 15:11 with a 30-minute cadence: next at 15:41; read at 15:20 (page load): next at 16:11, never 15:50.
  assert.equal(nextDueAt(at("2026-12-14T15:11:00Z"), 30 * 60_000, true), at("2026-12-14T15:41:00Z"));
  assert.equal(nextDueAt(at("2026-12-14T15:20:00Z"), 30 * 60_000, true), at("2026-12-14T16:11:00Z"));
  assert.equal(readDue(at("2026-12-14T15:20:00Z"), at("2026-12-14T15:55:00Z"), 30 * 60_000, true), false);
  // Every aligned read lands in the window's minutes.
  for (let m = 0; m < 120; m += 7) {
    const t = alignToWindow(at("2026-12-14T15:00:00Z") + m * 60_000);
    assert.equal(new Date(t).getUTCMinutes() % 30, WINDOW_READ_MINUTE);
  }
});

test("a seeded answer is not read again until it is due", async () => {
  const h = harness();
  await h.advance(1000);
  const p = createPoller(h.deps);
  let reads = 0;
  p.subscribe("k", async () => ++reads, 60_000, () => undefined, { seededAt: 1000 });
  await h.flush();
  assert.equal(reads, 0, "the page's own load is the first read");
  await h.advance(60_000);
  assert.equal(reads, 1);
});

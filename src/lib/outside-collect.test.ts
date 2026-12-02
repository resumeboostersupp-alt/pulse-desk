import { test } from "node:test";
import assert from "node:assert/strict";
import { inWindow, missId, orderOutside, pipeline, seenKey, SKIP, triableToday, type Candidate } from "./outside-collect.ts";

const NOW = Date.parse("2026-12-02T12:00:00Z");
const hours = (h: number) => new Date(NOW + h * 3_600_000).toISOString();
const c = (key: string, closeH: number, volumeDay: number, venue = "polymarket"): Candidate => ({ venue, key, closesAt: hours(closeH), volumeDay });

test("the window: more than an hour away and less than fourteen days", () => {
  assert.equal(inWindow(hours(0.5), NOW), false);
  assert.equal(inWindow(hours(1.01), NOW), true);
  assert.equal(inWindow(hours(14 * 24 - 1), NOW), true);
  assert.equal(inWindow(hours(14 * 24 + 1), NOW), false);
  assert.equal(inWindow(null, NOW), false);
  assert.equal(inWindow("not a date", NOW), false);
});

test("one attempt per question per day, two for one its exchange would not answer", () => {
  const q = { venue: "kalshi", key: "e:ABC" };
  assert.equal(triableToday(q, new Set()), true);
  assert.equal(missId(q, new Set()), "e:ABC#miss1");
  // Read today: not again.
  assert.equal(triableToday(q, new Set([seenKey("kalshi", "e:ABC")])), false);
  // Missed once: one more try, and that one is the second miss.
  const once = new Set([seenKey("kalshi", "e:ABC#miss1")]);
  assert.equal(triableToday(q, once), true);
  assert.equal(missId(q, once), "e:ABC#miss2");
  // Missed twice: left until tomorrow.
  assert.equal(triableToday(q, new Set([seenKey("kalshi", "e:ABC#miss1"), seenKey("kalshi", "e:ABC#miss2")])), false);
  // Another venue's row with the same key does not count.
  assert.equal(triableToday(q, new Set([seenKey("polymarket", "e:ABC")])), true);
});

test("order: never-read questions closing soonest first, then the rest most traded first", () => {
  const rows = [
    c("old-big", 48, 9_000_000),
    c("new-late", 200, 50),
    c("new-soon", 3, 10),
    c("old-small", 5, 100),
    c("new-soon-big", 3, 5000),
    c("too-soon", 0.5, 1e9),
    c("too-far", 400, 1e9),
    c("read-today", 10, 1e9),
    c("missed-twice", 10, 1e9),
    c("missed-once", 10, 7),
    c("new-soon", 3, 10), // the same question from a second list
  ];
  const seenToday = new Set([seenKey("polymarket", "read-today"), seenKey("polymarket", "missed-twice#miss1"), seenKey("polymarket", "missed-twice#miss2"), seenKey("polymarket", "missed-once#miss1")]);
  const everRead = new Set([seenKey("polymarket", "old-big"), seenKey("polymarket", "old-small"), seenKey("polymarket", "read-today")]);
  const order = orderOutside(rows, seenToday, everRead, NOW, 50).map((x) => x.key);
  assert.deepEqual(order, ["new-soon-big", "new-soon", "missed-once", "new-late", "old-big", "old-small"]);
  assert.deepEqual(orderOutside(rows, seenToday, everRead, NOW, 2).map((x) => x.key), ["new-soon-big", "new-soon"]);
  assert.deepEqual(orderOutside(rows, seenToday, everRead, NOW, 0), []);
});

test("pipeline: one exchange request at a time, reads overlap up to the limit, and every started read is awaited", async () => {
  let fetching = 0;
  let maxFetching = 0;
  let reading = 0;
  let maxReading = 0;
  const log: string[] = [];
  const res = await pipeline([1, 2, 3, 4, 5, 6, 7, 8], {
    concurrency: 3,
    mayFetch: () => true,
    fetch: async (n) => {
      fetching += 1;
      maxFetching = Math.max(maxFetching, fetching);
      await new Promise((r) => setTimeout(r, 2));
      fetching -= 1;
      return n * 10;
    },
    read: async (n, d) => {
      reading += 1;
      maxReading = Math.max(maxReading, reading);
      await new Promise((r) => setTimeout(r, 15));
      reading -= 1;
      log.push(`${n}:${d}`);
    },
  });
  assert.equal(maxFetching, 1);
  assert.equal(maxReading, 3);
  assert.equal(reading, 0);
  assert.deepEqual(res, { fetched: 8, skipped: 0, read: 8, failed: 0 });
  assert.equal(log.length, 8);
});

test("pipeline: stops asking the exchange when time is up, skips and failures are counted, not fatal", async () => {
  let budget = 4;
  const res = await pipeline(["a", "skip", "boom", "b", "c", "d", "e"], {
    concurrency: 2,
    mayFetch: () => budget-- > 0,
    fetch: async (x) => {
      if (x === "skip") return SKIP;
      if (x === "boom") throw new Error("exchange down");
      return x;
    },
    read: async (x) => {
      if (x === "b") throw new Error("reader blew up");
    },
  });
  // Four fetch turns: a (read), skip, boom (failed fetch), b (failed read). c onwards never asked.
  assert.deepEqual(res, { fetched: 2, skipped: 1, read: 1, failed: 2 });
});

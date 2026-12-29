import { test } from "node:test";
import assert from "node:assert/strict";
import { isoOf, makeGate, openableUrl, plainQuery } from "./news-budget.ts";

test("the gate keeps to the day's allowance and the pace gap, and resets each UTC day", () => {
  const g = makeGate({ perDay: 2, minGapMs: 1000, cacheMs: 60_000 });
  const t = Date.parse("2026-12-02T10:00:00Z");
  assert.equal(g.take(t), true);
  assert.equal(g.take(t + 500), false, "too soon");
  assert.equal(g.take(t + 1000), true);
  assert.equal(g.take(t + 5000), false, "day's allowance spent");
  assert.equal(g.take(Date.parse("2026-12-03T00:00:01Z")), true, "new day");
});

test("a refusal turns the provider off for good; a rate limit for an hour, doubling; other statuses do not", () => {
  const g = makeGate({ perDay: 10, minGapMs: 0, cacheMs: 1 });
  g.note(500);
  assert.equal(g.take(1), true);
  const H = 3600_000;
  g.note(429, 0);
  assert.equal(g.take(H - 1), false);
  assert.deepEqual([g.state(2).off, g.state(2).refused], [true, 429]);
  assert.equal(g.take(H), true);
  g.note(429, H);
  assert.equal(g.take(3 * H - 1), false, "the second in a row waits two hours");
  assert.equal(g.take(3 * H), true);
  g.note(200, 3 * H);
  g.note(429, 4 * H);
  assert.equal(g.take(5 * H), true, "a good answer starts the run again");
  for (const s of [401, 403]) {
    const h = makeGate({ perDay: 10, minGapMs: 0, cacheMs: 1 });
    h.note(s);
    assert.equal(h.take(1), false);
  }
});

test("kept answers last for the cache time and are found regardless of case", () => {
  const g = makeGate({ perDay: 10, minGapMs: 0, cacheMs: 1000 });
  const items = [{ title: "A", outlet: "B", url: "https://x.example/", date: "2026-12-01T00:00:00.000Z" }];
  g.keep("Fed Rate", 0, items);
  assert.deepEqual(g.cached("fed rate", 999), items);
  assert.equal(g.cached("fed rate", 1000), null);
});

test("plainQuery removes operators and syntax and keeps within the length", () => {
  assert.equal(plainQuery('Fed "rate cut" (December) AND OR NOT Powell'), "Fed rate cut December Powell");
  assert.equal(plainQuery("a".repeat(150) + " " + "b".repeat(60), 200), "a".repeat(150));
  assert.equal(plainQuery(""), "");
});

test("isoOf reads ISO dates with and without a colon in the offset", () => {
  assert.equal(isoOf("2026-12-01T10:00:07+0000"), "2026-12-01T10:00:07.000Z");
  assert.equal(isoOf("2022-10-21T14:06:14Z"), "2022-10-21T14:06:14.000Z");
  assert.equal(isoOf("nope"), null);
  assert.equal(isoOf(5), null);
});

test("openableUrl wants https, the right host, and no key inside", () => {
  assert.equal(openableUrl("https://www.theguardian.com/x", "k123", /(^|\.)theguardian\.com$/), "https://www.theguardian.com/x");
  assert.equal(openableUrl("http://www.theguardian.com/x", "k123"), null);
  assert.equal(openableUrl("https://evil.example/x", "k123", /(^|\.)theguardian\.com$/), null);
  assert.equal(openableUrl("https://content.guardianapis.com/x?api-key=k1234567abc", "k1234567abc"), null);
  // A very short value is not treated as a key to look for (it would match ordinary letters).
  assert.equal(openableUrl("https://www.theguardian.com/x", "g"), "https://www.theguardian.com/x");
  assert.equal(openableUrl(42, "k"), null);
});

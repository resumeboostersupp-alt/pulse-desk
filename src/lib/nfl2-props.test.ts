// nfl2 (2026-12-20): a sportsbook line on the props board says how old it is once it is older than the collector's
// refresh, so a line read hours ago (writing stops two hours before kickoff) is not read as the book's line now.
//   node --experimental-strip-types --test src/lib/nfl2-props.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { BOOK_REFRESH_MS, bookAge } from "./props-context.ts";

const now = Date.now();
const ago = (ms: number) => new Date(now - ms).toISOString();

test("a fresh line says nothing; an older one says when it was read", () => {
  assert.equal(bookAge(ago(10 * 60_000), now), null);
  assert.equal(bookAge(ago(BOOK_REFRESH_MS), now), null);
  assert.equal(bookAge(ago(3 * 3600_000), now), "read 3 h ago");
  assert.equal(bookAge(ago(3 * 86400_000), now), "read 3 days ago");
});

test("a line with no stored time says so instead of passing as fresh", () => {
  assert.equal(bookAge(null, now), "time not stored");
  assert.equal(bookAge("soon", now), "time not stored");
});

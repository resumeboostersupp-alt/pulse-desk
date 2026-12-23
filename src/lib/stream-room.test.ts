// Every row on screen streams even when the board fills the stream's room (realtime stage A, 2026-12-13): a Now cell
// or LiveQuote on any page asks for its symbol without a priority, and unlisted symbols claim room before every board
// row (stream-client.ts setPriority); the board's rows past the room fall to the 15-second poll, its other kinds first.
import "../../scripts/no-real-fetch.mjs"; // audit16: no request leaves the machine (scripts/fetch-guard.test.mjs)
import assert from "node:assert/strict";
import { test } from "node:test";
import { FLUSH_MS, StreamClient, type SocketLike } from "./stream-client.ts";
import { boardStreamPriority } from "./use-visible-ids.ts";

function harness() {
  let now = Date.parse("2026-12-09T15:00:00Z");
  const timers: Array<{ at: number; fn: () => void }> = [];
  const client = new StreamClient({
    open: () => ({ readyState: 0, send() {}, close() {}, onopen: null, onmessage: null, onclose: null }) as SocketLike,
    setTimer: (fn, ms) => (timers.push({ at: now + ms, fn }), timers.length),
    clearTimer: () => {},
    now: () => now,
    random: () => 0.5,
    limits: { yahoo: { perSocket: 5, maxSockets: 2 } },
  });
  const advance = (ms: number) => {
    const until = now + ms;
    for (;;) {
      timers.sort((a, b) => a.at - b.at);
      const t = timers[0];
      if (!t || t.at > until) break;
      timers.shift();
      now = t.at;
      t.fn();
    }
    now = until;
  };
  return { client, advance };
}

test("a page's on-screen rows stream ahead of a board that fills the room; the board's other kinds overflow first", () => {
  const h = harness();
  // The board: 6 stocks and 6 futures (12 symbols for 10 places), on the Stocks tab with 2 rows on screen.
  const rows = [...Array.from({ length: 6 }, (_, i) => ({ id: `S${i}`, kind: "equity", feed: `S${i}` })), ...Array.from({ length: 6 }, (_, i) => ({ id: `F${i}`, kind: "futures", feed: `F${i}=F` }))];
  for (const r of rows) h.client.watch("yahoo", r.feed, () => {});
  h.client.setPriority("yahoo", boardStreamPriority(rows, "equity", new Set(["S4", "S5"])));
  h.advance(FLUSH_MS);
  assert.equal(h.client.overflow("yahoo").length, 2);
  assert.ok(h.client.overflow("yahoo").every((id) => id.endsWith("=F")), "futures overflow before any stock");
  // Swing's Now cells for three stocks the board does not carry scroll into view.
  for (const s of ["SWA", "SWB", "SWC"]) h.client.watch("yahoo", s, () => {});
  h.advance(FLUSH_MS);
  for (const s of ["SWA", "SWB", "SWC"]) assert.equal(h.client.streams("yahoo", s), true, `${s} streams`);
  for (const s of ["S0", "S1", "S2", "S3", "S4", "S5"]) assert.equal(h.client.streams("yahoo", s), true, `board stock ${s} still streams`);
  assert.equal(h.client.overflow("yahoo").length, 5);
  assert.ok(h.client.overflow("yahoo").every((id) => id.endsWith("=F")));
});

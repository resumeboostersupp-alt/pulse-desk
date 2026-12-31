// kpm178: when a page load may go its own way, which requests a read by name takes, and what comes of an answer with a part missing. Pure.
import assert from "node:assert/strict";
import { test } from "node:test";
import { BY_NAME, eventsFrom, pathsFor, phaseOf, reviveWalk, walkToKeep, type KeptWalk } from "./names.ts";

const MIN = 60_000, H = Date.UTC(2027, 0, 5, 14, 30);

test("the quiet minutes: from the record's read, or minute 18, to minute 20; nothing read in them can reach a record", () => {
  for (let s = 0; s < 1800; s += 15) {
    const now = H + s * 1000, m = s / 60;
    assert.equal(phaseOf(now, null), m >= 29 ? "runs" : m >= 20 ? "late" : m >= 18 ? "quiet" : "runs", `minute ${m}, no record yet`);
    assert.equal(phaseOf(now, H + 8 * MIN), m >= 29 ? "runs" : m >= 20 ? "late" : m >= 8 ? "quiet" : "runs", `minute ${m}, record read at minute 8`);
    assert.equal(phaseOf(now, H - 5 * MIN), phaseOf(now, null), "a read of the half hour before does not count");
    // A whole answer lives ten minutes, one with Polymarket missing one minute: neither may still live when the next half hour begins.
    if (phaseOf(now, H) === "quiet") assert.ok(now + 10 * MIN <= H + 30 * MIN);
    if (phaseOf(now, H) === "late") assert.ok(now + MIN <= H + 30 * MIN);
  }
});

const event = (id: string, n: number, more: Record<string, unknown> = {}) => ({ event_ticker: id, title: `Question ${id}`, mutually_exclusive: true, markets: Array.from({ length: n }, (_, i) => ({ ticker: `${id}-${i}`, status: "active" })), ...more });
const walkOf = (sizes: number[], pages = 6): KeptWalk => walkToKeep(sizes.map((n, i) => event(`E${i}`, n)), sizes.map((_, i) => `E${i}`), [], pages, H)!;

test("what is kept of a walk: the shown and paired questions with every contract, once each, and which stored ones it held", () => {
  const w = walkToKeep([event("A", 2), event("B", 1), event("A", 2), event("C", 3), event("D", 0)], ["C", "A", "A", "D"], ["B", "Z"], 6, H)!;
  assert.deepEqual(w.questions.map((q) => [q.id, q.names.length, q.one]), [["A", 2, true], ["C", 3, true]]);
  assert.deepEqual(w.held, ["B"]);
  assert.deepEqual(reviveWalk(JSON.parse(JSON.stringify(w))), w);
  assert.equal(walkToKeep([event("A", 2)], ["B"], [], 6, H), null);
  for (const bad of [null, {}, "x", { ...w, v: 2 }, { ...w, questions: [] }, { ...w, questions: [{ id: "A", names: [] }] }, { ...w, held: null }]) assert.equal(reviveWalk(bad), null);
});

test("at most four requests, never more than the walk took, and no list older than two hours", () => {
  assert.equal(pathsFor(walkOf([60, 60]), H)?.length, 2);
  assert.equal(pathsFor(walkOf([200, 200]), H)?.length, 4);
  assert.equal(pathsFor(walkOf([200, 201]), H), null);
  assert.equal(pathsFor(walkOf([200, 50], 2), H), null, "the whole list took two pages: walking it is cheaper");
  assert.equal(pathsFor(walkOf([5]), H + BY_NAME.listMs - 1)?.length, 1);
  assert.equal(pathsFor(walkOf([5]), H + BY_NAME.listMs), null);
  assert.equal(pathsFor(walkOf([5]), H - 1), null);
  assert.equal(pathsFor(null, H), null);
});

test("a question with a contract missing, or with none open, is left out; one closed contract among open ones stays, as in the walk", () => {
  const w = walkOf([2, 2, 2]), all = new Map(w.questions.flatMap((q) => q.names).map((n) => [n, { ticker: n, status: "active" }]));
  assert.deepEqual(eventsFrom(w, all).map((e) => [e.event_ticker, e.markets.map((m) => m.ticker)]), [["E0", ["E0-0", "E0-1"]], ["E1", ["E1-0", "E1-1"]], ["E2", ["E2-0", "E2-1"]]]);
  all.delete("E0-1");
  for (const n of ["E1-0", "E1-1", "E2-0"]) all.set(n, { ticker: n, status: "finalized" });
  assert.deepEqual(eventsFrom(w, all).map((e) => e.event_ticker), ["E2"]);
});

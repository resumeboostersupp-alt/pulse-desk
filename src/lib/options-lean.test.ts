// Options lean (display only): the words, the stock's own usual, and that colour follows only a passed test.
//   node --experimental-strip-types --test src/lib/options-lean.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { badgeText, leanEvidence, leanFrom, leanTone, leanWord, shareOf, type LeanDay, type LeanHistoryRead } from "./options-lean.ts";

const days = (shares: Array<number | null>, total = 1000): LeanDay[] =>
  shares.map((s, i) => (s == null ? { day: `2026-11-${String(i + 1).padStart(2, "0")}`, calls: null, puts: null } : { day: `2026-11-${String(i + 1).padStart(2, "0")}`, calls: s * total, puts: (1 - s) * total }));

test("plain words: leans calls, leans puts, even, too few, none", () => {
  assert.equal(leanWord(0.7, 1000), "leans calls");
  assert.equal(leanWord(0.3, 1000), "leans puts");
  assert.equal(leanWord(0.5, 1000), "even");
  assert.equal(leanWord(0.69, 1000), "even");
  assert.equal(leanWord(0.7, 1000), "leans calls");
  assert.equal(leanWord(0.31, 1000), "even");
  assert.equal(leanWord(null, 50), "too few contracts");
  assert.equal(leanWord(null, null), "no options record");
  assert.equal(shareOf(60, 39), null, "under 100 contracts");
  assert.equal(shareOf(60, 40), 0.6);
});

test("the stock's own 20-session average excludes the latest day and needs 10 sessions", () => {
  const l = leanFrom("X", days([...Array(20).fill(0.5), 0.8]));
  assert.ok(Math.abs((l.usualShare ?? 0) - 0.5) < 1e-12);
  assert.equal(l.usualSessions, 20);
  assert.equal(l.againstUsual, "more calls than usual");
  assert.equal(l.word, "leans calls");
  const few = leanFrom("X", days([...Array(9).fill(0.5), null, 0.8]));
  assert.equal(few.usualShare, null);
  const none = leanFrom("X", days([0.5, null]));
  assert.equal(none.word, "no options record");
  assert.equal(none.callShare, null);
  assert.equal(leanFrom("X", []).day, null);
});

test("badge text and '–' for a missing value", () => {
  assert.equal(badgeText({ word: "leans calls", callShare: 0.72 }), "Calls 72%");
  assert.equal(badgeText({ word: "leans puts", callShare: 0.26 }), "Puts 74%");
  assert.equal(badgeText({ word: "even", callShare: 0.5 }), "Even 50% calls");
  assert.equal(badgeText({ word: "too few contracts", callShare: null }), "–");
});

test("no colour unless the history test's own cell for that direction is usable", () => {
  const cell = (arm: "calls" | "puts", usable: boolean) => ({ id: `${arm}-5`, arm, horizon: 5, label: arm, verdict: usable ? "PASS" : "NO EDGE", pass: usable, usable, whole: { mean: 0, t: 0 } });
  const hist = (c: boolean, p: boolean, extra: Partial<NonNullable<LeanHistoryRead>> = {}): LeanHistoryRead => ({ registerId: "2026-12-05-options-lean-history", from: "2024-12-04", to: "2026-10-30", counted: 470, void: false, tooFew: false, cells: [cell("calls", c), cell("puts", p)], siteSentence: "s", ...extra });
  const none = leanEvidence(hist(false, false), [], null);
  assert.equal(leanTone({ word: "leans calls" }, none), "muted");
  assert.equal(leanTone({ word: "leans puts" }, none), "muted");
  const calls = leanEvidence(hist(true, false), [], null);
  assert.equal(leanTone({ word: "leans calls" }, calls), "up");
  assert.equal(leanTone({ word: "leans puts" }, calls), "muted");
  assert.equal(leanEvidence(hist(true, true, { void: true }), [], null).callsPassed, false);
  assert.equal(leanEvidence(null, [], null).callsPassed, false);
  assert.match(leanEvidence(null, [], null).status, /not been run/);
});

test("the status sentence quotes the published option signals' verdict", () => {
  const ev = leanEvidence(null, [{ id: "dVolCall", what: "w", verdict: "no edge seen", from: "2001-02", to: "2023-01", firstGap: 0, firstT: 0, secondGap: 0, secondT: 0 }, { id: "skew1", what: "w", verdict: "no edge seen", from: "2001-02", to: "2023-01", firstGap: 0, firstT: 0, secondGap: 0, secondT: 0 }], [{ arm: "call", status: "collecting", graded: 3 }]);
  assert.match(ev.status, /since 2001 \(dVolCall, skew1\): no edge seen/);
  assert.match(ev.status, /still collecting/);
});

test("the published signals in the results file are the ones quoted", async () => {
  const { shortSignalResults } = await import("./short-signal-results.ts");
  for (const id of ["dVolCall", "skew1"]) {
    const row = shortSignalResults.rows.find((r) => r.id === id);
    assert.ok(row, id);
    assert.equal(row.verdict, "no edge seen");
  }
});

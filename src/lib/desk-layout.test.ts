import { test } from "node:test";
import assert from "node:assert/strict";
import { freshnessChip, isPinned, movePin, nextSpan, readDensity, readLayout, readPinned, resetTab, setCardPref, spanLabel, spanOf, togglePin } from "./desk-layout.ts";

test("a stored layout is read back safely: junk is dropped, never thrown", () => {
  assert.deepEqual(readLayout(null), {});
  assert.deepEqual(readLayout("{not json"), {});
  assert.deepEqual(readLayout("[1,2]"), {});
  assert.deepEqual(
    readLayout(JSON.stringify({ exploder: { squeeze: { span: 6, collapsed: true }, bad: { span: 5 }, "<x>": { span: 4 } }, "": { a: { span: 4 } } })),
    { exploder: { squeeze: { span: 6, collapsed: true } } },
  );
});

test("a card's choice is set, merged and removed without touching the others", () => {
  let l = setCardPref({}, "today", "kpi", { span: 6 });
  l = setCardPref(l, "today", "kpi", { collapsed: true });
  l = setCardPref(l, "crypto", "mood", { span: 4 });
  assert.deepEqual(l, { today: { kpi: { span: 6, collapsed: true } }, crypto: { mood: { span: 4 } } });
  l = setCardPref(l, "today", "kpi", { collapsed: false, span: undefined });
  assert.deepEqual(l, { crypto: { mood: { span: 4 } } }, "an empty choice leaves no entry");
  assert.equal(spanOf(l, "crypto", "mood"), 4);
  assert.equal(spanOf(l, "crypto", "other", 6), 6, "the card's own default when the reader chose nothing");
  assert.deepEqual(resetTab(l, "crypto"), {});
});

test("the width button walks a third, half, two thirds, full, and round again", () => {
  assert.equal(nextSpan(4), 6);
  assert.equal(nextSpan(6), 8);
  assert.equal(nextSpan(8), 12);
  assert.equal(nextSpan(12), 4);
  assert.equal(spanLabel(6), "1/2 width");
});

test("density defaults to compact", () => {
  assert.equal(readDensity(null), "compact");
  assert.equal(readDensity("comfortable"), "comfortable");
  assert.equal(readDensity("huge"), "compact");
});

test("My desk pins: toggled, de-duplicated, moved, and bad entries dropped", () => {
  let pins = togglePin([], "exploder", "squeeze");
  pins = togglePin(pins, "crypto", "mood");
  assert.ok(isPinned(pins, "crypto", "mood"));
  pins = movePin(pins, "crypto", "mood", -1);
  assert.deepEqual(pins.map((p) => p.card), ["mood", "squeeze"]);
  assert.deepEqual(movePin(pins, "crypto", "mood", -1), pins, "the first stays first");
  pins = togglePin(pins, "crypto", "mood");
  assert.deepEqual(pins, [{ tab: "exploder", card: "squeeze" }]);
  assert.deepEqual(readPinned(JSON.stringify([{ tab: "a", card: "b" }, { tab: "a", card: "b" }, { tab: "<", card: "x" }, 3])), [{ tab: "a", card: "b" }]);
  assert.deepEqual(readPinned("nope"), []);
});

test("the freshness chip: live, delayed, updated, stale since", () => {
  const now = Date.parse("2026-12-08T20:00:00Z");
  assert.equal(freshnessChip({ now, live: true })?.text, "Live");
  assert.equal(freshnessChip({ now, at: null }), null, "no time, no chip");
  assert.equal(freshnessChip({ now, at: now - 4 * 60_000, everyMs: 300_000 })?.text, "As of 4 min ago");
  const late = freshnessChip({ now, at: now - 12 * 60_000, everyMs: 300_000 });
  assert.equal(late?.tone, "late", "past one cycle: amber");
  assert.equal(late?.text, "Late: as of 12 min ago");
  assert.equal(freshnessChip({ now, at: now - 15 * 60_000, everyMs: 300_000 })?.tone, "late", "exactly three cycles is still amber");
  assert.equal(freshnessChip({ now, at: now - 4 * 60_000, everyMs: 300_000, delayMin: 15 })?.text, "Delayed 15 min");
  const stale = freshnessChip({ now, at: Date.parse("2026-12-08T19:05:00Z"), everyMs: 5 * 60_000 });
  assert.equal(stale?.tone, "stale");
  assert.equal(stale?.text, "Stale since 2:05 PM", "New York time");
  assert.equal(freshnessChip({ now, at: now - 3 * 3600_000 })?.text, "As of 3 h ago", "no cycle given: never called stale");
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { SPIKE_KINDS, spikeAt, spikeVerdict, type VolBar } from "./volume.ts";

/** Thirty quiet sessions that wobble by half a percent on a million shares, then one last bar. */
function history(last: VolBar): VolBar[] {
  const bars: VolBar[] = [];
  let c = 100;
  for (let i = 0; i < 30; i++) {
    c *= i % 2 ? 1.005 : 0.995;
    bars.push({ c, h: c * 1.003, l: c * 0.997, v: 1_000_000 });
  }
  bars.push(last);
  return bars;
}
const kindsOf = (bars: VolBar[]) => {
  const day = spikeAt(bars, bars.length - 1)!;
  return SPIKE_KINDS.filter((kind) => kind.is(day)).map((kind) => kind.id);
};

test("a jump on five times the volume that closes at its high", () => {
  const bars = history({ c: 106, h: 106, l: 101, v: 5_000_000 });
  const day = spikeAt(bars, bars.length - 1)!;
  assert.ok(Math.abs(day.volumeRatio - 5) < 1e-9);
  assert.ok(day.z > 2);
  assert.equal(day.closeAt, 1);
  assert.deepEqual(kindsOf(bars), ["up", "up-strong"]);
});

test("the same jump that faded, and one on ordinary volume", () => {
  assert.deepEqual(kindsOf(history({ c: 103, h: 108, l: 101, v: 5_000_000 })), ["up", "up-faded"]);
  assert.deepEqual(kindsOf(history({ c: 106, h: 106, l: 101, v: 1_200_000 })), ["up-quiet"]);
});

test("a drop that closed at its low, and heavy volume with no move", () => {
  assert.deepEqual(kindsOf(history({ c: 94, h: 99, l: 94, v: 4_000_000 })), ["down", "down-weak"]);
  const flat = history({ c: 99.6, h: 100.5, l: 99, v: 4_000_000 });
  assert.deepEqual(kindsOf(flat), ["churn"]);
});

test("short history gives no reading, and a verdict needs both halves", () => {
  assert.equal(spikeAt(history({ c: 106, h: 106, l: 101, v: 5e6 }), 10), null);
  const s = (t: number, n = 200) => ({ n, mean: 0, t, kept: 0 });
  assert.equal(spikeVerdict(1, s(2.5), s(2.1)), "carries on");
  assert.equal(spikeVerdict(-1, s(-2.5), s(-2.1)), "carries on");
  assert.equal(spikeVerdict(1, s(-2.5), s(-2.1)), "gives back");
  assert.equal(spikeVerdict(1, s(2.5), s(0.4)), "no pattern");
  assert.equal(spikeVerdict(1, s(2.5, 10), s(2.5)), "too few");
});

test("the study's size floor is the 400th largest market value (audit M14)", async () => {
  const { STUDY_SIZE, studyFloorOf } = await import("./volume.ts");
  assert.equal(STUDY_SIZE, 400);
  const caps = Array.from({ length: 500 }, (_, k) => 1000 + k);
  assert.equal(studyFloorOf(caps), 1000 + 500 - 400);
  assert.equal(studyFloorOf([...caps, NaN, 0, -1]), 1100, "missing values are ignored");
  assert.equal(studyFloorOf(caps.slice(0, 399)), null);
});

test("the One session on view falls back to the kept history when the kept previous list is empty or missing", async () => {
  const { pickPreviousSpikeList } = await import("./volume.ts");
  const history = { days: { "2026-12-22": [["AAA", ["up"]]], "2026-12-23": [["BBB", ["down"]], ["CCC", ["up"]]], "2026-12-24": [], "2026-12-26": [["ZZZ", ["up"]]] } } as const;
  // A kept previous list with rows from an earlier session wins.
  assert.deepEqual(pickPreviousSpikeList("2026-12-26", { day: "2026-12-24", rows: [{ symbol: "QQQ" }] }, history), { day: "2026-12-24", source: "prev", symbols: ["QQQ"] });
  // An empty kept list (the blank-tab case) falls back to the newest earlier session with rows, skipping empty days.
  assert.deepEqual(pickPreviousSpikeList("2026-12-26", { day: "2026-12-24", rows: [] }, history), { day: "2026-12-23", source: "history", symbols: ["BBB", "CCC"] });
  // Missing kept list, and a kept list from the same session, also fall back.
  assert.equal(pickPreviousSpikeList("2026-12-26", null, history)?.day, "2026-12-23");
  assert.equal(pickPreviousSpikeList("2026-12-26", { day: "2026-12-26", rows: [{ symbol: "ZZZ" }] }, history)?.day, "2026-12-23");
  // Nothing earlier with rows: null, and the page says so in words.
  assert.equal(pickPreviousSpikeList("2026-12-22", null, history), null);
  assert.equal(pickPreviousSpikeList("2026-12-26", null, null), null);
});

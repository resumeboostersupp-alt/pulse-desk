// dataaudit6 (owner 2026-12-14: "Run a third one also on data and formulas"). A third builder tries to BREAK what
// dataaudit4 and dataaudit5 fixed and picks up what they left open. Failing-first tests, one per finding
// (~/.config/pulse-desk/research/dataaudit6-findings.md, copied into research/ on delivery).
import { test } from "node:test";
import assert from "node:assert/strict";
import { splitFactorAfter } from "./split-after.ts";
import { tradeReadDay } from "./split-after.ts";
import { nyTallyDay } from "./squeeze-day.ts";
import { foreignNote } from "./short-interest.ts";

test("G1 (break D6): one split stored by two sources a day apart is one split, not two", () => {
  // Marketstack stores the ex-date; the Dividends tab's Yahoo split is stamped from a timestamp. Should the two days
  // differ by one, the product would square the factor (a 2-for-1 read as 4: "since the trade" off by half).
  const splits = [
    { day: "2026-12-10", factor: 2 },
    { day: "2026-12-11", factor: 2 },
  ];
  assert.equal(splitFactorAfter(splits, "2026-12-01", "2026-12-14"), 2);
  // Two real splits months apart both count.
  assert.equal(splitFactorAfter([{ day: "2026-03-02", factor: 2 }, { day: "2026-09-01", factor: 2 }], "2026-01-05", "2026-12-14"), 4);
  // Different factors on neighbouring days are different events.
  assert.equal(splitFactorAfter([{ day: "2026-12-10", factor: 2 }, { day: "2026-12-11", factor: 3 }], "2026-12-01", "2026-12-14"), 6);
});

test("G2 (D6 left open): each stored price's basis day is the day that column was read, not the row's last pricing", () => {
  // px_trade read 12-01, the row priced again 12-20 (px_disclosed filled): a split on 12-10 applies to px_trade.
  assert.equal(tradeReadDay("2026-12-01T21:00:00Z", "2026-12-20T21:00:00Z"), "2026-12-01");
  // A row priced before the column existed falls back to priced_at (the old rule).
  assert.equal(tradeReadDay(null, "2026-12-20T21:00:00Z"), "2026-12-20");
  // New York day, not UTC: 01:00Z on 12-02 is the evening of 12-01 in New York.
  assert.equal(tradeReadDay("2026-12-02T01:00:00Z", null), "2026-12-01");
  assert.equal(tradeReadDay(null, null), null);
});

test("G3 (dataaudit5 note for models6): the squeeze tallies' 'as of' day is the New York day", () => {
  // 02:00Z on 12-15 is 21:00 on 12-14 in New York: the tally said 'as of Dec 15' for five hours every evening.
  assert.equal(nyTallyDay(new Date("2026-12-15T02:00:00Z")), "2026-12-14");
  assert.equal(nyTallyDay(new Date("2026-12-15T15:00:00Z")), "2026-12-15");
  // Summer time: 03:30Z on 07-01 is 23:30 on 06-30 in New York.
  assert.equal(nyTallyDay(new Date("2027-07-01T03:30:00Z")), "2027-06-30");
});

test("G4 (M21): a foreign filer's short interest says it counts US venues only", () => {
  assert.match(foreignNote(true) ?? "", /US brokers/);
  assert.equal(foreignNote(false), null);
});

test("G5b (M32): the Options lead says 'today' only for the current or last closed session's chains", async () => {
  const { flowIsCurrent } = await import("./options-flow.ts");
  // Monday 12-14 16:00Z (11:00 New York, session open): Friday 12-11's chains are the last closed session's: current.
  assert.equal(flowIsCurrent("2026-12-11", Date.parse("2026-12-14T16:00:00Z")), true);
  assert.equal(flowIsCurrent("2026-12-14", Date.parse("2026-12-14T16:00:00Z")), true);
  // The reader stopped on 12-08 (a Nasdaq refusal): the rows are 12-08's, not today's.
  assert.equal(flowIsCurrent("2026-12-08", Date.parse("2026-12-14T16:00:00Z")), false);
});

test("G6 (dataaudit4 inventory: spikes ratio not re-derivable): the check re-derives a stored spike row", async () => {
  const { checkAnswer } = await import("./accuracy-check.ts");
  const good = { symbol: "ABC", ret1: 0.12, z: 3.1, volumeRatio: 4, closeAt: 0.9, close: 10, kinds: ["up", "up-strong"], volume: 4_000_000, avgVolume: 1_000_000 };
  const tally: Record<string, number> = {};
  assert.deepEqual(checkAnswer({ rows: [good] }, Date.now(), tally).filter((f) => f.rule === "spike"), []);
  assert.equal(tally.spike, 1);
  const bad = checkAnswer({ rows: [{ ...good, volumeRatio: 5 }, { ...good, symbol: "DEF", kinds: ["up-faded"] }, { ...good, symbol: "GHI", ret1: -0.12 }] }, Date.now()).filter((f) => f.rule === "spike");
  assert.equal(bad.length, 3);
});

test("G7 (break D9): signedFixed never writes '-NaN' or '+Infinity'", async () => {
  const { signedFixed } = await import("./signed-text.ts");
  assert.equal(signedFixed(Number.NaN, 1), "–");
  assert.equal(signedFixed(Number.POSITIVE_INFINITY, 1), "–");
  assert.equal(signedFixed(-0.05, 1), "-0.1");
  assert.equal(signedFixed(-0.04, 1), "0.0");
});

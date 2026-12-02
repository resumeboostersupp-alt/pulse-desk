import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MORTGAGE_FIT } from "./mortgage-fit.ts";
import { chanceAbove, crowdMid, eventBrier, inWriteWindow, mortgageLedgerRow, mortgageRungChances, predictRate, surveyWeek, tenYearChange, type TreasuryClose } from "./mortgage-model.ts";

// Tuesday 2026-12-08 20:30 UTC: inside the registered write window.
const NOW = Date.parse("2026-12-08T20:30:00Z");
const CLOSES_AT = Date.parse("2026-12-10T15:00:00Z");
const LAST = { date: "2026-12-03", rate30: 7.0 };
const closes: TreasuryClose[] = [
  { date: "2026-11-30", y10: 4.0 },
  { date: "2026-12-01", y10: 4.1 },
  { date: "2026-12-02", y10: 4.2 },
  { date: "2026-12-07", y10: 4.3 },
  { date: "2026-12-08", y10: 4.4 },
];

test("the typed fit mirrors the frozen JSON exactly", () => {
  const json = JSON.parse(readFileSync(new URL("../../research/frozen/mortgage-treasury-fit.json", import.meta.url), "utf8"));
  assert.equal(MORTGAGE_FIT.fitVersion, json.fitVersion);
  assert.equal(MORTGAGE_FIT.beta, json.beta);
  assert.equal(MORTGAGE_FIT.intercept, json.intercept);
  assert.equal(MORTGAGE_FIT.n, json.n);
  assert.deepEqual([...MORTGAGE_FIT.residuals], json.residuals);
  assert.equal(MORTGAGE_FIT.residuals.length, MORTGAGE_FIT.n);
});

test("write window is Tuesday 20:00 to 21:00 UTC only", () => {
  assert.equal(inWriteWindow(Date.parse("2026-12-08T20:00:00Z")), true);
  assert.equal(inWriteWindow(Date.parse("2026-12-08T20:59:59Z")), true);
  assert.equal(inWriteWindow(Date.parse("2026-12-08T21:00:00Z")), false);
  assert.equal(inWriteWindow(Date.parse("2026-12-08T19:59:59Z")), false);
  assert.equal(inWriteWindow(Date.parse("2026-12-09T20:30:00Z")), false);
});

test("survey week and the 10-year change use last week's Mon-Wed and this week's Mon-Tue", () => {
  assert.deepEqual(surveyWeek(NOW), { monday: "2026-12-07", tuesday: "2026-12-08", thursday: "2026-12-10", lastMonday: "2026-11-30" });
  const t = tenYearChange(closes, "2026-12-07")!;
  assert.equal(t.dT, 0.25); // 4.35 - 4.10
  // A Monday holiday drops out of the mean.
  const t2 = tenYearChange(closes.filter((c) => c.date !== "2026-12-07"), "2026-12-07")!;
  assert.equal(t2.dT, 0.3);
});

test("predicted rate is last rate plus beta times the change", () => {
  assert.ok(Math.abs(predictRate(7, 0.25) - (7 + MORTGAGE_FIT.beta * 0.25)) < 1e-12);
});

test("chances fall as the rung rises, never reach 0 or 1, and strict vs at-or-above differ only at ties", () => {
  const p = predictRate(7, 0.25);
  const levels = [6.5, 6.9, 7.0, 7.1, 7.2, 7.3, 7.6];
  const cs = levels.map((l) => chanceAbove(p, l));
  for (let i = 1; i < cs.length; i++) assert.ok(cs[i] <= cs[i - 1]);
  const floor = Math.round((1 / (MORTGAGE_FIT.n + 1)) * 1000) / 1000;
  assert.ok(cs[cs.length - 1] >= floor && cs[0] <= 1 - floor);
  assert.ok(chanceAbove(p, 7.15, MORTGAGE_FIT, false) >= chanceAbove(p, 7.15, MORTGAGE_FIT, true));
});

test("rung chances need last week's survey, this Tuesday's close, and 12 hours to the close", () => {
  const ok = mortgageRungChances({ lastPmms: LAST, closes, rungs: [{ level: 7.1 }, { level: 7.2 }], now: NOW, closesAt: CLOSES_AT });
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.rungs.length, 2);
    assert.equal(ok.fitVersion, MORTGAGE_FIT.fitVersion);
    assert.equal(ok.inputs.thisWindow.length, 2);
  }
  const noTue = mortgageRungChances({ lastPmms: LAST, closes: closes.filter((c) => c.date !== "2026-12-08"), rungs: [{ level: 7 }], now: NOW, closesAt: CLOSES_AT });
  assert.equal(noTue.ok, false);
  const stale = mortgageRungChances({ lastPmms: { date: "2026-11-25", rate30: 7 }, closes, rungs: [{ level: 7 }], now: NOW, closesAt: CLOSES_AT });
  assert.equal(stale.ok, false);
  const late = mortgageRungChances({ lastPmms: LAST, closes, rungs: [{ level: 7 }], now: NOW, closesAt: NOW + 11 * 3600000 });
  assert.equal(late.ok, false);
  const noLastWeek = mortgageRungChances({ lastPmms: LAST, closes: closes.slice(3), rungs: [{ level: 7 }], now: NOW, closesAt: CLOSES_AT });
  assert.equal(noLastWeek.ok, false);
  // A missing or broken survey rate, or a rung with no level, gives no chance rather than a confident floor.
  const nanRate = mortgageRungChances({ lastPmms: { date: "2026-12-03", rate30: NaN }, closes, rungs: [{ level: 7 }], now: NOW, closesAt: CLOSES_AT });
  assert.equal(nanRate.ok, false);
  const nanLevel = mortgageRungChances({ lastPmms: LAST, closes, rungs: [{ level: NaN }], now: NOW, closesAt: CLOSES_AT });
  assert.equal(nanLevel.ok, false);
});

test("ledger row carries rung, crowd mid, our chance, inputs and fit version", () => {
  const row = mortgageLedgerRow({
    eventTicker: "EVENT-TEST",
    crowd: [
      { ticker: "R1", level: 7.1, strict: true, bid: 0.4, ask: 0.46 },
      { ticker: "R2", level: 7.2, strict: true, bid: null, ask: 0.2 },
    ],
    lastPmms: LAST,
    closes,
    now: NOW,
    closesAt: CLOSES_AT,
  });
  assert.equal(row.inWindow, true);
  assert.equal(row.fitVersion, MORTGAGE_FIT.fitVersion);
  assert.equal(row.surveyThursday, "2026-12-10");
  assert.equal(row.rungs[0].crowdMid, 0.43);
  assert.equal(row.rungs[1].crowdMid, null);
  assert.ok(row.rungs.every((r) => typeof r.ours === "number"));
  assert.equal(row.reason, null);
  assert.ok(row.inputs && row.inputs.thisWindow.length === 2);
  const bad = mortgageLedgerRow({ eventTicker: "E", crowd: [{ ticker: "R1", level: 7, strict: true, bid: 0.5, ask: 0.6 }], lastPmms: LAST, closes: [], now: NOW, closesAt: CLOSES_AT });
  assert.equal(bad.rungs[0].ours, null);
  assert.ok(bad.reason);
});

test("crowd mid and event Brier arithmetic", () => {
  assert.equal(crowdMid(0.3, 0.2), null);
  assert.ok(Math.abs(eventBrier([{ level: 7, strict: true, p: 0.8 }, { level: 7.1, strict: true, p: 0.2 }], 7.05) - 0.04) < 1e-12);
  assert.equal(eventBrier([{ level: 7, strict: true, p: 1 }], 7.0), 1);
  assert.equal(eventBrier([{ level: 7, strict: false, p: 1 }], 7.0), 0);
});

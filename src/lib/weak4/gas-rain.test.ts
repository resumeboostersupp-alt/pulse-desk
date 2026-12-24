// weak4: the gas (RBOB) and monthly rain challengers (register 2026-12-24-weak4-gas-rbob-forward, -rain-month-forward).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { GAS_FIT } from "../gas-fit.ts";
import { errorCdf } from "../gas-model.ts";
import { gasChallenger, levelOfLabel, storedRbob } from "./gas-rbob.ts";
import { daysLeft, gammaP, rainChallenger, rainStrike } from "./rain-month.ts";

const DAY = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
// A write 2 days after a weekly figure; the question settles 5 days after the figure. Dates follow the clock.
const monday = Date.UTC(2031, 0, 6);
const writeAt = monday + 2 * DAY + 3600_000;
const weekly = [{ d: iso(monday - 7 * DAY), v: 3.0 }, { d: iso(monday), v: 3.1 }, { d: iso(monday + 7 * DAY), v: 9.9 }];
const rbob = { price: 2.2, w1: 0.1, lastAt: writeAt - 3600_000 };

test("gas: the frozen fit's centre with the stored anchor and RBOB's week, against the anchor-only baseline", () => {
  const r = gasChallenger([3.1, 3.2], iso(monday + 5 * DAY), weekly, rbob, writeAt);
  assert.equal(r.why, null);
  const out = r.byLevel.get(3.1)!;
  assert.equal(out.gasAnchor, 3.1, "the figure dated after the write is never used");
  const rbobWeek = 2.2 - 2.2 / 1.1;
  const centre = 3.1 + (5 / 7) * (GAS_FIT.a * 0.1 + GAS_FIT.b * rbobWeek);
  assert.ok(Math.abs(out.gasCentre - centre) < 1e-4);
  assert.ok(Math.abs(out.oursGas - (1 - errorCdf(3.1 - centre, 5))) < 1e-5);
  assert.ok(Math.abs(out.baseGas - (1 - errorCdf(0, 5))) < 1e-5);
  assert.ok(out.oursGas > out.baseGas, "rising retail and wholesale lift the chance above the anchor");
});

test("gas: silent with an old anchor, an old or later RBOB read, or a settle day out of 1 to 7 days", () => {
  assert.match(gasChallenger([3.1], iso(monday + 5 * DAY), weekly, rbob, monday + 10 * DAY).why!, /too old|not 1 to 7/);
  assert.equal(gasChallenger([3.1], iso(monday + 5 * DAY), weekly, { ...rbob, lastAt: writeAt + 1 }, writeAt).why, "the RBOB read is too old or after the write");
  assert.equal(gasChallenger([3.1], iso(monday + 9 * DAY), weekly, rbob, writeAt).why, "the settle day is not 1 to 7 days after the weekly figure");
  assert.equal(gasChallenger([3.1], iso(monday + 5 * DAY), [], rbob, writeAt).why, "no stored weekly retail figure");
  assert.equal(gasChallenger([3.1], iso(monday + 5 * DAY), weekly, null, writeAt).why, "no stored RBOB read");
});

test("gas: labels to strikes and the stored feed's shape", () => {
  assert.equal(levelOfLabel("Above $3.05", [3.0, 3.05]), 3.05);
  assert.equal(levelOfLabel("Above $3.07", [3.0, 3.05]), null);
  assert.deepEqual(storedRbob({ at: 1, data: { rows: [{ id: "CL", changes: { price: 70 } }, { id: "RB", changes: { price: 2.1, w1: -0.02, lastAt: 5 } }] } }), { price: 2.1, w1: -0.02, lastAt: 5 });
  assert.equal(storedRbob(null), null);
});

test("rain: gamma tail, strikes and days left", () => {
  // Shape 1 is the exponential: P(1, x) = 1 - e^-x.
  assert.ok(Math.abs(gammaP(1, 2) - (1 - Math.exp(-2))) < 1e-9);
  assert.ok(Math.abs(gammaP(0.6, 0.3) + (1 - gammaP(0.6, 0.3)) - 1) < 1e-12);
  assert.ok(gammaP(0.6, 5) > 0.99 && gammaP(0.6, 5) < 1);
  assert.deepEqual(rainStrike("Above 2 inches"), { x: 2, above: true });
  assert.deepEqual(rainStrike("Below 1.5 inches"), { x: 1.5, above: false });
  assert.equal(daysLeft("2031-01-24", "2031-02-01"), 7);
});

test("rain: speaks only when the grid reaches the month's end; past the line is all but sure", () => {
  const rows = [{ ticker: "R1", label: "Above 1 inches" }, { ticker: "R2", label: "Above 3 inches" }, { ticker: "R0", label: "No number" }];
  const r = rainChallenger(rows, { soFar: 1.2, through: "2031-01-25", extra: 0.5, nextMonth: "2031-02-01" });
  assert.equal(r.byTicker.get("R1")!.oursRain, 0.99);
  const p2 = r.byTicker.get("R2")!.oursRain;
  assert.ok(p2 > 0.01 && p2 < 0.2, String(p2));
  assert.equal(r.byTicker.has("R0"), false);
  assert.equal(rainChallenger(rows, { soFar: 0.2, through: "2031-01-10", extra: 0.5, nextMonth: "2031-02-01" }).why, "the grid does not reach the month's end");
  assert.equal(rainChallenger(rows, null).why, "no rain so far or no grid figure");
});

test("price-free: the gas and rain challengers never read the exchange price", () => {
  for (const f of ["gas-rbob.ts", "rain-month.ts"]) {
    const src = readFileSync(new URL(`./${f}`, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    // "price" here is the RBOB future's own level, an input, never the question's exchange price.
    assert.doesNotMatch(src, /\bcrowd\b|\bquoted\b|yes_bid|yes_ask|last_price|kalshi|polymarket/i, f);
  }
});

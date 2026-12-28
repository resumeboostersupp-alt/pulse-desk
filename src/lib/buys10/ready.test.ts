// buys10: when the quality and value test may score. node --experimental-strip-types --test src/lib/buys10/ready.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { boundOf, readyToScore, smallestGain } from "./ready.ts";

const full = { source: "filing_history", exported: 4300, dry: { requestsLeft: 0, companiesHeld: 4250, companiesWithNone: 50, bytes: 1, capBytes: 2 }, trigger: true };

test("a full history with the registered trigger met may score", () => assert.deepEqual(readyToScore(full), { go: true, why: [] }));

test("anything short of it refuses and says why", () => {
  const why = (x: object) => { const r = readyToScore({ ...full, ...x }); assert.equal(r.go, false); assert.equal(r.why.length, 1); return r.why[0]; };
  assert.match(why({ dry: { ...full.dry, requestsLeft: 1500 } }), /still loading: 1,500 of 5,800/);
  assert.match(why({ dry: { ...full.dry, requestsLeft: 44 } }), /still loading/);
  assert.match(why({ exported: 4000 }), /holds 4,000 of 4,300/);
  assert.match(why({ dry: null }), /count is missing/);
  assert.match(why({ dry: { ...full.dry, bytes: 3 } }), /size cap/);
  assert.match(why({ trigger: false }), /under half/);
  assert.match(why({ source: "filings export (2018 on, no levels)" }), /not in the export/);
  assert.equal(readyToScore({ ...full, dry: { ...full.dry, requestsLeft: 43 } }).go, true, "one in a hundred may wait");
});

test("the smallest gain a cell could see grows with its spread, and the register-wide bar asks for more", () => {
  const s = smallestGain({ blocks: 16, mean: -0.008348, t: -0.8139 })!; // buys2's revenue rule against SPY, 120 sessions
  assert.ok(Math.abs(s.se - 0.010257) < 1e-5);
  assert.ok(s.atT2 > 0.029 && s.atT2 < 0.0295, String(s.atT2));
  assert.ok(s.atRegisterBar > 0.058 && s.atRegisterBar < 0.063, String(s.atRegisterBar));
  assert.equal(smallestGain({ blocks: 2, mean: 0.1, t: 1 }), null);
});

test("the failed-companies bound is buys3's own arithmetic", () => {
  // research/buys3/bound.json, "BUY, liquid companies", 120 sessions
  const b = boundOf(120, -0.00416, 0.009463, 0.053686, 0.005, { gone: 0.044717, goneOrNext250: 0.122409 })!;
  const near = (a: number | null, x: number) => assert.ok(a != null && Math.abs(a - x) < 2e-5, `${a} is not ${x}`);
  near(b.vsSpyIfAllLost, -0.051315); near(b.vsSpyIfLost30, -0.020013); near(b.vsSpyIfBoughtUp25, 0.004581);
  near(b.vsOthersWorst, -0.037269); near(b.vsOthersBest, 0.056195);
  assert.ok(Math.abs(b.gapGoneAtTimesOthersRate! - 1.2025) < 1e-3);
});

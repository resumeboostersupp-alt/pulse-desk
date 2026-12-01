import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { atStake, cashEarned, datesIn, ruleFlags, rulesDiffer, walkPair } from "./gap-math.ts";

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not ${b}`);

const free = (levels: Array<[number, number]>) => ({ levels: levels.map(([price, size]) => ({ price, size })), rate: 0, roundUp: false });

describe("walkPair", () => {
  it("buys only while a pair costs under a dollar", () => {
    const walk = walkPair(free([[0.4, 100], [0.45, 100], [0.6, 100]]), free([[0.5, 150], [0.56, 100]]));
    // 100 at 0.40+0.50, 50 at 0.45+0.50; the next pair would cost 0.45+0.56 = 1.01.
    assert.equal(walk.pairs, 150);
    near(walk.outlay, 100 * 0.9 + 50 * 0.95);
    near(walk.profit, 10 + 2.5);
  });

  it("finds nothing when the top of both books already costs a dollar", () => {
    assert.equal(walkPair(free([[0.5, 10]]), free([[0.5, 10]])).pairs, 0);
  });

  it("takes both fees off, rounding Kalshi's up to the cent", () => {
    const kalshi = { levels: [{ price: 0.5, size: 10 }], rate: 0.07, roundUp: true };
    const poly = { levels: [{ price: 0.45, size: 10 }], rate: 0.05, roundUp: false };
    const walk = walkPair(kalshi, poly);
    // Kalshi: 0.07 × 0.25 × 10 = 0.175, rounded up to 0.18. Polymarket: 0.05 × 0.45 × 0.55 × 10 = 0.12375.
    near(walk.fees, 0.18 + 0.12375);
    near(walk.profit, 10 * 0.05 - 0.30375);
  });

  it("drops a gap the fees eat", () => {
    const kalshi = { levels: [{ price: 0.5, size: 10 }], rate: 0.07, roundUp: true };
    assert.equal(walkPair(kalshi, free([[0.49, 10]])).pairs, 0);
  });

  it("never reports a profit on books with no gap, whatever their shape", () => {
    let seed = 7;
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let n = 0; n < 200; n++) {
      const mid = 0.1 + 0.8 * rand();
      const yes = free(Array.from({ length: 5 }, (_, i) => [Math.min(0.99, mid + 0.001 + i * 0.01 * rand()), 1 + Math.floor(500 * rand())] as [number, number]));
      const no = free(Array.from({ length: 5 }, (_, i) => [Math.min(0.99, 1 - mid + i * 0.01 * rand()), 1 + Math.floor(500 * rand())] as [number, number]));
      assert.equal(walkPair(yes, no).profit, 0);
    }
  });
});

describe("atStake", () => {
  const steps = [{ pairs: 100, outlay: 90, profit: 10 }, { pairs: 150, outlay: 137.5, profit: 12.5 }];
  it("reads along the stretch the money runs out in", () => {
    near(atStake(steps, 45).profit, 5);
    near(atStake(steps, 90).profit, 10);
    near(atStake(steps, 113.75).profit, 11.25);
  });
  it("stops at what the books hold", () => {
    assert.deepEqual(atStake(steps, 10000), steps[1]);
  });
});

describe("cashEarned", () => {
  it("compounds yearly", () => {
    near(cashEarned(1000, 0.04, 2), 81.6);
    assert.equal(cashEarned(1000, 0.04, 0), 0);
  });
});

describe("rules", () => {
  it("reads dates however they are written", () => {
    assert.deepEqual(datesIn("by December 31, 2026, 11:59 PM ET, or 1 Jan 2027; see 2027-03-05."), ["2026-12-31", "2027-01-01", "2027-03-05"]);
  });
  it("flags far-apart closes, and sets aside rules that name different last dates", () => {
    assert.equal(ruleFlags({ rules: "before Jan 1, 2027", closes: "2027-01-01" }, { rules: "by December 31, 2027", closes: "2027-12-31" }).length, 1);
    assert.match(rulesDiffer("before Jan 1, 2027", "by December 31, 2027") ?? "", /2027-01-01.*2027-12-31/);
    assert.equal(rulesDiffer("by Dec 31, 2026", "by December 31, 2026, 11:59 PM"), null);
    assert.equal(rulesDiffer("no date here", "by December 31, 2026"), null);
  });
  it("says nothing when nothing differs", () => {
    assert.deepEqual(ruleFlags({ rules: "by Dec 31, 2026", closes: "2026-12-31" }, { rules: "by December 31, 2026", closes: "2026-12-31" }), []);
  });
});

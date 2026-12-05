// The challenge's yardstick over missed sessions (audit C2) and dividends paid to the account (audit C3).
import assert from "node:assert/strict";
import { test } from "node:test";
import { benchGrowth, CHALLENGE_START, creditDistributions, mark, openAccount, rebalance, type Account } from "./challenge.ts";

const near = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} vs ${b}`);

function opened(): Account {
  const prices = new Map([["F", 100]]);
  return mark(rebalance(openAccount("2026-12-01"), [{ symbol: "F", name: "Fund" }], prices, "2026-12-01", "2026-11"), prices, "2026-12-01", null);
}

test("benchGrowth compounds each session after the last mark once, through the mark day", () => {
  const moves = [
    { day: "2026-12-01", move: 0.5 }, // the last mark's own session: not counted again
    { day: "2026-12-02", move: 0.01 },
    { day: "2026-12-03", move: 0.02 },
    { day: "2026-12-03", move: 0.02 }, // a repeat is counted once
    { day: "2026-12-04", move: -0.03 }, // after the mark day: not counted
  ];
  near(benchGrowth(moves, "2026-12-01", "2026-12-03")!, 1.01 * 1.02);
  assert.equal(benchGrowth(moves, "2026-12-04", "2026-12-05"), null);
});

test("a missed session still moves the yardstick: Wednesday's mark after a missed Tuesday counts both days", () => {
  const account = opened();
  assert.equal(account.history[0].bench, CHALLENGE_START);
  const moves = [
    { day: "2026-12-01", move: 0 },
    { day: "2026-12-02", move: 0.02 }, // Tuesday, missed by the collector
    { day: "2026-12-03", move: 0.01 }, // Wednesday
  ];
  const next = mark(account, new Map([["F", 103.02]]), "2026-12-03", moves);
  near(next.history.at(-1)!.bench!, CHALLENGE_START * 1.02 * 1.01);
  // The old one-day form would have moved it by Wednesday's move only.
  const old = mark(account, new Map([["F", 103.02]]), "2026-12-03", 0.01);
  near(old.history.at(-1)!.bench!, CHALLENGE_START * 1.01);
});

test("re-marking the same day replaces the point without compounding twice", () => {
  const account = opened();
  const moves = [{ day: "2026-12-02", move: 0.02 }];
  const once = mark(account, new Map([["F", 102]]), "2026-12-02", moves);
  const twice = mark(once, new Map([["F", 102]]), "2026-12-02", moves);
  assert.equal(twice.history.length, 2);
  near(twice.history.at(-1)!.bench!, CHALLENGE_START * 1.02);
});

test("a dividend on the ex-date is paid into cash, so the account keeps it like the yardstick does", () => {
  const account = opened();
  const shares = account.positions[0].shares;
  // On the ex-date the price falls by the $1 payout.
  const paid = creditDistributions(account, [{ symbol: "F", day: "2026-12-02", perShare: 1 }], "2026-12-02");
  near(paid.cash, account.cash + shares);
  const valued = mark(paid, new Map([["F", 99]]), "2026-12-02", [{ day: "2026-12-02", move: 0 }]);
  near(valued.history.at(-1)!.value, account.history[0].value);
  assert.match(paid.log!.at(-1)!.text, /dividends from F/);
});

test("a payout is not paid twice, nor for a fund not held, nor for an ex-date before the last mark", () => {
  const account = opened();
  const payouts = [
    { symbol: "F", day: "2026-12-01", perShare: 1 }, // on the last mark's day: already in that close
    { symbol: "G", day: "2026-12-02", perShare: 1 }, // not held
    { symbol: "F", day: "2026-12-03", perShare: 0.5 },
    { symbol: "F", day: "2026-12-03", perShare: 0.5 }, // repeat
  ];
  const paid = creditDistributions(account, payouts, "2026-12-03");
  near(paid.cash - account.cash, account.positions[0].shares * 0.5);
  const marked = mark(paid, new Map([["F", 99.5]]), "2026-12-03", []);
  assert.equal(creditDistributions(marked, payouts, "2026-12-03"), marked);
});

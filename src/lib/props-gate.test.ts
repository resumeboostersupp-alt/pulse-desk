import assert from "node:assert/strict";
import { test } from "node:test";
import { B_CAP, DECIDE_AT_SUPER_BOWL, DECIDE_EXTENDED, SHUFFLES, chooseNearEven, decideGate, fitB, inputShufflePlacebo, nextProbe, phaseOf, quoteAt, stacked, type Quote } from "./props-gate.ts";
import { rng } from "./props-score.ts";

test("the stack: b = 0 is the crowd, b = 1 is the model", () => {
  assert.ok(Math.abs(stacked(0.6, 0.3, 0) - 0.6) < 1e-12);
  assert.ok(Math.abs(stacked(0.6, 0.3, 1) - 0.3) < 1e-9);
  const half = stacked(0.6, 0.3, 0.5);
  assert.ok(half < 0.6 && half > 0.3);
});

test("b is fitted by log loss, never below 0 or above the 0.5 cap", () => {
  const r = rng(11);
  const useless = Array.from({ length: 2000 }, () => {
    const crowd = 0.3 + 0.4 * r();
    return { crowd, model: r(), yes: r() < crowd };
  });
  assert.ok(fitB(useless) < 0.1);
  const oracle = Array.from({ length: 2000 }, () => {
    const truth = r();
    return { crowd: 0.5, model: truth, yes: r() < truth };
  });
  assert.equal(fitB(oracle), B_CAP);
  assert.equal(fitB([]), 0);
});

const q = (mid: number, w = 0.04): Quote => ({ bid: mid - w / 2, ask: mid + w / 2 });

/** Runs the bisection against a whole ladder and returns the rungs read and the choice. */
function search(ladder: Quote[]) {
  const probed: Array<Quote | undefined> = ladder.map(() => undefined);
  let reads = 0;
  for (let i = nextProbe(ladder.length, probed); i != null; i = nextProbe(ladder.length, probed)) {
    probed[i] = ladder[i];
    reads += 1;
  }
  return { reads, pick: chooseNearEven(ladder.map((_, i) => 10 * (i + 1)), probed) };
}

test("the near-even rung is found by bisection, as if every rung were read", () => {
  const mids = [0.97, 0.9, 0.82, 0.7, 0.58, 0.45, 0.33, 0.2, 0.12, 0.05];
  const { reads, pick } = search(mids.map((m) => q(m)));
  assert.equal(pick!.index, 5);
  assert.ok(reads <= 5, String(reads));
  // A wide quote at the crossing: the next usable rung on that side is read and chosen if nearer.
  const wide = mids.map((m, i) => (i === 5 ? q(m, 0.3) : q(m)));
  assert.equal(search(wide).pick!.index, 4);
  // Every quote wide: no pick (the unit is a wide-quote drop).
  assert.equal(search(mids.map((m) => q(m, 0.3))).pick, null);
  // All on one side.
  assert.equal(search([q(0.2), q(0.1)]).pick!.index, 0);
});

test("the T-6h quote is the last hourly candle closed at or before it", () => {
  const c = [
    { end_period_ts: 100, yes_bid: { close_dollars: "0.40" }, yes_ask: { close_dollars: "0.44" } },
    { end_period_ts: 200, yes_bid: { close_dollars: "0.50" }, yes_ask: { close_dollars: "0.54" } },
    { end_period_ts: 300, yes_bid: { close_dollars: "0.90" }, yes_ask: { close_dollars: "0.94" } },
  ];
  assert.deepEqual(quoteAt(c, 250), { bid: 0.5, ask: 0.54 });
  assert.equal(quoteAt(c, 50), null);
});

test("phases: LEARN weeks 9-12, EXAM from week 13, extension 2027 weeks 1-8", () => {
  assert.equal(phaseOf(2026, 9), "learn");
  assert.equal(phaseOf(2026, 12), "learn");
  assert.equal(phaseOf(2026, 13), "exam");
  assert.equal(phaseOf(2026, 21), "exam");
  assert.equal(phaseOf(2027, 8), "extension");
  assert.equal(phaseOf(2027, 9), "outside");
  assert.equal(phaseOf(2026, 8), "outside");
});

function exam(n: number, phase = "exam") {
  const r = rng(2);
  return Array.from({ length: n }, (_, i) => {
    const crowd = 0.4 + 0.2 * r();
    return { key: `k${i}`, game: `g${Math.floor(i / 10)}`, stat: (["rush", "recyds", "rec"] as const)[i % 3], player: `p${i}`, team: null, pos: null, season: 2026, week: 13, phase, crowd, wide: false, result: r() < crowd ? "yes" : "no", played: true, stackedChance: crowd as number | null, shuffledChances: Array.from({ length: SHUFFLES }, () => crowd) as number[] | null, laggedChance: crowd as number | null };
  });
}

/** Exam units where the stacked chance knows something: it leans 0.15 toward the outcome. */
function informed(n: number) {
  return exam(n).map((u) => {
    const lean = u.result === "yes" ? 0.15 : -0.15;
    return { ...u, stackedChance: u.crowd + lean };
  });
}

test("the gate decides nothing without a frozen model, and nothing before the Super Bowl", () => {
  assert.equal(decideGate({ units: exam(3000), frozen: false, now: DECIDE_EXTENDED + 1 }).verdict, "running");
  assert.equal(decideGate({ units: exam(3000), frozen: true, now: DECIDE_AT_SUPER_BOWL - 1 }).verdict, "running");
  // Short at the Super Bowl: extended, then void under 2,000.
  assert.equal(decideGate({ units: exam(1500), frozen: true, now: DECIDE_AT_SUPER_BOWL + 1 }).verdict, "running");
  assert.equal(decideGate({ units: exam(1500), frozen: true, now: DECIDE_EXTENDED + 1 }).verdict, "void");
  // A stack equal to the crowd (b = 0) ties: it does not pass.
  assert.equal(decideGate({ units: exam(2900), frozen: true, now: DECIDE_AT_SUPER_BOWL + 1 }).verdict, "did not pass");
});

test("the gate passes an informed stack, and calls it stale when the lagged inputs score as well", () => {
  const after = DECIDE_AT_SUPER_BOWL + 1;
  const good = decideGate({ units: informed(2900), frozen: true, now: after });
  assert.equal(good.verdict, "passed", good.reason);
  // The one-week-lagged inputs carry the same lean: the gain is stale, not news (and placebo (3) itself passes: void).
  const stale = decideGate({ units: informed(2900).map((u) => ({ ...u, laggedChance: u.stackedChance })), frozen: true, now: after });
  assert.equal(stale.verdict, "void");
  assert.equal(stale.placeboLag!.passed, true);
  // Placebo (2) rebuilt from shuffled inputs that still lean toward the outcome: the method is leaking, so void.
  const leaky = decideGate({ units: informed(2900).map((u) => ({ ...u, shuffledChances: Array.from({ length: SHUFFLES }, () => u.stackedChance!) })), frozen: true, now: after });
  assert.equal(leaky.verdict, "void");
  assert.equal(leaky.placeboShuffle!.ok, false);
});

test("the gate decides nothing until the model supplies placebo (2) and (3) inputs", () => {
  const after = DECIDE_AT_SUPER_BOWL + 1;
  const noShuffle = decideGate({ units: informed(2900).map((u) => ({ ...u, shuffledChances: null })), frozen: true, now: after });
  assert.equal(noShuffle.verdict, "running");
  const shortRuns = decideGate({ units: informed(2900).map((u) => ({ ...u, shuffledChances: [0.5] })), frozen: true, now: after });
  assert.equal(shortRuns.verdict, "running");
  const noLag = decideGate({ units: informed(2900).map((u) => ({ ...u, laggedChance: null })), frozen: true, now: after });
  assert.equal(noLag.verdict, "running");
  assert.equal(inputShufflePlacebo([], []), null);
});

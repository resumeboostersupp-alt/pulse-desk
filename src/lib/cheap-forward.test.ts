import test from "node:test";
import assert from "node:assert/strict";
import { armTally, baseCells, baseTally, cheapCandidates, closesAfter, decisionEnd, dueAtFor, forwardDecision, givenUp, gradeBase, gradeFlag, type BaseRecord, type FlagRecord } from "./cheap-forward.ts";

const days = (from: string, n: number) => Array.from({ length: n }, (_, k) => new Date(Date.parse(`${from}T00:00:00Z`) + k * 86400000).toISOString().slice(0, 10));

test("due and give-up dates", () => {
  assert.equal(dueAtFor("2026-12-02"), "2027-01-06T21:30:00.000Z");
  assert.equal(givenUp("2026-01-01", new Date("2026-04-30T12:00:00Z")), false);
  assert.equal(givenUp("2026-01-01", new Date("2026-05-02T12:00:00Z")), true);
});

test("a flag is graded only on closes after its day, once 20 exist", () => {
  const d = days("2026-12-01", 22);
  const series = { days: d, closes: d.map((_, k) => (k === 10 ? 13 : 10)) };
  assert.deepEqual(closesAfter(series, d[0]).length, 21);
  const o = gradeFlag(d[0], 10, series)!;
  assert.equal(o.jump, true);
  assert.equal(o.drop, false);
  assert.equal(gradeFlag(d[5], 10, series), null, "only 16 closes after");
  assert.equal(gradeFlag(d[0], 10, undefined), null);
});

test("the base is graded when the market has 20 later sessions; a stock without prices is missing", () => {
  const d = days("2026-12-01", 21);
  const series = new Map([
    ["UP", { days: d, closes: d.map((_, k) => (k === 3 ? 7 : 5)) }],
    ["DN", { days: d, closes: d.map((_, k) => (k === 20 ? 3 : 5)) }],
  ]);
  const agg = gradeBase(d[0], [["UP", 5], ["DN", 5], ["GONE", 5]], series)!;
  assert.equal(agg.n, 2);
  assert.equal(agg.jumps, 1);
  assert.equal(agg.drops, 1);
  assert.equal(agg.missing, 1);
  assert.deepEqual(agg.rets, [0, -0.4]);
  assert.equal(gradeBase(d[1], [["UP", 5]], series), null);
});

test("forward decision: 300 over 60 sessions, or the deadline; VOID under 100 at the deadline", () => {
  assert.equal(forwardDecision(299, 80, "2027-01-01").due, false);
  assert.equal(forwardDecision(300, 59, "2027-01-01").due, false);
  assert.deepEqual(forwardDecision(300, 60, "2027-01-01").void, false);
  assert.equal(forwardDecision(300, 60, "2027-01-01").due, true);
  assert.equal(forwardDecision(99, 10, "2027-06-30").void, true);
  assert.equal(forwardDecision(100, 10, "2027-06-30").void, false);
  assert.equal(forwardDecision(100, 10, "2027-06-30").due, true);
});

function makeRecords(months: number, perDay: number, armJumps: number, baseJumpRate: number): { flags: FlagRecord[]; base: BaseRecord[] } {
  const flags: FlagRecord[] = [];
  const base: BaseRecord[] = [];
  for (let m = 0; m < months; m++) {
    for (let d = 1; d <= 6; d++) {
      const day = `2027-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      for (let k = 0; k < perDay; k++) flags.push({ arm: "A", symbol: `S${m}${d}${k}`, day, outcome: { jump: k < armJumps, drop: false, ret: 0.02 } });
      // Base jump rate varies a little by month so the error is not zero.
      const n = 400;
      const jumps = Math.round(n * (baseJumpRate + (m % 2 ? 0.01 : -0.01)));
      base.push({ day, agg: { n, jumps, drops: 20, sum: n * 0.01, rets: [0.01], missing: 0 } });
    }
  }
  return { flags, base };
}

test("arm tally: collecting before the target, PASS on a clear edge, NO EDGE without one", () => {
  const small = makeRecords(2, 3, 1, 0.1);
  const t0 = armTally("A", small.flags, small.base, "2027-03-01", 200);
  assert.equal(t0.status, "collecting");
  assert.equal(t0.graded, 36);
  assert.equal(armTally("B", small.flags, small.base, "2027-03-01", 200).written, 0);

  const strong = makeRecords(6, 10, 4, 0.1);
  const t1 = armTally("A", strong.flags, strong.base, "2027-07-01", 300);
  assert.equal(t1.graded, 360);
  assert.equal(t1.sessions, 36);
  assert.equal(t1.status, "PASS");
  assert.ok(Math.abs(t1.jumpRate! - 0.4) < 1e-12);

  const flat = makeRecords(6, 10, 1, 0.1);
  assert.equal(armTally("A", flat.flags, flat.base, "2027-07-01", 300).status, "NO EDGE");
});

test("arm tally counts pending and no-price rows apart from graded ones", () => {
  const flags: FlagRecord[] = [
    { arm: "A", symbol: "X", day: "2027-01-02", outcome: null },
    { arm: "A", symbol: "Y", day: "2027-01-02", outcome: null, noPrice: true },
    { arm: "A", symbol: "Z", day: "2027-01-03", outcome: { jump: false, drop: true, ret: -0.35 } },
  ];
  const t = armTally("A", flags, [], "2027-02-01", 50);
  assert.equal(t.pending, 1);
  assert.equal(t.noPrice, 1);
  assert.equal(t.graded, 1);
  assert.equal(t.dropRate, 1);
});

test("base tally and month cells", () => {
  const base: BaseRecord[] = [
    { day: "2027-01-04", agg: { n: 10, jumps: 1, drops: 2, sum: 0.1, rets: [0.01, 0.02, 0.03], missing: 1 } },
    { day: "2027-02-04", agg: { n: 30, jumps: 3, drops: 0, sum: 0.3, rets: [0.05], missing: 0 } },
    { day: "2027-02-05", agg: null },
  ];
  const t = baseTally(base);
  assert.equal(t.n, 40);
  assert.equal(t.jumpRate, 0.1);
  assert.equal(t.graded, 2);
  assert.equal(t.days, 3);
  assert.equal(t.median, 0.025);
  assert.equal(t.missing, 1);
  assert.deepEqual(baseCells(base).get("2027-02"), { n: 30, jumps: 3, drops: 0, sum: 0.3 });
});

test("candidates: any close from $1 to under $10 in the recent window", () => {
  const closes = new Map([
    ["CHEAP", [20, 20, 8]],
    ["WAS", [8, 20, 20]],
    ["DEAR", [12, 15, 30]],
    ["PENNY", [0.5, 0.6]],
  ]);
  assert.deepEqual(cheapCandidates(closes), ["CHEAP", "WAS"]);
  assert.deepEqual(cheapCandidates(closes, 1), ["CHEAP"]);
});

test("grading uses the series' own flag-day close, so a later reverse split is not a jump", () => {
  const d = days("2026-12-01", 22);
  // Yahoo re-adjusted the whole series after a 1-for-10 split: the flag day now reads 50, not the stored 5.
  const series = { days: d, closes: d.map(() => 50) };
  const o = gradeFlag(d[0], 5, series)!;
  assert.equal(o.jump, false);
  assert.equal(o.ret, 0);
  // Without the flag day in the series there is nothing safe to grade against.
  assert.equal(gradeFlag("2026-11-30", 5, series), null);
  const agg = gradeBase(d[0], [["S", 5]], new Map([["S", series]]))!;
  assert.equal(agg.jumps, 0);
});

test("the forward test is judged once: flags after the decision day do not move it", () => {
  const flags: FlagRecord[] = [];
  const base: BaseRecord[] = [];
  const all = days("2027-01-01", 120);
  for (const [k, day] of all.entries()) {
    // 5 flags a day: the first 60 days carry a clear edge, the later days none.
    for (let j = 0; j < 5; j++) flags.push({ arm: "A", symbol: `S${k}-${j}`, day, outcome: { jump: k < 60 ? j < 2 : false, drop: false, ret: 0.01 } });
    base.push({ day, agg: { n: 400, jumps: 40 + (k % 2 ? 4 : -4), drops: 0, sum: 4, rets: [0.01], missing: 0 } });
  }
  assert.equal(decisionEnd(flags.filter((f) => f.outcome), "2027-04-01"), all[59]);
  const early = armTally("A", flags.filter((f) => f.day <= all[59]), base.filter((b) => b.day <= all[59]), "2027-03-05", 200);
  const late = armTally("A", flags, base, "2027-05-01", 200);
  assert.equal(early.status, "PASS");
  assert.equal(late.status, "PASS", "the later no-edge days are not judged");
  assert.equal(late.graded, 600, "the tally still counts every graded flag");
  assert.equal(decisionEnd([{ day: "2027-01-02" }], "2027-03-01"), null);
  assert.equal(decisionEnd([{ day: "2027-01-02" }], "2027-07-01"), "2027-05-26");
});

// ------------------------------------------------------------------ survivorship (audit C6, M17)

test("a stock that stopped trading after its flag is graded on its last close, not dropped", async () => {
  const { STOP_GAP, VANISHED } = await import("./cheap-forward.ts");
  const { nextSession } = await import("./nyse-calendar.ts");
  const sessions: string[] = ["2026-12-01"];
  while (sessions.length < 40) sessions.push(nextSession(sessions.at(-1)!));
  // Trades 8 sessions after the flag, the last at 6 (-40%), then stops.
  const series = { days: sessions.slice(0, 9), closes: [10, 9, 9, 8, 8, 7, 7, 6.5, 6] };
  // While the market has had fewer than 20 sessions, it waits.
  assert.equal(gradeFlag(sessions[0], 10, series, sessions[15]), null);
  // Once the market has 20 sessions after the flag and the stock is well behind, it is graded on what it has.
  const o = gradeFlag(sessions[0], 10, series, sessions[25])!;
  assert.equal(o.status, "s");
  assert.equal(o.drop, true);
  assert.equal(o.jump, false);
  assert.ok(Math.abs(o.ret - -0.4) < 1e-12);
  // A stock only a few sessions behind the market may be lagging or halted: it waits.
  const lagging = { days: sessions.slice(0, 18), closes: sessions.slice(0, 18).map(() => 10) };
  assert.equal(gradeFlag(sessions[0], 10, lagging, sessions[20]), null);
  assert.ok(STOP_GAP >= 3);
  assert.deepEqual(VANISHED, { jump: false, drop: true, ret: -1, status: "n" });
  // In the base the same stock is counted, not missing.
  const agg = gradeBase(sessions[0], [["GONE", 10], ["LIVE", 10]], new Map([["GONE", series], ["LIVE", { days: sessions.slice(0, 26), closes: sessions.slice(0, 26).map(() => 10) }]]), sessions[25])!;
  assert.equal(agg.n, 2);
  assert.equal(agg.missing, 0);
  assert.equal(agg.stopped, 1);
  assert.equal(agg.drops, 1);
});

test("stopped and vanished flags are counted as graded, and different stocks counts every written flag", () => {
  const flags: FlagRecord[] = [
    { arm: "A", symbol: "S", day: "2027-01-04", outcome: { jump: false, drop: true, ret: -0.5, status: "s" } },
    { arm: "A", symbol: "N", day: "2027-01-04", outcome: { jump: false, drop: true, ret: -1, status: "n" } },
    { arm: "A", symbol: "W", day: "2027-01-05", outcome: null },
    { arm: "A", symbol: "W", day: "2027-01-06", outcome: null },
  ];
  const t = armTally("A", flags, [], "2027-02-01", 50);
  assert.equal(t.graded, 2);
  assert.equal(t.stopped, 1);
  assert.equal(t.vanished, 1);
  assert.equal(t.dropRate, 1);
  assert.equal(t.written, 4);
  assert.equal(t.stocks, 3);
});

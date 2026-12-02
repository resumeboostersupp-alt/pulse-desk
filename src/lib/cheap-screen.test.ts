import test from "node:test";
import assert from "node:assert/strict";
import {
  armA,
  armBTop,
  CHEAP_RULE,
  compareCells,
  dayStats,
  firstFlags,
  flagHistory,
  halfCut,
  historyVerdict,
  monthCells,
  mulberry32,
  outcomeAt,
  outcomeFrom,
  passRule,
  placeboDraw,
  rankArm,
  runPlacebo,
  scoreArm,
  summarize,
  type Bars,
  type Comparison,
  type Obs,
} from "./cheap-screen.ts";

const dayOf = (k: number) => new Date(Date.UTC(2024, 0, 1) + k * 86400000).toISOString().slice(0, 10);

function bars(closes: number[], volumes?: number[]): Bars {
  return { days: closes.map((_, k) => dayOf(k)), closes, volumes: volumes ?? closes.map(() => 1_000_000) };
}

test("the rule matches the register entry", () => {
  assert.equal(CHEAP_RULE.registerId, "2026-12-02-cheap-stock-jump");
  assert.equal(CHEAP_RULE.minPrice, 1);
  assert.equal(CHEAP_RULE.maxPrice, 10);
  assert.equal(CHEAP_RULE.minDollarVolume, 1e6);
  assert.equal(CHEAP_RULE.highWindow, 63);
  assert.equal(CHEAP_RULE.volumeMultiple, 3);
  assert.equal(CHEAP_RULE.horizon, 20);
  assert.equal(CHEAP_RULE.jump, 0.3);
  assert.equal(CHEAP_RULE.seBar, 2.3);
  assert.equal(CHEAP_RULE.placeboDraws, 200);
});

test("group membership: price from $1 to under $10 and $1M average dollar volume over the prior 20 sessions", () => {
  const closes = Array(30).fill(5);
  assert.equal(dayStats(bars(closes), 25)!.inGroup, true);
  // $5 x 100,000 shares = $500k a day: too thin.
  assert.equal(dayStats(bars(closes, closes.map(() => 100_000)), 25)!.inGroup, false);
  assert.equal(dayStats(bars(Array(30).fill(10)), 25)!.inGroup, false, "$10.00 is not under $10");
  assert.equal(dayStats(bars(Array(30).fill(0.99), Array(30).fill(5e6)), 25)!.inGroup, false);
  assert.equal(dayStats(bars(Array(30).fill(1), Array(30).fill(2e6)), 25)!.inGroup, true, "$1.00 is in");
  // Today's volume does not count toward its own average.
  const vol = Array(30).fill(100_000);
  vol[25] = 1e9;
  assert.equal(dayStats(bars(closes, vol), 25)!.inGroup, false);
  assert.equal(dayStats(bars(closes), 19), null, "needs 20 prior sessions");
});

test("arm A: a 63-session high on at least three times usual dollar volume", () => {
  const closes = Array(70).fill(4);
  closes[69] = 4.5;
  const vol = Array(70).fill(1_000_000);
  vol[69] = 3_000_000 / 1.125; // dollar volume exactly 3x: 4.5 * v = 3 * 4M
  const s = dayStats(bars(closes, vol), 69)!;
  assert.equal(s.high63, true);
  assert.ok(Math.abs(s.volumeMultiple - 3) < 1e-9);
  assert.equal(armA(s), true);
  vol[69] = 2_000_000;
  assert.equal(armA(dayStats(bars(closes, vol), 69)!), false, "2.25x volume is not enough");
  // A higher close 62 sessions back blocks the high; 63 back does not.
  const c2 = [...closes];
  c2[69 - 62] = 5;
  vol[69] = 5_000_000;
  assert.equal(dayStats(bars(c2, vol), 69)!.high63, false);
  const c3 = [...closes];
  c3[69 - 63] = 5;
  assert.equal(dayStats(bars(c3, vol), 69)!.high63, true);
  // Fewer than 63 sessions of history cannot make a 63-session high.
  assert.equal(dayStats(bars(closes.slice(0, 40), vol.slice(0, 40)), 39)!.high63, false);
});

test("arm B: the top tenth by 20-session return, floor(n/10) names", () => {
  const members = Array.from({ length: 25 }, (_, k) => ({ symbol: `S${String(k).padStart(2, "0")}`, ret20: k / 100 }));
  assert.deepEqual([...armBTop(members)].sort(), ["S23", "S24"]);
  assert.equal(armBTop(members.slice(0, 9)).size, 0);
});

test("first flag per 20 sessions", () => {
  assert.deepEqual(firstFlags([3, 4, 5, 22, 23, 40, 60]), [3, 23, 60]);
  assert.deepEqual(firstFlags([]), []);
});

test("jump and drop outcomes over the next 20 sessions", () => {
  const base = Array(25).fill(5);
  assert.equal(outcomeAt(base, 5), null, "20 later sessions must exist");
  const up = [...base];
  up[10] = 6.5; // +30% exactly
  assert.deepEqual(outcomeAt(up, 0), { jump: true, drop: false, ret: 0 });
  const down = [...base];
  down[20] = 3.5; // -30% exactly, on the last day
  const o = outcomeAt(down, 0)!;
  assert.equal(o.drop, true);
  assert.equal(o.jump, false);
  assert.ok(Math.abs(o.ret - -0.3) < 1e-12);
  const late = [...base];
  late[21] = 100;
  assert.equal(outcomeAt(late, 0)!.jump, false, "session 21 is past the horizon");
  {
    const f = outcomeFrom(5, Array(20).fill(6.5))!;
    assert.equal(f.jump, true);
    assert.ok(Math.abs(f.ret - 0.3) < 1e-12);
  }
  assert.equal(outcomeFrom(5, Array(19).fill(6.5)), null);
});

test("ranking: A by volume multiple, B by 20-session return, at most 20", () => {
  const rows = Array.from({ length: 30 }, (_, k) => ({ symbol: `S${k}`, volumeMultiple: k, ret20: -k }));
  assert.equal(rankArm("A", rows)[0].symbol, "S29");
  assert.equal(rankArm("B", rows)[0].symbol, "S0");
  assert.equal(rankArm("A", rows).length, 20);
});

const obs = (symbol: string, day: string, jump: boolean, ret = 0, drop = false): Obs => ({ symbol, day, jump, drop, ret });

test("month cells and the summary figures", () => {
  const list = [obs("A", "2024-01-03", true, 0.4), obs("B", "2024-01-09", false, -0.1, false), obs("A", "2024-02-01", false, -0.35, true)];
  const cells = monthCells(list);
  assert.deepEqual(cells.get("2024-01"), { n: 2, jumps: 1, drops: 0, sum: 0.30000000000000004 });
  const s = summarize(list);
  assert.equal(s.n, 3);
  assert.equal(s.stocks, 2);
  assert.ok(Math.abs(s.jumpRate! - 1 / 3) < 1e-12);
  assert.ok(Math.abs(s.dropRate! - 1 / 3) < 1e-12);
  assert.equal(s.median, -0.1);
  assert.deepEqual(summarize([]), { n: 0, stocks: 0, jumpRate: null, dropRate: null, avg: null, median: null });
});

/** Synthetic months: arm jumps at `armRate`, base at `baseRate`, n per month each. */
function synthetic(months: number, armRate: number, baseRate: number, n = 40, startYear = 2020): { arm: Obs[]; base: Obs[] } {
  const arm: Obs[] = [];
  const base: Obs[] = [];
  for (let m = 0; m < months; m++) {
    const y = startYear + Math.floor(m / 12);
    const day = `${y}-${String((m % 12) + 1).padStart(2, "0")}-15`;
    for (let k = 0; k < n; k++) {
      arm.push(obs(`a${k}`, day, k < Math.round(armRate * n), 0.01));
      base.push(obs(`b${k}`, day, k < Math.round(baseRate * n), 0.01));
    }
  }
  return { arm, base };
}

test("month-block standard errors: identical months give zero error, mixed months do not", () => {
  const { arm, base } = synthetic(24, 0.3, 0.1);
  const c = compareCells(monthCells(arm), monthCells(base), mulberry32(1), 200);
  assert.ok(Math.abs(c.excess! - 0.2) < 1e-12);
  assert.ok(c.se! < 1e-12, "every month is the same, so resampling cannot move the rate");
  const mixedArm = arm.map((o, k) => ({ ...o, jump: o.day.slice(5, 7) < "07" ? k % 40 < 20 : k % 40 < 4 }));
  const mixed = compareCells(monthCells(mixedArm), monthCells(base), mulberry32(1), 400);
  assert.ok(mixed.se! > 0.02);
});

test("the pass rule needs both halves at 2.3 standard errors and the return clause", () => {
  const good: Comparison = { n: 100, jumps: 30, baseN: 1000, baseJumps: 100, rate: 0.3, baseRate: 0.1, excess: 0.2, se: 0.05, z: 4, avg: 0.01, baseAvg: 0.02, retSe: 0.02, months: 30 };
  assert.equal(passRule(good, good, good), true);
  assert.equal(passRule(good, { ...good, z: 2.29 }, good), false);
  assert.equal(passRule(good, good, { ...good, avg: -0.05, baseAvg: 0.0, retSe: 0.02 }), false, "trails the base by more than one SE");
  assert.equal(passRule(good, good, { ...good, z: null }), true, "the whole-record z is not part of the bar");
});

test("halves split by date", () => {
  assert.equal(halfCut(["2024-01-01", "2024-01-02", "2024-01-03", "2024-01-04"]), "2024-01-03");
  assert.equal(halfCut([]), null);
});

test("scoreArm passes a strong steady arm with noise across months, and fails an arm equal to base", () => {
  const rng = mulberry32(7);
  const { arm, base } = synthetic(48, 0.3, 0.1);
  // Vary the base month to month so the standard error is not zero.
  const noisyBase = base.map((o, k) => ({ ...o, jump: (k % 40) < (Number(o.day.slice(5, 7)) % 3) + 3 }));
  const cut = halfCut(arm.map((o) => o.day))!;
  assert.equal(scoreArm(arm, noisyBase, cut, rng, 300).passes, true);
  const same = synthetic(48, 0.1, 0.1);
  assert.equal(scoreArm(same.arm, same.base, cut, rng, 300).passes, false);
});

test("placebo draws take the arm's count per day from that day's group, without repeats", () => {
  const pools = new Map([["2024-01-02", [obs("A", "2024-01-02", true), obs("B", "2024-01-02", false), obs("C", "2024-01-02", false)]]]);
  const draw = placeboDraw(pools, new Map([["2024-01-02", 2]]), mulberry32(3));
  assert.equal(draw.length, 2);
  assert.notEqual(draw[0].symbol, draw[1].symbol);
  assert.equal(placeboDraw(pools, new Map([["2024-01-02", 9]]), mulberry32(3)).length, 3);
});

test("placebo on a group with no edge: random draws rarely clear, and an arm equal to base does not beat them", () => {
  const rng = mulberry32(11);
  const pools = new Map<string, Obs[]>();
  const counts = new Map<string, number>();
  const base: Obs[] = [];
  for (let m = 0; m < 24; m++) {
    const day = `${2022 + Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, "0")}-10`;
    const pool = Array.from({ length: 50 }, (_, k) => obs(`s${k}`, day, rng() < 0.1, rng() - 0.5));
    pools.set(day, pool);
    counts.set(day, 5);
    base.push(...pool);
  }
  const cut = halfCut(base.map((o) => o.day))!;
  const p = runPlacebo(0, base, pools, counts, cut, rng, 40, 100);
  assert.equal(p.draws, 40);
  assert.equal(p.broken, false);
  assert.ok(p.beaten! < 0.95);
  const scored = scoreArm(base.slice(0, 50), base, cut, rng, 100);
  assert.equal(historyVerdict(scored, p), "NO EDGE");
  assert.equal(historyVerdict(scored, { ...p, broken: true }), "VOID");
});

test("flagHistory: group per day, both arms, first flag per 20 sessions", () => {
  const series = new Map<string, Bars>();
  // A steady riser on heavy volume: a 63-session high every day once it has 63 sessions.
  const n = 120;
  const riser = Array.from({ length: n }, (_, k) => 2 + k * 0.01);
  const vol = riser.map((_, k) => (k % 5 === 0 ? 8_000_000 : 1_000_000));
  series.set("RISE", bars(riser, vol));
  for (let s = 0; s < 12; s++) series.set(`FLAT${s}`, bars(Array(n).fill(3 + s * 0.1), Array(n).fill(1_000_000)));
  const { groupByDay, flags } = flagHistory(series);
  assert.equal(groupByDay.get(dayOf(70))!.length, 13);
  const aDays = flags.A.filter((f) => f.symbol === "RISE").map((f) => f.i);
  for (let k = 1; k < aDays.length; k++) assert.ok(aDays[k] - aDays[k - 1] >= 20);
  assert.ok(aDays.length >= 2);
  // 13 members, so the top tenth is one name: the riser.
  assert.ok(flags.B.every((f) => f.symbol === "RISE"));
  assert.deepEqual(flags.B.map((f) => f.i), firstFlags(flags.B.map((f) => f.i)));
});

test("placebo bar: beating 95% of the draws is enough, as registered", () => {
  const c = { n: 10, jumps: 5, baseN: 100, baseJumps: 10, rate: 0.5, baseRate: 0.1, excess: 0.4, se: 0.1, z: 4, avg: 0.1, baseAvg: 0, retSe: 0.01, months: 12 };
  const scored = { first: c, second: c, whole: c, passes: true };
  const p = { draws: 200, beaten: 0.95, p95: 0.1, cleared: 0, broken: false };
  assert.equal(historyVerdict(scored, p), "PASS ON HISTORY");
  assert.equal(historyVerdict(scored, { ...p, beaten: 0.945 }), "NO EDGE");
});

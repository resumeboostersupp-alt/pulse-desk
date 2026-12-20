import { closeAfter } from "./test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { monthCuts, readings, RULES, seeded, tStat } from "../../scripts/rule-sweep-lib.mjs";
import { run } from "../../scripts/backtest-rule-sweep.mjs";
import { ruleFlags } from "./rule-flags.ts";
import { ruleSweepResults as R } from "./rule-sweep-results.ts";

const monthAt = (i: number) => new Date(Date.UTC(2001, i, 1)).toISOString().slice(0, 7);

test("lib: readings from 37 closes, and the registered rule list", () => {
  assert.equal(readings([1, 2, 3]), null);
  const up = Array.from({ length: 37 }, (_, i) => 100 * 1.01 ** i);
  const r = readings(up)!;
  assert.ok(Math.abs(r.r1 - 0.01) < 1e-9 && Math.abs(r.r12 - (1.01 ** 12 - 1)) < 1e-9);
  assert.ok(Math.abs(r.m12_1 - (1.01 ** 12 - 1)) < 1e-9, "12 months ending a month ago");
  assert.equal(r.hi, 1);
  assert.equal(r.ups, 12);
  assert.ok(r.ma10 > 1 && r.ma3 > 1 && r.vol < 1e-9);
  const down = up.slice().reverse();
  const d = readings(down)!;
  assert.equal(d.lo, 1);
  assert.equal(d.ups, 0);
  assert.equal(readings([...up.slice(0, 36), 0]), null, "a missing close gives no readings");
  assert.equal(RULES.filter((x) => x.side === "buy").length, 20);
  assert.equal(RULES.filter((x) => x.side === "sell").length, 14);
  assert.equal(new Set(RULES.map((x) => x.id)).size, 34);
  const cuts = monthCuts([r, d]);
  assert.ok(RULES.find((x) => x.id === "B8")!.test(r, cuts) && !RULES.find((x) => x.id === "B8")!.test(d, cuts));
  assert.ok(RULES.find((x) => x.id === "S5")!.test(d, cuts) && RULES.find((x) => x.id === "S1")!.test(d, cuts));
  assert.equal(tStat([1, 1, 1]).t, 0);
  assert.ok(tStat([1, 2, 3, 2, 1, 2]).t > 2);
});

function fakeFile(plant: boolean): string {
  const rand = seeded(7);
  const gauss = () => { let s = 0; for (let i = 0; i < 6; i++) s += rand(); return (s - 3) / Math.sqrt(0.5); };
  const data: Record<string, [string, number][]> = {};
  const N = 120, M = 130;
  for (let k = 0; k < N; k++) {
    const rows: [string, number][] = [];
    let c = 50;
    const closes: number[] = [];
    for (let i = 0; i < M; i++) {
      let ret = 0.005 + 0.07 * gauss();
      // Planted: a stock at a new 12-month low goes on to fall harder.
      if (plant && closes.length >= 13 && closes[closes.length - 1] <= Math.min(...closes.slice(-13))) ret -= 0.04;
      c *= 1 + Math.max(-0.5, ret);
      closes.push(c);
      rows.push([monthAt(i), c]);
    }
    data[`T${k}`] = rows;
  }
  const file = join(mkdtempSync(join(tmpdir(), "rule-sweep-")), "m.json");
  writeFileSync(file, JSON.stringify(data));
  return file;
}

test("history run: random prices pass nothing; a planted sell pattern is found", async () => {
  const noise = await run(fakeFile(false), { shuffles: 40, ranAt: "t" });
  assert.equal(noise.rules.length, 34);
  assert.equal(noise.months, 130 - 1 - 37, "the newest month is dropped and 36 months are needed first");
  assert.deepEqual([...noise.passed.buy, ...noise.passed.sell], [], "the placebo can fail: noise passes no rule");
  assert.ok(noise.live && noise.live.cuts.m12_1.p90 > noise.live.cuts.m12_1.p10);
  const planted = await run(fakeFile(true), { shuffles: 40, ranAt: "t" });
  assert.ok(planted.passed.sell.includes("S5"), "the planted new-low pattern passes");
  const s5 = planted.rules.find((r: { id: string }) => r.id === "S5")!;
  assert.ok(s5.gap.first! > 0.02 && s5.gap.second! > 0.02 && s5.hitRate! > 0.5);
});

test("results file: verdicts follow the registered bar", () => {
  assert.equal(R.registerId, "2026-12-02-rule-sweep");
  assert.equal(R.rules.length, 34);
  assert.equal(R.shuffles, 200);
  assert.equal(R.voided, false);
  for (const r of R.rules) {
    const should = r.t.first >= 2 && r.t.second >= 2 && r.t.min > R.bar;
    assert.equal(r.verdict === "PASS", should, r.id);
  }
  assert.deepEqual([...R.passed.sell], [], "no sell rule passed, so no sell targets are named");
});

test("ruleFlags: only passed rules flag, with the run's cuts; too little history gives null", () => {
  const months = Array.from({ length: 37 }, (_, i) => new Date(Date.UTC(2023, 10 + i, 1)).toISOString().slice(0, 7));
  const crash = months.map((month, i) => ({ month, close: i < 30 ? 100 : 100 * 0.85 ** (i - 29) }));
  const f = ruleFlags(crash, "Technology")!;
  assert.equal(f.month, "2026-11");
  assert.ok(f.flags.some((x) => x.id === "B14"), "down more than half from its high");
  assert.ok(f.flags.every((x) => R.passed.buy.includes(x.id as never) || R.passed.sell.includes(x.id as never)));
  assert.ok(f.flags.find((x) => x.id === "B14")!.survivorProne);
  const calm = months.map((month, i) => ({ month, close: 100 * 1.004 ** i }));
  assert.deepEqual(ruleFlags(calm, null)!.flags, []);
  assert.equal(ruleFlags(calm.slice(1), null), null);
  assert.equal(ruleFlags([...calm.slice(0, 20), ...calm.slice(21), { month: "2026-12", close: 1 }], null), null, "a gap in the months gives no flags");
  const none = { rules: R.rules.map((r) => ({ ...r, verdict: "NO EDGE" })), live: R.live };
  assert.equal(ruleFlags(crash, "Technology", none as never), null, "nothing passed: nothing is flagged");
});

test("forward record: flags are stored before the month, graded a month later, and a repeat changes nothing", async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec("create table estimates (id bigserial primary key, kind text not null, subject text not null, slot text not null, made_at timestamptz not null default now(), due_at timestamptz not null, quoted double precision, detail jsonb not null, graded_at timestamptz, hit boolean, outcome jsonb, unique (kind, subject, slot));");
  const sql = (async (strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += "$" + (i + 1) + strings[i + 1]));
    return (await pg.query(text, values)).rows;
  }) as never;
  const { stepRuleForward, loadRuleForward, flagsAt, gradeRule, RULE_KIND } = await import("./rule-forward.server.ts");
  const rand = seeded(11);
  const calendar = Array.from({ length: 40 }, (_, i) => monthAt(i));
  const stocks = Array.from({ length: 150 }, (_, k) => {
    let c = 40;
    return { symbol: "F" + k, sector: k % 2 ? "Technology" : "Energy", closes: calendar.map(() => (c *= 1 + (rand() - 0.48) * 0.2 * (1 + (k % 5)))) as Array<number | null> };
  });
  const early = stocks.map((s) => ({ ...s, closes: s.closes.slice(0, 39) }));
  const first = await stepRuleForward(sql, calendar[38], calendar.slice(0, 39), early);
  assert.match(first, /34 rules stored over 150 stocks; 0 graded/);
  await stepRuleForward(sql, calendar[38], calendar.slice(0, 39), early);
  assert.equal((await pg.query<{ n: number }>("select count(*)::int as n from estimates where kind = $1", [RULE_KIND])).rows[0].n, 34, "a repeat stores nothing new");
  const stored = flagsAt(early, 38);
  assert.equal(stored.flags.B12.length, 15, "the wildest tenth of 150");
  const second = await stepRuleForward(sql, calendar[39], calendar, stocks);
  assert.match(second, /34 graded/);
  const f = await loadRuleForward(sql);
  assert.deepEqual([f.firstMonth, f.lastMonth], [calendar[38], calendar[39]]);
  const ret = (s: string) => {
    const c = stocks.find((x) => x.symbol === s)!.closes;
    return (c[39] as number) / (c[38] as number) - 1;
  };
  const want = gradeRule("buy", stored.flags.B12, stored.eligible, 1, ret)!;
  assert.ok(Math.abs((f.rules.B12.meanGap as number) - want.gap) < 1e-12);
  assert.deepEqual([f.rules.B12.stored, f.rules.B12.graded], [2, 1]);
  assert.equal(gradeRule("sell", ["a"], ["a", "b"], 0, () => 0.1), null, "fewer than 10 flagged: no grade");
});

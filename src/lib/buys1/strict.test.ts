// buys1 item 4: the stricter BUY's shadow record (2026-12-27-buys1-strict-buy-forward). Made-up stores, no outside host.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as S from "./strict.ts";
import { migratedDb } from "../test-pglite.ts";
import { isSession, nextSession, previousSession } from "../nyse-calendar.ts";

const row = (o: Partial<S.StrictInput> & { symbol: string }): S.StrictInput => ({ verdict: 2, close: 50, dollarVol: 3e7, dvBasis: "usual", laggard: false, ...o });
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

test("each cut of the rule keeps a name out", () => {
  const rows = [row({ symbol: "OK" }), row({ symbol: "WEAK", verdict: 1 }), row({ symbol: "CHEAP", close: 4.99 }), row({ symbol: "THIN", dollarVol: 1.9e7 }), row({ symbol: "GUESS", dvBasis: "session" }), row({ symbol: "LAG", laggard: true }), row({ symbol: "FAR" }), row({ symbol: "SHORT" })];
  const high = new Map<string, boolean | null>([["OK", true], ["WEAK", true], ["CHEAP", true], ["THIN", true], ["GUESS", true], ["LAG", true], ["FAR", false], ["SHORT", null]]);
  const d = S.strictRecordOf("2027-01-05", rows, true, high);
  assert.deepEqual(d.names, [["OK", 50]]);
  assert.deepEqual(d.base.map((x) => x[0]).sort(), ["FAR", "OK", "SHORT", "WEAK"]);
  assert.deepEqual([d.strong, d.easy, d.unread], [3, 4, 1]);
  assert.deepEqual(S.strictRecordOf("2027-01-05", rows, false, high).names, [], "no call while SPY is under its average");
});

test("the 52-week high and SPY's average need their full windows", () => {
  const up = Array.from({ length: 252 }, (_, i) => 100 + i);
  assert.equal(S.nearHigh(up), true);
  assert.equal(S.nearHigh(up.slice(1)), null);
  assert.equal(S.nearHigh([...up.slice(1), 351 * 0.94]), false);
  assert.equal(S.marketUp(up), true);
  assert.equal(S.marketUp(up.slice(0, 199)), null);
  assert.equal(S.marketUp([...up].reverse()), false);
});

test("a grade is net of SPY and of costs, for the names and the base alike", () => {
  const d = S.strictRecordOf("2027-01-05", [row({ symbol: "A" }), row({ symbol: "B", verdict: 0 })], true, new Map([["A", true]]));
  const o = S.gradeStrict(d, "2027-02-03", new Map([["A", [50, 55]], ["B", [50, 50]]]), [500, 510])!;
  assert.ok(Math.abs(o.rule.mean! - (0.1 - 0.02 - 0.005)) < 1e-12);
  assert.ok(Math.abs(o.base.mean! - (0.05 - 0.02 - 0.005)) < 1e-12);
  assert.equal(S.gradeStrict(d, "2027-02-03", new Map(), [null, 510]), null);
});

test("a look reads blocks, takes the smaller z, and needs both means above 0 in both halves", () => {
  const outs = (spy: (k: number) => number, gap: (k: number) => number, n = 240) => Array.from({ length: n }, (_, k): S.StrictOutcome => ({ registerId: S.STRICT_ID, day: String(k), horizonDay: "", spy: 0, rule: { n: 3, mean: spy(k), hits: 2 }, base: { n: 9, mean: spy(k) - gap(k), hits: 4 }, unlabelled: 0 }));
  const wob = (k: number) => (Math.floor(k / 20) % 3) * 0.004;
  const good = S.strictLook(outs((k) => 0.01 + wob(k), (k) => 0.012 + wob(k)), Number);
  assert.equal(good.rows, 12);
  assert.ok(good.z! > 2 && good.otherBarsOk);
  const behind = S.strictLook(outs((k) => -0.003 - wob(k), (k) => 0.012 + wob(k)), Number);
  assert.ok(behind.z! < 0 && !behind.otherBarsOk, "ahead of other stocks but behind SPY is no pass");
  assert.equal(S.strictLook(outs(() => 0.01, () => 0.01, 24), Number).rows, 1, "a block with under 5 sessions does not count");
});

test("the rule in code is the registered one, and nothing before a look prints a return", () => {
  const reg = JSON.parse(read("../../../research/register.json"));
  const e = reg.entries.find((x: { id: string }) => x.id === S.STRICT_ID);
  for (const w of ["close $5 or more", "$20M or more", "within 5% of its highest", "200-session average", "20270104", "Up to 200"]) assert.ok(`${e.rule} ${e.base}`.includes(w), w);
  assert.deepEqual([S.S1.close, S.S1.dv, S.S1.nearHigh, S.S1.sma, S.S1.seed, S.S1.base, S.S1.h], [5, 2e7, 0.05, 200, 20270104, 200, 20]);
  assert.deepEqual(Object.keys(S.strictCardOf([{ day: "2027-01-05", names: 3 }], 0)).sort(), ["firstDay", "graded", "lastDay", "names", "noCall", "registerId", "written"]);
  assert.doesNotMatch(read("./strict.server.ts"), /strictLook|\.mean/);
});

test("the shadow record: waits for a laggard list, written once, graded once 20 sessions on", async () => {
  const sql = await migratedDb();
  const { writeStrict, gradeStrictRecords } = await import("./strict.server.ts");
  const { writePacks } = await import("../screener-every.server.ts");
  const { packCloses, spyOn } = await import("../screener-forward.server.ts");
  const { sessionAfter } = await import("../signals/forward.ts");
  let day = "2027-01-05";
  assert.ok(isSession(day));
  const back = [day];
  while (back.length < 260) back.unshift((day = previousSession(back[0])));
  day = back.at(-1)!;
  const hd = sessionAfter(day, 20);
  const fwd: string[] = [];
  for (let x = nextSession(day); x <= hd; x = nextSession(x)) fwd.push(x);
  const all = [...back, ...fwd];
  const syms = ["HI", "LO", "SPL", "WK"];
  for (const s of syms) await sql`insert into screener_rows (symbol, name, venue, exchange, kind, band, close, day, verdict, liquidity, dollar_vol, dv_basis, in_scan, bars, reason) values
    (${s}, ${`${s} Corp`}, 'listed', 'nyse', 'stock', 'mid', 100, ${day}::date, ${s === "WK" ? 1 : 2}, 'liquid', 30000000, 'usual', false, 460, null)`;
  await sql`insert into screener_rows (symbol, name, venue, exchange, kind, band, close, day, verdict, liquidity, dollar_vol, dv_basis, in_scan, bars, reason) values
    ('BIG', 'Big Corp', 'listed', 'nyse', 'stock', 'large', 100, ${day}::date, 0, 'thin', 1000, 'usual', true, 460, null)`;
  await sql`insert into closes_daily (symbol, day, close, source) select 'SPY', x.d::date, 400 + x.i, 'test' from unnest(${all}::text[]) with ordinality as x(d, i)`;
  const closes = (s: string) => all.map((_, i) => (i >= 260 ? 110 : s === "LO" && i === 100 ? 200 : 100));
  await writePacks(sql, syms.map((s) => ({ symbol: s, pack: { d: all, c: closes(s), v: all.map(() => 300000) }, longRead: day, reseed: false })));
  assert.match(await writeStrict(sql, day), /no likely-laggard list in force/);
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values ('learn2-laggard-list', 'stocks', '2027-01-04', now(), 1, ${JSON.stringify({ rows: [["ZZZ"]] })}::jsonb)`;
  assert.match(await writeStrict(sql, day), /written \(2 names of 3 strong/);
  assert.match(await writeStrict(sql, day), /already written/);
  const [d] = await sql<{ detail: S.StrictDetail }>`select detail from estimates where kind = ${S.STRICT_KIND}`;
  assert.deepEqual(d.detail.names.map((x) => x[0]).sort(), ["HI", "SPL"]);
  assert.equal(d.detail.base.length, 4);
  const deps = { until: Date.now() + 30_000, closesFor: (s: readonly string[], a: string, b: string) => packCloses(sql, s, a, b), spyFor: (x: readonly string[]) => spyOn(sql, x) };
  assert.deepEqual(await gradeStrictRecords(sql, { ...deps, stored: day }), { graded: 0, waiting: 1 });
  assert.deepEqual(await gradeStrictRecords(sql, { ...deps, stored: hd }), { graded: 1, waiting: 0 });
  assert.deepEqual(await gradeStrictRecords(sql, { ...deps, stored: hd }), { graded: 0, waiting: 0 });
  const [o] = await sql<{ outcome: S.StrictOutcome }>`select outcome from estimates where kind = ${S.STRICT_KIND_20}`;
  assert.equal(o.outcome.rule.n, 2);
  assert.ok(o.outcome.rule.mean! > 0);
});

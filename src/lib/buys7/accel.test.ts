// buys7: the ten fastest accelerations' shadow record (2026-12-28-buys7-ten-fastest-forward-60 and -120). Made-up stores, no outside host.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as A from "./accel.ts";
import { designOf } from "../bp7/sequential.ts";
import { addDays, isSession, nextSession, previousSession, sessionCloseMs } from "../nyse-calendar.ts";
import { sessionAfter } from "../signals/forward.ts";
import { migratedDb } from "../test-pglite.ts";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const DAY = "2027-05-20";
const ENDS = ["2025-06-30", "2025-09-30", "2025-12-31", "2026-03-31", "2026-06-30", "2026-09-30", "2026-12-31", "2027-03-31"];
/** Year-on-year growth of +5%, +12% and `g` in the last three quarters on a flat 100M year. */
const quarters = (g: number): Array<[string, number | null]> => ENDS.map((e, i) => [e, 1e8 * (i < 4 ? 1 : i === 4 ? 1.02 : i === 5 ? 1.05 : i === 6 ? 1.12 : 1 + g)]);
const report = (o: Partial<A.KeptReport> & { g?: number } = {}): A.KeptReport => ({ at: sessionCloseMs(DAY)! - 3_600_000, filed: "2027-05-06", newestEnd: "2027-03-31", quarters: quarters(o.g ?? 0.4), ...o });
const co = (symbol: string, o: Partial<A.Company> = {}): A.Company => ({ symbol, close: 50, dollarVol: 3e7, dvBasis: "usual", bars: 300, blankCheck: false, ...o });
const speed = (r: ReturnType<typeof A.reportOn>) => (typeof r === "string" ? r : r.accel);

test("a report counts only from the first session after it was filed, and only from a copy read before the close", () => {
  assert.equal(speed(A.reportOn(report(), DAY)), true);
  assert.equal(speed(A.reportOn(report({ filed: previousSession(DAY) }), DAY)), true);
  assert.equal(A.reportOn(report({ filed: DAY }), DAY), "filed on or after the session");
  assert.equal(A.reportOn(report({ at: sessionCloseMs(DAY)! }), DAY), "copy read after the close");
  assert.equal(A.reportOn(report({ filed: "2027-02-01" }), DAY), "report too old");
  const usable = nextSession("2027-05-06");
  assert.equal(speed(A.reportOn(report({ at: 0 }), sessionAfter(usable, 70))), true);
  assert.equal(A.reportOn(report({ at: 0 }), sessionAfter(usable, 71)), "report too old");
});

test("a missing quarter or a newest period with no revenue leaves the company out; no older quarter takes its place", () => {
  assert.equal(A.reportOn(report({ quarters: quarters(0.4).filter((_, i) => i !== 3) }), DAY), "quarter missing");
  assert.equal(A.reportOn(report({ quarters: quarters(0.4).map(([e, v], i) => [e, i === 7 ? null : v]) }), DAY), "newest period has no revenue");
  assert.equal(A.reportOn(report({ quarters: quarters(0.4).slice(0, 7) }), DAY), "newest period has no revenue");
  assert.equal(speed(A.reportOn(report({ quarters: quarters(0.4).slice(1) }), DAY)), true, "7 quarters are enough");
  assert.equal(A.reportOn(undefined, DAY), "no copy");
});

test("a restated year-ago figure moves the reading only through the copy the list was written on", () => {
  const restated = quarters(0.4).map(([e, v], i): [string, number | null] => [e, i === 3 ? v! * 1.35 : v]);
  assert.equal(speed(A.reportOn(report({ quarters: restated }), DAY)), false);
  assert.equal(A.reportOn(report({ quarters: restated, at: sessionCloseMs(DAY)! + 60_000 }), DAY), "copy read after the close");
});

test("the list: buys2's floor and pace, ten fastest, ties by hash, the base apart from the names, every cut", () => {
  const cos = Array.from({ length: 14 }, (_, i) => co(`N${String(i).padStart(2, "0")}`));
  const kept = new Map(cos.map((c, i) => [c.symbol, report({ g: 0.2 + i / 100 })]));
  for (const [s, o] of [["CHEAP", { close: 4.99 }], ["THIN", { dollarVol: 1.9e7 }], ["GUESS", { dvBasis: "session" }], ["NEW", { bars: 251 }], ["SPAC", { blankCheck: true }]] as const) { cos.push(co(s, o)); kept.set(s, report({ g: 2 })); }
  cos.push(co("SLOW"), co("LATE"));
  kept.set("SLOW", report({ g: 0.08 }));
  kept.set("LATE", report({ filed: DAY, g: 3 }));
  const d = A.listOf(DAY, cos, kept);
  assert.deepEqual(d.names.map((x) => x[0]), ["N13", "N12", "N11", "N10", "N09", "N08", "N07", "N06", "N05", "N04"]);
  assert.deepEqual(d.base.map((x) => x[0]).sort(), ["N00", "N01", "N02", "N03", "SLOW"]);
  assert.deepEqual(d.counts, { universe: 16, ok: 15, accelerating: 14, left: { "filed on or after the session": 1 } });
  const tie = new Map(cos.slice(0, 14).map((c) => [c.symbol, report()]));
  const a = A.listOf(DAY, cos.slice(0, 14), tie).names, b = A.listOf(DAY, cos.slice(0, 14).reverse(), tie).names;
  assert.deepEqual(a, b, "ties do not depend on the order read");
  assert.equal(A.listDue(null, "2026-12-24"), false);
  assert.equal(A.listDue(DAY, sessionAfter(DAY, 4)), false);
  assert.equal(A.listDue(DAY, sessionAfter(DAY, 5)), true);
});

const H = sessionAfter(DAY, 60), MID = sessionAfter(DAY, 30);
const win = (o: Partial<A.Window>): A.Window => ({ closes: [[DAY, 50], [MID, 50], [H, 55]], adjusted: false, laterThan: H, splits: [], ...o });
const near = (x: number | null, y: number) => assert.ok(x != null && Math.abs(x - y) < 1e-9, `${x} is not ${y}`);

test("a company that stops trading is graded at its last stored close, never dropped", () => {
  const gone = win({ closes: [[DAY, 50], [MID, 5]], laterThan: MID });
  assert.deepEqual([A.gradeCompany(gone, 50, DAY, H).how, A.gradeCompany(win({ closes: [[DAY, 50], [MID, 5]], laterThan: addDays(H, 5) }), 50, DAY, H).how], ["stopped", "gap"]);
  near(A.gradeCompany(gone, 50, DAY, H).ret, -0.9);
  near(A.gradeCompany({ ...gone, deal: 60 }, 50, DAY, H).ret, 0.2);
  assert.deepEqual(A.gradeCompany(null, 50, DAY, H), { ret: 0, how: "stopped", split: false });
  const d: A.ListDetail = { registerIds: [], version: "", day: DAY, names: [["GONE", 50], ["UP", 50]], base: [["UP2", 50]], counts: { universe: 0, ok: 0, accelerating: 0, left: {} } };
  const o = A.gradeList(d, 60, H, new Map([["GONE", gone], ["UP", win({})], ["UP2", win({})]]), [500, 510])!;
  assert.equal(o.rule.n, 2);
  assert.equal(o.rule.counts.stopped, 1);
  near(o.rule.mean, (-0.9 + 0.1) / 2 - 0.02 - 0.005);
  near(o.rule.meanStoppedAtZero, (-1 + 0.1) / 2 - 0.02 - 0.005);
  near(o.base.mean, 0.1 - 0.02 - 0.005);
  assert.equal(A.gradeList(d, 60, H, new Map(), [null, 510]), null);
});

test("a split is multiplied out once, whichever share basis the stored closes are on", () => {
  const two = [{ day: MID, factor: 2 }, { day: MID, factor: 2 }];
  near(A.gradeCompany(win({ closes: [[DAY, 50], [MID, 25], [H, 27.5]], splits: two }), 50, DAY, H).ret, 0.1);
  near(A.gradeCompany(win({ closes: [[DAY, 25], [MID, 25], [H, 27.5]], splits: two }), 50, DAY, H).ret, 0.1);
  near(A.gradeCompany(win({ closes: [[DAY, 25], [H, 27.5]], splits: two, adjusted: true }), 50, DAY, H).ret, 0.1);
  near(A.gradeCompany(win({ closes: [[DAY, 6], [MID, 60], [H, 66]], splits: [{ day: MID, factor: 0.1 }] }), 6, DAY, H).ret, 0.1);
  assert.equal(A.gradeCompany(win({ closes: [[DAY, 6], [MID, 60], [H, 66]] }), 6, DAY, H).how, "left out", "an unrecorded reverse split");
  near(A.gradeCompany(win({ closes: [[DAY, 60], [MID, 6], [H, 6]] }), 60, DAY, H).ret, -0.9);
});

test("a look reads finished, fully graded blocks, takes the smaller z, and needs both means above 0 in both halves", () => {
  const arm = (n: number, mean: number): A.Arm => ({ n, mean, hits: 0, meanStoppedAtZero: mean, counts: {} as A.Arm["counts"] });
  const outs = (spy: (k: number) => number, gap: (k: number) => number, n = 144, names = 10) => Array.from({ length: n }, (_, k): A.Outcome => ({ registerId: "", day: String(k * 5), horizonDay: "", spy: 0, rule: arm(names, spy(k)), base: arm(200, spy(k) - gap(k)), names: [] }));
  const wob = (k: number) => (Math.floor(k / 12) % 3) * 0.004;
  const go = (o: A.Outcome[], extra: string[] = []) => A.accelLook(o, [...o.map((x) => x.day), ...extra], 60, Number);
  const good = go(outs((k) => 0.02 + wob(k), (k) => 0.02 + wob(k)));
  assert.equal(good.rows, 12);
  assert.ok(good.z! > 2 && good.otherBarsOk);
  assert.ok(go(outs((k) => -0.003 - wob(k), (k) => 0.02 + wob(k))).z! < 0, "ahead of other companies but behind SPY is no pass");
  assert.equal(go(outs(() => 0.01, () => 0.01, 17)).rows, 1, "under 6 lists do not make a block");
  assert.equal(go(outs(() => 0.01, () => 0.01, 24), ["118"]).rows, 1, "a block with a list still open is not read");
  assert.equal(go(outs(() => 0.01, () => 0.01, 24, 4)).rows, 0, "lists of under 5 names do not count");
});

test("the rule in code is the registered one, and nothing before a look prints a return", () => {
  const reg = JSON.parse(read("../../../research/register.json"));
  for (const h of A.HORIZONS) {
    const e = reg.entries.find((x: { id: string }) => x.id === A.registerIdOf(h));
    assert.equal(designOf(e).checkpoints.length, 3);
    for (const w of ["20281228", "up 10% or more", "at most 70 sessions old", "7 are needed", "$5 or more", "$20M or more", "at least 252", "5 or more sessions after", "before 2026-12-28", "fewer than 100", "Up to 200", "90% of its names", "3 sessions after H", "more than 3 times"]) assert.ok(JSON.stringify(e).includes(w), w);
    assert.ok(read("../test-ledger.ts").includes(e.sequential.hash));
  }
  assert.deepEqual({ ...A.A1 }, { version: "accel10-v1", names: 10, close: 5, dv: 2e7, bars: 252, maxAge: 70, quarters: 7, every: 5, firstSession: "2026-12-28", base: 200, seed: 20281228, minCompanies: 100, minNames: 5, decided: 0.9, waitSessions: 3, jump: 3 });
  assert.doesNotMatch(read("./accel.server.ts"), /accelLook|\.mean|\.hits|->>'mean'/);
});

test("the shadow record in a store: written once, every 5 sessions, graded at 60 and 120, a delisted and a renamed company counted", async () => {
  const sql = await migratedDb();
  const { writeAccel, gradeAccel, accelCard, accelDry } = await import("./accel.server.ts");
  const { writePacks } = await import("../screener-every.server.ts");
  assert.ok(isSession(DAY));
  const h120 = sessionAfter(DAY, 120), all: string[] = [];
  for (let d = previousSession(DAY); d <= h120; d = nextSession(d)) all.push(d);
  const syms = Array.from({ length: 110 }, (_, i) => `C${String(i).padStart(3, "0")}`);
  const seed = async (day: string) => {
    await sql`delete from screener_rows`;
    for (const s of [...syms, "BIG"]) await sql`insert into screener_rows (symbol, name, venue, exchange, kind, band, close, day, verdict, liquidity, dollar_vol, dv_basis, in_scan, bars, reason) values
      (${s}, ${s === "C109" ? "Some Acquisition Corp" : `${s} Inc`}, 'listed', 'nyse', 'stock', 'mid', 100, ${day}::date, 0, 'liquid', 30000000, 'usual', ${s === "BIG"}, ${s === "BIG" ? 1 : 460}, null)`;
  };
  await seed(DAY);
  const file = (s: string, g: number, at = sessionCloseMs(DAY)! - 1000) => sql`insert into kv (key, value, at) values (${`sec-fundamentals:${s}`}, ${JSON.stringify({ at, ok: true, cik: "1", data: { filed: "2027-05-06", latest: { end: "2027-03-31" }, quarters: quarters(g).map(([end, revenue]) => ({ end, revenue })) } })}::jsonb, now()) on conflict (key) do update set value = excluded.value`;
  for (const [i, s] of syms.entries()) await file(s, i < 12 ? 0.3 + i / 100 : 0.05);
  await sql`insert into closes_daily (symbol, day, close, source) select 'SPY', x.d::date, 400, 'test' from unnest(${all}::text[]) as x(d)`;
  // C011 is delisted after 30 sessions; C010 becomes NEWT after 40.
  const upTo = (n: number) => ({ d: all.slice(0, n), c: all.slice(0, n).map((_, i) => (i > 20 ? 110 : 100)), v: all.slice(0, n).map(() => 300000) });
  await writePacks(sql, syms.map((s) => ({ symbol: s, pack: upTo(s === "C011" ? 32 : s === "C010" ? 42 : all.length), longRead: DAY, reseed: false })));
  await writePacks(sql, [{ symbol: "NEWT", pack: { d: all.slice(42), c: all.slice(42).map(() => 120), v: all.slice(42).map(() => 1) }, longRead: DAY, reseed: false }]);
  await sql`insert into listing_events (day, symbol, event, detail) values (${all[32]}::date, 'C011', 'delisted', '{"name":"C011 Inc"}'::jsonb), (${all[42]}::date, 'C010', 'ticker-change', '{"to":"NEWT"}'::jsonb)`;

  const dry = await accelDry(sql, new Date(sessionCloseMs(DAY)! + 3_600_000));
  assert.deepEqual([dry.ok, dry.names.length, dry.names[0], dry.counts!.universe], [true, 10, "C011", 109], "BIG has too short a history and the blank check is out");
  assert.equal(dry.partRevenue, 0);
  // audit29: the dry read says how many copies hold only part of a company's revenue.
  await sql`update kv set value = jsonb_set(value, '{data,quarters}', (select jsonb_agg(q || '{"operatingCashFlow": 900000000}'::jsonb) from jsonb_array_elements(value->'data'->'quarters') q)) where key = 'sec-fundamentals:C108'`;
  const part = await accelDry(sql, new Date(sessionCloseMs(DAY)! + 3_600_000));
  assert.deepEqual([part.partRevenue, part.counts!.ok, part.names], [1, dry.counts!.ok - 1, dry.names]);
  await file("C108", 0.05);
  assert.match(await writeAccel(sql, DAY), /written \(10 names; 12 speeding up of 109 readable/);
  // The same day again, after a restatement reached the store: the list stands.
  await file("C011", 0.02);
  assert.match(await writeAccel(sql, DAY), /next list/);
  const [{ detail: d }] = await sql<{ detail: A.ListDetail }>`select detail from estimates where kind = ${A.LIST_KIND}`;
  assert.equal(d.names[0][0], "C011");
  assert.equal(d.base.length, 99);
  const five = sessionAfter(DAY, 5);
  assert.match(await writeAccel(sql, sessionAfter(DAY, 4)), /next list/);
  await seed(five);
  assert.match(await writeAccel(sql, five), /written \(10 names; 11 speeding up/);
  await sql`delete from estimates where kind = ${A.LIST_KIND} and slot = ${five}`;

  const until = Date.now() + 60_000;
  const h60 = sessionAfter(DAY, 60);
  assert.deepEqual(await gradeAccel(sql, { stored: DAY, until }), { graded: 0, waiting: 2 });
  assert.deepEqual(await gradeAccel(sql, { stored: h60, until }), { graded: 1, waiting: 1 });
  assert.deepEqual(await gradeAccel(sql, { stored: h120, until }), { graded: 1, waiting: 0 });
  assert.deepEqual(await gradeAccel(sql, { stored: h120, until }), { graded: 0, waiting: 0 });
  for (const h of A.HORIZONS) {
    const [{ outcome: o }] = await sql<{ outcome: A.Outcome }>`select outcome from estimates where kind = ${A.outcomeKind(h)}`;
    const of = new Map(o.names.map((x) => [x[0], x]));
    assert.deepEqual([o.rule.n, o.rule.counts.stopped, o.rule.counts.renamed, o.rule.counts["at H"]], [10, 1, 1, 8]);
    near(of.get("C011")![1], 0.095);
    near(of.get("C010")![1], 0.195);
  }
  const card = await accelCard(sql);
  assert.deepEqual([card.written, card.graded, card.stopped], [1, { 60: 1, 120: 1 }, { 60: 1, 120: 1 }]);
  assert.doesNotMatch(JSON.stringify(card), /mean|hits|net|spy/i);
});

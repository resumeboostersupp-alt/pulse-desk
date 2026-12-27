// e2e9 (2026-12-26, data end to end round 9 of 40): the Futures tab lays the Commodities tab's kept futures rolls on its
// closes (2026-12-26-e2e9-futures-tab-kept-rolls-direction and -roll-clean), the two commodity direction records keep the
// event without them, and the dividend check compares Marketstack's payment on today's share basis.
//   node --experimental-strip-types --test src/lib/e2e9/e2e9.test.ts   (or scripts/e2e9-suite.test.mjs)
import "../../../scripts/no-real-fetch.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import type { Close } from "../tab-extras.ts";
import { forgetTabExtras, loadFuturesExtra } from "../tab-extras.server.ts";
import { realizedVol } from "../macro-markets.ts";

const DAY = 86400_000;
// Relative to the clock (the suite also runs 120 days ahead): a Wednesday-like newest bar today at 05:00Z.
const NOW = Math.floor(Date.now() / DAY) * DAY + 15 * 3600_000;
const NEWEST = NOW - 10 * 3600_000;
const dayOf = (t: number) => new Date(t).toISOString().slice(0, 10);

/**
 * A year and a half of one market's closes: a December contract rising 0.05% a day with a small zig-zag, then from
 * ROLL_BACK sessions ago the March contract, GAP below (Yahoo's continuous series steps at the roll), the same drift.
 */
const ROLL_BACK = 6;
const GAP = -0.044;
function rolledBars(): Close[] {
  const out: Close[] = [];
  const n = 540;
  for (let i = 0; i < n; i++) {
    const t = NEWEST - (n - 1 - i) * DAY;
    const base = 400 * Math.pow(1.0005, i) * (i % 2 ? 1.004 : 0.996);
    out.push({ t, c: i >= n - ROLL_BACK ? base * (1 + GAP) : base });
  }
  return out;
}
const rollDay = () => dayOf(rolledBars().at(-ROLL_BACK)!.t);
const item = { id: "ZC=F", symbol: "ZC", name: "Corn", feed: "ZC=F" };
// The board's print of the newest bar: its own day change agrees with the bars (no roll at the newest bar today).
const board = () => {
  const b = rolledBars();
  return [{ id: "ZC=F", feed: "ZC=F", price: b.at(-1)!.c, change: b.at(-1)!.c / b.at(-2)!.c - 1 }];
};
const deps = (log: Record<string, Array<{ day: string; gap: number }>> | null) => ({ now: () => NOW, closes: async () => rolledBars(), cot: async () => [], yields: async () => [], vixCsv: async () => null, board: async () => board(), rollLog: async () => log });

test("Futures tab: a roll the Commodities tab kept is laid on the closes, so the week and the volatility read one contract (failing first: main reads the step again)", async () => {
  forgetTabExtras();
  const bars = rolledBars();
  const log = { "ZC=F": [{ day: rollDay(), gap: GAP }] };
  const out = await loadFuturesExtra({ items: [item] }, deps(log));
  const row = out.rows[0];
  assert.deepEqual(row.rollsJoined, [{ day: rollDay(), gap: GAP }], "the row names the kept roll it laid");
  // The week back is before the roll: on one contract the week is the drift (about +0.35%), not the +4.4% step.
  assert.ok(row.changes.w1 != null && Math.abs(row.changes.w1) < 0.012, `w1 ${row.changes.w1}`);
  assert.equal(row.changes.price, bars.at(-1)!.c, "the price is the newest close, untouched");
  assert.ok(Math.abs((row.changes.d1 ?? NaN) - (bars.at(-1)!.c / bars.at(-2)!.c - 1)) < 1e-12, "the day change is untouched");
  // Without the kept roll (main's figures) the step sits in the 20-day volatility; with it, it does not.
  assert.ok(row.withoutKept, "the figures without the kept roll are kept beside");
  assert.ok(Math.abs((row.withoutKept!.vol20 ?? NaN) - (realizedVol(bars, 20, "futures") ?? NaN)) < 1e-12, "withoutKept.vol20 is main's figure");
  assert.ok((row.vol20 ?? 1) < (row.withoutKept!.vol20 ?? 0) * 0.8, `vol20 ${row.vol20} against ${row.withoutKept!.vol20}`);
  assert.notEqual(row.changes.place52, row.withoutKept!.place52, "the 52-week place reads one contract");
});

test("Futures tab: no kept roll for the market, a roll on the newest day, or a day with no close: nothing is laid and the row is as before", async () => {
  forgetTabExtras();
  const plain = (await loadFuturesExtra({ items: [item] }, deps(null))).rows[0];
  assert.equal(plain.rollsJoined, undefined);
  assert.equal(plain.withoutKept, undefined);
  forgetTabExtras();
  const other = (await loadFuturesExtra({ items: [item] }, deps({ "CL=F": [{ day: rollDay(), gap: GAP }] }))).rows[0];
  assert.deepEqual(other.changes, plain.changes);
  assert.equal(other.vol20, plain.vol20);
  forgetTabExtras();
  const today = (await loadFuturesExtra({ items: [item] }, deps({ "ZC=F": [{ day: dayOf(NEWEST), gap: GAP }] }))).rows[0];
  assert.equal(today.rollsJoined, undefined, "a join on the newest bar's day is left to the newest-bar rule");
  forgetTabExtras();
  const sunday = (await loadFuturesExtra({ items: [item] }, deps({ "ZC=F": [{ day: "2001-01-07", gap: GAP }] }))).rows[0];
  assert.equal(sunday.rollsJoined, undefined, "a day the series has no close for is not laid");
  // Tests that hand in closes and no log read none (no database from a test).
  forgetTabExtras();
  const { rollLog: _drop, ...noLog } = deps({ "ZC=F": [{ day: rollDay(), gap: GAP }] });
  assert.equal((await loadFuturesExtra({ items: [item] }, noLog)).rows[0].rollsJoined, undefined);
});

import { directionRows, keptJoinFields } from "../explosive-direction-forward.server.ts";
import { rollRows } from "../roll-clean-direction.server.ts";
import type { ExtraRow } from "../tab-extras.server.ts";

const DAY_S = "2026-12-23";
const AT = Date.parse(`${DAY_S}T21:00:00Z`);
const extra = (over: Partial<ExtraRow> & { d1: number; place52: number | null }): ExtraRow => ({
  id: "ZC=F", symbol: "ZC", name: "Corn", feed: "ZC=F", group: "Grains", cot: null,
  changes: { price: 450, lastAt: AT, d1: over.d1, w1: null, m1: null, y1: null, lo52: null, hi52: null, place52: over.place52, closes: 300 } as ExtraRow["changes"],
  vol20: over.vol20 ?? 0.2, ...("rollsJoined" in over ? { rollsJoined: over.rollsJoined } : {}), ...("withoutKept" in over ? { withoutKept: over.withoutKept } : {}),
});
// No passed fit is handed in, so no call is made: these tests read the event sign only.
const logit = null as unknown as Parameters<typeof directionRows>[4];

test("the direction record keeps kj and the event without the kept rolls on a changed row only (failing first: no such fields)", () => {
  // A +2.5% day. With the kept roll the 20-day volatility is 16% a year (1.0% a day): a 2-sd day, an event. Without
  // it (main) the roll step lifted it to 32% (2.0% a day): no event, and the place52 is mid-range.
  const changed = extra({ d1: 0.025, place52: 0.6, vol20: 0.16, rollsJoined: [{ day: "2026-12-16", gap: 0.044 }], withoutKept: { vol20: 0.32, place52: 0.5 } });
  const same = extra({ d1: 0.025, place52: 0.6, vol20: 0.16 });
  assert.deepEqual(keptJoinFields(changed), { kj: 1, s0: 0 });
  assert.deepEqual(keptJoinFields(same), {});
  const rows = directionRows(DAY_S, [changed, { ...same, id: "ZW=F" }], null, null, logit);
  assert.equal(rows[0].s, 1);
  assert.equal(rows[0].kj, 1);
  assert.equal(rows[0].s0, 0);
  assert.equal(rows[0].close, 450);
  assert.equal("kj" in rows[1], false);
  assert.equal("s0" in rows[1], false);
});

test("the roll-clean record keeps kj and s0 from the 52-week leg only; its roll check, sd and board change are untouched", () => {
  // On the joined closes the market sits at its 52-week high (0.99); across two contracts it read 0.90.
  const r = extra({ d1: 0.004, place52: 0.99, rollsJoined: [{ day: "2026-12-16", gap: -0.03 }], withoutKept: { vol20: 0.2, place52: 0.9 } });
  const board = [{ id: "ZC=F", price: 450, change: 0.004, asOf: AT }];
  const history = new Map([["ZC=F", new Map(Array.from({ length: 25 }, (_, k) => [dayOf(AT - (k + 1) * DAY), { barD1: k % 2 ? 0.01 : -0.01, roll: false } as never]))]]);
  const [row] = rollRows(DAY_S, AT, [r], board as never, history as never, null, null, logit);
  assert.equal(row.roll, false);
  assert.equal(row.s, 1, "the year's edge on one contract");
  assert.equal(row.kj, 1);
  assert.equal(row.s0, 0, "across two contracts it was not at the edge");
  const [plain] = rollRows(DAY_S, AT, [{ ...r, rollsJoined: undefined, withoutKept: undefined }], board as never, history as never, null, null, logit);
  assert.equal(plain.sd, row.sd);
  assert.equal(plain.barD1, row.barD1);
  assert.equal("kj" in plain, false);
});

// ------------------------------------------------------------------ the dividend check's share basis
test("the 25%-of-the-month payment check: a payment Marketstack lists before a later reverse split is the same payment (failing first: 'another amount')", async () => {
  const { aliasImports, migratedDb } = await import("../test-pglite.ts");
  aliasImports();
  const sql = await migratedDb();
  // ORKA on 2026-12-26: Yahoo 19.356 on today's basis (a 1-for-12 on 2024-09-03 after it), Marketstack 1.61 as paid.
  // CMBT: Yahoo 4.57, Marketstack 1.08, no split after: two sources that disagree.
  await sql`insert into marketstack_queue (symbol, ms_symbol, rank) values ('ORKA', 'ORKA', 1), ('CMBT', 'CMBT', 2)`;
  await sql`insert into marketstack_dividends (symbol, ex_day, amount) values ('ORKA', '2024-08-29', 1.61), ('CMBT', '2024-05-22', 1.08)`;
  await sql`insert into dividend_profiles (symbol, ok, payer, currency, events, months, splits) values
    ('ORKA', true, true, 'USD', ${JSON.stringify([{ day: "2024-08-29", amount: 19.356 }])}::jsonb, ${JSON.stringify([{ m: "2024-08", close: 28.8 }])}::jsonb, ${JSON.stringify([{ day: "2024-09-03", ratio: 1 / 12 }])}::jsonb),
    ('CMBT', true, true, 'USD', ${JSON.stringify([{ day: "2024-05-22", amount: 4.57 }])}::jsonb, ${JSON.stringify([{ m: "2024-05", close: 16.91 }])}::jsonb, '[]'::jsonb)`;
  const { runFamily } = await import("../audit1/audit1.server.ts");
  const c = (await runFamily(sql, "dividends")).checks.find((x) => x.id === "div-event-yield")!;
  assert.equal(c.error, undefined);
  assert.equal(c.bad, 2, "both stay listed (each is over 25% of its month's close)");
  assert.deepEqual(c.causes, { "Marketstack lists the same payment before a later split (a real special)": 1, "Marketstack lists another amount": 1 });
  const orka = (c.examples as Array<{ symbol: string; later_splits: number }>).find((e) => e.symbol === "ORKA")!;
  assert.ok(Math.abs(orka.later_splits - 1 / 12) < 1e-12);
});

test("the Futures tab's line for the kept rolls: newest first, at most three named", async () => {
  const { keptRollsText } = await import("./kept-rolls-text.ts");
  assert.equal(keptRollsText(undefined), null);
  assert.equal(keptRollsText([]), null);
  assert.equal(keptRollsText([{ day: "2026-12-21", gap: -0.044 }]), "earlier roll joined: 2026-12-21 (−4.40%)");
  assert.equal(keptRollsText([{ day: "2026-10-20", gap: 0.01 }, { day: "2026-11-19", gap: 0.0125 }, { day: "2026-09-19", gap: 0.02 }, { day: "2026-12-19", gap: -0.002 }]), "earlier rolls joined: 2026-12-19 (−0.20%), 2026-11-19 (+1.25%), 2026-10-20 (+1.00%) and 1 more");
});

// ------------------------------------------------------------------ the read-only checks
test("div-disagree: a disagreeing payment inside the 5- and 10-year windows, sized; the recompute is the tab's", async () => {
  const { sizeOne, summarise } = await import("./div-disagree.ts");
  // Eleven years of months at 10, one payment of 4 in 2024-05 (40% of the month's close); Marketstack says 1.
  const months: Array<{ m: string; close: number }> = [];
  for (let y = 2015; y <= 2026; y++) for (let m = 1; m <= 12; m++) months.push({ m: `${y}-${String(m).padStart(2, "0")}`, close: 10 });
  const events = [{ day: "2024-05-22", amount: 4 }];
  const { returnsOver } = await import("../dividends.ts");
  const today = "2026-12-26";
  const shown = { s: "CMBT", tr5: returnsOver(months, events, 5, today, 0)!.total, tr10: returnsOver(months, events, 10, today, 0)!.total, asOf: today };
  const s = sizeOne({ symbol: "CMBT", day: "2024-05-22", amount: 4, msToday: 1 }, shown, months, events, today);
  const w5 = s.windows.find((w) => w.k === 5)!;
  assert.equal(w5.inside, true);
  assert.ok(Math.abs(w5.withMs! - (1.1 ** (1 / 5) - 1)) < 1e-12, "on Marketstack's amount the five years compound 11/10 once");
  assert.ok(Math.abs(w5.recomputed! - (1.4 ** (1 / 5) - 1)) < 1e-12);
  assert.ok(w5.delta! < -0.04);
  // A payment before the window is not inside it.
  const old = sizeOne({ symbol: "X", day: "2019-03-11", amount: 4, msToday: 1 }, { s: "X", tr5: 0, tr10: 0, asOf: today }, months, [{ day: "2019-03-11", amount: 4 }], today);
  assert.equal(old.windows.find((w) => w.k === 5)!.inside, false);
  assert.equal(old.windows.find((w) => w.k === 10)!.inside, true);
  const sum = summarise([s, old]);
  assert.equal(sum.payments, 2);
  assert.equal(sum.inShown5, 1);
  assert.equal(sum.inShown10, 2);
  assert.equal(sum.over1pt5, 1);
  assert.equal(sum.recomputeAgrees >= 2, true);
});

test("coin-basis: a rolling row is price over the kept sample 24 hours before its read; a utc-day row has none", async () => {
  const { checkCoinBasis } = await import("./coin-basis.ts");
  const at = Date.parse("2026-12-26T09:03:20Z");
  const minute = Math.floor(at / 60000) * 60000;
  const samples = { XTZ: [[minute - 24 * 3600_000 + 4 * 60_000, 0.5] as [number, number]], ALGO: [[minute - 20 * 3600_000, 0.2] as [number, number]] };
  const rows = [
    { id: "XTZ", price: 0.55, change: 0.55 / 0.5 - 1, venue: "kraken", dayBasis: "rolling-24h" },
    { id: "ALGO", price: 0.21, change: 0.01, venue: "kraken", dayBasis: "utc-day" },
    { id: "BTC", price: 90000, change: 0.01, dayBasis: "rolling-24h" },
  ];
  const out = checkCoinBasis({ at, rows }, samples);
  assert.equal(out.coins, 2);
  assert.equal(out.rolling, 1);
  assert.equal(out.utcDay, 1);
  assert.equal(out.agree, 2);
  const bad = checkCoinBasis({ at, rows: [{ ...rows[0], change: 0.2 }] }, samples);
  assert.equal(bad.agree, 0);
  assert.equal(checkCoinBasis(null, null).coins, 0);
});

test("the e2e9 checks run on an empty store and on stored rows (PGlite)", async () => {
  const { aliasImports, migratedDb } = await import("../test-pglite.ts");
  aliasImports();
  const sql = await migratedDb();
  const { runAudit1 } = await import("../audit1/audit1.server.ts");
  const empty = (await runAudit1(sql, new URLSearchParams("family=e2e9&step=kept-joins"))) as { lines: string[]; direction: { rows: number } };
  assert.match(empty.lines[0], /no row yet/);
  assert.equal(empty.direction.rows, 0);
  await sql`insert into kv (key, value, at) values ('commod-roll-log:v1', ${JSON.stringify({ "CL=F": [{ day: "2026-12-19", gap: 0.006 }] })}::jsonb, now())`;
  const rec = { registerId: "x", day: "2026-12-28", fitAt: "x", rows: [{ id: "CL=F", close: 70, s: 1, s0: 0, kj: 1, p: 0.6, call: 1 }, { id: "ZC=F", close: 450, s: 0, p: null, call: 0 }] };
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values ('explosive-direction-day', 'explosive-direction', '2026-12-28', now(), 1, ${JSON.stringify(rec)}::jsonb)`;
  const got = (await runAudit1(sql, new URLSearchParams("family=e2e9&step=kept-joins&since=2026-12-26"))) as { rollLog: { joins: number }; direction: { rows: number; withKj: number; eventChanged: number; s0WithoutKj: number; callsWithKj: number } };
  assert.equal(got.rollLog.joins, 1);
  assert.deepEqual([got.direction.rows, got.direction.withKj, got.direction.eventChanged, got.direction.s0WithoutKj, got.direction.callsWithKj], [2, 1, 1, 0, 1]);
  const rc = { registerId: "x", day: "2026-12-28", fitAt: "x", rows: [{ id: "CL", close: 70, barD1: 0.02, boardD1: 0.001, boardLive: true, roll: true, sd: null, s: 0, p: null, call: 0 }] };
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values ('explosive-direction-roll-clean-day', 'explosive-direction-roll-clean', '2026-12-28', now(), 0, ${JSON.stringify(rc)}::jsonb)`;
  await sql`update kv set value = ${JSON.stringify({ "CL=F": [{ day: "2026-12-19", gap: 0.006 }, { day: "2026-12-28", gap: 0.004 }] })}::jsonb where key = 'commod-roll-log:v1'`;
  const { commodityItems } = await import("../explosive-direction-forward.server.ts");
  const cl = commodityItems().find((i) => i.feed === "CL=F");
  if (cl) {
    rc.rows[0].id = cl.id;
    await sql`update estimates set detail = ${JSON.stringify(rc)}::jsonb where kind = 'explosive-direction-roll-clean-day'`;
    const rd = (await runAudit1(sql, new URLSearchParams("family=e2e9&step=kept-joins&since=2026-12-26"))) as { rollDays: { keptJoins: number; rowFound: number; markedRoll: number } };
    assert.deepEqual([rd.rollDays.keptJoins, rd.rollDays.rowFound, rd.rollDays.markedRoll], [1, 1, 1], "the 12-19 roll is before since; the 12-28 one is marked");
  }
  const div = (await runAudit1(sql, new URLSearchParams("family=e2e9&step=div-disagree"))) as { payments: number; lines: string[] };
  assert.equal(div.payments, 0);
  // CMBT disagrees (no split after); ORKA is the same payment either side of its reverse split, so it is not counted.
  const months = (from: number) => Array.from({ length: (2027 - from) * 12 }, (_, i) => ({ m: `${from + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`, close: 16.91 }));
  await sql`insert into marketstack_queue (symbol, ms_symbol, rank) values ('ORKA', 'ORKA', 1), ('CMBT', 'CMBT', 2)`;
  await sql`insert into marketstack_dividends (symbol, ex_day, amount) values ('ORKA', '2024-08-29', 1.61), ('CMBT', '2024-05-22', 1.08)`;
  await sql`insert into dividend_profiles (symbol, ok, payer, currency, events, months, splits) values
    ('ORKA', true, true, 'USD', ${JSON.stringify([{ day: "2024-08-29", amount: 19.356 }])}::jsonb, ${JSON.stringify(months(2015).map((b) => ({ ...b, close: 28.8 })))}::jsonb, ${JSON.stringify([{ day: "2024-09-03", ratio: 1 / 12 }])}::jsonb),
    ('CMBT', true, true, 'USD', ${JSON.stringify([{ day: "2024-05-22", amount: 4.57 }])}::jsonb, ${JSON.stringify(months(2015))}::jsonb, '[]'::jsonb)`;
  await sql`insert into kv (key, value, at) values ('dividends-view', ${JSON.stringify({ rows: [{ s: "CMBT", tr5: 0.05, tr10: 0.03, asOf: "2026-12-26" }] })}::jsonb, now())`;
  const div2 = (await runAudit1(sql, new URLSearchParams("family=e2e9&step=div-disagree"))) as { payments: number; inShown5: number; inShown10: number; list: Array<{ symbol: string; msToday: number }> };
  assert.equal(div2.payments, 1);
  assert.equal(div2.list[0].symbol, "CMBT");
  assert.equal(div2.list[0].msToday, 1.08);
  assert.equal(div2.inShown10, 1);
  const coin = (await runAudit1(sql, new URLSearchParams("family=e2e9&step=coin-basis"))) as { line: string };
  assert.equal(coin.line, "no board copy holds a Kraken coin");
  const bad = (await runAudit1(sql, new URLSearchParams("family=e2e9&step=nope"))) as { ok: boolean };
  assert.equal(bad.ok, false);
});

test("roll-clean: a roll the Futures tab joined at the newest bar is a ROLL DAY again (failing first: written as a checked day)", async () => {
  const { rollCheck, rollCleanEvent } = await import("../roll-clean-direction.server.ts");
  // Corn on 2026-12-14: December 427.25, March 446, the exchange's previous close for March 444. The Futures tab's row
  // after commodities3: d1 = 446/444 - 1 (the board's), rollJoin gap 444/427.25 - 1.
  const at = Date.parse("2026-12-14T20:00:00Z");
  const board = { id: "ZC=F", price: 446, change: 446 / 444 - 1, asOf: at };
  const row = extra({ d1: 446 / 444 - 1, place52: 0.5 });
  row.changes = { ...row.changes, price: 446, lastAt: at, rollJoin: { gap: 444 / 427.25 - 1, day: "2026-12-14" } };
  const c = rollCheck(row, board as never, at);
  assert.ok(Math.abs((c.barD1 ?? NaN) - (446 / 427.25 - 1)) < 1e-12, `the bars' own step +4.39%, got ${c.barD1}`);
  assert.equal(c.roll, true);
  assert.equal(rollCleanEvent({ ...c, sd: 0.001 }, 0.99), 0, "a ROLL DAY is never an event");
  // No join: as before.
  const plain = extra({ d1: 0.004, place52: 0.5 });
  plain.changes = { ...plain.changes, price: 446, lastAt: at };
  const p = rollCheck(plain, { ...board, change: 0.0045 } as never, at);
  assert.equal(p.barD1, 0.004);
  assert.equal(p.roll, false);
});

test("Kraken coin samples: the kv merge the board starts without waiting is handed to the host's waitUntil (failing first: left to run on its own)", async () => {
  const { syncCoinSamples, resetCoinSamplesForTests, noteCoinSamples } = await import("../e2e3/coin-day-base.server.ts");
  resetCoinSamplesForTests();
  const key = Symbol.for("@vercel/request-context");
  const g = globalThis as Record<symbol, unknown>;
  const before = g[key];
  const handed: Array<Promise<unknown>> = [];
  g[key] = { get: () => ({ waitUntil: (p: Promise<unknown>) => handed.push(p) }) };
  try {
    // Inside the database window (minute 05), with a fake store.
    const now = Date.parse("2026-12-26T09:05:00Z");
    noteCoinSamples([["XMR-USD", now, 400]], now);
    const writes: string[] = [];
    const sql = (async (strings: TemplateStringsArray) => {
      writes.push(strings.join("?"));
      return [];
    }) as never;
    await syncCoinSamples(now, { db: true, sqlOf: async () => sql });
    assert.equal(handed.length, 1, "the sync is handed to the host");
    assert.ok(writes.some((w) => w.includes("insert into kv")), "and it writes the merged samples");
  } finally {
    if (before === undefined) delete g[key];
    else g[key] = before;
    resetCoinSamplesForTests();
  }
});

test("coin basis fix: the stored board copy waits for the merge, so a fresh server's Kraken coins are over 24 hours", async () => {
  const { withCoinBases, syncCoinSamples, resetCoinSamplesForTests, noteCoinSamples } = await import("../e2e3/coin-day-base.server.ts");
  resetCoinSamplesForTests();
  try {
    const now = Date.parse("2026-12-26T09:05:00Z");
    const row = { id: "XMR-USD", price: 440, change: 0.01, asOf: now, venue: "kraken", dayBasis: "utc-day" as const };
    const other = { id: "BTC-USD", price: 90000, change: 0.02, asOf: now, dayBasis: "rolling-24h" as const };
    const stored = { rows: { "XMR-USD": [[now - 24 * 3600_000, 400]] } };
    const sql = (async (strings: TemplateStringsArray) => (strings.join("?").includes("select value") ? [{ value: stored }] : [])) as never;
    // As the board does it: this server's own sample, then the sync started without waiting, then the copy.
    noteCoinSamples([["XMR-USD", now, 440]], now);
    void syncCoinSamples(now, { db: true, sqlOf: async () => sql });
    const [xmr, btc] = await withCoinBases([row, other], now);
    assert.equal(xmr!.dayBasis, "rolling-24h");
    assert.ok(Math.abs(xmr!.change - 0.1) < 1e-12);
    assert.deepEqual(btc, other, "a coin already over 24 hours is untouched");
    // No sample a day back: the row keeps Kraken's own figure and says so.
    resetCoinSamplesForTests();
    const none = (async () => []) as never;
    assert.deepEqual(await withCoinBases([row], now, { sqlOf: async () => none }), [row]);
  } finally {
    resetCoinSamplesForTests();
  }
});

test("coin basis fix: the fast lane's answer is returned before the stored copy settles", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../market.functions.ts", import.meta.url), "utf8");
  assert.match(src, /if \(!opts\.fast\) return await settle\(\);/);
  assert.match(src, /hostDefer\(settle\(\)\);/);
  assert.doesNotMatch(src, /void writeBoardKv\(/);
});

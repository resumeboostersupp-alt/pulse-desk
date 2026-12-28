// buys13: the steadier list's forward record (2026-12-28-buys13-steady-buy-forward). Made-up stores, no outside host.
//   node --experimental-strip-types --test src/lib/buys13/steady.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { designOf } from "../bp7/sequential.ts";
import type { Window } from "../buys7/accel.ts";
import { nextSession, previousSession } from "../nyse-calendar.ts";
import { sessionAfter } from "../signals/forward.ts";
import { migratedDb } from "../test-pglite.ts";
import * as S from "./steady.ts";

const DAY = "2027-01-04", H = sessionAfter(DAY, 20);
const N = S.S13.closes;
const wave = (k: number, base = 100) => Array.from({ length: N }, (_, i) => base * (1 + 0.02 * Math.sin(i / (3 + (k % 5)) + k)) * (1 + 0.0004 * i));
const SPY = wave(0, 400);
const input = (i: number, o: Partial<S.SteadyInput> = {}): S.SteadyInput => ({ symbol: `S${i}`, close: 100, dollarVol: 5e7, dvBasis: "usual", verdict: i % 8 === 0 ? 1 : 0, cap: 1e12 / (i + 3), sector: ["Technology", "Energy", "Finance"][i % 3], company: String(i + 1), reports: true, closes: wave(i), builtClose: wave(i)[N - 1], ...o });
const five = Array.from({ length: 520 }, (_, i) => input(i));
const W = (closes: Array<[string, number]>, laterThan: string | null = null): Window => ({ closes, adjusted: false, laterThan, splits: [] });
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);

test("the register entry, the ledger row and the code name the same frozen design", () => {
  const e = JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")).entries.find((x: { id: string }) => x.id === S.STEADY_ID);
  const d = designOf(e);
  const row = readFileSync(new URL("../test-ledger.ts", import.meta.url), "utf8").split("\n").find((l) => l.includes(`"hash":"${e.sequential.hash}"`));
  assert.ok(row, "the ledger row carries the registered design");
  assert.deepEqual(d.checkpoints.map((x) => x.date), ["2027-12-31", "2028-07-31", "2029-01-31"]);
  for (const s of [S.STEADY_KIND, S.STEADY_KIND_20, S.S13.from]) assert.ok(JSON.stringify(e).includes(s), s);
  assert.ok(e.ruledOut.includes(String(S.S13.ruleOut)));
});

test("the list: 500 companies, all the money, each sector and size group keeps its share, BUYs hold more", () => {
  const d = S.steadyOf(DAY, five, SPY) as S.SteadyDetail;
  assert.equal(d.rows.length, 500);
  assert.ok(Math.abs(d.rows.reduce((a, r) => a + r[3], 0) - 1) < 1e-5);
  const sector = new Map(five.map((x) => [x.symbol, x.sector])), buy = new Set(five.filter((x) => x.verdict).map((x) => x.symbol));
  for (const s of ["Technology", "Energy", "Finance"]) for (const top of [true, false]) {
    const cell = d.rows.filter((r, i) => sector.get(r[0]) === s && i < 50 === top);
    assert.ok(Math.abs(cell.reduce((a, r) => a + r[2] - r[3], 0)) < 1e-5, `${s} ${top}`);
  }
  for (const r of d.rows) assert.ok(buy.has(r[0]) ? r[3] >= r[2] - 1e-8 && r[3] <= r[2] + 0.01 + 1e-8 : r[3] <= r[2] + 1e-8, r[0]);
  assert.ok(d.counts.active > 0.05 && d.beta !== 0);
});

test("a stock without its data is left out and counted; too few companies or SPY closes write nothing", () => {
  const odd = [input(900, { close: 4 }), input(901, { dvBasis: "session" }), input(902, { closes: null }), input(903, { cap: null }), input(904, { company: null }), input(905, { reports: false })];
  const d = S.steadyOf(DAY, [...five, ...odd], SPY) as S.SteadyDetail;
  assert.deepEqual(d.counts.left, { "price or trading": 2, closes: 1, value: 1, "company number": 1, "10-K or 10-Q": 1 });
  assert.equal(d.rows.some((r) => odd.some((x) => x.symbol === r[0])), false);
  assert.match(S.steadyOf(DAY, five.slice(0, 440), SPY) as string, /^only 440 companies/);
  assert.match(S.steadyOf(DAY, five, SPY.slice(1)) as string, /too few/);
});

const D = (rows: S.SteadyDetail["rows"], beta = 1, poolBeta = 1): S.SteadyDetail => ({ registerId: S.STEADY_ID, version: "steady-v1", day: DAY, beta, poolBeta, rows, counts: { pool: rows.length, buys: 1, held: rows.length, active: 0.1, left: { "price or trading": 0, closes: 0, value: 0, "company number": 0, "10-K or 10-Q": 0 } } });

test("graded by its weights, less beta times SPY and its own trading; a stopped company at its last close, and at zero beside", () => {
  const d = D([["A", 100, 0.5, 0.6], ["B", 100, 0.3, 0.4], ["C", 100, 0.2, 0]], 1.1, 0.9);
  const w = new Map([["A", W([[DAY, 100], [H, 110]], H)], ["B", W([[DAY, 100], [sessionAfter(DAY, 3), 50]], sessionAfter(DAY, 3))], ["C", W([[DAY, 100], [H, 100]], H)]]);
  const o = S.gradeSteady(d, H, w, [100, 102], null)!;
  near(o.net, 0.06 - 0.2 - 1.1 * 0.02 - S.S13.usualCost);
  near(o.netStoppedAtZero, 0.06 - 0.4 - 1.1 * 0.02 - S.S13.usualCost);
  near(o.pool, 0.05 - 0.15 - 0.9 * 0.02);
  assert.deepEqual([o.counts["at H"], o.counts.stopped, o.turnover], [1, 1, null], "a company the list does not hold is not counted");
  near(S.steadyShare(d, H, w), 0.6);
  // The same money run on needs no trade; a list of other companies trades it all.
  const run = [["A", 110, 0.5, 0.66 / 0.86], ["B", 50, 0.5, 0.2 / 0.86]] as S.SteadyDetail["rows"];
  near(S.gradeSteady(d, H, w, [100, 102], D(run))!.cost, 0);
  near(S.gradeSteady(d, H, w, [100, 102], D([["Z", 1, 1, 1]]))!.cost, S.S13.roundTrip);
  assert.equal(S.gradeSteady(d, H, w, [100, null], null), null);
  // No price at all: its money goes to the others in proportion.
  const lone = S.gradeSteady(d, H, new Map([["A", W([[DAY, 100], [H, 110]], H)], ["B", W([[DAY, 100], [H, 900]], H)]]), [100, 100], null)!;
  near(lone.net, 0.1 - S.S13.usualCost);
  near(lone.leftOutMoney, 0.4);
});

test("a look: blocks of 20 sessions with 5 or more graded, both halves and the pool must be beaten, half a point ruled out or not", () => {
  const outs = (n: number, net: (b: number) => number, pool = 0) => Array.from({ length: n * 20 }, (_, i) => ({ day: String(i), net: net(Math.floor(i / 20)), pool }) as S.SteadyOutcome);
  const good = S.steadyLook(outs(12, (b) => 0.006 + (b % 2 ? 0.001 : -0.001)), Number);
  assert.deepEqual([good.rows, good.otherBarsOk, good.halfPointRuledOut], [12, true, false]);
  assert.ok(good.z! > 2);
  assert.equal(S.steadyLook(outs(12, (b) => 0.006 + (b % 2 ? 0.001 : -0.001), 0.01), Number).otherBarsOk, false, "behind the pool");
  assert.equal(S.steadyLook(outs(12, (b) => (b < 6 ? 0.02 : -0.001) + (b % 2 ? 0.001 : -0.001)), Number).otherBarsOk, false, "one half below zero");
  assert.equal(S.steadyLook(outs(12, (b) => (b % 2 ? 0.001 : -0.001)), Number).halfPointRuledOut, true);
  assert.equal(S.steadyLook(outs(1, () => 0.01).slice(0, 4), Number).rows, 0);
});

test("in the store: written once, waits for the next list, graded once, and no return leaves before a look", async () => {
  const { buildSteady, gradeSteadies, runSteady, steadyDry, writeSteady } = await import("./steady.server.ts");
  const sql = await migratedDb();
  const days = [DAY];
  while (days.length < N) days.unshift(previousSession(days[0]));
  const names = five.map((x) => x.symbol), closeOf = five.map((x) => x.closes!);
  await sql`insert into closes_daily (symbol, day, close, adj_factor) select 'SPY', d, c, 1 from unnest(${days}::date[], ${SPY}::float8[]) as t(d, c)`;
  await sql`insert into closes_daily (symbol, day, close, adj_factor) select s, d, c, 1 from unnest(${names.flatMap((s) => days.map(() => s))}::text[], ${names.flatMap(() => days)}::date[], ${closeOf.flat()}::float8[]) as t(s, d, c)`;
  // A close from the day after: nothing of it may reach the list.
  await sql`insert into closes_daily (symbol, day, close, adj_factor) select s, ${nextSession(DAY)}::date, 9999, 1 from unnest(${["SPY", ...names]}::text[]) as t(s)`;
  await sql`insert into screener_rows (symbol, venue, exchange, kind, cap, band, close, day, dollar_vol, dv_basis, verdict, in_scan, bars, sector, sector_asof)
    select s, 'N', 'NASDAQ', 'stock', c, 'large', p, ${DAY}::date, 5e7, 'usual', v, true, 600, x, ${DAY}::date from unnest(${names}::text[], ${five.map((x) => x.cap)}::float8[], ${closeOf.map((c) => c[N - 1])}::float8[], ${five.map((x) => x.verdict)}::int[], ${five.map((x) => x.sector)}::text[]) as t(s, c, p, v, x)`;
  assert.match(await writeSteady(sql, DAY), /^waits: the rule read/, "the Screener's read of the session is not complete");
  await sql`insert into screener_rows (symbol, venue, exchange, kind, band, day, verdict, in_scan, bars) values ('SMALL', 'N', 'NASDAQ', 'stock', 'small', ${DAY}::date, 0, false, 600)`;
  assert.match(await writeSteady(sql, DAY), /^waits: only 0 companies/, "no company numbers stored yet");
  await sql`insert into kv (key, value, at) values ('sec-tickers', ${JSON.stringify({ map: Object.fromEntries(five.map((x) => [x.symbol, x.company])) })}::jsonb, now()) on conflict (key) do update set value = excluded.value`;
  await sql`insert into filing_queue (accession, cik, form, filed, kind, pass) select 'acc-' || c, lpad(c, 10, '0'), '10-Q', '2026-11-02', 'periodic', 1 from unnest(${five.map((x) => x.company!)}::text[]) as t(c)`;
  const built = (await buildSteady(sql, DAY)) as S.SteadyDetail;
  const pure = S.steadyOf(DAY, five.map((x, i) => ({ ...x, close: closeOf[i][N - 1] })), SPY) as S.SteadyDetail;
  assert.deepEqual(built.rows.map((r) => r[0]), pure.rows.map((r) => r[0]));
  assert.ok(built.rows.every((r, i) => Math.abs(r[3] - pure.rows[i][3]) < 1e-6) && Math.abs(built.beta - pure.beta) < 1e-6, "tomorrow's close is not read");
  await sql`delete from closes_daily where close = 9999`;
  assert.match(await writeSteady(sql, "2026-12-31"), /^starts with/);
  assert.match(await writeSteady(sql, DAY), /^2027-01-04 written/);
  assert.match(await writeSteady(sql, DAY), /already written/);
  await sql`insert into closes_daily (symbol, day, close, adj_factor) select s, ${H}::date, 101, 1 from unnest(${["SPY", ...names]}::text[]) as t(s) on conflict do nothing`;
  const until = Date.now() + 60_000;
  assert.deepEqual(await gradeSteadies(sql, { stored: H, until }), { graded: 0, waiting: 1 }, "the list at the horizon is waited for");
  assert.deepEqual(await gradeSteadies(sql, { stored: sessionAfter(H, 3), until }), { graded: 1, waiting: 0 });
  assert.deepEqual(await gradeSteadies(sql, { stored: sessionAfter(H, 3), until }), { graded: 0, waiting: 0 });
  const [g] = await sql<{ outcome: S.SteadyOutcome }>`select outcome from estimates where kind = ${S.STEADY_KIND_20}`;
  assert.equal(g.outcome.cost, S.S13.usualCost);
  const note = await runSteady(sql, new Date("2027-01-05T03:00:00Z"));
  const [card] = await sql<{ value: S.SteadyCard }>`select value from kv where key = ${S.STEADY_CARD_KEY}`;
  assert.deepEqual([card.value.written, card.value.graded], [1, 1]);
  const dry = await steadyDry(sql, new Date("2027-01-05T03:00:00Z"));
  assert.equal(dry.ok, true);
  assert.doesNotMatch(JSON.stringify([note, card.value, dry]), /"net"|"spy"|mean|return/i, "counts only");
});

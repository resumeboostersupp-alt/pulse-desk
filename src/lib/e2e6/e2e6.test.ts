// e2e6 (data and formulas end to end, round 6 of 40): the Opportunities and Best buys records keep their own counts at
// the write (register 2026-12-25-e2e6-record-write-counts), the squeeze volume part counted by NYSE session and the
// board rows' missing sessions (2026-12-25-e2e6-squeeze-rvol2-by-session), the CFTC week change only across one week,
// and the read-only checks' arithmetic. Hand-made rows only; no network.
import "../../../scripts/no-real-fetch.mjs"; // no request leaves the machine (scripts/fetch-guard.test.mjs)
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import type { Sql } from "../db.ts";
import { previousSession } from "../nyse-calendar.ts";
import { NO_INPUTS, rvol2BySession, rvol2Within5, sessionsMissed, setupScore } from "../squeeze.ts";
import { squeezeChart } from "../explosive-board.ts";
import { sessionsDayOf } from "../e2e4/squeeze-sessions.ts";
import { countsAddUp, outsideByOf, outsideCause, writeCountsLine } from "./write-counts.ts";
import { pastYearCase } from "./checks.server.ts";
import { parseCommodityCot } from "../outside/commodities.ts";

aliasImports();

/** The n NYSE sessions ending at `last`, oldest first. */
function sessionsTo(last: string, n: number): string[] {
  const out = [last];
  while (out.length < n) out.unshift(previousSession(out[0]));
  return out;
}

type Put = { s: string; verdict: number | null; inScan?: boolean; bars?: number; day: string; reason?: string | null };
const put = (sql: Sql, o: Put) => sql`insert into screener_rows (symbol, name, venue, exchange, kind, band, close, day, bars, verdict, reading, liquidity, dollar_vol, in_scan, reason) values
  (${o.s}, ${o.s}, 'listed', 'nyse', 'stock', 'mid', 10, ${o.day}::date, ${o.bars ?? (o.inScan ? 1 : 250)}, ${o.verdict}, ${o.verdict == null ? null : o.verdict > 0 ? "buy" : "none"}, 'liquid', 5000000, ${o.inScan ?? false}, ${o.reason ?? null})
  on conflict (symbol) do update set verdict = excluded.verdict, reading = excluded.reading, day = excluded.day, reason = excluded.reason`;

test("records: Opportunities and Best buys keep, at the write, every BUY read and why each left out was left out", async () => {
  const sql = await migratedDb();
  const { writeOpps } = await import("../screener-opps.server.ts");
  const { writeBest } = await import("../screener-best.server.ts");
  const { writePacks } = await import("../screener-every.server.ts");
  const { OUTSIDE_RECORD_NOTE } = await import("../screener-scan.ts");
  const { sessionCloseMs } = await import("../nyse-calendar.ts");
  const day = "2026-12-22";
  const at = sessionCloseMs(day)! + 9 * 3600_000;
  for (let i = 0; i < 6; i++) await put(sql, { s: `S${i}`, verdict: i ? -6 : 2, inScan: true, day });
  for (let i = 0; i < 6; i++) await put(sql, { s: `W${i}`, verdict: 1, day });
  // Three BUYs read outside the registered data: one on Marketstack's closes, one on two years of closes, one whose pack
  // has since moved back inside a year.
  for (const s of ["XMS", "XLONG", "XNOW"]) await put(sql, { s, verdict: 1, day, reason: `Above its average. ${OUTSIDE_RECORD_NOTE}` });
  const long = sessionsTo(day, 500);
  await writePacks(sql, [
    { symbol: "XMS", pack: { d: long.slice(-220), c: long.slice(-220).map(() => 5), v: long.slice(-220).map(() => 1), ms: 12 }, longRead: null, reseed: false },
    { symbol: "XLONG", pack: { d: long, c: long.map(() => 5), v: long.map(() => 1) }, longRead: day, reseed: false },
    { symbol: "XNOW", pack: { d: long.slice(-220), c: long.slice(-220).map(() => 5), v: long.slice(-220).map(() => 1) }, longRead: null, reseed: false },
  ]);
  assert.match(await writeOpps(sql, day, at), /opportunities record written \(7 BUYs\)/);
  assert.match(await writeBest(sql, day, at), /best buys report card written \(10 names, pool 10\)/);
  const rows = await sql<{ kind: string; detail: { writeCounts?: Record<string, unknown>; rows?: unknown[]; pool?: unknown[] } }>`select kind, detail from estimates order by kind`;
  const opp = rows.find((r) => r.kind === "screener3-opps-day")!.detail;
  const best = rows.find((r) => r.kind === "screener4-best-day")!.detail;
  assert.ok(opp.writeCounts, "before (main): the record holds no counts, so 461 against 541 cannot be told apart afterwards");
  const o = opp.writeCounts as never as import("./write-counts.ts").WriteCounts;
  assert.equal(o.v, "wc1");
  assert.equal(o.buysRead, 10);
  assert.equal(o.otherSession, 0);
  assert.equal(o.outsideRecord, 3);
  assert.deepEqual(o.outsideBy, { marketstack: 1, longSpan: 1, notNow: 1 });
  assert.equal(o.oneClass, 0);
  assert.equal(o.kept, 7);
  assert.equal(o.kept, opp.rows!.length);
  assert.deepEqual(o.coverage, { big: 6, bigRead: 6, rest: 9, restRead: 9 });
  assert.ok(countsAddUp(o, true));
  const b = best.writeCounts as never as import("./write-counts.ts").WriteCounts;
  assert.equal(b.buysRead, 10);
  assert.equal(b.outsideRecord, 3, "Best buys keeps them (tier c) and counts them");
  assert.equal(b.kept, 10);
  assert.equal(b.pool, best.pool!.length);
  assert.equal(b.notTradable, 0);
  assert.ok(countsAddUp(b, false));
  assert.match(writeCountsLine(o, "opportunities"), /10 BUY rows read: 0 of a later session, 3 read outside the registered data \(1 on Marketstack's history, 1 on more than 400 days of closes, 1 neither now\) left out, 0 blank-check listings near the cash in trust left out, 0 share classes left out, 7 kept; read when written: 6 of 6/);
});

test("records: the outside-the-record cause follows outsideRecord's two tests in its order", () => {
  const d = sessionsTo("2026-12-24", 300);
  assert.equal(outsideCause({ d, c: d.map(() => 1), v: d.map(() => 1), ms: 3 }), "marketstack");
  assert.equal(outsideCause({ d, c: d.map(() => 1), v: d.map(() => 1) }), "longSpan", "300 sessions run past 401 calendar days");
  assert.equal(outsideCause({ d: d.slice(-200), c: d.slice(-200).map(() => 1), v: d.slice(-200).map(() => 1) }), "notNow");
  assert.equal(outsideCause(null), "notNow");
  assert.deepEqual(outsideByOf(["A", "B"], () => null), { marketstack: 0, longSpan: 0, notNow: 2 });
});

test("squeeze: the 2x-volume part counted across a missing session is not read by session, and the missing sessions are counted", () => {
  const all = sessionsTo("2026-12-24", 70);
  // A 3x volume day 6 sessions back; the 5th session back is the one Yahoo left without volume (the bar is dropped).
  const spike = all[all.length - 6];
  const gone = all[all.length - 5];
  const days = all.filter((d) => d !== gone);
  const volume = days.map((d) => (d === spike ? 300 : 100));
  const t = days.length - 1;
  assert.equal(rvol2Within5(volume, t), true, "before: 'within 5' by position reaches the spike 6 sessions back");
  assert.equal(rvol2BySession(days, volume, t), null, "after: the 55 sessions are not all held, so the part is not read");
  assert.equal(sessionsMissed(days, t), 1);
  // Every session held: the two counts agree, and the spike 6 sessions back is outside the 5.
  const fullVol = all.map((d) => (d === spike ? 300 : 100));
  assert.equal(rvol2BySession(all, fullVol, all.length - 1), rvol2Within5(fullVol, all.length - 1));
  assert.equal(rvol2BySession(all, fullVol, all.length - 1), false);
  assert.equal(sessionsMissed(all, all.length - 1), 0);
  assert.equal(rvol2BySession(all, null, all.length - 1), null, "no volumes, no part");
  assert.equal(sessionsMissed([...all, "2026-12-26"], all.length), null, "a Saturday is not a session");
  // The board chart carries both, beside the position parts.
  const bars = { days, open: volume.map(() => 10), high: volume.map(() => 10), low: volume.map(() => 10), close: volume.map(() => 10), volume };
  assert.deepEqual(squeezeChart(bars, t).sr, [null, 1]);
  assert.equal(squeezeChart(bars, t).rvol2in5, true, "the registered part is unchanged");
});

test("squeeze: the s1 record's third part counts the volume part and the missing sessions on board rows only", () => {
  const inputs = { ...NO_INPUTS, siFloatRank: 0.4, dtcRank: 0.4, siRising: false, catalyst: false, up5: false };
  const row = (s: string, list: "explosive" | "under10", rv: boolean | null, sr: [boolean | null, number | null] | null) => ({ s, day: "2026-12-24", price: 5, lists: [list], inputs: { ...inputs, above20: true, rvol2: rv }, ss: [true, false], sr });
  const rows = [row("AAA", "explosive", true, [null, 1]), row("BBB", "explosive", true, [false, 0]), row("CCC", "explosive", false, [false, 0]), row("DDD", "under10", true, null)];
  const scoreOf = (rv: boolean) => setupScore({ ...inputs, above20: true, rvol2: rv });
  assert.ok(scoreOf(true) >= 2.5 && scoreOf(false) < 2.5, "the fixture straddles the watch line");
  const v1 = { day: "2026-12-24", version: "v1", writtenAt: "x", scored: ["AAA", "BBB", "CCC", "DDD"].map((s) => [s, scoreOf(s !== "CCC"), 1, 5]) as Array<[string, number, 0 | 1, number]>, notScored: {} };
  const rec = sessionsDayOf({ day: "2026-12-24", rows } as never, v1, new Date("2026-12-24T21:00:00Z"))!;
  assert.deepEqual(rec.counts.rvol2, { agree: 1, differ: 1, notBySession: 1 });
  assert.deepEqual(rec.counts.missing55, { read: 3, withGap: 1, sessions: 1 });
  assert.deepEqual(rec.counts.watchChangedBoth, ["BBB"]);
  assert.deepEqual(rec.counts.byList.explosive, { rows: 3, above20Off: 0, up5Off: 0 }, "e2e4's counts keep their shape");
  const d = rec.rows.find((r) => r[0] === "DDD")!;
  assert.deepEqual(d.slice(8), [null, null, null, null], "an Under $10 row has no volume part");
  assert.deepEqual(rec.rows.find((r) => r[0] === "BBB")!.slice(8), [true, false, 0, scoreOf(false)]);
});

test("SEC: the past-the-year count is an upper bound over four quarters that are not the fiscal year and lack a figure", () => {
  const q = (end: string, revenue: number | null) => ({ end, revenue, netIncome: 1, epsDiluted: 1, operatingCashFlow: 1, freeCashFlow: 1 }) as never;
  const quarters = [q("2025-06-30", 1), q("2025-09-30", 1), q("2025-12-31", 1), q("2026-03-31", null)];
  const years = [{ end: "2025-12-31", revenue: 4 }] as never;
  const ttm = (rev: number | null) => ({ end: "2026-03-31", basis: "four quarters", revenue: rev, netIncome: 4, eps: 4, operatingCashFlow: 4, freeCashFlow: 4 }) as never;
  assert.deepEqual(pastYearCase({ quarters, years, ttm: ttm(null) }), { four: true, sameYear: false, lacking: ["revenue"], noTwelve: false });
  assert.deepEqual(pastYearCase({ quarters, years, ttm: ttm(4) }).lacking, []);
  assert.equal(pastYearCase({ quarters: [q("2026-03-31", 1)], years: [], ttm: { end: null, basis: null } as never }).noTwelve, true);
  assert.equal(pastYearCase({ quarters: quarters.slice(0, 3), years, ttm: { end: "2025-12-31", basis: "fiscal year" } as never }).four, false);
});

test("CFTC: the week's change is read only against the week exactly seven days before", () => {
  const w = (date: string, l: number, s: number) => ({ report_date_as_yyyy_mm_dd: `${date}T00:00:00.000`, cftc_contract_market_code: "067651", open_interest_all: "1000", m_money_positions_long_all: String(l), m_money_positions_short_all: String(s), prod_merc_positions_long: "10", prod_merc_positions_short: String(s), swap_positions_long_all: "1", swap__positions_short_all: "1" });
  const weekly = parseCommodityCot([w("2026-12-22", 300, 100), w("2026-12-15", 250, 100)])![0];
  assert.equal(weekly.mmChange, 50);
  assert.equal(weekly.prodChange, 0);
  // A missed week (a shutdown or a report not yet out): the newest row's neighbour is 14 days back.
  const gap = parseCommodityCot([w("2026-12-22", 300, 100), w("2026-12-08", 250, 90)])![0];
  assert.equal(gap.mmChange, null, "before: 40 contracts called the week's change, over two weeks");
  assert.equal(gap.prodChange, null);
  assert.equal(gap.mmNet, 200, "the week's own figures are unchanged");
});

test("gas storage: in a report's first week of January the year-ago figure is the week a year back, not the week before", async () => {
  const { parseWngsr } = await import("../outside/commodity-supply.ts");
  const { readFileSync } = await import("node:fs");
  const raw = JSON.parse(readFileSync(new URL("../__fixtures__/commodities/eia-wngsr.json", import.meta.url), "utf8").replace(/^\uFEFF/, ""));
  assert.equal(parseWngsr(raw)!.total.yearAgo, 3925, "a November week reads as before");
  // The same answer moved to the week ending 2027-01-01: the week before is 2026-12-25, the year-ago week 2026-01-02.
  const jan = { ...raw, current_week: "2027-01-01", week_ago: "2026-12-25", year_ago: "2026-01-02", series: raw.series.map((s: { data: unknown[][] }) => ({ ...s, data: [["2027-01-01", s.data[0][1]], ["2026-12-25", s.data[1][1]], ["2026-01-02", s.data[2][1]]] })) };
  const g = parseWngsr(jan)!;
  assert.equal(g.total.value, 3834);
  assert.equal(g.total.yearAgo, 3925, "before: 3858, the week before, read as a year ago");
  // Without EIA's year_ago field: the row of last year within four days of the same date, never the week before.
  const bare = { ...jan, year_ago: undefined };
  assert.equal(parseWngsr(bare)!.total.yearAgo, 3925);
  const { gasStorageRead } = await import("../explosive-board.ts");
  const st = gasStorageRead(null, { week: g.week, total: g.total });
  assert.equal(st!.latest.value - st!.yearAgo!.value, -91, "the board's 'against a year earlier' is the year's change, not the week's -24");
});

test("futures rolls: a roll found at the newest bar is kept, and laid on the next session's read, so the week change compares one contract", async () => {
  const { priceRows } = await import("../outside/commodities.ts");
  const { addRollJoin, applyKeptJoins } = await import("./roll-log.ts");
  const DAY = 86_400_000;
  const MON = Date.parse("2026-12-14T05:00:00Z");
  // Corn: December's closes rising 0.05% a session to 427.25 on Friday 12-11, then March at 446 on Monday 12-14
  // (the exchange's previous close for March 444), then March at 447 on Tuesday 12-15.
  const old: Array<{ t: number; c: number }> = [];
  for (let i = 0; i < 420; i++) old.push({ t: MON - 3 * DAY - (419 - i) * DAY, c: 427.25 / Math.pow(1.0005, 419 - i) });
  const monday = [...old, { t: MON, c: 446 }];
  const rowMon = priceRows(new Map([["ZC=F", monday]]), new Map([["ZC=F", { price: 446, prev: 444, at: MON + 10 * 3600_000 }]]), MON + 10 * 3600_000).find((r) => r.id === "ZC")!;
  const join = rowMon.changes.rollJoin!;
  assert.ok(join && join.day === "2026-12-14", "found at the newest bar, as commodities3 does");
  const log = addRollJoin(null, "ZC=F", join, MON);
  const tuesday = [...monday, { t: MON + DAY, c: 447 }];
  const tueAt = MON + DAY + 10 * 3600_000;
  const prints = new Map([["ZC=F", { price: 447, prev: 446, at: tueAt }]]);
  const before = priceRows(new Map([["ZC=F", tuesday]]), prints, tueAt).find((r) => r.id === "ZC")!;
  const after = priceRows(new Map([["ZC=F", tuesday]]), prints, tueAt, null, log).find((r) => r.id === "ZC")!;
  // A week back from Tuesday is the Tuesday before (December's contract).
  const decWeekAgo = 427.25 / Math.pow(1.0005, 3);
  assert.ok(Math.abs(before.changes.w1! - (447 / decWeekAgo - 1)) < 1e-9, `before: the week reads across the roll (${before.changes.w1})`);
  assert.ok(before.changes.w1! > 0.045, "before: about +4.8% on a week March rose about 0.8%");
  assert.ok(Math.abs(after.changes.w1! - (447 / (decWeekAgo * (1 + join.gap)) - 1)) < 1e-9, `after: one contract (${after.changes.w1})`);
  assert.ok(after.changes.w1! < 0.01);
  assert.deepEqual(after.rollsJoined, [join]);
  assert.equal(after.changes.price, 447, "the price is untouched");
  assert.equal(before.changes.d1, after.changes.d1, "the day change is untouched");
  // A join whose day has no close in the series is not laid; one on the newest day is left to joinLastRoll.
  assert.deepEqual(applyKeptJoins(tuesday, [{ day: "2026-12-13", gap: 0.04 }]).laid, []);
  assert.deepEqual(applyKeptJoins(monday, [join]).laid, []);
  // The log keeps one join a day and drops joins past 800 days.
  const twice = addRollJoin(log, "ZC=F", { ...join, gap: join.gap + 0.001 }, MON);
  assert.equal(twice["ZC=F"].length, 1);
  assert.deepEqual(addRollJoin(log, "CL=F", { day: "2026-12-14", gap: 0.01 }, MON + 801 * DAY), { "CL=F": [{ day: "2026-12-14", gap: 0.01 }] });
});

test("futures rolls: the RBOB week the gas forecast reads is one contract's week after a kept roll", async () => {
  const { priceRows } = await import("../outside/commodities.ts");
  const { storedRbob } = await import("../weak4/gas-rbob.ts");
  const DAY = 86_400_000;
  const roll = Date.parse("2026-12-31T05:00:00Z");
  // January RBOB 1.90 flat through 12-30; February from 12-31 at 1.95 (previous close 1.95), then 1.96 on 01-04.
  const bars: Array<{ t: number; c: number }> = [];
  for (let i = 0; i < 300; i++) bars.push({ t: roll - (300 - i) * DAY, c: 1.9 });
  bars.push({ t: roll, c: 1.95 }, { t: roll + 4 * DAY, c: 1.96 });
  const log = { "RB=F": [{ day: "2026-12-31", gap: 1.95 / 1.9 - 1 }] };
  const at = roll + 4 * DAY + 3600_000;
  const prints = new Map([["RB=F", { price: 1.96, prev: 1.95, at }]]);
  const read = (rolls: typeof log | null) => storedRbob({ data: { rows: priceRows(new Map([["RB=F", bars]]), prints, at, null, rolls) } })!;
  const weekDollars = (r: { price: number | null; w1: number | null }) => r.price! - r.price! / (1 + r.w1!);
  assert.ok(Math.abs(weekDollars(read(null)) - 0.06) < 1e-9, "before: 6 cents, 5 of them the roll's gap");
  assert.ok(Math.abs(weekDollars(read(log)) - 0.01) < 1e-9, "after: the February contract's 1 cent");
});

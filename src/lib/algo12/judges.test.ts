// algo12: the judges due 2027-03-01 to 04-07, each walked from stored rows to its kept look on made-up rows with a known
// answer: one that must pass, one that must not, one with too few. In-memory Postgres, injected clocks, no network.
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Sql } from "../db.ts";
import { finishOnce, type OnceCell } from "../algo11/cells.ts";
import { at, DAY, H, iso, joinsSettlement, spied, store, stream, type Row } from "../algo11/made-up.ts";
import { bucketChance } from "../events.ts";
import { nextSession } from "../nyse-calendar.ts";
import { rangeChances } from "../weather-forward.ts";
import { derange, extraCell, leanCell, sdayCell, stoppedAfter, type ExtraDay, type LeanRow, type SdayUnit } from "./cells.ts";

aliasImports();
const { algo11Looks } = await import("../algo11/looks.server.ts");
const { algo12Judges, enoughAt, ids, LEAN_CUT } = await import("./judges.server.ts");
globalThis.fetch = (async (input: unknown) => {
  throw new Error(`no network in this test (asked ${String(input)})`);
}) as typeof fetch;

type Entry = { id: string; passRule?: string; test?: string; kill?: string };
const register = (JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")) as { entries: Entry[] }).entries;
const entry = (id: string) => register.find((e) => e.id === id)!;
type Kept = { cell: OnceCell; also: Record<string, unknown> };
const all = async (sql: Sql, id: string, now: number, dry = false) => (await algo11Looks(sql, now, { only: id, dry })).entries;
const kept = async (sql: Sql, id: string, now: number, i = 0) => (await all(sql, id, now))[i].look as unknown as Kept;
const said = (k: Kept, others: number[] = []) => finishOnce(k.cell, others).verdict;
/** Before the day, and on it with dry: counts, no look, and no statement that reads how anything settled. */
async function shut(sql: Sql, id: string, date: string): Promise<{ units: number; graded: number; dueDays: number }> {
  const { spy, asked } = spied(sql);
  const early = (await all(spy, id, at(date) - 60_000))[0];
  assert.deepEqual([early.look, early.gate.open, early.gate.why], [null, false, `counts only until ${date}`]);
  assert.equal((await all(spy, id, at(date, 1), true))[0].look, null);
  assert.ok(asked.length > 0 && !asked.some((q) => joinsSettlement(q) || /\byes\b(?! is not null)/.test(q.replace(/'[^']*'/g, ""))), "a settlement was read early");
  return early.counts;
}
const place = (p: string) => ({ slot: "a", quoted: 0.5, subject: p });

test("each date and count is the register's own", () => {
  const words = (id: string) => { const e = entry(id); return `${String(e.passRule)} ${String(e.kill)}`; };
  assert.match(words(ids.sday), /Judged once on 2027-03-01 on climate dates up to 2027-02-28.*at least 200 units on at least 30 climate dates.*t >= 2\.0/);
  assert.match(words(ids.gaps), /On 2027-03-06 .*30 minutes or more over at least 30 spells/);
  assert.match(words(ids.voices), /Judged once on 2027-03-31.*up to 2027-03-30.*at least 300 station-days on at least 30 climate dates.*>= 2\.0/);
  assert.match(words(ids.lean), /Judged once on 2027-03-31 on rows whose next move is known by 2027-03-24.*at least 60 days with a lean row and 500 lean rows.*at least 3 points.*p <= 0\.01.*q = 0\.10.*10 sessions.*7 days/);
  assert.match(words(ids.extra), /first provider with 600 station-days.*t >= 2.*n >= 300 station-days per half.*by 2027-03-31.*by 2027-09-30: TOO FEW TO TELL/);
  assert.match(words(ids.tomorrow), /No recorder by 2027-03-31/);
  assert.match(words(ids.correction), /Judged once on 2027-04-07.*t >= 2, with at least 300 units over at least 45 calendar days.*t <= -2/);
  const dates = Object.fromEntries(algo12Judges(null as unknown as Sql, 0).map((e) => [e.id, e.date]));
  assert.deepEqual(dates, { [ids.sday]: "2027-03-01", [ids.gaps]: "2027-03-06", [ids.voices]: "2027-03-31", [ids.lean]: "2027-03-31", [ids.extra]: "2027-03-31", [ids.tomorrow]: "2027-03-31", [ids.correction]: "2027-04-07" });
  assert.equal(LEAN_CUT.known, "2027-03-24");
});

// ---------------------------------------------------------------- the settlement day
const LABELS = [{ type: "less", floor: null, cap: 48 }, { type: "between", floor: 48, cap: 49 }, { type: "between", floor: 50, cap: 51 }, { type: "greater", floor: 51, cap: null }];
/** One station-day write: the card says 47 with 2.5 degrees; the airport has already read `high`, and the day ends in range `won`. */
function sdayWrite(station: string, day: string, hour: number, obsHigh: number, won: number, answer: "crowd" | "result" | null = "crowd"): Row[] {
  return LABELS.flatMap((strike, i) => {
    const ref = bucketChance(strike, [47], 2.5)!, subject = `${station}-${day}-${i}`, due = at(day, 30);
    const passed = [48, 50, 52, 999][i] <= obsHigh, said = passed ? 0.01 : Math.min(0.99, Math.max(0.01, i === LABELS.findIndex((_, k) => [48, 50, 52, 999][k] > obsHigh) ? LABELS.slice(0, i + 1).reduce((a, s) => a + bucketChance(s, [47], 2.5)!, 0) : ref));
    const row: Row = { kind: "wx-sday", subject, slot: `${day}T${hour}`, made_at: iso(at(day, 19)), due_at: iso(due), quoted: said, hit: null, detail: { v: "wx-sday-v1", station, day, hour, oursSday: said, oursRef: ref, crowd: 0.25, loose: i === 3, obsHigh, centre: 47, spread: 2.5, strike } };
    const graded: Row = { kind: "crowd", subject, slot: day, made_at: iso(at(day, -10)), due_at: iso(due), quoted: 0.2, detail: { group: "Weather" }, hit: i === won };
    return answer === "crowd" && hour === 13 ? [row, graded] : [row];
  });
}
const dayBack = (n: number) => iso(at("2027-02-28") - n * DAY).slice(0, 10);
test("settlement day: shut before 03-01, a pass, a fail, too few, and what is left out", async () => {
  const make = async (days: number, won: (d: number) => number) => {
    const sql = await migratedDb();
    await store(sql, Array.from({ length: days }, (_, d) => sdayWrite("KMDW", dayBack(d), 13, 48 + (d % 2), won(d))).flat());
    return sql;
  };
  const good = await make(210, (d) => (d % 10 ? 1 : 2));
  await store(good, [
    ...sdayWrite("KMIA", dayBack(3), 13, 48, 1, null), // no answer yet
    ...sdayWrite("KMIA", dayBack(4), 13, 48, 9), // no range settled yes
    ...sdayWrite("KMDW", "2027-03-01", 13, 48, 1), // after the last climate date
    ...sdayWrite("KMDW", dayBack(5), 14, 48, 1), // another hour: reported only
    { ...place("silent:KBOS"), kind: "wx-sday", slot: `${dayBack(5)}T13`, made_at: iso(at(dayBack(5))), due_at: iso(at(dayBack(5))), detail: { why: "no METAR read" }, hit: null },
  ]);
  // A contract with no graded crowd row takes the exchange's own stored result.
  const alone = `KMDW-${dayBack(7)}-1`;
  await good`delete from estimates where kind = 'crowd' and subject = ${alone}`;
  assert.equal((await shut(good, ids.sday, "2027-03-01")).graded, 210, "one station-day waits for its answer");
  await good`insert into bet_results (venue, id, yes) values ('kalshi', ${alone}, true)`;
  assert.equal((await shut(good, ids.sday, "2027-03-01")).graded, 211);
  const k = await kept(good, ids.sday, at("2027-03-01", 1));
  assert.deepEqual([k.cell.rows, k.cell.dueDays, k.cell.barsOk, said(k)], [210, 210, true, "PASSES"], JSON.stringify(k.cell));
  assert.equal(said(k, Array.from({ length: 400 }, () => 1)), "PASSES");
  const also = k.also as { byHour: Record<string, { againstTheCard: { units: number } }>; leftOut: unknown; silent: unknown; alreadyInSettledRange: number; placebo: { dates: number; void: boolean } };
  assert.deepEqual([also.byHour[14].againstTheCard.units, also.leftOut, also.silent, also.alreadyInSettledRange], [1, { aRangeWithoutItsAnswer: 1, notExactlyOneYes: 1 }, { "no METAR read": 1 }, 0.9]);
  // One station a day: no other station's high to swap in, so the placebo says nothing.
  assert.ok(also.placebo.dates <= 1 && !also.placebo.void);
  assert.doesNotMatch(JSON.stringify(k), /NaN|Infinity/);
  assert.equal(said(await kept(await make(210, () => 0), ids.sday, at("2027-03-01", 1))), "DID NOT PASS", "the day ended where the version said it could not");
  assert.equal(said(await kept(await make(199, () => 1), ids.sday, at("2027-03-01", 1))), "TOO FEW TO TELL");
});
test("settlement day: the placebo as registered voids even a version that is right every time", () => {
  // Written down for the owner of the entry: another station's high almost always moves the score a long way, so a |t| above
  // 2 is the usual draw. Here every write is right and the swapped highs are wrong, and the entry's own words say VOID.
  const range = (i: number, high: number, won: number) => ({ ticker: String(i), said: i === won ? 0.9 : 0.03, ref: 0.25, crowd: null, loose: false, strike: LABELS[i], y: (i === won ? 1 : 0) as 0 | 1, high });
  const units: SdayUnit[] = Array.from({ length: 40 }, (_, d) => ["A", "B", "C", "D", "E", "F"].map((station, s) => { const high = 44 + 3 * ((s + d) % 4); const won = high < 48 ? 0 : high < 50 ? 1 : high < 52 ? 2 : 3; return { station, day: dayBack(d), hour: 13, obsHigh: high, centre: high, spread: 2.5, ranges: LABELS.map((_, i) => range(i, high, won)) }; })).flat();
  const r = sdayCell(units);
  assert.deepEqual([r.cell.rows, r.cell.enough, r.cell.barsOk, r.placebo.void, finishOnce(r.cell, []).verdict], [240, true, true, true, "verdict: VOID"], JSON.stringify(r));
  assert.deepEqual(sdayCell(units).placebo, r.placebo, "the draws repeat");
  for (let n = 2; n < 7; n++) assert.ok(derange(n, stream(n))!.every((x, i) => x !== i));
  assert.equal(derange(1, stream(1)), null);
});

// ---------------------------------------------------------------- the gap sightings
test("gap sightings: one word a kind, over the spells first seen by the day, with the table", async () => {
  const sql = await migratedDb();
  const add = (kind: string, n: number, minutes: number, day: string) => sql.query(`insert into arb_sightings (key, kind, source, first_seen, last_seen, checks, best_profit, outlay) select $1 || g || $4, $1, 'gaps', $4::date + g * interval '1 hour', $4::date + g * interval '1 hour' + $3 * interval '1 minute', case when $3 > 0 then 3 else 1 end, g, 10 from generate_series(1, $2::int) g`, [kind, n, minutes, day]);
  await add("cross", 30, 30, "2027-01-02"); // at the bar on both counts
  await add("ladder", 29, 600, "2027-01-02"); // long, one spell short
  await add("field", 40, 0, "2027-01-02");
  await add("ladder", 5, 600, "2027-03-08"); // first seen after the day
  await sql`insert into gap_checks (at, found, beat_cash) values ('2027-01-03', 1, 0), ('2027-01-04', 0, 0), ('2027-03-09', 1, 0)`;
  await sql`insert into arb_checks (at, source, found) values ('2027-01-02', 'related', 1), ('2027-01-05', 'related', 0)`;
  assert.equal((await shut(sql, ids.gaps, "2027-03-06")).units, 99);
  const k = await kept(sql, ids.gaps, at("2027-03-10"));
  assert.equal(said(k), "cross: lasting; field: fleeting; ladder: fleeting");
  const also = k.also as { shareOfChecksWithAGap: number; tooFewForAWord: string[]; table: { rows: Array<{ kind: string; spells: number; seenOnce: number; totalProfit: number }> } };
  assert.deepEqual([also.shareOfChecksWithAGap, also.tooFewForAWord], [0.5, ["ladder"]]);
  assert.deepEqual(also.table.rows.map((r) => [r.kind, r.spells, r.seenOnce, r.totalProfit]), [["cross", 30, 0, 465], ["field", 40, 40, 820], ["ladder", 29, 0, 435]]);
});

// ---------------------------------------------------------------- the shifted voices
const RANGES = [{ label: "47 or below", lo: null, hi: 47 }, { label: "48 to 49", lo: 48, hi: 49 }, { label: "50 to 51", lo: 50, hi: 51 }, { label: "52 or above", lo: 52, hi: null }];
const live = RANGES.map((r) => ({ ...r, lo: r.lo ?? -Infinity, hi: r.hi ?? Infinity }));
function voiceDay(voice: string, station: string, day: string, right: boolean, i: number): Row[] {
  const settled = right ? (i % 5 ? "50 to 51" : "52 or above") : i % 5 ? "48 to 49" : "47 or below", due = at(day, 40);
  const base = { kind: "weather-fwd", slot: day, made_at: iso(at(day, -7)), due_at: iso(due), quoted: 0.4 };
  return [{ ...base, subject: `${station}|${voice}`, hit: settled === "48 to 49", outcome: { reading: 50, settled }, detail: { kind: station === "KNYC" ? "low" : "high", center: 48, spread: 2.5, pick: "48 to 49", ranges: RANGES, shifted: { v: "wx-fwd-shift-v1", chances: rangeChances(live, 50.8, 2.5), pick: "50 to 51" } } }];
}
test("shifted voices: each voice on its own, a pass, a fail, too few, and no row that settled nowhere", async () => {
  const sql = await migratedDb(), stations = ["KMDW", "KMIA", "KAUS", "KBOS", "KDCA", "KLAX", "KNYC"], last = at("2027-03-30");
  const days = Array.from({ length: 45 }, (_, d) => iso(last - d * DAY).slice(0, 10));
  await store(sql, days.flatMap((day, d) => stations.flatMap((s, i) => [...voiceDay("nbm", s, day, true, d + i), ...voiceDay("hrrr", s, day, false, d + i)])));
  await store(sql, voiceDay("nbm", "KMDW", "2027-03-31", true, 1)); // after the last climate date
  const early = days[44] < "2027-03-01" ? iso(at(days[44]) - DAY).slice(0, 10) : "";
  await store(sql, voiceDay("nbm", "KMDW", early, true, 1).map((r) => ({ ...r, outcome: { missing: true } })));
  assert.deepEqual((({ graded, dueDays }) => [graded, dueDays])(await shut(sql, ids.voices, "2027-03-31")), [316, 46]);
  const [nbm, hrrr] = [await kept(sql, ids.voices, at("2027-03-31", 1), 0), await kept(sql, ids.voices, at("2027-03-31", 1), 1)];
  assert.deepEqual([nbm.cell.rows, nbm.cell.dueDays, said(nbm), said(hrrr)], [315, 45, "PASSES", "DID NOT PASS"], JSON.stringify([nbm.cell, hrrr.cell]));
  const also = nbm.also as { lowsApart: { lows: { units: number } }; hitsOnTheSameDays: { days: number }; byStation: Record<string, unknown> };
  assert.deepEqual([also.lowsApart.lows.units, also.hitsOnTheSameDays.days, Object.keys(also.byStation).length], [45, 0, 7]);
  assert.doesNotMatch(JSON.stringify(nbm), /NaN|Infinity/);
  const few = await migratedDb();
  await store(few, days.slice(0, 29).flatMap((day, d) => Array.from({ length: 11 }, (_, i) => voiceDay("nbm", `K${i}`, day, true, d + i)).flat()));
  const f = await kept(few, ids.voices, at("2027-03-31", 1), 0);
  assert.deepEqual([f.cell.rows, said(f)], [319, "TOO FEW TO TELL"], "enough rows, 29 days");
});

// ---------------------------------------------------------------- the lean and the next move
/** `days` days of `n` leaning rows, `share` of them right, beside as many rows with no lean that go up half the time. */
const leaning = (days: number, n: number, share: number): LeanRow[] => Array.from({ length: days }, (_, d) => Array.from({ length: 2 * n }, (_, i): LeanRow => { const up = i % 2 === 0, lean = i < n ? (up ? 1 : -1) : 0, right = i < Math.round(n * share); return { day: iso(at("2026-12-15") + d * DAY).slice(0, 10), lean, move: (i < n ? (right ? lean : -lean) : up ? 1 : -1) * 0.01 }; })).flat();
test("lean: each cell has its own word, and the family of six counts", () => {
  const { cell, read } = leanCell({ "A-e": leaning(60, 10, 0.7), "A-c": leaning(60, 10, 0.5), "A-f": leaning(59, 10, 0.7), "A-x": leaning(60, 8, 0.7), "B-Kalshi": [], "B-Polymarket": leaning(60, 10, 0.3) });
  assert.deepEqual(cell.own, { "A-e": "PASSES", "A-c": "DID NOT PASS", "A-f": "TOO FEW TO TELL", "A-x": "TOO FEW TO TELL", "B-Kalshi": "TOO FEW TO TELL", "B-Polymarket": "DID NOT PASS" }, JSON.stringify(read));
  const e = read["A-e"] as { hitRate: number; expected: number; rows: number; p: number; adjustedP: number };
  assert.deepEqual([e.rows, e.hitRate, e.expected], [600, 0.7, 0.5]);
  assert.ok(Math.abs(e.adjustedP - 6 * e.p) < 1e-12);
  // The two sides of the 3-point bar, and a move of zero is no row.
  const near = (hit: number) => leanCell({ a: leaning(100, 100, hit) }).cell.own!.a;
  assert.deepEqual([near(0.52), near(0.54)], ["DID NOT PASS", "PASSES"]);
  assert.equal(leanCell({ a: leaning(60, 10, 0.7).map((r) => ({ ...r, move: 0 })) }).cell.own!.a, "TOO FEW TO TELL");
  const d = ["a", "b", "c", "d", "e"];
  assert.deepEqual([stoppedAfter(new Set(d), d, 2), stoppedAfter(new Set(["a", "d"]), d, 2)], [null, { lastBefore: "a", from: "b", days: 2 }]);
});
test("lean: from the stored rows, one store a move, a price a full day later, and rows before a stop only", async () => {
  const sql = await migratedDb(), days: string[] = [];
  for (let d = "2026-12-14"; days.length < 12; d = nextSession(d)) days.push(d);
  const names = ["AAA", "BBB", "CCC"];
  await store(sql, days.slice(0, 11).map((day): Row => ({ kind: "sentiment3-day", subject: "day", slot: day, made_at: iso(at(day, 22)), due_at: iso(at(day, 22)), quoted: null, hit: null, detail: { day, rows: [["AAA", "e", 30], ["BBB", "e", -45], ["CCC", "e", 5], ["GC=F", "f", 25], ["EURUSD=X", "x", null]] } })));
  for (const [i, day] of days.entries()) for (const s of names) await sql`insert into closes_daily (symbol, day, close, adj_factor) values (${s}, ${day}::date, ${(s === "BBB" ? 100 - i : 100 + i) * (i < 3 ? 2 : 1)}, ${i < 3 ? 0.5 : 1})`;
  await store(sql, days.map((day, i): Row => ({ kind: "breakout-day", subject: "day", slot: day, made_at: iso(at(day, 22)), due_at: iso(at(day, 22)), quoted: null, hit: null, detail: { ids: ["GC=F"], closes: [2000 + i] } })));
  const mark = (id: string, day: string, word: string) => sql`insert into bet_mood_marks (venue, event_id, outcome_id, day, at, mood) values ('kalshi', ${`E${id}`}, ${id}, ${day}::date, ${`${day}T13:00:00Z`}::timestamptz, ${JSON.stringify({ word })}::jsonb)`;
  const tick = (id: string, when: string, p: number) => sql`insert into bet_ticks (venue, id, at, bid, ask) values ('kalshi', ${id}, ${when}::timestamptz, ${p - 0.01}, ${p + 0.01})`;
  const daily = (id: string, day: string, p: number) => sql`insert into bet_marks (venue, id, day, price, bid, ask, closes_at, fee_rate) values ('kalshi', ${id}, ${day}::date, ${p}, ${p}, ${p}, '2027-06-01', 0.07)`;
  await mark("T1", "2026-12-15", "leans yes"); // quotes on both sides; the one 23 hours later must not be used
  await tick("T1", "2026-12-15T12:50:00Z", 0.4); await tick("T1", "2026-12-16T12:00:00Z", 0.1); await tick("T1", "2026-12-16T13:00:00Z", 0.5); await daily("T1", "2026-12-15", 0.9);
  await mark("T2", "2026-12-15", "leans no"); // daily prices only: the next day's is not surely a day later
  await daily("T2", "2026-12-15", 0.4); await daily("T2", "2026-12-16", 0.9); await daily("T2", "2026-12-17", 0.3);
  await mark("T3", "2026-12-15", "leans yes"); // no later price
  await daily("T3", "2026-12-15", 0.4);
  await mark("T4", "2026-12-15", "reporting"); await daily("T4", "2026-12-15", 0.4); await daily("T4", "2026-12-18", 0.6);
  await mark("", "2026-12-15", "leans yes");
  await shut(sql, ids.lean, "2027-03-31");
  const k = await kept(sql, ids.lean, at("2027-03-31", 1));
  type C = { allRows: number; rows: number; days: number; hitRate: number; atForty: { rows: number }; moveAfterFee: { units: number; mean: number } };
  const also = k.also as { cells: Record<string, C>; betsWithoutAPrice: number; betsWithoutAnOutcome: number; stopped: { markets: { lastBefore: string } | null; bets: { lastBefore: string } | null } };
  // The daily record stopped after eleven sessions; every one of them has its next close, over a split too.
  assert.deepEqual([also.stopped.markets?.lastBefore, also.stopped.bets?.lastBefore], [days[10], "2026-12-15"]);
  assert.deepEqual([also.cells["A-e"].allRows, also.cells["A-e"].rows, also.cells["A-e"].hitRate, also.cells["A-e"].atForty.rows], [33, 22, 1, 11]);
  assert.deepEqual([also.cells["A-f"].rows, also.cells["A-x"].allRows], [11, 0]);
  assert.deepEqual([also.cells["B-Kalshi"].allRows, also.cells["B-Kalshi"].rows, also.cells["B-Kalshi"].hitRate, also.betsWithoutAPrice, also.betsWithoutAnOutcome], [3, 2, 1, 1, 1]);
  assert.ok(Math.abs(also.cells["B-Kalshi"].moveAfterFee.mean - (0.1 + 0.1) / 2 + 0.02) < 1e-9, JSON.stringify(also.cells["B-Kalshi"]));
  assert.match(said(k), /^A-c: TOO FEW TO TELL; A-e: TOO FEW TO TELL;/);
});

// ---------------------------------------------------------------- the further forecasts
const extraDays = (n: number, good: boolean): ExtraDay[] => { const r = stream(5); return Array.from({ length: n }, (_, i) => { const high = 50 + 10 * r(), miss = 1 + r(); return { station: `K${i % 6}`, day: iso(at("2027-01-01") + Math.floor(i / 6) * DAY).slice(0, 10), corrected: high + miss, provider: good ? high - miss : high + 3 * miss, high }; }); };
test("extra forecasts: no stored forecast by 03-31 is too few; stored ones wait for 600, then are read once", async () => {
  const sql = await migratedDb();
  await shut(sql, ids.extra, "2027-03-31");
  assert.equal(said(await kept(sql, ids.extra, at("2027-03-31", 1))), "verdict: TOO FEW TO TELL");
  const [t] = await all(sql, ids.tomorrow, at("2027-03-31", 1));
  assert.equal(said(t.look as unknown as Kept), "verdict: TOO FEW TO TELL");

  const stored = await migratedDb();
  const put = async (from: string, n: number) => {
    for (let d = 0; d < n; d++) for (const [series, station] of [["KXHIGHCHI", "KMDW"], ["KXHIGHMIA", "KMIA"], ["KXHIGHAUS", "KAUS"], ["KXHIGHTBOS", "KBOS"], ["KXHIGHTDC", "KDCA"], ["KXHIGHLAX", "KLAX"]]) {
      const day = iso(at(from) + d * DAY).slice(0, 10), high = 50 + (d % 7), before = iso(at(day, -8));
      await stored`insert into observations (series_id, period_start, period_end, value, known_at) values (${`owm:${station}:high-fcst-d1-1d`}, ${day}::date, ${day}::date, ${high - 1}, ${before}::timestamptz)`;
      await stored`insert into climate_acis (station, day, high) values (${station}, ${day}::date, ${high})`;
      await store(stored, [{ kind: "crowd", subject: `${series}-${day}-B1`, slot: "a", made_at: before, due_at: iso(at(day, 30)), quoted: 0.5, hit: null, detail: { group: "Weather", title: `Somewhere high, ${day}`, centre: high + 1 + (d % 3) } }]);
    }
  };
  await put("2027-02-01", 10);
  const waits = (await all(stored, ids.extra, at("2027-03-31", 1)))[0];
  assert.deepEqual([waits.look, waits.counts.graded], [null, 60]);
  assert.match(waits.gate.why, /60 of 600 station-days/);
  assert.equal(said(await kept(stored, ids.extra, at("2027-09-30", 1))), "verdict: TOO FEW TO TELL");
});
test("extra forecasts: the bar needs both halves, and the placebo as registered voids a forecast that helps", () => {
  const word = (xs: ExtraDay[]) => extraCell(xs).cell.own!.verdict;
  assert.equal(word(extraDays(590, true)), "TOO FEW TO TELL");
  const good = extraCell(extraDays(720, true));
  assert.deepEqual([good.cell.barsOk, good.cell.own!.verdict], [true, "VOID"], JSON.stringify(good.read));
  // Stations whose forecasts do not differ on a date leave the placebo nothing to say only where there is one a date.
  const alone = extraDays(720, true).map((x, i) => ({ ...x, day: iso(at("2025-01-01") + i * DAY).slice(0, 10) }));
  assert.equal(word(alone), "PASSES");
  assert.equal(word(extraDays(720, false).map((x, i) => ({ ...x, day: alone[i].day }))), "DID NOT PASS");
  const day = (n: number, k: number) => Array.from({ length: n * k }, (_, i) => ({ day: iso(at("2027-01-01") + Math.floor(i / k) * DAY).slice(0, 10) }));
  assert.deepEqual([enoughAt(day(99, 6)), enoughAt(day(100, 6)), enoughAt(day(101, 6))], [null, "2027-04-10", "2027-04-10"]);
});

// ---------------------------------------------------------------- the station correction
test("weather correction: one unit a station-day, its first corrected day, and the entry's four words", async () => {
  const last = at("2027-03-31"), day = (d: number) => iso(last - d * DAY).slice(0, 10);
  /** `better`: the corrected chance is nearer the answer on this share of station-days. */
  const make = async (days: number, stations: number, better: (i: number) => boolean) => {
    const sql = await migratedDb(), rows: Row[] = [];
    for (let d = 0; d < days; d++) for (let s = 0; s < stations; s++) for (let k = 0; k < 2; k++) {
      const hit = k === 0, good = better(d * stations + s), [near, far] = hit ? [0.7, 0.5] : [0.3, 0.5];
      const base = { kind: "crowd", subject: `KX${s}-${day(d)}-${k}`, due_at: iso(at(day(d), 30)), quoted: 0.5, hit };
      const detail = { group: "Weather", title: `Place ${s} high, ${day(d)}`, ours: good ? near : far, oursRaw: good ? far : near, correctedBy: "cli-store", correctionDays: { n: 16, cli: 10, acis: d % 2, ncei: 0 } };
      rows.push({ ...base, slot: "b", made_at: iso(at(day(d), -8)), detail });
      // The day before that the correction had not reached it, and the day after says something wild: neither is the unit.
      rows.push({ ...base, slot: "a", made_at: iso(at(day(d), -32)), detail: { ...detail, ours: detail.oursRaw, correctedBy: null } }, { ...base, slot: "c", made_at: iso(at(day(d), 2)), detail: { ...detail, ours: hit ? 0.02 : 0.98 } });
    }
    await store(sql, rows);
    return sql;
  };
  const good = await make(50, 6, (i) => i % 5 > 0);
  await store(good, [{ kind: "crowd", subject: "KXN", slot: "a", made_at: iso(at("2027-02-01")), due_at: iso(at("2027-02-02")), quoted: 0.5, hit: true, detail: { group: "Weather", title: "Nowhere high, 2027-02-01", ours: 0.4, oursRaw: 0.4, correctedBy: null } }]);
  const c = await shut(good, ids.correction, "2027-04-07");
  assert.deepEqual([c.units, c.graded, c.dueDays], [300, 300, 50]);
  const k = await kept(good, ids.correction, at("2027-04-07", 1));
  assert.deepEqual([k.cell.rows, k.cell.dueDays, said(k)], [300, 50, "verdict: PASSES"], JSON.stringify(k.cell));
  const also = k.also as { stationDaysNeverCorrected: number; withAnAcisDay: { units: number }; shareWithAnyNceiDay: number };
  assert.deepEqual([also.stationDaysNeverCorrected, also.withAnAcisDay.units, also.shareWithAnyNceiDay], [1, 150, 0]);
  const verdict = async (days: number, n: number, better: (i: number) => boolean) => said(await kept(await make(days, n, better), ids.correction, at("2027-04-07", 1)));
  assert.equal(await verdict(50, 6, (i) => (i + Math.floor(i / 6)) % 2 > 0), "verdict: NO DIFFERENCE");
  assert.equal(await verdict(44, 7, () => true), "verdict: TOO FEW TO TELL", "enough station-days, 44 days");
  assert.equal(await verdict(20, 6, (i) => i % 5 === 0), "verdict: FAILS", "the entry names no count for a fail");
});

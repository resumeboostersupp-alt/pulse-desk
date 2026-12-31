// wx2 on made-up rows: the count that chooses the words of two weather tests, and the judge of the two tests on the rows of
// the day itself. In-memory Postgres, injected clocks, no network.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { finishOnce, type OnceCell } from "../algo11/cells.ts";
import { at, DAY, freshStore, iso, joinsSettlement, spied, store, stream, withoutCounts, type Row } from "../algo11/made-up.ts";
import type { Sql } from "../db.ts";
import { bucketChance } from "../events.ts";
import { verdictFor } from "../test-ledger.ts";
import { aliasImports } from "../test-pglite.ts";

aliasImports();
const { allLooks } = await import("../algo11/looks.server.ts");
const { readOnce } = await import("../algo11/once.server.ts");
const { algo12Judges } = await import("../algo12/judges.server.ts");
const { countOf, firstTest, MARKS, markRows, marksCount, secondTest, WORDS } = await import("./marks-count.server.ts");
const { DAY_OF, dayOfJudges, halvesCell } = await import("./day-of-judge.server.ts");
type Entry = { id: string; passRule: string; rows?: unknown; wordingRule?: string; closed?: Array<{ id: string; why: string }> };
const register = (JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")) as { entries: Entry[] }).entries;
const entry = (id: string) => register.find((e) => e.id === id)!;
type Kept = { cell: OnceCell & { halvesT?: Array<number | null> }; also: Record<string, unknown> };
const plus = (day: string, n: number) => iso(at(day) + n * DAY).slice(0, 10);
const readsAnEnding = (q: string) => joinsSettlement(q) || /\byes\b(?! is not null)/.test(q);

// ---------------------------------------------------------------- the count
const STATIONS = ["KMDW", "KMIA", "KAUS", "KBOS", "KDCA", "KLAX", "KNYC"];
const RANGES = [{ label: "47 or below", ticker: "a", lo: null, hi: 47, crowd: 0.2 }, { label: "48 to 49", ticker: "b", lo: 48, hi: 49, crowd: 0.5 }, { label: "50 to 51", ticker: "c", lo: 50, hi: 51, crowd: 0.2 }, { label: "52 or above", ticker: "d", lo: 52, hi: null, crowd: 0.1 }];
type Say = { exchange: string | null; excluded?: string; graded?: boolean };
/** Every row of one day of the forward log: the crowd's and the three voices'. The report says 48 to 49. */
function logDay(day: string, say: (station: string, i: number) => Say): Row[] {
  return STATIONS.flatMap((station, i) => {
    const s = say(station, i), settled = "48 to 49", graded = s.graded !== false;
    const base = { kind: "weather-fwd", slot: day, made_at: iso(at(day, -7)), due_at: iso(at(day, 41)), quoted: 0.5, hit: graded ? true : null, outcome: graded ? { reading: 48, settled, exchange: s.exchange, disagrees: s.exchange == null ? null : s.exchange !== settled } : null };
    const ranges = RANGES.map((r) => ({ ...r, ticker: `${station}-${day}-${r.ticker}`, loose: false }));
    return [
      { ...base, subject: `${station}|crowd`, detail: { station, voice: "crowd", pick: settled, ranges, excluded: s.excluded ?? null } },
      ...["nws", "nbm", "hrrr"].map((voice) => ({ ...base, subject: `${station}|${voice}`, detail: { station, voice, kind: "high", center: 48.4, spread: 2.5, pick: i % 3 ? settled : "50 to 51", ranges, ...(voice === "nws" || day < "2027-01-05" ? {} : { shifted: { v: "wx-fwd-shift-v1", chances: [0.2, 0.4, 0.3, 0.1], pick: settled } }) } })),
    ];
  });
}
const START = "2026-12-04";
async function log(days: number, say: (d: number, i: number) => Say): Promise<Sql> {
  const sql = await freshStore();
  await store(sql, Array.from({ length: days }, (_, d) => logDay(plus(START, d), (_s, i) => say(d, i))).flat());
  return sql;
}
const agree: Say = { exchange: "48 to 49" }, other: Say = { exchange: "50 to 51" }, none: Say = { exchange: null };

test("the lines are the entry's words", () => {
  const w = entry(MARKS.id).wordingRule ?? "";
  for (const x of [WORDS.shown, WORDS.not, MARKS.from, `at least ${MARKS.bothDays} days hold both`, `at least ${MARKS.holds} of 100`, `at most ${MARKS.differ} of 100`]) assert.ok(w.includes(x), x);
  assert.deepEqual([[100, 100, 3], [100, 99, 0], [1000, 900, 27], [1000, 899, 0], [1000, 900, 28]].map(([days = 0, holdBoth = 0, differ = 0]) => countOf({ days, holdBoth, differ }).ok), [true, false, true, false, false]);
});

test("the first test: its own counted days, with those left out only because Kalshi paid another range", async () => {
  const sql = await log(60, (d, i) => (d === 20 && i < 3 ? other : d === 21 && i === 0 ? { ...other, excluded: "crowd's top range is tied" } : d === 22 && i === 0 ? none : d === 23 && i === 0 ? { ...none, graded: false } : agree));
  const got = firstTest(await markRows(sql));
  // The count of 300 days on 45 dates is met on the 45th date: 45 x 7 days, less one excluded and one without a report.
  assert.deepEqual(got.nbm?.all, { days: 313, holdBoth: 312, differ: 3, holdsShare: 0.9968, differShare: 0.0096, ok: true });
  assert.deepEqual([got.nbm?.since.days, got.nbm?.since.differ, got.nbm?.words, got.nws?.words], [313 - 70, 3, WORDS.shown, WORDS.shown]);
  const rows = await markRows(sql), { forwardRecord } = await import("../weather-forward.ts"), record = forwardRecord(rows, "2027-03-31");
  assert.throws(() => firstTest(rows.filter((r) => !(r.voice === "crowd" && r.date === "2026-12-10")), record), /do not count the same days/);
});

test("a thin match, a match on older days only, or too many days that differ keep the words about the report", async () => {
  const words = async (say: (d: number, i: number) => Say) => firstTest(await markRows(await log(50, say))).hrrr?.words;
  assert.equal(await words((_d, i) => (i === 0 ? none : agree)), WORDS.not, "six of seven days hold a settlement");
  assert.equal(await words((d, i) => (d >= 10 && d < 15 && i < 6 ? none : agree)), WORDS.not, "nine of ten over all days, fewer since the rules changed");
  assert.equal(await words((d, i) => (d % 4 === 0 && i === 0 ? other : agree)), WORDS.not);
  assert.equal(await words(() => agree), WORDS.shown);
});

test("the second test: the days its own judge scores, and the first test's days that differ as the most they can be", async () => {
  const sql = await log(70, (d, i) => (d === 5 && i < 4 ? other : d === 40 && i < 2 ? other : d === 41 && i === 0 ? none : d === 42 && i === 0 ? { ...none, graded: false } : agree));
  const got = secondTest(await markRows(sql)), days = (70 - 32) * 7 - 1;
  assert.deepEqual(got.nbm?.all, { days, holdBoth: days - 1, differ: 2, holdsShare: Math.round(((days - 1) / days) * 1e4) / 1e4, differShare: Math.round((2 / (days - 1)) * 1e4) / 1e4, ok: true });
  const own = algo12Judges(sql, at("2027-03-31")).filter((e) => e.id === MARKS.second);
  assert.deepEqual(await Promise.all(own.map(async (e) => (await e.cell()).rows)), [days, days], "the same days as its own judge");
});

test("read once when every voice has its verdict; before that no share and nothing that differs is shown", async () => {
  const sql = await log(30, () => agree), { spy, asked } = spied(sql);
  const read = (s: Sql, day: string) => readOnce(s, marksCount(s, at(day, 1)), at(day, 1));
  const early = await read(spy, "2027-01-03");
  assert.deepEqual(early.map((r) => [r.part, r.counts.units, r.look]), [["first test", 210, null], ["second test", 0, null]]);
  assert.match(early[0]?.counts.note ?? "", /210 hold a settlement/);
  assert.ok(asked.length > 0 && !asked.some((q) => /outcome|disagrees|select subject, slot/.test(withoutCounts(q))), "whether a settlement is stored, never which; the rows themselves are not read");
  for (const q of ["e.outcome->>'exchange' = 'x'", "e.outcome->>'exchange' as x", "e.outcome->>'disagrees' is not null"]) assert.match(withoutCounts(q), /outcome/);
  const waiting = await read(sql, "2027-03-31");
  assert.deepEqual(waiting.map((r) => [r.look, /has no verdict yet for nws, nbm, hrrr/.test(r.gate.why)]), [[null, true], [null, true]]);
  await sql`delete from estimates`;
  await store(sql, Array.from({ length: 50 }, (_, d) => logDay(plus(START, d), () => agree)).flat());
  const day = await read(sql, "2027-01-24");
  assert.deepEqual([day[0]?.look?.cell.own, day[1]?.look], [{ nws: WORDS.shown, nbm: WORDS.shown, hrrr: WORDS.shown }, null], "the first part opens with the first test's verdicts, the second waits for its day");
  // A dry read, before or after the day, shows what was kept and never reads the rows.
  for (const d of ["2027-02-01", "2027-04-30"]) {
    const dry = spied(sql), got = await readOnce(dry.spy, marksCount(dry.spy, at(d, 1), true), at(d, 1), { dry: true });
    assert.deepEqual(got.map((r) => r.look != null), [true, false], d);
    assert.ok(!dry.asked.some((q) => /outcome/.test(withoutCounts(q))), d);
  }
  const last = await read(sql, "2027-03-31");
  assert.equal(last[1]?.look?.cell.own?.nbm, WORDS.shown);
  assert.equal(last[0]?.look?.readAt, day[0]?.look?.readAt, "the first reading stands");
  assert.doesNotMatch(JSON.stringify(last), /NaN|Infinity/);
});

// ---------------------------------------------------------------- the judge of the day itself
const STRIKES = [{ type: "less", floor: null, cap: 48 }, { type: "between", floor: 48, cap: 49 }, { type: "between", floor: 50, cap: 51 }, { type: "greater", floor: 51, cap: null }];
type Made = { hour?: number; won?: number; good?: boolean; old?: boolean; loose?: boolean; answer?: "result" | "crowd" | "none" };
function dayOf(station: string, day: string, m: Made = {}): { rows: Row[]; results: Array<{ id: string; yes: boolean }> } {
  const hour = m.hour ?? 14, won = m.won ?? 1, made = at(day, hour + 6), rows: Row[] = [], results: Array<{ id: string; yes: boolean }> = [];
  STRIKES.forEach((strike, i) => {
    const ref = bucketChance(strike, [49], 2.5)!, up = i === won, said = m.good === false ? (up ? 0.1 : 0.3) : up ? 0.8 : 0.07, id = `${station}-${day}-${i}`;
    rows.push({ kind: "wx-sday", subject: id, slot: `${day}T${hour}`, made_at: iso(made), due_at: iso(made + DAY), quoted: said, hit: null, detail: { v: "wx-sday-v1", station, day, hour, oursSday: said, oursRef: ref, crowd: up ? 0.5 : 0.17, loose: m.loose === true || i === 3, priceAt: iso(made - (m.old ? 16 : 14) * 60_000), obsHigh: 48, centre: 49, spread: 2.5, strike } });
    if (m.answer !== "none" && m.answer !== "crowd") results.push({ id, yes: up });
    // The crowd row says the other thing where both are there: the exchange's stored result counts.
    if (m.answer !== "none") rows.push({ kind: "crowd", subject: id, slot: day, made_at: iso(made - DAY), due_at: iso(made + DAY), quoted: 0.2, detail: { group: "Weather" }, hit: m.answer === "crowd" ? up : !up });
  });
  return { rows, results };
}
async function put(sql: Sql, days: ReadonlyArray<ReturnType<typeof dayOf>>) {
  await store(sql, days.flatMap((d) => d.rows));
  await sql.query("insert into bet_results (venue, id, yes) select 'kalshi', x.id, x.yes from jsonb_to_recordset($1::jsonb) as x(id text, yes boolean)", [JSON.stringify(days.flatMap((d) => d.results))]);
}
const six = STATIONS.slice(0, 6), dice = stream(11);
const span = (from: string, days: number, hour: number, good: (k: number) => boolean) => Array.from({ length: days }, (_, d) => six.map((s) => dayOf(s, plus(from, d), { hour, good: good(dice()), won: 1 + (d % 2) }))).flat();
const look = async (sql: Sql, id: string, when = at("2027-06-30", 1), dry = false) => (await readOnce(sql, dayOfJudges(sql), when, { only: id, dry }))[0]!;
const verdict = (k: Kept) => finishOnce(k.cell, []).verdict;

test("the days, hours and bars are the entries' own words", () => {
  for (const s of [DAY_OF.price, DAY_OF.own]) {
    const e = entry(s.id);
    assert.ok(String(e.rows).includes(`${s.hour}:00`) && String(e.rows).includes(`${s.from} to ${DAY_OF.through}`), s.id);
    assert.ok(e.passRule.startsWith(`Judged once on ${DAY_OF.on}.`) && e.passRule.includes(`at least ${s.half} station-days`) && e.passRule.includes(`t of at least ${DAY_OF.t}`), s.id);
  }
});

test("against the price: shut before its day, a pass, a fail, too few, and what is left out", async () => {
  const { id, from } = DAY_OF.price, sql = await freshStore();
  await put(sql, [
    ...span(from, 140, 14, (k) => k > 0.1),
    dayOf("KNYC", plus(from, 3), { answer: "none" }), dayOf("KNYC", plus(from, 4), { won: 9 }), dayOf("KNYC", plus(from, 5), { old: true }), dayOf("KNYC", plus(from, 6), { loose: true }),
    dayOf("KNYC", plus(from, 7), { answer: "crowd" }), dayOf("KNYC", plus(from, 8), { hour: 16 }), dayOf("KNYC", "2027-01-03"), dayOf("KNYC", "2027-06-28"),
  ]);
  const { spy, asked } = spied(sql), early = await look(spy, id, at("2027-06-29", 23));
  assert.deepEqual([early.counts.units, early.counts.graded, early.look], [845, 844, null]);
  assert.equal((await look(spy, id, at("2027-06-30", 1), true)).look, null);
  assert.ok(asked.length > 1 && !asked.some(readsAnEnding), "no statement reads how a bet ended");
  const k = (await look(sql, id)).look as unknown as Kept;
  assert.deepEqual([k.cell.rows, k.cell.dueDays, k.cell.enough, verdict(k)], [841, 140, true, "PASSES"], JSON.stringify(k.cell));
  const also = k.also as { leftOut: unknown; byHour: Record<string, { units: number }>; rangesLeftOut: number; withoutTheReading: { units: number } };
  assert.deepEqual([also.leftOut, also.byHour[16]?.units, also.withoutTheReading.units], [{ "a range without its answer": 1, "not exactly one range paid": 1, "the price was over 15 minutes old": 1, "no range with a close quote": 1 }, 1, 841]);
  assert.doesNotMatch(JSON.stringify(k), /NaN|Infinity/);

  const bad = await freshStore();
  await put(bad, span(from, 140, 14, (x) => x > 0.9));
  assert.equal(verdict((await look(bad, id)).look as unknown as Kept), "DID NOT PASS");
  const few = await freshStore();
  await put(few, span(from, 133, 14, (x) => x > 0.1));
  assert.equal(verdict((await look(few, id)).look as unknown as Kept), "TOO FEW TO TELL", "396 in the first half");
});

test("against our own chance without the reading: only days from March on, and one half alone does not carry it", async () => {
  const { id, from } = DAY_OF.own, sql = await freshStore();
  await put(sql, [...span(from, 100, 13, (x) => x > 0.1), dayOf("KMDW", "2027-02-28", { hour: 13 }), dayOf("KNYC", from, { hour: 13, old: true })]);
  const k = (await look(sql, id)).look as unknown as Kept;
  assert.deepEqual([k.cell.rows, verdict(k)], [601, "PASSES"], "the price's age does not matter here");
  const half = (n: number, up: (i: number) => number) => Array.from({ length: n }, (_, i) => ({ day: plus(from, Math.floor(i / 6)), d: up(i) }));
  const wobble = (i: number) => ((i * 7) % 5) / 10 - 0.2;
  assert.equal(halvesCell(half(600, (i) => 0.5 + wobble(i)), 300).barsOk, true);
  assert.equal(halvesCell(half(600, (i) => (i < 300 ? 1 : 0) + wobble(i)), 300).barsOk, false);
  assert.equal(halvesCell(half(594, (i) => 0.5 + wobble(i)), 300).enough, false);
});

test("the three closed tests say so with their reason, and the one route reads the new ones", async () => {
  const closed = entry("2026-12-31-wx2-three-weather-tests-will-not-be-run").closed ?? [];
  assert.equal(closed.length, 3);
  for (const { id, why } of closed) assert.deepEqual([(await verdictFor(id, register as never)).verdict, why.length > 80], ["will not be run", true], id);
  const ids = (await allLooks(await freshStore(), at("2027-01-05"), { dry: true })).entries.map((e) => e.registerId);
  for (const id of [MARKS.id, DAY_OF.price.id, DAY_OF.own.id]) assert.ok(ids.includes(id), id);
  assert.ok(!closed.some((c) => ids.includes(c.id)));
});

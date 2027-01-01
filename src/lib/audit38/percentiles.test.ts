// audit38: the judge of the weather blend's percentiles, on made-up days only. In-memory Postgres, no network.
import { aliasImports } from "../test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { freshStore, seg, spied, stream } from "../algo11/made-up.ts";
import { same } from "../audit36/sums.ts";
import type { Sql } from "../db.ts";
import { addDays } from "../nyse-calendar.ts";
import { below, bell, gainOf, ladderOf, moved, PCT, percentileAgain, percentileRead, SIBLINGS, type Case, type Three } from "./percentiles.ts";

aliasImports();
const { ACIS_COUNTS, percentileJudge, seriesOf } = await import("./percentiles-judge.server.ts"), { readOnce } = await import("../algo11/once.server.ts"), { algo11Params } = await import("../algo11/params.ts");
globalThis.fetch = (async () => { throw new Error("no network in this test"); }) as typeof fetch;

const NONE = [1, 1, 1, 1, 1], SEVEN = ["KAUS", "KDEN", "KLAX", "KMDW", "KMIA", "KNYC", "KPHL"];
/** A reading drawn from the percentiles' own curve. */
const draw = (p: Three, u: number) => { let lo = p[0] - 60, hi = p[2] + 60; for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (below(p, m) < u) lo = m; else hi = m; } return Math.round((lo + hi) / 2); };
const ladder = (mid: number) => ladderOf([`X-B${mid - 3}.5`, `X-B${mid - 1}.5`, `X-B${mid + 1}.5`, `X-B${mid + 3}.5`, `X-T${mid - 3}`, `X-T${mid + 4}`])!;
/** `right`: the day follows the percentiles; else the plain curve. `off`: how far the plain curve's middle is from the median. `wide`: its spread. */
function made(days: number, o: { right: boolean; off: number; wide: number; seed: number; stations?: number }): Case[] {
  const r = stream(o.seed), out: Case[] = [];
  for (let d = 0; d < days; d++) for (const station of SEVEN.slice(0, o.stations ?? 7)) {
    const m = 40 + Math.floor(r() * 50), p: Three = [m - 1 - Math.floor(r() * 7), m, m + 1 + Math.floor(r() * 3)], base = { f: m + Math.round(o.off * (r() - 0.5) * 2), sd: Math.max(1, Math.round(o.wide)), hour: r() < 0.3 ? 13 : 18 };
    const plain: Three = [base.f - 1.2816 * base.sd, base.f, base.f + 1.2816 * base.sd];
    out.push({ station, day: addDays("2027-01-02", d), p, base, ranges: ladder(m), reading: draw(o.right ? p : plain, r()), own: { f: m + 1, sd: 3 } });
  }
  return out;
}

test("the day's ranges come from the names of its questions, whole or not at all", () => {
  const names = ["A-T41", "A-B41.5", "A-B43.5", "A-B45.5", "A-B47.5", "A-T48"], all = [{ lo: null, hi: 40 }, { lo: 41, hi: 42 }, { lo: 43, hi: 44 }, { lo: 45, hi: 46 }, { lo: 47, hi: 48 }, { lo: 49, hi: null }];
  assert.deepEqual(ladderOf(names), all);
  assert.deepEqual(ladderOf(names.filter((x) => !x.endsWith("45.5"))), all, "one range between two others is known from them");
  for (const gone of ["A-T41", "A-T48", "A-B41.5"]) assert.equal(ladderOf(names.filter((x) => x !== gone)), null, `${gone}: an end is never guessed`);
  assert.equal(ladderOf([...names, "A-X1"]), null);
  assert.deepEqual(ladderOf(["A-T-4", "A-B-3.5", "A-T-3"]), [{ lo: null, hi: -5 }, { lo: -4, hi: -3 }, { lo: -2, hi: null }], "below zero");
});

test("the curve goes through its three percentiles, and its ranges add to one", () => {
  const p: Three = [36, 41, 43];
  assert.deepEqual(p.map((x) => Math.round(below(p, x) * 1e12) / 1e12), [0.1, 0.5, 0.9]);
  assert.ok(Math.abs(below(p, 38.5) - 0.3) < 1e-12 && Math.abs(below(p, 36 - 1e-9) - 0.1) < 1e-8 && Math.abs(below(p, 43 + 1e-9) - 0.9) < 1e-8);
  assert.ok(Math.abs(bell(1.959963984540054) - 0.975) < 1e-12 && Math.abs(bell(-3) - 0.0013498980316301) < 1e-12);
  assert.deepEqual(moved([30, 40, 50], [60, 62, 63]), [38, 40, 41]);
  // By hand: the plain curve says 0.5 for each of two ranges; the percentiles say 0.9 for the one that came.
  const two = { station: "K", day: "2027-01-02", p: [30, 32, 40] as Three, base: { f: 40.5, sd: 2, hour: 13 }, ranges: [{ lo: null, hi: 40 }, { lo: 41, hi: null }], reading: 35, own: null };
  const said = bell((1.2815515655446 * 8.5) / 8);
  assert.ok(Math.abs(gainOf(two) - 2 * (Math.log(said) - Math.log(0.5))) < 1e-9);
});

test("the two programs agree on eighty made-up records, equal percentiles and odd days among them", () => {
  const r = stream(77);
  for (let i = 0; i < 80; i++) {
    const cases = made(4 + Math.floor(r() * 26), { right: r() < 0.5, off: r() * 3, wide: 1 + r() * 4, seed: 100 + i, stations: 1 + Math.floor(r() * 7) }).filter(() => r() < 0.9).map((c) => (r() < 0.2 ? { ...c, p: [c.p[1], c.p[1], r() < 0.5 ? c.p[1] : c.p[2]] as Three } : c));
    const others = r() < 0.5 ? NONE : [0.001, 1, 0.03, 1, 1];
    same(percentileRead(cases, others), percentileAgain(cases, others), `record ${i}`);
    same(percentileRead([...cases].reverse(), others), percentileRead(cases, others), "the order of the rows does not matter");
  }
});

test("too few, no gain, and what the entry's own shuffle check does to a true gain", () => {
  assert.equal(percentileRead(made(85, { right: true, off: 0, wide: 4, seed: 1 }), NONE).verdict, "TOO FEW TO TELL", "595 station-days: one half is under 300");
  const big = made(177, { right: true, off: 0, wide: 4, seed: 2 }), a = percentileRead(big, NONE);
  assert.ok(a.halves.every((h) => h.rows >= 300 && h.t! > 2) && a.adjusted! <= 0.1);
  // A plain curve a degree too narrow for everyone: a true gain, which another station's percentiles give as well. The entry's words throw it out.
  const shared = percentileRead(big.map((c) => ({ ...c, p: [60, 64, 68] as Three, base: { ...c.base, f: 64, sd: 2 }, ranges: ladder(64), reading: draw([60, 64, 68], (c.reading * 0.37 + Number(c.day.slice(8)) * 0.61) % 1) })), NONE);
  assert.ok(shared.halves.every((h) => h.mean! > 0 && h.t! > 2) && shared.adjusted! <= 0.1);
  assert.deepEqual([shared.verdict, shared.placebo.share], ["VOID", [1, 1]]);
  // The plain curve true: the percentiles lose, and never pass.
  for (let seed = 3; seed < 9; seed++) assert.notEqual(percentileRead(made(177, { right: false, off: 1, wide: 3, seed }), NONE).verdict, "PASSES");
  // The family of six: the same p beside five unscored ones is six times as large.
  const few = percentileRead(big, [0, 0, 0, 0, 0]);
  assert.ok(Math.abs(few.adjusted! - few.p!) < 1e-15 && Math.abs(a.adjusted! - Math.min(1, 6 * a.p!)) < 1e-15);
});

test("a gain only each station's own percentiles can give passes", () => {
  // Two kinds of station: a long way down or a long way up. Another station's spread is then mostly the wrong one.
  const r = stream(5), cases: Case[] = [];
  for (let d = 0; d < 177; d++) for (const [i, station] of SEVEN.entries()) { const m = 60, p: Three = i % 2 ? [m - 8, m, m + 1] : [m - 1, m, m + 8]; cases.push({ station, day: addDays("2027-01-02", d), p, base: { f: m, sd: 4, hour: 13 }, ranges: ladder(m), reading: draw(p, r()), own: null }); }
  const a = percentileRead(cases, NONE);
  same(a, percentileAgain(cases, NONE));
  assert.ok(a.verdict === "PASSES" || a.verdict === "VOID", a.verdict);
  assert.ok(a.mean! > 0 && a.halves.every((h) => h.t! > 2));
});

// ---------------------------------------------------------------- the store
const stationSeries = Object.fromEntries(Object.entries(seriesOf("high")).map(([s, st]) => [st, s]));
async function put(sql: Sql, cases: readonly Case[], o: { report?: (c: Case, i: number) => "cli" | "early" | "acis" | "none"; ids?: (c: Case, ids: string[]) => string[] } = {}) {
  const obs: unknown[] = [], ranges: unknown[] = [], cli: unknown[] = [], acis: unknown[] = [];
  const series = new Set<string>();
  for (const [i, c] of cases.entries()) {
    const eve = addDays(c.day, -1), add = (id: string, value: number, known: string, revision = 0) => { series.add(id); obs.push({ id, day: c.day, value, known, revision }); };
    c.p.forEach((v, k) => { const id = `nbp:${c.station}:high-${["p10", "p50", "p90"][k]}-d1-1d`; add(id, v, `${eve}T15:00:00Z`); add(id, v + 30, `${eve}T20:31:00Z`, 1); });
    add(`nbs:${c.station}:high-txn-d1-1d`, c.base.f, `${eve}T19:00:00Z`); add(`nbs:${c.station}:high-xnd-d1-1d`, c.base.sd, `${eve}T19:00:00Z`); add(`nbs:${c.station}:cycle-d1-1d`, 24 - c.base.hour, `${eve}T19:00:00Z`);
    const lo = c.ranges[1]!.lo!, n = c.ranges.length, event = `${stationSeries[c.station]}-${seg(Date.parse(c.day))}`, all = [`${event}-T${lo}`, ...c.ranges.slice(1, n - 1).map((r) => `${event}-B${r.lo}.5`), `${event}-T${c.ranges[n - 1]!.lo! - 1}`];
    ranges.push({ station: c.station, day: c.day, ids: (o.ids ?? ((_, x) => x))(c, all).map((id) => ({ id })), f: c.own!.f, sd: c.own!.sd });
    const how = (o.report ?? (() => "cli"))(c, i);
    if (how === "cli" || how === "early") cli.push({ station: c.station, day: c.day, high: c.reading, final: how === "cli" });
    if (how === "acis") acis.push({ station: c.station, day: c.day, high: c.reading });
  }
  const j = JSON.stringify;
  await sql.query("insert into series (series_id, source, unit, frequency, description, publication_lag, reader_id) select x, 'made up', 'F', '1d', '', '0d', 'test' from jsonb_array_elements_text($1::jsonb) x on conflict do nothing", [j([...series])]);
  await sql.query("insert into observations (series_id, period_start, period_end, revision, value, known_at, known_basis, fetched_at, reader_id) select id, day::date, day::date, revision, value, known::timestamptz, 'fetched', known::timestamptz, 'test' from jsonb_to_recordset($1::jsonb) as x(id text, day text, revision int, value float8, known text)", [j(obs)]);
  await sql.query("insert into weather_chances (version, station, day, city, at, forecast_at, misses_at, inputs, middle, width, plain_middle, plain_width, ranges) select 'v', station, day::date, '', now(), now(), now(), '{}'::jsonb, 0, 1, f, sd, ids from jsonb_to_recordset($1::jsonb) as x(station text, day text, f float8, sd float8, ids jsonb)", [j(ranges)]);
  await sql.query("insert into climate_reports (station, day, source, high, low, final) select station, day::date, 'cli', high, high - 15, final from jsonb_to_recordset($1::jsonb) as x(station text, day text, high int, final boolean)", [j(cli)]);
  await sql.query("insert into climate_acis (station, day, high, low, read_at) select station, day::date, high, high - 15, day::date + interval '3 days' from jsonb_to_recordset($1::jsonb) as x(station text, day text, high int)", [j(acis)]);
}
const look = async (sql: Sql, day: string, opts: Parameters<typeof percentileJudge>[1] = {}, dry = false) => (await readOnce(sql, percentileJudge(sql, opts), Date.parse(`${day}T12:00:00Z`), { dry }))[0]!;

test("before the day only counts, and no statement asks what a day's reading was; a price is never asked for", async () => {
  const sql = await freshStore();
  assert.deepEqual([(await look(sql, "2027-01-05")).counts.units, (await look(sql, "2027-01-05")).look], [0, null], "an empty store");
  const cases = made(20, { right: true, off: 0, wide: 4, seed: 9 });
  await put(sql, cases, { report: (_c, i) => (i < 70 ? "cli" : i < 80 ? "early" : i < 100 ? "acis" : "none") });
  const { spy, asked } = spied(sql), e = await look(spy, "2027-06-29");
  assert.deepEqual([e.look, e.gate.open, e.counts.units, e.counts.graded, e.counts.dueDays], [null, false, 140, 70, 10]);
  assert.match(e.counts.note!, /140 hold the percentiles, 140 the blend's own figure.*140 of them have all.*20 without it are in the second record, which does not count/);
  for (const q of asked) { assert.doesNotMatch(q.replace(/\b(high|low) is not null/g, ""), /\bhigh\b|\blow\b|\bhit\b|outcome|bet_results|\bbid\b|\bask\b|quoted/, q); }
  assert.equal(ACIS_COUNTS, false, "needs its own register entry first");
});

test("the look: the store gives back the made-up cases, by the 20:30 rule, and is kept once", async () => {
  const sql = await freshStore(), cases = made(177, { right: true, off: 0, wide: 4, seed: 2 });
  assert.equal(cases.at(-1)!.day, PCT.through);
  await put(sql, cases);
  const e = await look(sql, "2027-06-30"), want = percentileRead(cases, NONE), c = e.look!.cell;
  assert.deepEqual([c.rows, c.dueDays, c.own, c.enough], [1239, 177, { verdict: want.verdict }, true]);
  assert.ok(Math.abs(c.meanD! - want.mean!) < 1e-6 && Math.abs(c.t! - want.t!) < 1e-3 && c.p === want.p);
  const also = e.look!.also as { only13UTC: { stationDays: number }; byHour: Record<string, number>; band: { inside: number }; againstOurOwnForecast: { stationDays: number }; chicagoMidwayAlone: { stationDays: number }; lows: { stationDays: number } };
  assert.deepEqual([also.only13UTC.stationDays, also.byHour["13 UTC"]! + also.byHour["18 UTC"]!, also.againstOurOwnForecast.stationDays, also.chicagoMidwayAlone.stationDays, also.lows.stationDays], [cases.filter((x) => x.base.hour === 13).length, 1239, 1239, 177, 0]);
  assert.ok(also.band.inside > 0.75 && also.band.inside < 0.97);
  assert.doesNotMatch(JSON.stringify(e.look), /NaN|Infinity|undefined/);
  await sql`update climate_reports set high = high + 9`;
  assert.deepEqual((await look(sql, "2027-07-02")).look, JSON.parse(JSON.stringify(e.look)), "read once");
});

test("without reports the test ends as too few; the second record fills in only when it is let in; a day short of a range is left out and counted", async () => {
  const cases = made(100, { right: true, off: 0, wide: 4, seed: 12 }), sql = await freshStore();
  await put(sql, cases, { report: (_c, i) => (i < 30 ? "cli" : "acis"), ids: (c, ids) => (c.station === "KAUS" ? ids.slice(1) : ids) });
  const strict = (await look(sql, "2027-06-30")).look!;
  assert.deepEqual([strict.cell.rows, strict.cell.own!.verdict], [cases.slice(0, 30).filter((c) => c.station !== "KAUS").length, "TOO FEW TO TELL"]);
  assert.deepEqual((strict.also as { leftOut: unknown }).leftOut, { "one of the two forecasts was not kept": 0, "not all ranges of the day are stored": 100, "no official report": 600 - strict.cell.rows });
  await sql`delete from kv where key like ${`${algo11Params.keyPrefix}%`}`;
  const both = (await look(sql, "2027-06-30", { acis: true })).look!;
  assert.deepEqual([both.cell.rows, both.cell.enough], [600, true]);
});

test("a planted mistake in the second program keeps nothing; a sibling's own look counts in the family", async () => {
  const sql = await freshStore(), cases = made(90, { right: true, off: 0, wide: 4, seed: 21 });
  await put(sql, cases);
  for (const second of [(cs: readonly Case[], o: readonly number[]) => percentileAgain(cs.map((c, i) => (i === 5 ? { ...c, reading: c.reading + 2 } : c)), o), (cs: readonly Case[], o: readonly number[]) => percentileAgain(cs.slice(1), o)]) {
    const e = await look(sql, "2027-06-30", { second });
    assert.match(e.gate.why, /the two programs do not agree/);
    assert.equal(e.look, null);
  }
  const cell = (p: number, enough: boolean) => JSON.stringify({ cell: { p, enough } });
  await sql`insert into kv (key, value, at) values (${`${algo11Params.keyPrefix}${SIBLINGS[1]}:0`}, ${cell(0.5, true)}::jsonb, now()), (${`${algo11Params.keyPrefix}${SIBLINGS[2]}:0`}, ${cell(0.5, false)}::jsonb, now())`;
  const seen: number[][] = [];
  await look(sql, "2027-06-30", { second: (cs, o) => { seen.push([...o]); return percentileAgain(cs, o); } });
  assert.deepEqual(seen[0], [1, 0.5, 1, 1, 1], "one with too few counts as 1");
});

test("the numbers are the register's", () => {
  const e = (JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")) as { entries: Array<Record<string, unknown>> }).entries, mine = e.find((x) => x.id === PCT.id)!, words = JSON.stringify(mine);
  for (const w of ["t >= 2 (clustered by date) in each half", "n >= 300 station-days per half", "q = 0.10 across the 6 primaries", `by ${PCT.on}`, "Normal(TXN, max(XND, 1))", "More than 7% of 200 placebo paths"]) assert.ok(words.includes(w), w);
  assert.deepEqual(e.filter((x) => x.family === mine.family && x.id !== PCT.id).map((x) => x.id).sort(), [...SIBLINGS].sort());
  assert.deepEqual(Object.values(seriesOf("high")).sort(), SEVEN);
});

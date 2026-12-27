// src7 (sources, round 7 of 20): the more-stations Weather record (register 2026-12-27-src7-weather-more-stations-nbm-
// forward), its writer, dry read and counts route, and the research NBM reader's whole-block amendment (register
// 2026-12-27-src7-s4-nbm-percentiles-input-amendment). Run through scripts/src7-suite.test.mjs (no real request).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Sql } from "@/lib/db";
import { bucketChance } from "../events.ts";
import { closeAfter } from "../test-pglite.ts";
import { CLIMATE_STATIONS } from "../climate-days.ts";
import { STEP_PLAN } from "../jobs/lanes.ts";
import { designHash } from "../bp7/sequential.ts";
import type { NbmKept } from "../bp5/nbm-centre.ts";
import type { WeatherCity } from "../weather.functions.ts";
import { moreRows } from "./more.ts";
import { MORE_CITIES, src7Params } from "./params.ts";
import { nbpBlocks, S4_STATIONS } from "../sources4.server.ts";
import { BLOCK_BYTES } from "../bp5/nbm-read.server.ts";
import { collectWeatherMore, setWxMoreMode, src7Check, src7WxMoreDry, wxMoreOn } from "./write.server.ts";

// No request may leave: every board read and bulletin copy here is the test's own (scripts/no-real-fetch.mjs too).
globalThis.fetch = (async () => {
  throw new Error("src7 tests make no request");
}) as typeof fetch;

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const code = (p: string) => src(p).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
const H = 3600_000;
const iso = (ms: number) => new Date(ms).toISOString();
// Relative to the clock, so the clock-ahead run sees the same shapes: tomorrow at the station is always unstarted.
const WRITE = Math.floor(Date.now() / H) * H + 7 * 60_000;
const day = (k: number) => iso(WRITE + k * 86400_000).slice(0, 10);
const TODAY = day(0);
const TOMORROW = day(1);
const close = (k: number) => iso(Date.parse(`${day(k + 1)}T04:59:00Z`));
const between = (floor: number, cap: number) => ({ type: "between", floor, cap });
const ranges = [
  { suffix: "T40", label: "39° or below", strike: { type: "less", floor: null, cap: 40 } },
  { suffix: "B40.5", label: "40° to 41°", strike: between(40, 41) },
  { suffix: "B42.5", label: "42° to 43°", strike: between(42, 43) },
  { suffix: "T43", label: "44° or above", strike: { type: "greater", floor: 43, cap: null } },
];

function city(series: string, station: string, kind: "high" | "low", over: Partial<WeatherCity> = {}): WeatherCity {
  const rows = (d: string, k: number) => ranges.map((r, i) => ({ ticker: `${series}-${d}-${r.suffix}`, label: r.label, strike: r.strike, crowd: [0.1, 0.3, 0.4, 0.2][i], ours: [0.15, 0.25, 0.35, 0.25][i], oursRaw: 0.2, closes: close(k) }));
  return {
    series, place: station, station, kind, shift: 1, spread: 2, sample: 21, within2: 12, stdOffset: 5, today: TODAY, readAt: iso(WRITE - 60_000), failed: null,
    inputs: { forecastAt: iso(WRITE - 30 * 60_000), forecast: "kept", correctionAt: iso(WRITE - 2 * H), correction: "kept", eventsAt: iso(WRITE - H), events: "kept" },
    days: [
      { eventId: `${series}-${TODAY}`, day: TODAY, closes: close(0), nws: null, settled: false, center: 42, ensemble: 41, members: 3, rows: rows(TODAY, 0) },
      { eventId: `${series}-${TOMORROW}`, day: TOMORROW, closes: close(1), nws: null, settled: false, center: 42, ensemble: 41, members: 3, rows: rows(TOMORROW, 1) },
    ],
    ...over,
  } as WeatherCity;
}
const block = (id: string, p50: number, kind: "high" | "low" = "high") => ({ id, cycle: iso(WRITE - 6 * H), temps: [{ kind, date: TOMORROW, p10: p50 - 3, p50, p90: p50 + 3, mean: p50, sd: 2, validAt: iso(WRITE) }] });
const kept = (rows: unknown[]): NbmKept => ({ rows: rows as NbmKept["rows"], readAt: iso(WRITE - 5 * H), off: null });

test("moreRows: the Weather crowd row's own write rule, on tomorrow's tight quotes only, with the version and the station", () => {
  const ny = city("KXHIGHNY", "KNYC", "high");
  ny.days[1].rows[3].loose = true; // a wide quote is not an agreed price
  ny.days[1].rows[2].crowd = 1; // a price of 1 is not a price
  const { rows, series } = moreRows([ny], kept([block("KNYC", 42)]), WRITE);
  assert.equal(rows.length, 2);
  for (const [kind, subject, slot, due, quoted, detail] of rows) {
    const d = JSON.parse(detail);
    assert.equal(kind, "wx-more");
    assert.ok(subject.startsWith(`KXHIGHNY-${TOMORROW}`), "today is under way at the station: never written");
    assert.equal(slot, iso(WRITE).slice(0, 10));
    assert.equal(due, iso(Date.parse(close(1)) + 2 * H));
    assert.ok(quoted > 0 && quoted < 1);
    assert.equal(d.group, "Weather more");
    assert.equal(d.station, "KNYC");
    assert.equal(d.src7V, "wx-more-v1");
    assert.equal(d.nbmV, "nbm-centre-v1");
    assert.equal(d.correctedBy, "cli-store");
  }
  assert.deepEqual(series.map((s) => [s.series, s.days, s.rows, s.nbm, s.why]), [["KXHIGHNY", 1, 2, 2, null]]);
});

test("moreRows: nbm-centre-v1 is bp5's own rule (the stored spread around the blend's median); the price never moves either chance", () => {
  const a = moreRows([city("KXLOWTCHI", "KMDW", "low")], kept([block("KMDW", 30, "low")]), WRITE).rows;
  const c2 = city("KXLOWTCHI", "KMDW", "low");
  for (const d of c2.days) d.rows.forEach((r) => (r.crowd = 0.5));
  const b = moreRows([c2], kept([block("KMDW", 30, "low")]), WRITE).rows;
  assert.equal(a.length, 4);
  a.forEach((row, i) => {
    const da = JSON.parse(row[5]);
    const db = JSON.parse(b[i][5]);
    assert.equal(da.ours, db.ours);
    assert.equal(da.oursNbm, db.oursNbm);
    assert.ok(Math.abs(da.oursNbm - (bucketChance(ranges[i].strike as never, [30], 2) as number)) < 1e-6);
  });
});

test("moreRows: a station bp5's copy does not hold is silent with bp5's reason; a failed or empty series says why", () => {
  const { rows, series } = moreRows([city("KXHIGHDEN", "KDEN", "high"), city("KXHIGHPHIL", "KPHL", "high", { failed: "Kalshi did not answer", days: [] }), city("KXLOWTDEN", "KDEN", "low", { days: [] })], kept([block("KNYC", 42)]), WRITE);
  assert.equal(rows.length, 4);
  assert.ok(rows.every((r) => JSON.parse(r[5]).oursNbm === null && JSON.parse(r[5]).oursNbmWhy === "no bulletin block for the station"));
  assert.match(series[1].why ?? "", /^board read failed: Kalshi did not answer/);
  assert.equal(series[2].why, "no open event listed");
});

async function memoryDb(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec(`
    create table estimates (
      id bigserial primary key, kind text not null, subject text not null, slot text not null,
      made_at timestamptz not null default now(), due_at timestamptz not null, quoted double precision,
      detail jsonb not null, graded_at timestamptz, hit boolean, outcome jsonb, unique (kind, subject, slot));
    create table kv (key text primary key, value jsonb, at timestamptz);
    create table observations (series_id text, period_start date, value double precision);
    create table bet_snaps (venue text, id text, at timestamptz, price double precision);`);
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return sql;
}

test("collectWeatherMore: off by default (no read, no row); on: one row per open contract a UTC day; the dry read writes nothing", async () => {
  const sql = await memoryDb();
  let reads = 0;
  let stores: boolean[] = [];
  const deps = { read: async (o: { store: boolean }) => (reads++, stores.push(o.store), [city("KXHIGHNY", "KNYC", "high"), city("KXLOWTMIA", "KMIA", "low")]), nbm: async () => kept([block("KNYC", 42), block("KMIA", 66, "low")]), now: () => WRITE };
  assert.equal(await wxMoreOn(sql), false);
  assert.match(await collectWeatherMore(sql, deps), /^weather more off/);
  assert.equal(reads, 0);
  const dry = await src7WxMoreDry(sql, deps);
  assert.equal(dry.wouldWrite, 8);
  assert.equal(dry.withNbm, 8);
  assert.deepEqual(stores, [false]);
  assert.equal((await sql<{ n: number }>`select count(*)::int as n from estimates`)[0].n, 0);
  await setWxMoreMode(sql, true);
  assert.equal(await collectWeatherMore(sql, deps), "weather more 8 (8 open, 2 of 2 series with rows)");
  assert.equal(await collectWeatherMore(sql, deps), "weather more 0 (8 open, 2 of 2 series with rows)");
  assert.deepEqual(stores, [false, true, true]);
  const kinds = await sql<{ kind: string; n: number }>`select kind, count(*)::int as n from estimates group by 1`;
  assert.deepEqual(kinds, [{ kind: "wx-more", n: 8 }]);
  await setWxMoreMode(sql, false);
  assert.match(await collectWeatherMore(sql, deps), /^weather more off/);
});

test("src7Check: counts only, from the store, no outcome value selected", async () => {
  const sql = await memoryDb();
  const due = iso(WRITE - 2 * H);
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail, graded_at, hit) values
    ('crowd', 'KXHIGHCHI-A', 'd', ${due}::timestamptz, 0.4, '{"group":"Weather","ours":0.3}'::jsonb, now(), true),
    ('crowd', 'KXHIGHCHI-A', 'e', ${due}::timestamptz, 0.4, '{"group":"Weather","ours":0.3}'::jsonb, null, null),
    ('crowd', 'KXNFLREC-B', 'd', ${due}::timestamptz, 0.5, '{"group":"Props","ours":0.6}'::jsonb, null, null),
    ('wx-more', 'KXHIGHNY-C', 'd', ${due}::timestamptz, 0.2, '{"group":"Weather more","ours":0.3,"oursNbm":0.25,"series":"KXHIGHNY"}'::jsonb, now(), false),
    ('btc15', 'BTC-USD', 'w1', ${due}::timestamptz, 0.6, '{}'::jsonb, now(), true),
    ('btc15', 'BTC-USD', 'w2', ${due}::timestamptz, 0.6, '{}'::jsonb, now(), null)`;
  await sql`insert into observations values ('nbp:KNYC:high-p50-d1-1d', '2026-12-20', 40), ('nbp:KNYC:high-p10-d1-1d', '2026-12-20', 37)`;
  await sql`insert into bet_snaps values ('kalshi', 'KXHIGHNY-26DEC28-B40.5', now(), 0.3), ('kalshi', 'KXLOWTCHI-26DEC28-B20.5', now(), 0.3), ('kalshi', 'KXBTC15M-X', now(), 0.5)`;
  const out = await src7Check(sql, WRITE);
  const weather = out.graded.find((r) => r.group === "Weather")!;
  assert.deepEqual([weather.graded, weather.scorable], [1, 1], "the first row per subject only");
  assert.equal(out.graded.find((r) => r.group === "Props")!.overdue, 1);
  assert.equal(out.graded.find((r) => r.kind === "wx-more")!.graded, 1);
  assert.deepEqual(out.btc.map((r) => [r.rows, r.graded, r.missing]), [[2, 1, 1]]);
  assert.deepEqual(out.nbp.byStation, [{ station: "KNYC", rows: 2, series: 2, first: "2026-12-20", last: "2026-12-20" }]);
  assert.deepEqual(out.snaps.map((s) => s.series), ["KXHIGHNY", "KXLOWTCHI"]);
  assert.deepEqual(out.more.bySeries, [{ series: "KXHIGHNY", rows: 1, tickers: 1, nbm: 1 }]);
  const all = code("./write.server.ts");
  const body = all.slice(all.indexOf("export async function src7Check"), all.indexOf("const perGroup"));
  assert.doesNotMatch(body, /outcome|detail->>'ours'|detail->'ours'\)::|\(detail->>'oursNbm'\)::|select[^;]*\bhit\b\s*(,|as)/i);
  assert.doesNotMatch(JSON.stringify(out), /"hit"|"outcome"|"price"/);
});

test("wiring: the step in the bets lane after the settlement day; the grader takes wx-more tickers only after every crowd ticker", () => {
  assert.equal(STEP_PLAN["weather more"].lane, "bets");
  const ledger = code("../ledger.server.ts");
  const steps = ledger.indexOf('"weather settlement day": () => collectSettlementDay(sql),');
  assert.ok(steps > 0 && ledger.indexOf('"weather more": async () => (await import("@/lib/src7/write.server")).collectWeatherMore(sql),') > steps);
  assert.match(ledger, /const open = \[\.\.\.\(await openOf\(sql, "crowd", CROWD_ROWS_PER_RUN\)\), \.\.\.\(await openOf\(sql, src7Params\.more\.kind, src7Params\.more\.gradeRows\)/);
  assert.match(ledger, /const tickers = \[\.\.\.new Set\(open\.map\(\(row\) => row\.subject\)\)\]\.filter\(.*?\)\.slice\(0, CROWD_TICKERS_PER_RUN\)/);
  const wx = code("../weather.functions.ts");
  assert.match(wx, /async function readWeather\(\): Promise<WeatherCity\[\]> \{\s*return readWeatherFor\(CITIES\);\s*\}/, "the Weather page's read is unchanged: its own cities and keys");
  assert.equal((wx.match(/keys\.store !== false/g) ?? []).length, 2, "a dry read writes neither kept copy");
  const board = [...wx.matchAll(/\["(KX[A-Z]+)", [-\d.]+, [-\d.]+, "(high|low)"/g)].map((m) => m[1]);
  assert.equal(board.length, 7);
  for (const [series, , , , , station] of MORE_CITIES) {
    assert.ok(!board.includes(series), `${series} is not on the Weather page`);
    assert.ok(CLIMATE_STATIONS[station], `${station} has a stored climate record for its station shift`);
  }
  assert.equal(MORE_CITIES.length, 9);
});

test("registration: the entry carries the design this code's ledger row reads, its hash intact", () => {
  const reg = JSON.parse(src("../../../research/register.json")) as { entries: Array<Record<string, unknown>> };
  const e = reg.entries.find((x) => x.id === src7Params.more.registerId)!;
  const { hash, ...design } = e.sequential as Record<string, unknown>;
  assert.equal(designHash(design as never), hash);
  assert.ok(reg.entries.some((x) => x.id === "2026-12-27-src7-s4-nbm-percentiles-input-amendment"));
  assert.match(src("../test-ledger.ts"), new RegExp(`hash: "${hash}"`));
});

// ------------------------------------------------------------------ the research NBM reader's whole-block amendment
// A fake bulletin in the published layout (bp6's realBlock: header, dates, FHR, TXN rows, then wind ... pressure rows).
const CYCLE = Date.UTC(2026, 11, 26, 19);
const pad = (x: number) => String(x).padStart(3, " ");
function realBlock(id: string, hi: number): string {
  const d = new Date(CYCLE);
  const head = ` ${id.padEnd(6)}  NBM  NBP GUIDANCE    ${String(d.getUTCMonth() + 1).padStart(2, "0")}/${String(d.getUTCDate()).padStart(2, "0")}/${d.getUTCFullYear()}  1900 UTC`;
  const fhr = Array.from({ length: 16 }, (_, i) => 17 + 12 * i);
  const base = fhr.map((_, i) => (i % 2 === 0 ? hi - 12 : hi));
  const row = (label: string, xs: number[]) => ` ${label.padEnd(5)} ${xs.map((x, i) => pad(x) + (i % 2 === 0 ? "|" : "")).join("")}`;
  const rows = [row("FHR", fhr), row("TXNMN", base), row("TXNSD", base.map(() => 2))];
  for (const p of [1, 2, 5, 7, 9]) rows.push(row(`TXNP${p}`, base.map((x) => x + p - 5)));
  for (const g of ["WSP", "W24", "G24", "Q24", "S24", "I24", "SLP"]) for (const p of [1, 2, 5, 7, 9]) rows.push(row(`${g}P${p}`, base.map(() => p)));
  return [head, "    SUN 27| MON 28| TUE 29| WED 30| THU 31| FRI 01| SAT 02| SUN 03|", " UTC    12| 00  12| 00  12| 00  12| 00  12| 00  12| 00  12| 00  12| 00", ...rows, "     ", ""].join("\n");
}
const S4_IDS = [...new Set(S4_STATIONS.map((x) => x.id))].sort();
const L = (k: number) => String.fromCharCode(65 + k);
function bulletin(shift: number): string {
  const ids = new Set<string>(S4_IDS);
  for (let i = 0; i < 300 + shift; i++) ids.add(String(10000 + i * 7).padStart(6, "0"));
  for (let a = 0; a < 26; a++) for (let b = 0; b < 26; b++) if ((a + b) % 3 === 0) ids.add(`K${L(a)}${L(b)}A`);
  return "1\n\n" + [...ids].sort().map((id) => realBlock(id, 40 + (id.charCodeAt(2) % 20))).join("");
}
const reader = (text: string) => {
  const asked: Array<[number, number]> = [];
  return { asked, range: async (from: number, to: number) => (asked.push([from, to]), text.slice(from, to + 1)) };
};

test("amendment: on files of many sizes, all nine research stations are kept whole, seedless and seeded, inside the range cap", async () => {
  let completions = 0;
  for (let shift = 0; shift < 24; shift++) {
    const text = bulletin(shift);
    const r = reader(text);
    const rows = await nbpBlocks(r.range, text.length, S4_IDS, [], { maxRanges: 80, deadline: Infinity });
    assert.deepEqual(rows.map((x) => x.id), S4_IDS, `shift ${shift}`);
    for (const x of rows) {
      assert.ok(Math.abs(text.indexOf(` ${x.id.padEnd(6)}  NBM`) - x.offset!) <= 1, "the kept offset is the header's own");
      assert.ok(x.temps.some((t) => t.kind === "high" && t.p50 != null) && x.temps.some((t) => t.kind === "low" && t.p50 != null));
    }
    assert.ok(r.asked.length <= 80);
    completions += r.asked.filter(([from, to]) => to - from === BLOCK_BYTES - 1).length;
    // Seeded from the kept offsets (the next cycle's file, a little moved): one window each, still whole.
    const next = bulletin(shift + 1);
    const r2 = reader(next);
    const seeded = await nbpBlocks(r2.range, next.length, S4_IDS, rows, { maxRanges: 80, deadline: Infinity });
    assert.deepEqual(seeded.map((x) => x.id), S4_IDS);
  }
  assert.ok(completions > 0, "some header was found in a range that ended inside its block (the case bp6 found): the block was read from its header");
});

test("amendment: a station whose block is whole in its range costs no extra range; the figures equal the whole block's parse", async () => {
  const text = bulletin(3);
  const r = reader(text);
  const id = "KNYC";
  const at = text.indexOf(` ${id.padEnd(6)}  NBM`);
  const rows = await nbpBlocks(r.range, text.length, [id], [{ id, offset: at }], { maxRanges: 80, deadline: Infinity });
  assert.equal(r.asked.length, 1);
  assert.equal(rows[0].temps.find((t) => t.kind === "high")!.p50, 40 + ("KNYC".charCodeAt(2) % 20));
});

test("amendment: the reader keeps no cut block (source: wholeBlock on both found paths, BLOCK_BYTES from the header)", () => {
  const s4 = code("../sources4.server.ts");
  const body = s4.slice(s4.indexOf("export async function nbpBlocks"), s4.indexOf("export async function loadNbp"));
  assert.doesNotMatch(body, /block = text\.slice\(h\.at\)/);
  assert.equal((body.match(/wholeBlock\(text, h\.at, /g) ?? []).length, 2);
  assert.match(body, /offset \+ BLOCK_BYTES - 1/);
  assert.match(s4, /await nbpBlocks\(range, file\.size, ids, old, \{ maxRanges: NBP_MAX_RANGES, deadline \}\)/);
});

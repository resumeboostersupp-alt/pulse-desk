// bp12 (beat the price, round 12): Denver's and Philadelphia's bulletin blocks on src7's rows (register
// 2026-12-28-bp12-nbm-denver-philadelphia-input), the round's counts route, the Climate line's words, and the traced
// figures. Run through scripts/bp12-suite.test.mjs (no real request).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Sql } from "@/lib/db";
import { closeAfter } from "../test-pglite.ts";
import type { NbmKept } from "../bp5/nbm-centre.ts";
import { bp5Params } from "../bp5/params.ts";
import { storedBoardNbm } from "../bp5/nbm-read.server.ts";
import type { WeatherCity } from "../weather.functions.ts";
import { moreRows } from "../src7/more.ts";
import { MORE_CITIES } from "../src7/params.ts";
import { collectWeatherMore, setWxMoreMode } from "../src7/write.server.ts";
import { S4_STATIONS } from "../sources4.server.ts";
import { groupLine, weeklyGroups } from "../sig17/scorecard.ts";
import { bp12Params, copyFor, researchKept } from "./nbm-more.ts";
import { bp12Check, copiesAgree, storedResearchNbm } from "./check.server.ts";

// No request may leave: every board read and bulletin copy here is the test's own (scripts/no-real-fetch.mjs too).
globalThis.fetch = (async () => {
  throw new Error("bp12 tests make no request");
}) as typeof fetch;

const H = 3600_000;
const iso = (ms: number) => new Date(ms).toISOString();
const WRITE = Math.floor(Date.now() / H) * H + 7 * 60_000;
const TODAY = iso(WRITE).slice(0, 10);
const TOMORROW = iso(WRITE + 24 * H).slice(0, 10);
const CLOSE = iso(Date.parse(`${iso(WRITE + 48 * H).slice(0, 10)}T04:59:00Z`));

function city(series: string, station: string, kind: "high" | "low" = "high"): WeatherCity {
  const mk = (suffix: string, label: string, strike: unknown, crowd: number) => ({ ticker: `${series}-${TOMORROW}-${suffix}`, label, strike, crowd, ours: 0.3, oursRaw: 0.2, closes: CLOSE });
  return {
    series, place: station, station, kind, shift: 1, spread: 2, sample: 21, within2: 12, stdOffset: 5, today: TODAY, readAt: iso(WRITE - 60_000), failed: null, inputs: {},
    days: [{ eventId: `${series}-${TOMORROW}`, day: TOMORROW, closes: CLOSE, nws: null, settled: false, center: 42, ensemble: 41, members: 3, rows: [mk("B40.5", "40° to 41°", { type: "between", floor: 40, cap: 41 }, 0.4), mk("B42.5", "42° to 43°", { type: "between", floor: 42, cap: 43 }, 0.5)] }],
  } as unknown as WeatherCity;
}
const block = (id: string, p50: number, cycleAgo = 6) => ({ id, cycle: iso(WRITE - cycleAgo * H), temps: [{ kind: "high", date: TOMORROW, p10: p50 - 3, p50, p90: p50 + 3, mean: p50, sd: 2, validAt: iso(WRITE) }] });
const copy = (rows: unknown[], readAgo = 5): NbmKept => ({ rows: rows as NbmKept["rows"], readAt: iso(WRITE - readAgo * H), off: null });
const feed = (rows: unknown[], ago = 5) => ({ at: Date.now() - ago * H, data: { rows, fetchedAt: Date.now() - ago * H } });
const detail = (r: ReturnType<typeof moreRows>, series: string) => JSON.parse(r.rows.find((x) => x[1].startsWith(`${series}-`))![5]);

test("why the two stations were silent: src7 lists them, bp5's frozen list does not, the research reader's does", () => {
  for (const id of bp12Params.stations) {
    assert.ok(MORE_CITIES.some((c) => c[5] === id));
    assert.ok(!(bp5Params.nbm.stations as readonly string[]).includes(id));
    assert.ok(S4_STATIONS.some((s) => s.id === id));
  }
  const missing = [...new Set(MORE_CITIES.map((c) => c[5]))].filter((id) => !(bp5Params.nbm.stations as readonly string[]).includes(id)).sort();
  assert.deepEqual(missing, [...bp12Params.stations], "every more-stations station now has a copy");
});

test("Denver speaks from the research copy with that copy's read time; New York never falls back to it", () => {
  const cities = [city("KXHIGHDEN", "KDEN"), city("KXHIGHNY", "KNYC")];
  const board = copy([block("KMIA", 80)], 8);
  const research = { kept: researchKept(feed([block("KDEN", 42), block("KNYC", 42)])), on: true };
  const before = moreRows(cities, board, WRITE);
  assert.equal(detail(before, "KXHIGHDEN").oursNbmWhy, "no bulletin block for the station");
  const after = moreRows(cities, board, WRITE, research);
  const den = detail(after, "KXHIGHDEN");
  assert.equal(typeof den.oursNbm, "number");
  assert.equal(den.centreNbm, 42);
  assert.equal(den.nbmReadAt, research.kept.readAt);
  assert.equal(den.nbmV, "nbm-centre-v1");
  for (const id of bp5Params.nbm.stations) assert.equal(copyFor(id, board, research.kept, true), board, `${id} reads bp5's copy only`);
  assert.equal(detail(after, "KXHIGHNY").oursNbm, null);
  assert.equal(detail(after, "KXHIGHNY").oursNbmWhy, "no bulletin block for the station");
});

test("the frozen rule's guards hold on the research copy: late read, old or future cycle, switch off, nothing kept", () => {
  const cities = [city("KXHIGHPHIL", "KPHL")];
  const board = copy([block("KMIA", 80)]);
  const why = (research: { kept: NbmKept; on: boolean }) => detail(moreRows(cities, board, WRITE, research), "KXHIGHPHIL").oursNbmWhy;
  assert.equal(why({ kept: copy([block("KPHL", 42)], -1), on: true }), "bulletin read after the write");
  assert.equal(why({ kept: copy([block("KPHL", 42, 37)]), on: true }), "bulletin cycle too old");
  assert.equal(why({ kept: copy([block("KPHL", 42, -1)]), on: true }), "bulletin cycle after the write");
  assert.equal(why({ kept: copy([block("KPHL", 42)]), on: false }), "no bulletin block for the station");
  assert.equal(why({ kept: researchKept(null), on: true }), "no research bulletin kept");
  const off: NbmKept = { rows: [], readAt: null, off: "off until the dry read and mode=bp5-nbm-on" };
  assert.equal(copyFor("KDEN", off, copy([block("KDEN", 42)]), false).off, off.off, "one switch for the whole record");
});

test("two copies of one bulletin are compared only at the same cycle", () => {
  const a = copy([block("KMIA", 80), block("KAUS", 60), block("KLAX", 70)]);
  assert.deepEqual(copiesAgree(a, copy([block("KMIA", 80), block("KAUS", 61), block("KLAX", 70, 12)])), { pairs: 2, equal: 1, stations: ["KMIA", "KAUS"] });
});

test("on a real database: the collector writes Denver's chance, and the check counts rows and never prints a result", async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = new PGlite();
  closeAfter(pg);
  const sql = (async (s: TemplateStringsArray, ...v: unknown[]) => (await pg.query(s.reduce((a, p, i) => a + p + (i < v.length ? `$${i + 1}` : ""), ""), v)).rows) as unknown as Sql;
  await pg.exec(`create table kv (key text primary key, value jsonb, at timestamptz default now());
    create table estimates (id bigserial primary key, kind text, subject text, slot text, made_at timestamptz default now(), due_at timestamptz, quoted float8, detail jsonb, graded_at timestamptz, hit boolean, outcome jsonb, unique (kind, subject, slot));`);
  const put = (k: string, v: unknown) => pg.query("insert into kv (key, value) values ($1, $2::jsonb) on conflict (key) do update set value = excluded.value", [k, JSON.stringify(v)]);
  await put(bp12Params.key, feed([block("KDEN", 42), block("KMIA", 80)]));
  await put(bp5Params.nbm.key, feed([block("KMIA", 80)]));
  assert.equal((await storedResearchNbm(sql))!.on, false);
  await put(bp5Params.nbm.modeKey, { on: true });
  await put("climate-acis-correction", { on: true, at: iso(Date.now() - 3 * H) });
  await setWxMoreMode(sql, true);
  assert.match(readFileSync(new URL("../src7/write.server.ts", import.meta.url), "utf8"), /import\("@\/lib\/bp12\/check\.server"\)\)\.storedResearchNbm\(sql\)/, "the collector's own path reads the research copy");
  const note = await collectWeatherMore(sql, { read: async () => [city("KXHIGHDEN", "KDEN"), city("KXHIGHPHIL", "KPHL")], nbm: storedBoardNbm, research: storedResearchNbm, now: () => WRITE });
  assert.match(note, /^weather more 4 /);
  const first = async (subject: string, ago: number, acis: number, graded: boolean) => pg.query("insert into estimates (kind, subject, slot, made_at, due_at, quoted, detail, graded_at, hit) values ('crowd', $1, $2, $3, $4, 0.4321, $5::jsonb, $6, $7)", [subject, iso(Date.now() - ago * H), iso(Date.now() - ago * H), iso(Date.now() + 30 * H), JSON.stringify({ group: "Weather", ours: 0.1234, oursNws: 0.2, correctionDays: { n: 21, acis, newest: TODAY } }), graded ? iso(Date.now()) : null, graded ? true : null]);
  await first("KXHIGHMIA-A", 1, 5, true);
  await first("KXHIGHMIA-B", 1, 0, false);
  await first("KXHIGHMIA-C", 9, 0, true); // first written before the switch: its later row is not a first row
  await first("KXHIGHMIA-C", 1, 5, true);
  const out = await bp12Check(sql);
  const crowd = (out.correction.firstRows as Array<Record<string, unknown>>).filter((r) => r.kind === "crowd");
  assert.deepEqual(crowd.map((r) => [r.input, r.rows, r.graded, r.waiting, r.nws]), [["with ACIS", 1, 1, 0, 1], ["without ACIS", 1, 0, 1, 1]]);
  assert.deepEqual(out.copies, { pairs: 1, equal: 1, stations: ["KMIA"] });
  assert.doesNotMatch(JSON.stringify(out), /0\.4321|0\.1234|"hit"|"quoted"|"centreNbm"/);
  const stored = (await pg.query("select detail->>'station' as s, detail->>'oursNbm' as p, detail->>'oursNbmWhy' as w from estimates where kind = 'wx-more' order by subject")).rows as Array<{ s: string; p: string | null; w: string | null }>;
  assert.ok(stored.filter((r) => r.s === "KDEN").every((r) => r.p != null));
  assert.ok(stored.filter((r) => r.s === "KPHL").every((r) => r.w === "no bulletin block for the station"));
});

test("the Climate line says what its rows are until a later one is graded; other groups are unchanged", () => {
  const row = (group: string, day: string) => ({ group, day, n: 15, sqOurs: 1.8, sqPrice: 1, voided: 0, waiting: 0 });
  const at = Date.parse("2026-12-28T12:00:00Z");
  const line = (rows: ReturnType<typeof row>[], g: string) => groupLine(weeklyGroups(rows, at).find((c) => c.group === g)!);
  const old = [row("Climate", "2026-11-30"), row("Climate", "2026-12-01"), row("Weather", "2026-12-01")];
  assert.match(line(old, "Climate"), /first day, 29 November, before our station correction/);
  assert.doesNotMatch(line(old, "Weather"), /29 November/);
  assert.doesNotMatch(line([...old, row("Climate", "2026-12-15")], "Climate"), /29 November/);
});

test("the committed trace: 30 rows, 7 station-days, causes that add up, luck stated", () => {
  const r = JSON.parse(readFileSync(new URL("../../../research/bp12/climate-trace.json", import.meta.url), "utf8"));
  const causes = Object.values(r.causes) as Array<{ rows: number; events: number; gap: number }>;
  assert.equal(r.rows, 30);
  assert.equal(causes.reduce((s, c) => s + c.rows, 0), 30);
  assert.equal(causes.reduce((s, c) => s + c.events, 0), 7);
  assert.ok(Math.abs(causes.reduce((s, c) => s + c.gap, 0) / 30 - r.gap) < 0.0002);
  assert.ok(Math.abs(r.luck.expectedGapIfPriceRight + r.luck.rest - r.gap) < 0.0002);
  assert.ok(r.eventsDetail.every((e: { event: string }) => /^KX(HIGH|LOWT)/.test(e.event)), "no climate contract among them");
});

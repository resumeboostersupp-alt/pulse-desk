// src22: two new stored inputs. Both are off until switched on; both say when a figure came out and when it was read;
// neither guesses a missing one. Fixtures: real answers of 2026-12-30, cut down. No request leaves the machine.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { deflateRawSync } from "node:zlib";
import { migratedDb } from "../test-pglite.ts";
import { checkRow } from "../tests2/known.ts";
import { FEED_RULES } from "../feed-classes.ts";
import { badStationDays, MOSMIX_KEY, MOSMIX_STATIONS, mosmixUrl, parseMosmix, stationDays } from "./mosmix.ts";
import { badCot, coinsOpen, COT_KEY, COT_MARKETS, COT_PAGE, COT_START, cotUrl, knownFrom, parseCot, type CotWeek } from "./positions.ts";
import { checkSrc22, dryPositions, dryStations, readStations, setSrc22, src22Due, storePositions, warmSrc22 } from "./feeds.server.ts";

const T = (iso: string) => Date.parse(iso);
const read = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), "utf8");
const KML = read("mosmix-72509.kml"), WEEKS = JSON.parse(read("tff-two-weeks.json")) as Array<Record<string, string>>;
const PUBLISHED = "Tue, 29 Dec 2026 22:15:50 GMT", NOW = T("2026-12-30T02:00:00Z");
const BOS = MOSMIX_STATIONS[0];

/** A zip holding one file, as the service sends it. */
function zip(text: string): Uint8Array {
  const body = deflateRawSync(Buffer.from(text, "latin1")), name = Buffer.from("f.kml");
  const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt32LE(body.length, 18); local.writeUInt16LE(name.length, 26);
  const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(body.length, 20); c.writeUInt16LE(name.length, 28);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 10); end.writeUInt32LE(30 + name.length + body.length, 16);
  return new Uint8Array(Buffer.concat([local, name, body, c, name, end]));
}
/** The German service, answering each station with the Boston file under its own number. */
function service(over: (url: string) => Response | null = () => null) {
  const asked: string[] = [];
  const f = (async (u: RequestInfo | URL) => {
    const url = String(u); asked.push(url);
    const file = /_LATEST_(\d+)\.kmz$/.exec(url)?.[1] ?? "";
    return over(url) ?? new Response(zip(KML.replace("<kml:name>72509<", `<kml:name>${file}<`)) as BodyInit, { status: 200, headers: { "last-modified": PUBLISHED } });
  }) as typeof fetch;
  return { f, asked };
}
const quick = { sleep: async () => {} };

test("a station file gives whole local days only, in Fahrenheit, with the service's own expected miss", () => {
  const run = parseMosmix(KML, "72509")!;
  assert.equal(new Date(run.issuedAt).toISOString(), "2026-12-29T21:00:00.000Z");
  const rows = stationDays(run, BOS, T(PUBLISHED), NOW);
  assert.deepEqual(rows.map((r) => [r.day, r.highF, r.lowF, r.highMissF]), [["2026-12-30", 36.9, 31.1, 1.3], ["2026-12-31", 39.4, 29.1, 1.1], ["2027-01-01", 41.4, 31.1, 1.8]]);
  assert.equal(badStationDays(rows), null);
  // The first day is cut when the run starts after its midnight, and a day with one hour missing is left out.
  assert.deepEqual(stationDays({ ...run, steps: run.steps.slice(8), kelvin: run.kelvin.slice(8), miss: run.miss.slice(8) }, BOS, T(PUBLISHED), NOW).map((r) => r.day), ["2026-12-31", "2027-01-01"]);
  const hole = run.kelvin.map((x, i) => (run.steps[i] === T("2026-12-31T12:00:00Z") ? null : x));
  assert.deepEqual(stationDays({ ...run, kelvin: hole }, BOS, T(PUBLISHED), NOW).map((r) => r.day), ["2026-12-30", "2027-01-01"]);
});

test("a file of another station, a cut one, and times out of order are refused", () => {
  assert.equal(parseMosmix(KML, "72405"), null);
  assert.equal(parseMosmix(KML.replace(/<dwd:TimeStep>[^<]*<\/dwd:TimeStep>/, ""), "72509"), null);
  assert.equal(parseMosmix("<html>down for work</html>", "72509"), null);
  const rows = stationDays(parseMosmix(KML, "72509")!, BOS, T("2026-12-29T20:00:00Z"), NOW);
  assert.match(badStationDays(rows)!, /times out of order/);
});

test("the checker of round 2 of the test audit accepts a stored forecast's times", () => {
  const r = stationDays(parseMosmix(KML, "72509")!, BOS, T(PUBLISHED), NOW)[0];
  const row = (wroteAt: string) => ({ id: "x", wroteAt, inputs: [{ kind: "stored" as const, what: "published", at: r.publishedAt }, { kind: "stored" as const, what: "read", at: r.readAt }, { kind: "forecast" as const, what: "run", at: r.runAt, delayHours: 1 }] });
  assert.deepEqual(checkRow(row("2026-12-30T02:01:00Z")), []);
  assert.equal(checkRow(row("2026-12-29T22:00:00Z")).length, 2, "used before it was out or read: found");
});

test("six files, each once, from one host; a missing one is named; a refusal stops the rest", async () => {
  const s = service((u) => (u.includes("72295") ? new Response("gone", { status: 404 }) : null));
  const got = await readStations({ fetch: s.f, ...quick }, NOW);
  assert.deepEqual([...new Set(s.asked)].sort(), MOSMIX_STATIONS.map(mosmixUrl).sort());
  assert.ok(s.asked.every((u) => new URL(u).host === "opendata.dwd.de"));
  assert.deepEqual(got!.missing, ["KLAX"]);
  assert.equal(new Set(got!.rows.map((r) => r.station)).size, 5);
  const no = service(() => new Response("no", { status: 403 }));
  await assert.rejects(readStations({ fetch: no.f, ...quick }, NOW));
  assert.equal(no.asked.length, 1, "not asked again after a refusal");
});

test("a file with no publication time is left out, never dated by guess", async () => {
  const s = service((u) => new Response(zip(KML.replace("<kml:name>72509<", `<kml:name>${/_(\d+)\.kmz/.exec(u)![1]}<`)) as BodyInit, { status: 200 }));
  assert.equal(await readStations({ fetch: s.f, ...quick }, NOW), null);
});

test("positions: every figure as published, the moment it came out, and none for the weeks loaded in bulk", () => {
  const { rows, left } = parseCot(WEEKS)!;
  assert.deepEqual([rows.length, left, badCot(rows)], [10, 0, null]);
  assert.equal(rows.find((r) => r.day === "2026-12-14")!.publishedAt, "2026-12-16T20:30:08.889Z");
  const bulk = parseCot([{ ...WEEKS[0], report_date_as_yyyy_mm_dd: "2008-12-09T00:00:00.000", ":created_at": "2022-09-13T14:16:09.004Z", ":updated_at": "2022-09-13T14:16:09.004Z" }])!.rows[0];
  assert.equal(bulk.publishedAt, null);
  assert.equal(new Date(knownFrom(bulk)).toISOString(), "2008-12-16T00:00:00.000Z");
  for (const [day, from] of [["2013-10-01", "2013-11-09"], ["2013-11-05", "2013-11-12"], ["2018-12-18", "2018-12-25"], ["2018-12-31", "2019-03-09"]]) assert.equal(new Date(knownFrom({ day, publishedAt: null })).toISOString().slice(0, 10), from, `the shutdown weeks came out late: ${day}`);
  const fixed = parseCot([{ ...WEEKS[0], ":updated_at": "2026-12-20T15:00:00.000Z" }])!.rows[0];
  assert.equal(fixed.publishedAt, "2026-12-20T15:00:00.000Z", "a corrected row is known from its correction");
  assert.deepEqual(parseCot([{ ...WEEKS[0], open_interest_all: "" }]), { rows: [], left: 1 });
  assert.equal(parseCot({ error: true }), null);
  assert.match(badCot([{ ...rows[0], openInterest: 1 }])!, /more held than open/);
  assert.match(badCot([{ ...rows[0], publishedAt: `${rows[0].day}T01:00:00Z` }])!, /before it was counted/);
});

test("coins open on US exchanges are contracts times what each holds", () => {
  const { rows } = parseCot(WEEKS)!;
  assert.equal(Math.round(coinsOpen(rows, "BTC", "2026-12-21")!), Math.round(17633 * 5 + 50216 * 0.1));
  assert.equal(coinsOpen(rows, "SOL", "2026-12-21"), null);
  assert.ok(COT_MARKETS.every((m) => (m.kind === "coin") === (m.coin != null && m.coins != null)));
});

test("a changed figure is a new row beside the old one; the same page twice adds nothing", async () => {
  const sql = (await migratedDb()) as Parameters<typeof storePositions>[0];
  const { rows } = parseCot(WEEKS)!;
  assert.equal(await storePositions(sql, rows, "2026-12-30T02:00:00Z"), 10);
  assert.equal(await storePositions(sql, rows, "2026-12-30T14:00:00Z"), 0);
  const changed: CotWeek[] = [{ ...rows[0], fundLong: rows[0].fundLong + 1 }];
  assert.equal(await storePositions(sql, changed, "2026-12-31T02:00:00Z"), 1);
  const c = await checkSrc22(sql, NOW);
  assert.deepEqual([Number(c.positions.rows), Number(c.positions.changed_later), Number(c.positions.times_out_of_order)], [11, 1, 0]);
});

test("off by default: nothing asked, a marker kept; on: read, stored, and due again only when old", async () => {
  const sql = (await migratedDb()) as Parameters<typeof storePositions>[0];
  const s = service();
  assert.equal(await src22Due(sql, "stations", NOW), true, "the marker is not there yet");
  await warmSrc22(sql, "stations", { fetch: s.f, now: NOW, ...quick });
  assert.equal(s.asked.length, 0);
  assert.equal(await src22Due(sql, "stations", NOW + 60_000), false);
  await setSrc22(sql, "stations", true, NOW);
  assert.equal(await src22Due(sql, "stations", NOW + 60_000), true, "the first read after the switch is not put off");
  await warmSrc22(sql, "stations", { fetch: s.f, now: NOW, ...quick });
  assert.equal(s.asked.length, 6);
  const c = await checkSrc22(sql, NOW);
  assert.deepEqual([Number(c.stations.rows), Number(c.stations.stations), Number(c.stations.times_out_of_order), c.feeds[0].on], [18, 6, 0, true]);
  assert.equal(await src22Due(sql, "stations", NOW + 3 * 3600_000), false);
  assert.equal(await src22Due(sql, "stations", NOW + 6 * 3600_000), true);
});

test("the history is filled page by page, then only the newest ten weeks are asked", async () => {
  const sql = (await migratedDb()) as Parameters<typeof storePositions>[0];
  const from: string[] = [];
  // A full first page: the two real weeks, and rows with a figure missing up to the page's size.
  const full = [...WEEKS, ...Array.from({ length: COT_PAGE - WEEKS.length }, () => ({ ...WEEKS[0], open_interest_all: "" }))];
  const f = (async (u: RequestInfo | URL) => { from.push(/>='([\d-]+)'/.exec(new URL(String(u)).searchParams.get("$where")!)![1]); return Response.json(from.length === 1 ? full : WEEKS); }) as typeof fetch;
  await setSrc22(sql, "positions", true, NOW);
  await warmSrc22(sql, "positions", { fetch: f, now: NOW });
  assert.equal(await src22Due(sql, "positions", NOW + 30 * 60_000), true, "still filling");
  await warmSrc22(sql, "positions", { fetch: f, now: NOW + 30 * 60_000 });
  assert.equal(await src22Due(sql, "positions", NOW + 60 * 60_000), false, "filled");
  await warmSrc22(sql, "positions", { fetch: f, now: NOW + 13 * 3600_000 });
  assert.deepEqual(from, [COT_START, "2026-12-21", "2026-10-16"]);
});

test("the dry reads print and keep nothing", async () => {
  const sql = (await migratedDb()) as Parameters<typeof storePositions>[0];
  const kv = async () => (await sql`select key from kv where key like '%src22%'`).length;
  const a = await dryStations(sql, { fetch: service().f, now: NOW, ...quick }) as { ok: boolean; rows: unknown[]; minutesToPublish: number[] };
  assert.deepEqual([a.ok, a.rows.length, a.minutesToPublish], [true, 18, [76]]);
  const b = await dryPositions(sql, { fetch: (async () => Response.json(WEEKS)) as typeof fetch, now: NOW }) as { ok: boolean; weeks: unknown[] };
  assert.deepEqual([b.ok, b.weeks.length], [true, 2]);
  const c = await checkSrc22(sql, NOW);
  assert.deepEqual([Number(c.stations.rows), Number(c.positions.rows), await kv()], [0, 0, 0]);
  const no = await dryStations(sql, { fetch: service(() => new Response("no", { status: 403 })).f, now: NOW, ...quick }) as { ok: boolean; refused?: number };
  assert.deepEqual([no.ok, no.refused], [false, 403]);
});

test("both feeds stand in the feed rules, each on its one host", () => {
  const of = (k: string) => FEED_RULES.find((r) => r.key === k)!;
  assert.deepEqual(of(MOSMIX_KEY).hosts, ["opendata.dwd.de"]);
  assert.deepEqual(of(COT_KEY).hosts, [new URL(cotUrl(COT_START)).host]);
});

// Free sources round 1 (2026-12-24): the parsers on hand-made samples of each source's shape (Sleeper's from its own
// docs; the Chicago Fed's and RocketLaunch.Live's were not seen from a builder's machine, so both layouts the bank's
// download centre uses are covered), the readers on a fake network (a refusal stops the host and is never retried
// elsewhere), the switch, the outside readers and the wiring (lane map, warm job, health, connections, quota).
import assert from "node:assert/strict";
import { test } from "node:test";
import { cflmiLatest, csvCells, monthCell, nameTrends, parseCflmiTable, parseRllNext, parseSleeperPlayers, parseSleeperTrending, pctCell, rllFor } from "./parse.ts";
import { S1_SOURCES, s1ById } from "./catalog.ts";
import { cflmiRead, rllForVehicle, rllRead } from "../outside/src1-readers.ts";
import { VEHICLES } from "../outside/launches.ts";

const COLUMNS_CSV = [
  "Month,Chicago Fed Real-Time Unemployment Rate Forecast,Chicago Fed Layoffs and Other Separations Rate,Chicago Fed Hiring Rate for Unemployed Workers,BLS Unemployment Rate",
  "2026-09,4.31,2.10,45.2,4.3",
  "2026-10,4.38,2.15,44.8,4.4",
  '2026-11,"4.42",2.18,44.1,',
  "2026-12,NA,,,",
].join("\n");
const ROWS_CSV = [
  "﻿,Nov `26,Oct,Sep,Aug",
  "Chicago Fed Real-Time Unemployment Rate Forecast,4.42*,4.38,4.31,4.27",
  "Chicago Fed Layoffs and Other Separations Rate,2.18,2.15,2.10,2.02",
  "Chicago Fed Hiring Rate for Unemployed Workers,44.1,44.8,45.2,46.0",
  "Note: * marks the advance release",
].join("\r\n");

test("CSV cells: quotes, commas inside quotes, doubled quotes", () => {
  assert.deepEqual(csvCells('a,"b, c","d ""e""",'), ["a", "b, c", 'd "e"', ""]);
});

test("percent and month cells: blanks and words are null, never zero", () => {
  assert.equal(pctCell("4.4%"), 4.4);
  assert.equal(pctCell("+0.1*"), 0.1);
  for (const s of ["", "NA", "–", "n/a", undefined]) assert.equal(pctCell(s as string), null);
  assert.equal(monthCell("2026-11"), "2026-11");
  assert.equal(monthCell("2026-11-01"), "2026-11");
  assert.equal(monthCell("11/2026"), "2026-11");
  assert.equal(monthCell("Nov 2026"), "2026-11");
  assert.equal(monthCell("November 2026"), "2026-11");
  assert.equal(monthCell("Nov `26"), "2026-11");
  assert.equal(monthCell("Nov", 2025), "2025-11");
  assert.equal(monthCell("Note"), null);
  assert.equal(monthCell("Month"), null);
});

test("Chicago Fed table, months down the first column", () => {
  const rows = parseCflmiTable(COLUMNS_CSV);
  assert.deepEqual(rows.map((r) => r.month), ["2026-09", "2026-10", "2026-11"]);
  assert.deepEqual(rows[2], { month: "2026-11", forecast: 4.42, layoffs: 2.18, hiring: 44.1 });
  const { latest, previous } = cflmiLatest(rows);
  assert.equal(latest?.month, "2026-11");
  assert.equal(previous?.forecast, 4.38);
});

test("Chicago Fed table, one row per indicator, months across newest first with the year written once", () => {
  const rows = parseCflmiTable(ROWS_CSV);
  assert.deepEqual(rows.map((r) => r.month), ["2026-08", "2026-09", "2026-10", "2026-11"]);
  assert.equal(rows.at(-1)?.forecast, 4.42);
  assert.equal(rows[0].hiring, 46);
});

test("Chicago Fed table across a year end (Jan `27, Dec, Nov) and an unknown layout", () => {
  const rows = parseCflmiTable(",Jan `27,Dec,Nov\nChicago Fed Real-Time Unemployment Rate Forecast,4.5,4.4,4.3");
  assert.deepEqual(rows.map((r) => `${r.month}=${r.forecast}`), ["2026-11=4.3", "2026-12=4.4", "2027-01=4.5"]);
  assert.deepEqual(parseCflmiTable("<html>moved</html>"), []);
  assert.deepEqual(parseCflmiTable("date,value\n2026-11,4.4"), []);
});

// The table head as the src1 dry probe printed it (2026-12-25T06:01Z, CONTINUE note): the header and the one row
// recorded there are the exact lines; the second and third rows are hand-made in the same shape (an older Advance
// release of the same month, and the month before), to test which release a month keeps.
const LONG_HEAD = '"Report Type","Estimate Month","Reference Week Ending","Period Type","Period Date","Real-Time Unemployment Rate Forecast","Layoffs and Other Separations Rate","Hiring Rate for Unemployed Workers","Flow-Consistent Unemployment Rate"';
const LONG_ROW = '"Final","2026-11",2026-11-07,"Latest Release","2026-11",4.11,2,46.78,4.11';
const LONG_CSV = [LONG_HEAD, '"Advance","2026-11",2026-10-24,"Latest Release","2026-11",4.19,2.05,46.1,4.17', LONG_ROW, '"Final","2026-10",2026-10-10,"Latest Release","2026-10",4.24,2.08,45.9,4.2'].join("\r\n");

test("Chicago Fed table, the layout the bank serves (one row per release and month): the probe's exact lines", () => {
  const exact = parseCflmiTable(`${LONG_HEAD}\n${LONG_ROW}`);
  assert.deepEqual(exact, [{ month: "2026-11", forecast: 4.11, layoffs: 2, hiring: 46.78, flow: 4.11, report: "Final", estimateMonth: "2026-11", weekEnding: "2026-11-07" }]);
  assert.equal(cflmiLatest(exact).latest?.forecast, 4.11);
});

test("Chicago Fed long layout: each month keeps its newest release (Final over an earlier Advance), oldest month first", () => {
  const rows = parseCflmiTable(LONG_CSV);
  assert.deepEqual(rows.map((r) => `${r.month} ${r.report} ${r.forecast}`), ["2026-10 Final 4.24", "2026-11 Final 4.11"]);
  // Order of rows in the file does not matter.
  const flipped = parseCflmiTable([LONG_HEAD, LONG_ROW, '"Advance","2026-11",2026-10-24,"Latest Release","2026-11",4.19,2.05,46.1,4.17'].join("\n"));
  assert.equal(flipped[0].forecast, 4.11);
  // A newer estimate month's Advance beats an older month's Final for the same period month.
  const newer = parseCflmiTable([LONG_HEAD, LONG_ROW, '"Advance","2026-12",2026-11-21,"Revised","2026-11",4.15,2.01,46.5,4.12'].join("\n"));
  assert.equal(newer[0].forecast, 4.15);
  assert.equal(newer[0].report, "Advance");
  // Blank figures are null, never zero; a row with none is dropped.
  const blank = parseCflmiTable([LONG_HEAD, '"Advance","2026-12",2026-11-21,"Latest Release","2026-12",,,,', LONG_ROW].join("\n"));
  assert.deepEqual(blank.map((r) => r.month), ["2026-11"]);
  // The old layouts still parse as before.
  assert.equal(parseCflmiTable(COLUMNS_CSV).at(-1)?.forecast, 4.42);
  assert.equal(parseCflmiTable(ROWS_CSV).at(-1)?.forecast, 4.42);
});

test("Chicago Fed long layout through the reader and its checks, and the outside read names the month", async () => {
  const m = await import("../src1.server.ts");
  const calls: Call[] = [];
  const { sql } = fakeSql();
  const v = await m.loadCflmi({ sql, fetch: fakeFetch(() => new Response(LONG_CSV, { status: 200 }), calls), now: Date.now(), nonCommercial: true });
  assert.equal(v.data?.rows.at(-1)?.forecast, 4.11);
  const read = cflmiRead(v.data!.rows, "2026-12-25T07:00:00Z");
  assert.equal(read?.value, "4.11%");
  assert.match(read!.label, /November 2026/);
  assert.match(read!.detail, /October 2026 it said 4\.24%/);
});

test("Sleeper trending and players, as its docs show them", () => {
  const trends = parseSleeperTrending([{ player_id: "4035", count: 45 }, { player_id: 1111, count: "12" }, { count: 3 }, null]);
  assert.deepEqual(trends, [{ id: "4035", count: 45 }, { id: "1111", count: 12 }]);
  assert.deepEqual(parseSleeperTrending({ error: "x" }), []);
  const file = {
    "4035": { full_name: "Alvin Kamara", team: "NO", position: "RB", injury_status: null, news_updated: 1766500000000 },
    "2391": { first_name: "David", last_name: "Johnson", team: "ARI", position: "RB", injury_status: "Out" },
    "9999": { full_name: "Some Lineman", team: "DAL", position: "OT", injury_status: "Questionable" },
    "8888": { full_name: "Free Agent", team: null, position: "WR", injury_status: "IR" },
    CAR: { full_name: "Carolina", position: "DEF", team: "CAR" },
  };
  const players = parseSleeperPlayers(file, new Set(["4035"]));
  assert.deepEqual(players.map((p) => p.id), ["4035", "2391"]);
  assert.equal(players.find((p) => p.id === "2391")?.name, "David Johnson");
  assert.equal(players.find((p) => p.id === "4035")?.newsAt, new Date(1766500000000).toISOString());
  const named = nameTrends(trends, players);
  assert.equal(named[0].name, "Alvin Kamara");
  assert.equal(named[1].name, null, "an id the file does not hold keeps a null name, never a guess");
  assert.deepEqual(parseSleeperPlayers([1, 2]), []);
});

const RLL = {
  valid_auth: false, count: 3, limit: 5,
  result: [
    { id: 101, name: "Starlink Group 12-5", provider: { name: "SpaceX" }, vehicle: { name: "Falcon 9" }, pad: { name: "SLC-40", location: { name: "Cape Canaveral SFS, FL" } }, t0: "2026-12-26T03:15Z", win_open: null, sort_date: "1766718900", date_str: "Dec 26" },
    { id: 102, name: "Flight 13", provider: { name: "SpaceX" }, vehicle: { name: "Starship" }, pad: { location: { name: "Starbase, TX" } }, t0: null, win_open: null, est_date: { month: 1, day: 15, year: 2027, quarter: null }, date_str: "Jan 15" },
    { id: 103, name: "", vehicle: { name: "Electron" } },
  ],
};

test("RocketLaunch.Live's next five: times, estimated days and names found by field", () => {
  const l = parseRllNext(RLL);
  assert.equal(l.length, 2);
  assert.equal(l[0].at, "2026-12-26T03:15:00.000Z");
  assert.equal(l[0].location, "Cape Canaveral SFS, FL");
  assert.equal(l[1].at, null);
  assert.equal(l[1].day, "2027-01-15");
  assert.equal(rllFor(l, /\bstarship\b/i)?.id, "102");
  assert.deepEqual(parseRllNext({ errors: ["bad"] }), []);
});

test("outside reads: the Chicago Fed forecast and a launch listing are context, never a chance", () => {
  const read = cflmiRead(parseCflmiTable(COLUMNS_CSV), "2026-12-24T18:00:00.000Z");
  assert.ok(read);
  assert.equal(read.value, "4.42%");
  assert.equal(read.chance, undefined);
  assert.match(read.label, /November 2026/);
  assert.equal(cflmiRead([], "2026-12-24T18:00:00.000Z"), null);
  const starship = VEHICLES.find((v) => v.key === "starship")!;
  const launches = parseRllNext(RLL);
  assert.equal(rllForVehicle(launches, starship)?.id, "102");
  const q = { venue: "kalshi", title: "Will Starship launch by January 31, 2027?", category: "Science", closesAt: null, rules: "", outcomes: [] };
  const r = rllRead(q, launches, starship, Date.parse("2027-01-31T23:59:59Z"), "2026-12-24T18:00:00.000Z");
  assert.ok(r);
  assert.match(r.detail, /before the question's deadline/);
  assert.equal(r.chance, undefined);
  assert.equal(rllRead(q, launches, VEHICLES.find((v) => v.key === "new-glenn")!, null, "x"), null);
});

test("catalog: every source quotes its terms, names its robots reading, a budget and its kept keys", () => {
  for (const s of S1_SOURCES) {
    assert.match(s.terms, /"/, `${s.id} quotes its terms`);
    assert.ok(s.robots.length > 10 && s.budget.length > 10 && s.keys.length > 0, s.id);
    assert.ok(/^https:\/\//.test(s.termsPage), s.id);
  }
  assert.equal(s1ById("sleeper")?.personal, true, "Sleeper's terms: non-commercial use");
  assert.equal(s1ById("cflmi")?.personal, true, "the Chicago Fed's notice: not for private or commercial gain");
  assert.equal(s1ById("rocketlaunch")?.personal, false);
});

// ---------------------------------------------------------------- readers on a fake network
type Call = { url: string };
function fakeFetch(answer: (url: string) => Response, calls: Call[]): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const url = String(input instanceof Request ? input.url : input);
    calls.push({ url });
    return answer(url);
  }) as typeof fetch;
}
/** A kv-only fake database: select value from kv / insert ... on conflict. */
function fakeSql() {
  const kv = new Map<string, unknown>();
  const sql = (async (strings: TemplateStringsArray, ...vals: unknown[]) => {
    const text = strings.join("?");
    if (/select value from kv where key/.test(text)) return kv.has(String(vals[0])) ? [{ value: kv.get(String(vals[0])) }] : [];
    if (/insert into kv/.test(text)) { kv.set(String(vals[0]), JSON.parse(String(vals[1]))); return []; }
    return [];
  }) as unknown as Parameters<typeof import("../src1.server.ts").warmSrc1>[1] extends infer D ? D extends { sql?: infer S } ? S : never : never;
  return { sql, kv };
}

test("readers: one read each through the polite getter; a fresh copy asks nothing", async () => {
  const m = await import("../src1.server.ts");
  const calls: Call[] = [];
  const { sql, kv } = fakeSql();
  const fetchFn = fakeFetch((url) => (url.includes("chicagofed") ? new Response(COLUMNS_CSV, { status: 200 }) : new Response("{}", { status: 404 })), calls);
  const now = Date.now();
  const v = await m.loadCflmi({ sql, fetch: fetchFn, now, nonCommercial: true });
  assert.equal(v.data?.rows.at(-1)?.forecast, 4.42);
  assert.equal(calls.length, 1);
  assert.ok(kv.has("feed:s1-cflmi"));
  await m.loadCflmi({ sql, fetch: fetchFn, now: now + 60_000, nonCommercial: true });
  assert.equal(calls.length, 1, "inside its 12 hours the kept copy answers");
});

test("readers: a 403 or 429 stops the host, the kept copy stays, and no other host is asked", async () => {
  const m = await import("../src1.server.ts");
  for (const status of [403, 429]) {
    const calls: Call[] = [];
    const { sql } = fakeSql();
    const v = await m.loadRocketLaunch({ sql, fetch: fakeFetch(() => new Response("no", { status }), calls), now: Date.now() });
    assert.equal(v.data, null);
    assert.ok(v.note, `a note says why (${status})`);
    assert.ok(calls.every((c) => c.url.startsWith("https://fdo.rocketlaunch.live/")), "never another host");
    assert.equal(calls.length, 1, "no retry after a refusal");
  }
});

test("readers: Sleeper and the Chicago Fed are off (no request) when the site is marked commercial", async () => {
  const m = await import("../src1.server.ts");
  const calls: Call[] = [];
  const { sql } = fakeSql();
  const f = fakeFetch(() => new Response("[]", { status: 200 }), calls);
  const a = await m.loadSleeperTrending({ sql, fetch: f, nonCommercial: false });
  const b = await m.loadCflmi({ sql, fetch: f, nonCommercial: false });
  assert.equal(a.off, m.PERSONAL_OFF);
  assert.equal(b.off, m.PERSONAL_OFF);
  assert.equal(calls.length, 0);
});

test("Sleeper: the add and drop lists, then the players file keeps the names of the players just listed", async () => {
  const m = await import("../src1.server.ts");
  const calls: Call[] = [];
  const { sql } = fakeSql();
  const players: Record<string, unknown> = { "4035": { full_name: "Alvin Kamara", team: "NO", position: "RB" } };
  for (let i = 0; i < 30; i++) players[String(5000 + i)] = { full_name: `Player ${i}`, team: "KC", position: "WR", injury_status: "Questionable" };
  const f = fakeFetch((url) => {
    if (url.includes("/trending/add")) return Response.json([{ player_id: "4035", count: 900 }]);
    if (url.includes("/trending/drop")) return Response.json([{ player_id: "5001", count: 300 }]);
    if (url.endsWith("/players/nfl")) return Response.json(players);
    return new Response("", { status: 404 });
  }, calls);
  const now = Date.now();
  const t = await m.loadSleeperTrending({ sql, fetch: f, now, nonCommercial: true });
  assert.equal(t.data?.rows.length, 2);
  const p = await m.loadSleeperPlayers({ sql, fetch: f, now, nonCommercial: true });
  assert.ok(p.data?.rows.some((r) => r.id === "4035"), "a listed player with no injury is kept by id");
  assert.equal(p.data?.rows.length, 31);
  assert.deepEqual(calls.map((c) => new URL(c.url).pathname), ["/v1/players/nfl/trending/add", "/v1/players/nfl/trending/drop", "/v1/players/nfl"]);
  const view = await m.src1View({ sql, now, nonCommercial: true });
  assert.equal(view.trending.data?.add[0].name, "Alvin Kamara");
  assert.equal(view.trending.data?.drop[0].injury, "Questionable");
});

test("the switch: off until src1-on, with markers so the feed check does not count the feeds late", async () => {
  const m = await import("../src1.server.ts");
  const calls: Call[] = [];
  const { sql, kv } = fakeSql();
  const f = fakeFetch(() => new Response("[]", { status: 200 }), calls);
  const line = await m.warmSrc1(Date.now() + 120_000, { sql, fetch: f, nonCommercial: true });
  assert.match(line, /off until the dry probe/);
  assert.equal(calls.length, 0);
  for (const key of m.S1_KEYS) assert.equal((kv.get(key) as { data: unknown }).data, null);
  await m.setSrc1Mode(true, { sql });
  assert.equal(await m.src1On({ sql }), true);
  const on = await m.warmSrc1(Date.now() + 120_000, { sql, fetch: f, nonCommercial: true });
  assert.match(on, /^free sources round 1/);
  assert.ok(calls.length > 0);
});

test("the per-source switch: only the named sources read, the rest stay off; unknown names are refused", async () => {
  const m = await import("../src1.server.ts");
  const calls: Call[] = [];
  const { sql, kv } = fakeSql();
  const f = fakeFetch((url) => (url.includes("rocketlaunch") ? Response.json({ result: [{ id: 1, name: "Starlink 1", vehicle: { name: "Falcon 9" } }] }) : url.includes("trending") ? Response.json([{ player_id: "1", count: 2 }]) : new Response("{}", { status: 200 })), calls);
  assert.deepEqual(m.parseOnly(" Sleeper ,rocketlaunch,nope"), ["sleeper", "rocketlaunch"]);
  assert.equal(m.parseOnly(""), null);
  const bad = await m.setSrc1Mode(true, { sql }, "nope");
  assert.equal(bad.ok, false);
  assert.equal(await m.src1On({ sql }), false, "a refused list switches nothing on");
  const ok = await m.setSrc1Mode(true, { sql }, "rocketlaunch");
  assert.deepEqual(ok, { ok: true, on: true, only: ["rocketlaunch"] });
  assert.deepEqual(await m.src1Only({ sql }), ["rocketlaunch"]);
  const line = await m.warmSrc1(Date.now() + 120_000, { sql, fetch: f, nonCommercial: true });
  assert.match(line, /Chicago Fed labor indicators off \(not switched on\)/);
  assert.match(line, /Sleeper trending off \(not switched on\)/);
  assert.match(line, /RocketLaunch\.Live read/);
  assert.ok(calls.length > 0 && calls.every((c) => c.url.startsWith("https://fdo.rocketlaunch.live/")), "only the switched-on host is asked");
  assert.equal((kv.get("feed:s1-cflmi") as { data: unknown }).data, null, "the waiting marker stays for sources still off");
  // Plain src1-on (no list) switches every source on again; src1-off clears the list.
  assert.deepEqual(await m.setSrc1Mode(true, { sql }), { ok: true, on: true });
  assert.equal(await m.src1Only({ sql }), null);
  assert.deepEqual(await m.setSrc1Mode(false, { sql }, "sleeper"), { ok: true, on: false });
});

test("the dry probe can re-read one source alone (only=cflmi): one request, to that host", async () => {
  const m = await import("../src1.server.ts");
  const calls: Call[] = [];
  const out = await m.probeSrc1({ fetch: fakeFetch(() => new Response(LONG_CSV, { status: 200 }), calls), nonCommercial: true }, "cflmi");
  assert.equal(calls.length, 1);
  assert.ok(calls[0].url.startsWith("https://api.data.chicagofed.org/"));
  assert.equal(out.lines.length, 1);
  assert.equal(out.lines[0].outcome, "ok");
  assert.equal(out.lines[0].rows, 2);
  assert.equal(out.ok, true);
  assert.equal((await m.probeSrc1({ fetch: fakeFetch(() => new Response("", { status: 200 }), []) }, "nope")).ok, false, "a list naming nothing known probes nothing and is not ok");
});

test("the dry probe: one request per new source, parsed, nothing stored, a refusal named", async () => {
  const m = await import("../src1.server.ts");
  const calls: Call[] = [];
  const f = fakeFetch((url) => {
    if (url.includes("chicagofed")) return new Response(ROWS_CSV, { status: 200 });
    if (url.includes("sleeper")) return Response.json([{ player_id: "1", count: 2 }]);
    return new Response("no", { status: 403 });
  }, calls);
  const out = await m.probeSrc1({ fetch: f, nonCommercial: true });
  assert.equal(calls.length, 3);
  assert.equal(out.lines[0].outcome, "ok");
  assert.equal(out.lines[0].rows, 4);
  assert.ok(out.lines[0].head?.[0].includes("Nov"));
  assert.equal(out.lines[1].outcome, "ok");
  assert.match(out.lines[2].outcome, /^refused 403: stop, add fdo\.rocketlaunch\.live/);
  assert.equal(out.ok, false);
});

test("wiring: warm job, feed rules with their hosts, health ages, names, connections and quotas", async () => {
  const [{ FEED_RULES }, { WARM_JOBS }, { feedMaxAgeHours }, { CONNECTIONS }, { QUOTA_RULES }] = await Promise.all([
    import("../feed-classes.ts"), import("../feed-warm.server.ts"), import("../source-watch.ts"), import("../connections.ts"), import("../ingest/quota.ts"),
  ]);
  assert.ok(WARM_JOBS.src1);
  for (const s of S1_SOURCES) {
    for (const key of s.keys) {
      const rule = FEED_RULES.find((r) => r.key === key);
      assert.equal(rule?.job, "src1", key);
      assert.deepEqual(rule?.hosts, [s.host]);
      assert.ok(feedMaxAgeHours(key), `${key} has a health age`);
    }
    assert.ok(CONNECTIONS.some((c) => c.host === s.host && c.file === "src/lib/src1.server.ts"), s.id);
    assert.ok(QUOTA_RULES[s.quota], s.quota);
  }
});

test("lane map: each new host is declared on the feeds lane's warm step (src1-lanes.patch)", async () => {
  const { STEP_PLAN } = await import("../jobs/lanes.ts");
  const warm = new Set(STEP_PLAN["warm feeds"].hosts);
  for (const s of S1_SOURCES) assert.ok(warm.has(s.host), `${s.host} is declared on the feeds lane's warm step`);
});

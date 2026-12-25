// Free sources round 2 (2026-12-25): the GFS MOS (MAV) parser on hand-made bulletins in NOAA MDL's documented layout
// (no bulletin was fetched from a builder's machine), the API's JSON shapes from its OpenAPI document, the reader on a
// fake network (a refusal stops the host, never retried elsewhere), the switch, the dry probe, the cflmi-ue-v1
// forward record (its formula, its plan, its write and its store-only grade), and the wiring.
import assert from "node:assert/strict";
import { test } from "node:test";
import { CFLMI_UE, mosFor, normCdf, parseMosBulletin, parseProductTypes, parseTypeLocations, productText, ueChance, ueMonthOfTitle, ueRungOfLabel } from "./parse.ts";
import { MOS_STATIONS, S2_SOURCES } from "./catalog.ts";
import { mosRead } from "../outside/src2-readers.ts";

// A 12 UTC run: the first N/X value is the overnight low under the 12 UTC column, then the daytime high under 00 UTC.
const KLAX_12Z = [
  " KLAX   GFS MOS GUIDANCE   12/25/2026  1200 UTC",
  " DT /DEC  25                  /DEC  26                /DEC  27",
  " HR   18 21 00 03 06 09 12 15 18 21 00 03 06 09 12 15 18 21 00 06 12",
  " N/X                    50          64          51          66    52",
  " TMP  61 63 60 56 54 52 51 57 62 63 59 56 54 53 52 58 64 64 60 55 53",
].join("\n");
// A 00 UTC run: the first N/X value is the daytime high; one value missing (999).
const KNYC_00Z = [
  " KNYC   GFS MOS GUIDANCE   12/26/2026  0000 UTC",
  " DT /DEC  26                                  /DEC  27                /DEC  28",
  " HR   06 09 12 15 18 21 00 03 06 09 12 15 18 21 00 03 06 09 12 18 00",
  " N/X                    38          29         999          27    40",
  " TMP  33 32 31 33 36 37 34 32 31 30 29 32 37 39 36 33 31 29 28 34 39",
].join("\n");

test("MOS bulletin, 12 UTC run: lows at 12 UTC and highs at 00 UTC, each on the station's local date", () => {
  const [s] = parseMosBulletin(KLAX_12Z);
  assert.equal(s.id, "KLAX");
  assert.equal(s.model, "GFS");
  assert.equal(s.cycle, "2026-12-25T12:00:00.000Z");
  assert.deepEqual(s.temps.map((t) => `${t.kind} ${t.date} ${t.f}`), ["low 2026-12-26 50", "high 2026-12-26 64", "low 2026-12-27 51", "high 2026-12-27 66", "low 2026-12-28 52"]);
  assert.equal(mosFor(s, "high", "2026-12-26")?.validAt, "2026-12-27T00:00:00.000Z");
  assert.equal(mosFor(s, "high", "2026-12-25"), null);
});

test("MOS bulletin, 00 UTC run and two stations in one product; 999 and blanks stay out, never zero", () => {
  const out = parseMosBulletin(`${KNYC_00Z}\n\n${KLAX_12Z}\n`);
  assert.deepEqual(out.map((s) => s.id), ["KNYC", "KLAX"]);
  assert.deepEqual(out[0].temps.map((t) => `${t.kind} ${t.date} ${t.f}`), ["high 2026-12-26 38", "low 2026-12-27 29", "low 2026-12-28 27", "high 2026-12-28 40"]);
  assert.deepEqual(parseMosBulletin("<html>moved</html>"), []);
  assert.deepEqual(parseMosBulletin(" KLAX   GFS MOS GUIDANCE   12/25/2026  1200 UTC\n TMP 1 2 3"), [], "no HR or N/X row: nothing");
});

test("MOS bulletin across a year end: hours that wrap move the date on", () => {
  const text = KLAX_12Z.replace("12/25/2026", "12/31/2026");
  const [s] = parseMosBulletin(text);
  assert.deepEqual(s.temps.map((t) => t.date), ["2027-01-01", "2027-01-01", "2027-01-02", "2027-01-02", "2027-01-03"]);
});

test("the API's shapes: product types, a type's locations (both forms), a product's text", () => {
  assert.deepEqual(parseProductTypes({ "@graph": [{ productCode: "MAV", productName: "GFS MOS" }, { productCode: "AFD" }, { x: 1 }] }), [{ code: "MAV", name: "GFS MOS" }, { code: "AFD", name: null }]);
  assert.deepEqual(parseProductTypes({ error: 1 }), []);
  assert.deepEqual(parseTypeLocations({ locations: { NYC: null, LAX: "Los Angeles" } }), ["LAX", "NYC"]);
  assert.deepEqual(parseTypeLocations({ "@graph": [{ locationId: "MDW" }, { id: "AUS" }] }), ["AUS", "MDW"]);
  assert.deepEqual(productText({ productText: "x", issuanceTime: "2026-12-25T13:51:00+00:00" }), { text: "x", issued: "2026-12-25T13:51:00.000Z" });
  assert.equal(productText({ productText: "" }), null);
});

test("catalog: every station the temperature questions and the forward record use, one request each per run", () => {
  const ids = MOS_STATIONS.map((s) => s.id);
  for (const id of ["KNYC", "KLGA", "KMDW", "KORD", "KMIA", "KAUS", "KLAX", "KDEN", "KPHL", "KBOS", "KDCA"]) assert.ok(ids.includes(id), id);
  assert.equal(MOS_STATIONS.find((s) => s.id === "KLAX")?.loc, "LAX");
  for (const s of S2_SOURCES) for (const k of ["host", "robots", "terms", "termsPage", "limit", "quota", "budget", "credit", "feeds"] as const) assert.ok(String(s[k]).length > 5, `${s.id} ${k}`);
});

test("outside read: the station's MOS figure, with its run, and no chance", () => {
  const [s] = parseMosBulletin(KLAX_12Z);
  const r = mosRead("high", "2026-12-26", "Los Angeles International Airport", s, "2026-12-25T14:00:00Z");
  assert.equal(r?.value, "64°F");
  assert.match(r!.detail, /12:00 UTC GFS run of 2026-12-25/);
  assert.equal(r?.chance, undefined);
  assert.equal(mosRead("low", "2026-12-30", "x", s, "2026-12-25T14:00:00Z"), null);
});

// ------------------------------------------------------------------ cflmi-ue-v1
test("cflmi-ue-v1: the question's month and rung, read from the exchange's words", () => {
  assert.equal(ueMonthOfTitle("Unemployment rate in Dec 2026 (In Dec 2026)"), "2026-12");
  assert.equal(ueMonthOfTitle("Unemployment rate in November 2026"), "2026-11");
  assert.equal(ueMonthOfTitle("Youth unemployment rate in Dec 2026"), null);
  assert.equal(ueMonthOfTitle("Initial jobless claims"), null);
  assert.equal(ueMonthOfTitle("Unemployment rate"), null, "no month: no row");
  assert.deepEqual(ueRungOfLabel("Above 4.3%"), { op: "above", x: 4.3 });
  assert.deepEqual(ueRungOfLabel("4.3% or above"), { op: "atLeast", x: 4.3 });
  assert.deepEqual(ueRungOfLabel("Below 4.0%"), { op: "below", x: 4 });
  assert.deepEqual(ueRungOfLabel("4.2%"), { op: "exactly", x: 4.2 });
  assert.equal(ueRungOfLabel("Tie"), null);
});

test("cflmi-ue-v1: the published rate's chance from Normal(forecast, 0.12) rounded to one decimal", () => {
  assert.ok(Math.abs(normCdf(0) - 0.5) < 1e-7);
  assert.ok(Math.abs(normCdf(1.959964) - 0.975) < 1e-6);
  assert.equal(CFLMI_UE.sigma, 0.12);
  // Forecast 4.11: "above 4.0" needs Y >= 4.05 (z = -0.5); "above 4.1" needs Y >= 4.15 (z = 0.333).
  assert.equal(ueChance(4.11, { op: "above", x: 4.0 }), 0.6915);
  assert.equal(ueChance(4.11, { op: "above", x: 4.1 }), 0.3694);
  assert.equal(ueChance(4.11, { op: "exactly", x: 4.1 }), 0.322);
  assert.equal(ueChance(4.11, { op: "atLeast", x: 4.1 }), 0.6915, "4.1% or above = above 4.0%");
  assert.ok(Math.abs(ueChance(4.11, { op: "below", x: 4.1 }) + ueChance(4.11, { op: "atLeast", x: 4.1 }) - 1) < 1e-3);
  assert.equal(ueChance(4.11, { op: "above", x: 3.0 }), 0.99, "clipped");
  assert.equal(ueChance(4.11, { op: "above", x: 6.0 }), 0.01, "clipped");
});

type Call = { url: string };
function fakeFetch(answer: (url: string) => Response, calls: Call[]): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const url = String(input instanceof Request ? input.url : input);
    calls.push({ url });
    return answer(url);
  }) as typeof fetch;
}
type AnySql = import("../db.ts").Sql;
/** kv rows, plus the estimates statements this round makes. */
function fakeSql(crowd: Array<Record<string, unknown>> = []) {
  const kv = new Map<string, unknown>();
  const inserted: unknown[][] = [];
  const queries: Array<{ text: string; args: unknown[] }> = [];
  const sql = (async (strings: TemplateStringsArray, ...vals: unknown[]) => {
    const text = strings.join("?");
    if (/select value from kv where key/.test(text)) return kv.has(String(vals[0])) ? [{ value: kv.get(String(vals[0])) }] : [];
    if (/insert into kv/.test(text)) { kv.set(String(vals[0]), JSON.parse(String(vals[1]))); return []; }
    if (/from estimates/.test(text) && /kind = 'crowd'/.test(text)) return crowd;
    if (/insert into estimates/.test(text)) { inserted.push(vals); return [{ id: inserted.length }]; }
    return [];
  }) as unknown as AnySql;
  (sql as unknown as { query: (t: string, a: unknown[]) => Promise<unknown[]> }).query = async (text: string, args: unknown[]) => { queries.push({ text, args }); return []; };
  return { sql, kv, inserted, queries };
}

const DAY_MS = 86400_000;
const crowdRow = (subject: string, label: string, title: string, dueIn: number, quoted = 0.5, now = Date.now()) => ({ subject, due_at: new Date(now + dueIn).toISOString(), quoted, made_at: new Date(now - 3600_000).toISOString(), title, label });

test("cflmi-ue-v1 plan: only the forecast month's rungs speak, once each; the price is never read into the chance", async () => {
  const { uePlan } = await import("../src2.server.ts");
  const now = Date.now();
  const months = [{ month: "2026-11", forecast: 4.11, layoffs: 2, hiring: 46.78, report: "Final", estimateMonth: "2026-11", weekEnding: "2026-11-07" }];
  const crowd = [
    crowdRow("KXU3-26NOV-T4.0", "Above 4.0%", "Unemployment rate in Nov 2026", 10 * DAY_MS, 0.9, now),
    crowdRow("KXU3-26NOV-T4.1", "Above 4.1%", "Unemployment rate in Nov 2026", 10 * DAY_MS, 0.2, now),
    crowdRow("KXU3-26NOV-T4.1", "Above 4.1%", "Unemployment rate in Nov 2026", 10 * DAY_MS, 0.25, now),
    crowdRow("KXU3-26DEC-T4.1", "Above 4.1%", "Unemployment rate in Dec 2026", 10 * DAY_MS, 0.5, now),
    crowdRow("KXU3-26NOV-T9", "Tie", "Unemployment rate in Nov 2026", 10 * DAY_MS, 0.5, now),
    crowdRow("KXU3-26NOV-T4.2", "Above 4.2%", "Unemployment rate in Nov 2026", 30 * 60_000, 0.5, now),
  ];
  const plan = uePlan(crowd, months, "2026-12-25T07:00:00Z", now);
  assert.deepEqual(plan.rows.map((r) => `${r.ticker} ${r.chance}`), ["KXU3-26NOV-T4.0 0.6915", "KXU3-26NOV-T4.1 0.3694"]);
  assert.deepEqual(plan.why, { "no Chicago Fed forecast for that month yet": 1, "label not a rung the rule reads": 1, "closes within the hour": 1 });
  assert.equal(plan.rows[0].detail.v, "cflmi-ue-v1");
  assert.equal(plan.rows[0].detail.registerId, CFLMI_UE.registerId);
  // Changing every price changes nothing.
  const again = uePlan(crowd.map((c) => ({ ...c, quoted: 0.01 })), months, "2026-12-25T07:00:00Z", now);
  assert.deepEqual(again.rows.map((r) => r.chance), plan.rows.map((r) => r.chance));
});

test("cflmi-ue-v1 write and grade: one insert per contract per day (on conflict nothing), graded from the crowd row only", async () => {
  const { writeCflmiUe, gradeCflmiUe } = await import("../src2.server.ts");
  const now = Date.now();
  const { sql, inserted, queries } = fakeSql([crowdRow("KXU3-26NOV-T4.0", "Above 4.0%", "Unemployment rate in Nov 2026", 10 * DAY_MS, 0.9, now)]);
  const note = await writeCflmiUe(sql, now, { rows: [{ month: "2026-11", forecast: 4.11, layoffs: 2, hiring: 46.78 }], readAt: "2026-12-25T07:00:00Z" });
  assert.match(note, /^cflmi-ue \d{4}-\d{2}-\d{2}: wrote 1 of 1$/);
  assert.equal(inserted.length, 1);
  assert.equal(inserted[0][0], "cflmi-ue");
  assert.equal(inserted[0][1], "KXU3-26NOV-T4.0");
  assert.equal(inserted[0][4], 0.6915);
  assert.equal(await writeCflmiUe(sql, now, { rows: [], readAt: null }), "cflmi-ue: no Chicago Fed table kept yet");
  assert.equal(await gradeCflmiUe(sql, now), "cflmi-ue graded 0");
  assert.match(queries[0].text, /kind = 'crowd' and graded_at is not null/);
  assert.equal(queries[0].args[1], "cflmi-ue");
});

// ------------------------------------------------------------------ the reader, the switch and the probe
const latestBody = (text: string) => Response.json({ productText: text, issuanceTime: "2026-12-25T13:51:00+00:00" });

test("MOS reader: one request per station to api.weather.gov only; stations that answer are kept, the rest skipped", async () => {
  const m = await import("../src2.server.ts");
  const calls: Call[] = [];
  const { sql, kv } = fakeSql();
  const f = fakeFetch((url) => (url.endsWith("/locations/LAX/latest") ? latestBody(KLAX_12Z) : url.endsWith("/locations/NYC/latest") ? latestBody(KNYC_00Z) : new Response("{}", { status: 404 })), calls);
  const now = Date.parse("2026-12-25T15:00:00Z");
  const v = await m.loadMos({ sql, fetch: f, now });
  assert.deepEqual(v.data?.rows.map((r) => r.id), ["KLAX", "KNYC"]);
  assert.equal(calls.length, MOS_STATIONS.length);
  assert.ok(calls.every((c) => c.url.startsWith("https://api.weather.gov/products/types/MAV/locations/")), "never another host or path");
  assert.ok(kv.has("feed:s2-mos"));
  await m.loadMos({ sql, fetch: f, now: now + 60_000 });
  assert.equal(calls.length, MOS_STATIONS.length, "inside its 6 hours the kept copy answers");
});

test("MOS reader: a 403 or 429 stops at once, no retry, no other host", async () => {
  const m = await import("../src2.server.ts");
  for (const status of [403, 429]) {
    const calls: Call[] = [];
    const { sql } = fakeSql();
    const v = await m.loadMos({ sql, fetch: fakeFetch(() => new Response("no", { status }), calls), now: Date.now() });
    assert.equal(v.data, null);
    assert.ok(v.note, `a note says why (${status})`);
    assert.equal(calls.length, 1, "the first refusal ends the read");
    assert.ok(calls[0].url.startsWith("https://api.weather.gov/"));
  }
});

test("the switch: off until src2-on (markers, no request), while the forward record still writes from the store", async () => {
  const m = await import("../src2.server.ts");
  const calls: Call[] = [];
  const { sql, kv } = fakeSql();
  const f = fakeFetch((url) => (url.includes("/LAX/latest") ? latestBody(KLAX_12Z) : new Response("{}", { status: 404 })), calls);
  // The reader as src2 built it (src4 retired it from the job; the code path is kept and still tested here).
  const mosJob = [{ name: "GFS MOS", budgetMs: 25_000, run: (d: Parameters<typeof m.loadMos>[0]) => m.loadMos(d) as Promise<never> }];
  const line = await m.warmSrc2(Date.now() + 120_000, { sql, fetch: f }, mosJob);
  assert.match(line, /readers off until the dry probe/);
  assert.match(line, /cflmi-ue/);
  assert.equal(calls.length, 0);
  assert.equal((kv.get("feed:s2-mos") as { data: unknown }).data, null);
  await m.setSrc2Mode(true, { sql });
  assert.equal(await m.src2On({ sql }), true);
  const on = await m.warmSrc2(Date.now() + 120_000, { sql, fetch: f }, mosJob);
  assert.match(on, /^free sources round 2: GFS MOS read/);
  assert.equal(calls.length, MOS_STATIONS.length);
});

test("src4: GFS MOS is retired: the job asks nothing even with the switch on, and the marker says why", async () => {
  const m = await import("../src2.server.ts");
  const { MOS_RETIRED } = await import("./catalog.ts");
  const calls: Call[] = [];
  const { sql, kv } = fakeSql();
  const f = fakeFetch(() => latestBody(KLAX_12Z), calls);
  assert.equal(m.S2_JOBS.length, 0);
  await m.setSrc2Mode(true, { sql });
  const line = await m.warmSrc2(Date.now() + 120_000, { sql, fetch: f });
  assert.match(line, /^free sources round 2: GFS MOS retired/);
  assert.match(line, /cflmi-ue/, "the forward record still runs in this job");
  assert.equal(calls.length, 0);
  assert.equal((kv.get("feed:s2-mos") as { off: string }).off, MOS_RETIRED);
  assert.match(MOS_RETIRED, /338 types/);
});

test("the dry probe: types, then locations, then one bulletin, nothing stored; a missing type asks nothing more", async () => {
  const m = await import("../src2.server.ts");
  const calls: Call[] = [];
  const full = fakeFetch((url) => {
    if (url.endsWith("/products/types")) return Response.json({ "@graph": [{ productCode: "MAV", productName: "GFS MOS" }, { productCode: "CLI" }] });
    if (url.endsWith("/products/types/MAV/locations")) return Response.json({ locations: { LAX: null, NYC: null, ZZZ: null } });
    if (url.endsWith("/locations/AUS/latest") || url.endsWith("/locations/LAX/latest")) return latestBody(KLAX_12Z);
    return new Response("", { status: 404 });
  }, calls);
  const out = await m.probeSrc2({ fetch: full });
  assert.deepEqual(out.lines.map((l) => `${l.id} ${l.outcome}`), ["nwsmos:types ok", "nwsmos:locations ok", "nwsmos:latest ok"]);
  assert.equal(out.ok, true);
  assert.equal(calls.length, 3);
  assert.ok(String(JSON.stringify(out.lines[1].sample)).includes("AUS:missing"));
  const calls2: Call[] = [];
  const none = await m.probeSrc2({ fetch: fakeFetch(() => Response.json({ "@graph": [{ productCode: "CLI" }] }), calls2) });
  assert.equal(none.ok, false);
  assert.equal(calls2.length, 1);
  assert.match(none.lines[0].outcome, /not what the reader needs/);
  const calls3: Call[] = [];
  const refused = await m.probeSrc2({ fetch: fakeFetch(() => new Response("no", { status: 403 }), calls3) });
  assert.match(refused.lines[0].outcome, /^refused 403: stop/);
  assert.equal(calls3.length, 1);
});

test("wiring: warm job, feed rule with its host, health age, name, connections, quota, sources row, outside reader, lane map", async () => {
  const [{ FEED_RULES }, { WARM_JOBS }, { feedMaxAgeHours }, { CONNECTIONS }, { QUOTA_RULES }, { FEED_SOURCES }, { READERS }, { mosReader }, { STEP_PLAN }, { SOURCES_USED }] = await Promise.all([
    import("../feed-classes.ts"), import("../feed-warm.server.ts"), import("../source-watch.ts"), import("../connections.ts"), import("../ingest/quota.ts"), import("../feed-sources.ts"), import("../outside/readers.ts"), import("../outside/src2-readers.ts"), import("../jobs/lanes.ts"), import("../sources.ts"),
  ]);
  assert.ok(WARM_JOBS.src2);
  for (const s of S2_SOURCES) {
    for (const key of s.keys) {
      const rule = FEED_RULES.find((r) => r.key === key);
      assert.equal(rule?.job, "src2", key);
      assert.deepEqual(rule?.hosts, [s.host]);
      assert.ok(feedMaxAgeHours(key), `${key} has a health age`);
      assert.ok(FEED_SOURCES[key.replace(/^feed:/, "")], `${key} has a source name`);
    }
    assert.ok(CONNECTIONS.some((c) => c.host === s.host && c.file === "src/lib/src2.server.ts"), s.id);
    assert.ok(QUOTA_RULES[s.quota], s.quota);
    assert.ok(new Set(STEP_PLAN["warm feeds"].hosts).has(s.host), `${s.host} is declared on the feeds lane's warm step`);
  }
  assert.ok(READERS.includes(mosReader));
  assert.ok(SOURCES_USED.some((a) => a.sources.some((x) => /GFS MOS/.test(x.name))));
});

import { closeAfter } from "./test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { flareSize, gScale, parseFema, parseFlares, parseKp, parseQuakes, parseSpcCsv } from "./outside/hazard-feeds.ts";
import { loadHazards } from "./hazards.server.ts";

const fx = (name: string) => readFileSync(new URL(`./__fixtures__/${name}`, import.meta.url), "utf8");

async function memory() {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec("create table kv (key text primary key, value jsonb not null, at timestamptz not null default now());");
  return (async (strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += "$" + (i + 1) + strings[i + 1]));
    return (await pg.query(text, values)).rows;
  }) as never;
}

test("SPC storm reports: three sections, counts by kind and state, magnitudes in plain units", () => {
  const d = parseSpcCsv(fx("spc-yesterday.csv"))!;
  assert.deepEqual([d.tornado, d.wind, d.hail], [10, 0, 0]);
  assert.deepEqual(d.byState.slice(0, 2), [{ state: "MS", n: 8 }, { state: "GA", n: 2 }]);
  assert.equal(d.reports[0].time, "12:50 UTC");
  assert.equal(d.reports[0].magnitude, null, "UNK is no magnitude");
  const mixed = parseSpcCsv("Time,F_Scale,Location,County,State,Lat,Lon,Comments\n0105,EF1,1 N A,B,TX,30.1,-97.2,\"Roof off, barn down\"\nTime,Speed,Location,County,State,Lat,Lon,Comments\n2210,65,2 S C,D,OK,35,-97,Trees (OUN)\nTime,Size,Location,County,State,Lat,Lon,Comments\n2215,175,E,F,KS,38,-98,Hail\n")!;
  assert.deepEqual([mixed.tornado, mixed.wind, mixed.hail], [1, 1, 1]);
  assert.deepEqual(mixed.reports.map((r) => r.magnitude), ["EF1", "65 mph", "1.75 in"]);
  assert.equal(mixed.reports[0].comments, "Roof off, barn down");
  assert.equal(mixed.reports[0].time, "01:05 UTC");
  assert.deepEqual(parseSpcCsv("Time,F_Scale,Location,County,State,Lat,Lon,Comments\nTime,Speed,Location,County,State,Lat,Lon,Comments\n"), { tornado: 0, wind: 0, hail: 0, byState: [], reports: [] });
  assert.equal(parseSpcCsv("<html>Page Not Found</html>"), null);
});

test("SWPC: Kp in both answer shapes with the G scale, and the seven-day flare list", () => {
  const now = Date.parse("2026-12-05T18:40:00Z");
  const kp = parseKp(JSON.parse(fx("swpc-kp.json")), now)!;
  assert.equal(kp.latest?.time, "2026-12-05T15:00:00.000Z");
  assert.equal(kp.latest?.kp, 1);
  assert.ok(kp.max24h != null && kp.max7d != null && kp.max7d >= kp.max24h);
  const old = parseKp([["time_tag", "Kp", "a_running", "station_count"], ["2026-12-05 12:00:00.000", "6.33", "80", "8"]], now)!;
  assert.deepEqual([old.latest?.kp, old.storm], [6.33, "G2 (moderate)"]);
  assert.deepEqual([gScale(4.67), gScale(5), gScale(9)], [null, "G1 (minor)", "G5 (extreme)"]);
  assert.equal(parseKp("nope", now), null);
  assert.ok(flareSize("X1.0") > flareSize("M9.9") && flareSize("M1") > flareSize("C9.9"));
  const fl = parseFlares([...JSON.parse(fx("swpc-flares-7day.json")), { begin_time: "2026-12-04T01:00:00Z", max_time: "2026-12-04T01:10:00Z", max_class: "M2.1" }])!;
  assert.equal(fl.biggest?.cls, "M2.1");
  assert.equal(fl.count.m, 1);
  assert.equal(fl.recent[0].cls[0] === "B", false, "B-class flares are not listed");
});

test("USGS event list: newest first, counts at 6+ and 7+, the biggest", () => {
  const q = parseQuakes(JSON.parse(fx("usgs-events.json")))!;
  assert.equal(q.count, 5);
  assert.equal(q.biggest?.mag, 6.4);
  assert.ok(q.list[0].time >= q.list[1].time);
  assert.equal(q.list.find((x) => x.mag === 6.1)?.place, "southern East Pacific Rise");
  assert.equal(parseQuakes({}), null);
});

test("OpenFEMA: county rows grouped into one line per declaration", () => {
  const f = parseFema(JSON.parse(fx("openfema-declarations.json")), "2026-10-06")!;
  assert.equal(f.total, 6);
  const al = f.declarations.find((d) => d.id === "DR-4963-AL")!;
  assert.equal(al.areas, 23);
  assert.equal(al.typeName, "Major disaster");
  assert.equal(al.areaSample.length, 6);
  assert.equal(f.declarations[0].declared >= f.declarations[f.declarations.length - 1].declared, true);
  assert.equal(parseFema({ nope: 1 }, "x"), null);
});

test("the loader: one request per section, cached, refusals pause only that host", async () => {
  const sql = await memory();
  const now = Date.parse("2026-12-05T18:40:00Z");
  const asked: string[] = [];
  let usgsRefuses = false;
  const ok = (b: string) => new Response(b, { status: 200 });
  const fetch = async (url: string) => {
    asked.push(url);
    const host = new URL(url).host;
    if (host === "www.spc.noaa.gov") return ok(fx("spc-yesterday.csv"));
    if (url.includes("k-index")) return ok(fx("swpc-kp.json"));
    if (url.includes("xray-flares")) return ok(fx("swpc-flares-7day.json"));
    if (host === "earthquake.usgs.gov") return usgsRefuses ? new Response("", { status: 403 }) : ok(fx("usgs-events.json"));
    if (host === "www.fema.gov") {
      assert.match(decodeURIComponent(url), /declarationDate ge '2026-10-06'/);
      return ok(fx("openfema-declarations.json"));
    }
    throw new Error(url);
  };
  const v = await loadHazards(now, { sql, fetch });
  assert.equal(asked.length, 6);
  assert.equal(v.stormsToday?.tornado, 10);
  assert.equal(v.kp?.latest?.kp, 1);
  assert.equal(v.quakes?.count, 5);
  assert.equal(v.fema?.total, 6);
  await loadHazards(now + 60_000, { sql, fetch });
  assert.equal(asked.length, 6, "all fresh");

  usgsRefuses = true;
  const v2 = await loadHazards(now + 20 * 60_000, { sql, fetch });
  assert.match(v2.meta.quakes.note ?? "", /turned a request down/);
  assert.equal(v2.quakes?.count, 5, "old list kept");
  assert.equal(v2.meta.stormsToday.note, null, "other hosts unaffected");
  const usgs = () => asked.filter((u) => u.includes("earthquake.usgs.gov")).length;
  assert.equal(usgs(), 2);
  usgsRefuses = false;
  await loadHazards(now + 5 * 3600_000, { sql, fetch });
  assert.equal(usgs(), 2, "paused for a day");
});

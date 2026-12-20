import { closeAfter } from "./test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { GHCND, NBM_NAME, NORMALS_STATIONS, departure, nbmUrl, normalsUrl, parseNbm, parseNormals, reading, type FetchLike } from "./outside/nbm-normals.ts";
import { loadWeatherNormals, NBM_KEEP_MS, PAUSE_MS, stationView } from "./weather-normals.server.ts";
import { FORWARD_STATIONS } from "./weather-forward.ts";

// Real answers read on 2026-12-05: Open-Meteo's blend for all seven stations in one request, and NOAA's 1991-2020
// normals for Central Park (the other stations' normals in the fake below are Central Park's, relabelled).
const fixture = (name: string) => readFileSync(new URL(`./__fixtures__/weather-normals-${name}.json`, import.meta.url), "utf8");
const NBM = fixture("nbm");
const NYC = fixture("nyc");
const normalsFor = (id: string) => NYC.replaceAll(GHCND.KNYC, id);

/** A fake for both hosts: counts every request by host, and can be told to answer differently. */
function hosts(over: { nbm?: () => Response; ncei?: (id: string) => Response } = {}) {
  const asked = { nbm: 0, ncei: 0 };
  const fetch: FetchLike = async (url, init) => {
    assert.equal(init?.headers?.["User-Agent"], "PulseDesk/1.0 (personal research)");
    if (url.startsWith("https://api.open-meteo.com/v1/forecast?")) {
      asked.nbm += 1;
      return over.nbm ? over.nbm() : new Response(NBM, { status: 200 });
    }
    if (url.startsWith("https://www.ncei.noaa.gov/access/services/data/v1?")) {
      asked.ncei += 1;
      const id = new URL(url).searchParams.get("stations") ?? "";
      return over.ncei ? over.ncei(id) : new Response(normalsFor(id), { status: 200 });
    }
    throw new Error(`unexpected host: ${url}`);
  };
  return { fetch, asked };
}

async function memory() {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec("create table kv (key text primary key, value jsonb not null, at timestamptz not null default now());");
  const sql = (async (strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += "$" + (i + 1) + strings[i + 1]));
    return (await pg.query(text, values)).rows;
  }) as never;
  return { sql, pg };
}

test("the station list is the Weather page's own, each with a normals station", () => {
  assert.equal(NORMALS_STATIONS, FORWARD_STATIONS);
  assert.equal(NORMALS_STATIONS.length, 7);
  for (const st of NORMALS_STATIONS) assert.match(GHCND[st.station] ?? "", /^USW000\d{5}$/, st.station);
  assert.equal(NBM_NAME, "NBM (US National Blend)", "the name the weather-models reader uses");
  const u = new URL(nbmUrl());
  assert.equal(u.searchParams.get("models"), "ncep_nbm_conus");
  assert.equal(u.searchParams.get("forecast_days"), "7");
  assert.equal(u.searchParams.get("latitude")?.split(",").length, 7, "one request for all seven");
  assert.equal(u.searchParams.get("timezone")?.split(",")[0], "Etc/GMT+6", "Chicago's standard-time day");
  const n = new URL(normalsUrl("USW00094728"));
  assert.equal(n.searchParams.get("dataset"), "normals-daily-1991-2020");
  assert.equal(n.searchParams.get("startDate"), "2010-01-01");
});

test("the blend from the real answer: seven stations, seven days, in the order asked", () => {
  const days = parseNbm(JSON.parse(NBM))!;
  assert.deepEqual(Object.keys(days), NORMALS_STATIONS.map((s) => s.station));
  for (const d of Object.values(days)) assert.equal(d.length, 7);
  assert.deepEqual(days.KMDW[0], { date: "2026-12-05", high: 55.7, low: 50.8 });
  assert.ok(Object.values(days).flat().every((d) => d.high != null && d.low != null && d.high >= d.low));
  // An answer that does not line up with the stations is refused rather than shown against the wrong place.
  const list = JSON.parse(NBM) as Array<{ latitude: number }>;
  assert.equal(parseNbm(list.slice(1)), null);
  assert.equal(parseNbm([{ ...list[0], latitude: 10 }, ...list.slice(1)]), null);
  assert.equal(parseNbm({ error: true, reason: "x" }), null);
  // Missing values are dropped, not shown as zero.
  const holes = JSON.parse(NBM);
  holes[0].daily.temperature_2m_max[1] = null;
  holes[0].daily.temperature_2m_min[1] = null;
  holes[0].daily.temperature_2m_min[2] = null;
  const h = parseNbm(holes)!;
  assert.equal(h.KMDW.length, 6);
  assert.deepEqual(h.KMDW[1], { date: "2026-12-07", high: 41.3, low: null });
});

test("the normals from the real answer, and a refused or wrong one", () => {
  const n = parseNormals(JSON.parse(NYC), GHCND.KNYC)!;
  assert.equal(n.name, "NEW YORK CNTRL PK TWR, NY US");
  assert.equal(Object.keys(n.days).length, 366);
  assert.deepEqual(n.days["12-05"], [47.4, 36.7, 9.1, 8]);
  assert.deepEqual(n.days["01-01"], [40.6, 29.8, 10, 9.4]);
  assert.equal(parseNormals(JSON.parse(NYC), GHCND.KBOS), null, "another station's rows are not used");
  assert.equal(parseNormals({ errorMessage: "x" }, GHCND.KNYC), null);
  const flagged = (JSON.parse(NYC) as Array<Record<string, string>>).map((r) => (r.DATE === "12-05" ? { ...r, "DLY-TMAX-STDDEV": "-7777", "DLY-TMAX-NORMAL": "-7777" } : r));
  assert.deepEqual(parseNormals(flagged, GHCND.KNYC)!.days["12-05"], [null, 36.7, null, 8], "NOAA's missing marker is missing, not a temperature");
});

test("the difference in degrees and standard deviations, and the plain reading", () => {
  assert.deepEqual(departure(55.7, 47.4, 9.1), { diff: 8.3, sds: 0.91 });
  assert.deepEqual(departure(66.2, 47.4, 9.1), { diff: 18.8, sds: 2.07 });
  assert.deepEqual(departure(40, 47.4, null), { diff: -7.4, sds: null });
  assert.deepEqual(departure(null, 47.4, 9.1), { diff: null, sds: null });
  assert.deepEqual(departure(50, null, 9.1), { diff: null, sds: null });
  assert.equal(reading({ diff: 8.3, sds: 0.91 }), "8 degrees warmer than normal for the date, which is ordinary");
  assert.equal(reading({ diff: -12, sds: -1.4 }), "12 degrees colder than normal for the date, which is on the cold side but not rare");
  assert.equal(reading({ diff: 18.8, sds: 2.07 }), "19 degrees warmer than normal for the date, which is unusual");
  assert.equal(reading({ diff: 1, sds: null }), "1 degree warmer than normal for the date");
  assert.equal(reading({ diff: 0.3, sds: 0.03 }), "about normal for the date");
  assert.equal(reading({ diff: null, sds: null }), "–");
});

test("a station's table: days already over are dropped, a missing normal shows as missing", () => {
  const days = parseNbm(JSON.parse(NBM))!;
  const n = parseNormals(JSON.parse(NYC), GHCND.KNYC)!;
  const nyc = NORMALS_STATIONS.find((s) => s.station === "KNYC")!;
  // 06:00 UTC on Dec 6 is still Dec 5 in New York's standard time.
  const early = stationView(nyc, days.KNYC, n, Date.parse("2026-12-06T04:30:00Z"));
  assert.equal(early.days[0].date, "2026-12-05");
  const v = stationView(nyc, days.KNYC, n, Date.parse("2026-12-06T12:00:00Z"));
  assert.equal(v.days.length, 6);
  assert.equal(v.days[0].date, "2026-12-06");
  assert.equal(v.kind, "low");
  assert.deepEqual([v.days[0].normalHigh, v.days[0].normalLow], [n.days["12-06"][0], n.days["12-06"][1]]);
  const bare = stationView(nyc, days.KNYC, undefined, Date.parse("2026-12-06T12:00:00Z"));
  assert.equal(bare.hasNormals, false);
  assert.deepEqual([bare.days[0].normalHigh, bare.days[0].highOff.diff, bare.days[0].highReading], [null, null, "–"]);
  assert.ok(!/NaN|undefined|Invalid/.test(JSON.stringify(v)));
});

test("the loader: blend kept an hour, normals kept 90 days, a refusal pauses only that host", async () => {
  const { sql, pg } = await memory();
  const now = Date.parse("2026-12-05T18:00:00Z");
  const h = hosts();
  const v = await loadWeatherNormals(now, { sql, fetch: h.fetch });
  assert.deepEqual(h.asked, { nbm: 1, ncei: 7 });
  assert.deepEqual(v.notes, []);
  assert.equal(v.forecastAt, "2026-12-05T18:00:00.000Z");
  assert.equal(v.stations.length, 7);
  assert.ok(v.stations.every((s) => s.hasNormals && s.days.length === 7));
  const mdw = v.stations[0];
  assert.deepEqual([mdw.station, mdw.days[0].high, mdw.days[0].highOff.diff], ["KMDW", 55.7, 8.3]);
  assert.ok(!/NaN|undefined|Invalid/.test(JSON.stringify(v)));
  const stored = (await pg.query<{ key: string }>("select key from kv order by key")).rows.map((r) => r.key);
  assert.deepEqual(stored, ["weather-normals", "weather-normals-nbm"]);

  await loadWeatherNormals(now + NBM_KEEP_MS - 60_000, { sql, fetch: h.fetch });
  assert.deepEqual(h.asked, { nbm: 1, ncei: 7 }, "nothing asked inside the hour");
  await loadWeatherNormals(now + NBM_KEEP_MS + 60_000, { sql, fetch: h.fetch });
  assert.deepEqual(h.asked, { nbm: 2, ncei: 7 }, "after the hour only the blend is read again");

  // Open-Meteo refuses: the last blend stays on screen, it is not asked for a day, and NOAA is untouched.
  const refusing = hosts({ nbm: () => new Response("", { status: 429 }) });
  const later = now + 2 * NBM_KEEP_MS + 60_000;
  const r = await loadWeatherNormals(later, { sql, fetch: refusing.fetch });
  assert.match(r.notes.join(" "), /Open-Meteo turned a request down/);
  assert.equal(r.forecastAt, new Date(now + NBM_KEEP_MS + 60_000).toISOString());
  assert.ok(r.stations.every((s) => s.days.length > 0));
  await loadWeatherNormals(later + 3600_000, { sql, fetch: refusing.fetch });
  assert.deepEqual(refusing.asked, { nbm: 1, ncei: 0 });
  // A blend more than 12 hours old is not shown.
  const stale = await loadWeatherNormals(later + 13 * 3600_000, { sql, fetch: refusing.fetch });
  assert.equal(stale.forecastAt, null);
  assert.ok(stale.stations.every((s) => s.days.length === 0));
  assert.match(stale.notes.join(" "), /more than 12 hours old/);
  await loadWeatherNormals(later + PAUSE_MS + 60_000, { sql, fetch: h.fetch });
  assert.equal(h.asked.nbm, 3, "asked again after a day");
});

test("NOAA refuses: the stations already read are kept, and NOAA is not asked again for a day", async () => {
  const { sql } = await memory();
  const now = Date.parse("2026-12-05T18:00:00Z");
  const h = hosts({ ncei: (id) => (id === GHCND.KBOS ? new Response("", { status: 403 }) : new Response(normalsFor(id), { status: 200 })) });
  const v = await loadWeatherNormals(now, { sql, fetch: h.fetch });
  assert.match(v.notes.join(" "), /NOAA's normals service turned a request down/);
  assert.ok(v.forecastAt, "the blend is still read");
  assert.ok(v.stations.every((s) => s.days.length === 7), "forecasts shown whether or not the normals are there");
  assert.equal(v.stations.find((s) => s.station === "KBOS")!.hasNormals, false);
  const n = h.asked.ncei;
  await loadWeatherNormals(now + 3600_000 + 60_000, { sql, fetch: h.fetch });
  assert.equal(h.asked.ncei, n, "no NOAA request while paused");

  // A plain failure with nothing stored: no table values invented, and no retry inside ten minutes.
  const empty = await memory();
  const down = hosts({ nbm: () => new Response("", { status: 502 }), ncei: () => new Response("", { status: 500 }) });
  const f = await loadWeatherNormals(now, { sql: empty.sql, fetch: down.fetch });
  assert.equal(f.forecastAt, null);
  assert.ok(f.stations.every((s) => s.days.length === 0 && !s.hasNormals));
  assert.match(f.notes.join(" "), /blend could not be read/);
  assert.match(f.notes.join(" "), /normals could not be read/);
  await loadWeatherNormals(now + 5 * 60_000, { sql: empty.sql, fetch: down.fetch });
  assert.deepEqual(down.asked, { nbm: 1, ncei: 7 });
});

import { closeAfter } from "./test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseCf6, parseCliDetail } from "./outside/nws-climate.ts";
import { climateDayStart, cToF, metarDay } from "./outside/metar.ts";
import { parseNceiDaily } from "./outside/ncei-daily.ts";
import { loadWeatherLive, NCEI_KEEP_DAYS, NCEI_WINDOW_DAYS, newestDays } from "./weather-live.server.ts";
import { FORWARD_STATIONS } from "./weather-forward.ts";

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

test("the daily climate report: high, low, their times, normals, records, rain and snow", () => {
  const r = parseCliDetail(fx("nws-cli-nyc.txt"), "2026-12-05T06:27:00+00:00")!;
  assert.equal(r.date, "2026-12-04");
  assert.equal(r.final, true);
  assert.deepEqual([r.high, r.highTime, r.low, r.lowTime], [59, "3:54 PM", 48, "5:42 AM"]);
  assert.deepEqual([r.normalHigh, r.normalLow], [48, 37]);
  assert.deepEqual([r.recordHigh, r.recordHighYear, r.recordLow, r.recordLowYear], [74, 1998, 10, 1882]);
  assert.deepEqual([r.precip, r.precipNormal, r.precipMonth, r.precipMonthNormal, r.snow], [0.16, 0.15, 0.16, 0.59, 0]);
  assert.equal(parseCliDetail("not a report"), null);
  // A same-day report with no record column and a trace of rain.
  const sameDay = fx("nws-cli-nyc.txt")
    .replace("CLIMATE SUMMARY FOR DECEMBER 4 2026", "CLIMATE SUMMARY FOR DECEMBER 5 2026\nVALID TODAY AS OF 0400 PM LOCAL TIME")
    .replace(/ YESTERDAY {20,}\n/, " TODAY\n")
    .replace("  MAXIMUM         59    354 PM  74    1998  48     11       41", "  MAXIMUM         61    210 PM         48     13       41")
    .replace("  YESTERDAY        0.16          1.84 1983   0.15   0.01     0.00", "  TODAY             T            1.84 1983   0.15  -0.15     0.00");
  const s = parseCliDetail(sameDay)!;
  assert.equal(s.final, false);
  assert.deepEqual([s.high, s.highTime, s.normalHigh, s.recordHigh, s.precip], [61, "2:10 PM", 48, null, "T"]);
});

test("the monthly climate data (CF6): each day so far and the month's summary", () => {
  const m = parseCf6(fx("nws-cf6-nyc.txt"))!;
  assert.equal(m.month, "December");
  assert.equal(m.year, 2026);
  assert.deepEqual(m.days.map((d) => [d.day, d.high, d.low, d.precip]), [[1, 49, 41, 0], [2, 49, 37, 0], [3, 57, 44, 0], [4, 59, 48, 0.16]]);
  assert.deepEqual([m.avgTemp, m.avgDeparture, m.precipTotal, m.precipDeparture], [48, 5.3, 0.16, -0.43]);
  assert.deepEqual([m.highest, m.highestDay, m.lowest, m.lowestDay], [59, 4, 37, 2]);
  assert.equal(parseCf6("CLIMATE REPORT"), null);
});

test("METARs: the running high and low on today's standard-time day, and the six-hour groups only when wholly inside it", () => {
  assert.equal(cToF(11.1), 52);
  assert.equal(cToF(-40), -40);
  const now = Date.parse("2026-12-05T18:30:00Z");
  assert.equal(new Date(climateDayStart(now, 5)).toISOString(), "2026-12-05T05:00:00.000Z");
  assert.equal(new Date(climateDayStart(Date.parse("2026-12-05T03:00:00Z"), 5)).toISOString(), "2026-12-04T05:00:00.000Z");
  const json = JSON.parse(fx("awc-metar.json"));
  const [r, none] = metarDay(json, [{ station: "KNYC", stdOffset: 5 }, { station: "KXXX", stdOffset: 5 }], now);
  assert.equal(r.latestAt, "2026-12-05T17:51:00.000Z");
  assert.equal(r.highF, cToF(17.8));
  assert.ok(r.lowF != null && r.lowF < r.highF!);
  assert.ok(r.reports > 5);
  assert.equal(none.latestAt, null);
  assert.equal(none.highF, null);
  // A six-hour max reported at 06Z reaches back before 05Z, so it is not counted.
  const early = metarDay([{ icaoId: "KAAA", obsTime: Date.parse("2026-12-05T06:00:00Z") / 1000, temp: 1, maxT: 30, minT: 0 }], [{ station: "KAAA", stdOffset: 5 }], now)[0];
  assert.deepEqual([early.highF, early.lowF], [cToF(1), cToF(1)]);
});

test("NCEI daily summaries by station, newest first", () => {
  const by = parseNceiDaily([
    { DATE: "2026-11-30", STATION: "USW00094728", TMAX: "45", TMIN: "39", PRCP: "0.00", SNOW: "0.0" },
    { DATE: "2026-12-01", STATION: "USW00094728", TMAX: "49", TMIN: "41", PRCP: "0.02", SNOW: "" },
    { DATE: "bad", STATION: "USW00094728", TMAX: "1" },
  ]);
  assert.deepEqual(by.USW00094728.map((d) => [d.date, d.high, d.low, d.precip, d.snow]), [["2026-12-01", 49, 41, 0.02, null], ["2026-11-30", 45, 39, 0, 0]]);
  assert.deepEqual(parseNceiDaily(null), {});
});

const ok = (body: unknown, type = "application/json") => new Response(typeof body === "string" ? body : JSON.stringify(body), { status: 200, headers: { "content-type": type } });

test("the loader: caches each section, keeps old figures on a failure, and pauses a refusing host for a day", async () => {
  const sql = await memory();
  const stations = FORWARD_STATIONS.filter((s) => s.station === "KNYC");
  const now = Date.parse("2026-12-05T18:30:00Z");
  const asked: string[] = [];
  let weatherGov: "ok" | "fail" | "refuse" = "ok";
  const fetch = async (url: string, init?: { headers?: Record<string, string> }) => {
    asked.push(url);
    assert.equal(init?.headers?.["User-Agent"], "PulseDesk/1.0 (personal research)");
    const host = new URL(url).host;
    if (host === "api.weather.gov") {
      if (weatherGov === "refuse") return new Response("", { status: 429 });
      if (weatherGov === "fail") return new Response("", { status: 500 });
      return ok({ productText: url.includes("/CLI/") ? fx("nws-cli-nyc.txt") : fx("nws-cf6-nyc.txt"), issuanceTime: "2026-12-05T06:27:00+00:00" });
    }
    if (host === "aviationweather.gov") return ok(JSON.parse(fx("awc-metar.json")));
    if (host === "www.ncei.noaa.gov") return ok([{ DATE: "2026-12-01", STATION: "USW00094728", TMAX: "49", TMIN: "41", PRCP: "0.00", SNOW: "0.0" }]);
    throw new Error(`unexpected ${url}`);
  };
  const v = await loadWeatherLive(now, { sql, fetch, stations });
  assert.equal(asked.length, 4);
  const st = v.stations[0];
  assert.equal(st.cli?.high, 59);
  assert.equal(st.cf6?.days.length, 4);
  assert.equal(st.metar?.highF, cToF(17.8));
  assert.equal(st.ncei[0].high, 49);
  assert.equal(v.meta.cli.note, null);

  await loadWeatherLive(now + 5 * 60_000, { sql, fetch, stations });
  assert.equal(asked.length, 4, "everything fresh: nothing asked");

  weatherGov = "fail";
  const v2 = await loadWeatherLive(now + 4 * 3600_000, { sql, fetch, stations });
  assert.equal(v2.stations[0].cli?.high, 59, "a failed read keeps the old report");
  assert.match(v2.meta.cli.note ?? "", /could not be read/);

  weatherGov = "refuse";
  const before = asked.length;
  const v3 = await loadWeatherLive(now + 5 * 3600_000, { sql, fetch, stations });
  assert.match(v3.meta.cli.note ?? "", /turned a request down/);
  assert.equal(v3.stations[0].cli?.high, 59);
  const weatherGovAsked = () => asked.slice(before).filter((u) => u.includes("api.weather.gov")).length;
  const n = weatherGovAsked();
  assert.ok(n >= 1 && n <= 2);
  weatherGov = "ok";
  await loadWeatherLive(now + 9 * 3600_000, { sql, fetch, stations });
  assert.equal(weatherGovAsked(), n, "paused for a day: not asked again");
  await loadWeatherLive(now + 30 * 3600_000, { sql, fetch, stations });
  assert.ok(weatherGovAsked() > n, "asked again after a day");
});

test("pipeline13: NCEI's archive 16 days behind still reads (the window reaches back far enough) and keeps the newest days", async () => {
  // 2026-12-22: the archive's newest day was 12-06. The old 14-day window (12-08 to 12-22) came back [] and every read failed.
  assert.ok(NCEI_WINDOW_DAYS >= 30);
  const sql = await memory();
  const stations = FORWARD_STATIONS.filter((s) => s.station === "KNYC");
  const now = Date.parse("2026-12-22T15:00:00Z");
  let asked = "";
  const rows = Array.from({ length: 20 }, (_, i) => ({ DATE: new Date(Date.parse("2026-11-17T00:00:00Z") + i * 86_400_000).toISOString().slice(0, 10), STATION: "USW00094728", TMAX: String(40 + i), TMIN: "30" }));
  const fetch = async (url: string) => {
    const host = new URL(url).host;
    if (host === "www.ncei.noaa.gov") {
      asked = url;
      const start = new URL(url).searchParams.get("startDate") ?? "";
      return ok(rows.filter((r) => r.DATE >= start));
    }
    return new Response("", { status: 500 });
  };
  const v = await loadWeatherLive(now, { sql, fetch, stations });
  assert.match(asked, /startDate=2026-10-23/);
  assert.equal(v.stations[0].ncei.length, NCEI_KEEP_DAYS);
  assert.equal(v.stations[0].ncei[0].date, "2026-12-06");
  assert.equal(v.meta.ncei.note, null);
  assert.deepEqual(newestDays({ A: [{ date: "b", high: 1, low: 1, precip: null, snow: null }, { date: "a", high: 1, low: 1, precip: null, snow: null }] }, 1).A.map((d) => d.date), ["b"]);
});

// The weather switch's pure rules (climate-days.ts): which report counts as final, which source wins a day, which days
// NCEI is asked for, the month-to-date rain line and the card's source wording. Plus the stored CLI and CF6 texts for
// the same station-day agreeing (the issuer's two products). No network.
//
//   node --experimental-strip-types --test src/lib/climate-days.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseCf6, parseCliDetail } from "./outside/nws-climate.ts";
import { CLIMATE_STATIONS, cliRow, mergeDays, monthToDate, nceiGap, nceiRows, replaces, sourceCounts, sourceWords, stationToday, wantedDays, type ClimateRow } from "./climate-days.ts";
import { FORWARD_STATIONS } from "./weather-forward.ts";
import { GHCND } from "./outside/nbm-normals.ts";

const fx = (name: string) => readFileSync(new URL(`./__fixtures__/${name}`, import.meta.url), "utf8");
const CLI = fx("nws-cli-nyc.txt");

const row = (p: Partial<ClimateRow>): ClimateRow => ({ station: "KNYC", day: "2026-12-04", source: "cli", high: 59, low: 48, precip: 0.16, precipTrace: false, precipMonth: 0.16, precipMonthTrace: false, final: true, issuedAt: "2026-12-05T06:27:00Z", productId: "p1", ...p });

test("every forward station is a climate station with the same report code, offset and GHCN id", () => {
  for (const st of FORWARD_STATIONS) {
    const c = CLIMATE_STATIONS[st.station];
    assert.ok(c, st.station);
    assert.equal(c.cli, st.cli, st.station);
    assert.equal(c.stdOffset, st.stdOffset, st.station);
    assert.equal(c.ghcnd, GHCND[st.station], st.station);
  }
  assert.equal(CLIMATE_STATIONS.KPVD.cli, "PVD");
});

test("the morning-after CLI is final and carries high, low, rain and month to date", () => {
  const d = parseCliDetail(CLI, "2026-12-05T06:27:00+00:00")!;
  const r = cliRow("KNYC", d, "abc", "2026-12-05T06:27:00+00:00", 5);
  assert.deepEqual([r.day, r.high, r.low, r.precip, r.precipMonth, r.final], ["2026-12-04", 59, 48, 0.16, 0.16, true]);
});

test("a report issued before its day ended is preliminary, whatever its wording", () => {
  const d = parseCliDetail(CLI, "2026-12-04T22:00:00+00:00")!;
  // 22:00 UTC on Dec 4 is 5 p.m. EST: Central Park's day runs to 05:00 UTC on Dec 5.
  assert.equal(cliRow("KNYC", d, "abc", "2026-12-04T22:00:00+00:00", 5).final, false);
  const evening = CLI.replace("YESTERDAY", "TODAY").replace("CLIMATE SUMMARY FOR DECEMBER 4 2026", "CLIMATE SUMMARY FOR DECEMBER 4 2026\nVALID TODAY AS OF 0400 PM LOCAL TIME");
  const e = parseCliDetail(evening, "2026-12-05T06:27:00+00:00")!;
  assert.equal(cliRow("KNYC", e, "abc", "2026-12-05T06:27:00+00:00", 5).final, false, "a 'valid today as of' report is never final");
});

test("a trace of rain is stored as 0 with the trace flag", () => {
  const t = CLI.replace("YESTERDAY        0.16", "YESTERDAY           T").replace("MONTH TO DATE    0.16", "MONTH TO DATE       T");
  const r = cliRow("KNYC", parseCliDetail(t, "2026-12-05T06:27:00Z")!, "x", "2026-12-05T06:27:00Z", 5);
  assert.deepEqual([r.precip, r.precipTrace, r.precipMonth, r.precipMonthTrace], [0, true, 0, true]);
});

test("a final beats a preliminary; between equals the later issue wins", () => {
  const pre = row({ final: false, issuedAt: "2026-12-05T08:00:00Z" });
  const fin = row({ final: true, issuedAt: "2026-12-05T06:00:00Z" });
  assert.equal(replaces(fin, pre), true);
  assert.equal(replaces(pre, fin), false, "a later preliminary never replaces a final");
  assert.equal(replaces(row({ issuedAt: "2026-12-05T09:00:00Z", high: 60 }), fin), true, "a correction issued later replaces");
});

test("mergeDays: the climate report wins over NOAA's summary and the difference is kept for the card", () => {
  const rows = [
    row({ day: "2026-12-03", source: "ncei", high: 57, low: 44, final: true, issuedAt: null }),
    row({ day: "2026-12-04", high: 59 }),
    row({ day: "2026-12-04", source: "ncei", high: 58, low: 48, issuedAt: null }),
    row({ day: "2026-12-05", final: false, high: 50, issuedAt: "2026-12-05T22:00:00Z" }),
    row({ day: "2026-12-05", final: false, high: 51, issuedAt: "2026-12-05T23:00:00Z" }),
  ];
  const m = mergeDays(rows);
  assert.deepEqual([...m.keys()], ["2026-12-03", "2026-12-04", "2026-12-05"]);
  assert.equal(m.get("2026-12-03")!.source, "ncei");
  assert.equal(m.get("2026-12-04")!.high, 59);
  assert.deepEqual(m.get("2026-12-04")!.nceiDiffers, { high: 58, low: 48 });
  assert.equal(m.get("2026-12-05")!.high, 51, "the later preliminary");
  assert.equal(m.get("2026-12-05")!.final, false);
  const c = sourceCounts([...m.values()]);
  assert.deepEqual(c, { cli: 2, ncei: 1, preliminary: 1, differs: 1 });
  assert.match(sourceWords(c)!, /1 of these days comes from NOAA's daily summaries.*1 report is still preliminary.*on 1 day NOAA's daily summary differs from the climate report, and the report \(what contracts settle on\) is used/);
  assert.equal(sourceWords({ cli: 21, ncei: 0, preliminary: 0, differs: 0 }), null);
  assert.equal(mergeDays(rows, "2026-12-04", "2026-12-04").size, 1);
});

test("wanted days are the finished days before the station's own today", () => {
  // 03:00 UTC on Dec 10 is still Dec 9 in Central Park's standard time.
  const today = stationToday(5, Date.parse("2026-12-10T03:00:00Z"));
  assert.equal(today, "2026-12-09");
  const w = wantedDays(today, 3);
  assert.deepEqual(w, ["2026-12-06", "2026-12-07", "2026-12-08"]);
});

test("NCEI is asked only for missing days the NWS no longer lists", () => {
  const w = wantedDays("2026-12-14", 10);
  const have = new Set(["2026-12-05", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13"]);
  assert.deepEqual(nceiGap(w, have, "2026-12-07"), { start: "2026-12-04", end: "2026-12-06" });
  assert.equal(nceiGap(w, new Set(w), "2026-12-07"), null);
  assert.equal(nceiGap(w, new Set(["2026-12-04", "2026-12-06"]), "2026-12-07")!.start, "2026-12-05");
});

test("NCEI rows are final and skip empty days", () => {
  const r = nceiRows("KNYC", [{ date: "2026-12-01", high: 49, low: 41, precip: 0, snow: 0 }, { date: "2026-12-02", high: null, low: null, precip: null, snow: 1 }]);
  assert.equal(r.length, 1);
  assert.deepEqual([r[0].source, r[0].final, r[0].high], ["ncei", true, 49]);
});

test("month to date: the newest report in the month, final before preliminary", () => {
  const rows = [
    row({ day: "2026-12-03", precipMonth: 0.0 }),
    row({ day: "2026-12-04", precipMonth: 0.16, final: true, issuedAt: "2026-12-05T06:27:00Z" }),
    row({ day: "2026-12-04", precipMonth: 0.1, final: false, issuedAt: "2026-12-05T09:00:00Z" }),
    row({ day: "2026-11-30", precipMonth: 3.2 }),
    row({ day: "2026-12-04", source: "ncei", precipMonth: null }),
  ];
  assert.deepEqual(monthToDate(rows, 2026, 12), { inches: 0.16, trace: false, through: "2026-12-04", final: true, issuedAt: "2026-12-05T06:27:00Z" });
  assert.equal(monthToDate(rows, 2027, 1), null);
  const pre = monthToDate([row({ day: "2026-12-05", precipMonth: 0.2, final: false })], 2026, 12)!;
  assert.equal(pre.final, false);
});

test("the issuer's two products agree on the same station-day (CLI and CF6, Central Park, 2026-12-04)", () => {
  const cli = parseCliDetail(CLI)!;
  const cf6 = parseCf6(fx("nws-cf6-nyc.txt"))!;
  const day = cf6.days.find((d) => d.day === 4)!;
  assert.equal(cli.date, "2026-12-04");
  assert.deepEqual([day.high, day.low, day.precip], [cli.high, cli.low, cli.precip]);
});

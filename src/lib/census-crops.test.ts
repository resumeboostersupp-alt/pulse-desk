// Census economic indicators and USDA Crop Progress, both keyless (2026-12-08). Fixtures are trimmed copies of real
// answers read from this machine on 2026-12-08: the ESMIS Crop Progress page and two text reports (Sep 28 and Nov 30,
// 2026), and the MARTS, RESCONST and RESSALES files out of the Census "Download all data" zips.
//
//   node --experimental-strip-types --test src/lib/census-crops.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fakeFetch, memory, status } from "./__fixtures__/free-feeds/kit.ts";
import { loadCensusIndicators, loadCropProgress, loadKeyed } from "./keyed-sources.server.ts";
import { CENSUS_PROGRAMS, CENSUS_SERIES, censusMonth, censusSeries, censusUpdated, parseCensusCsv } from "./outside/census-currentdata.ts";
import { cropCell, latestCropProgressTxt, parseCropProgress, usDate } from "./outside/esmis-crop-progress.ts";
import { FEED_MAX_AGE_HOURS } from "./source-watch.ts";
import { CONNECTIONS, KEYED } from "./connections.ts";
import { SOURCES_MISSING } from "./sources.ts";

const F = new URL("./__fixtures__/census-crops/", import.meta.url);
const text = (name: string) => readFileSync(new URL(name, F), "utf8");
const NOW = Date.parse("2026-12-08T13:00:00Z");

/** A zip holding one stored (uncompressed) file: enough for the loader's reader, which does not check the CRC. */
function storedZip(name: string, body: string): Uint8Array {
  const n = new TextEncoder().encode(name);
  const d = new TextEncoder().encode(body);
  const local = new Uint8Array(30 + n.length + d.length);
  const lv = new DataView(local.buffer);
  lv.setUint32(0, 0x04034b50, true);
  lv.setUint32(18, d.length, true);
  lv.setUint32(22, d.length, true);
  lv.setUint16(26, n.length, true);
  local.set(n, 30);
  local.set(d, 30 + n.length);
  const central = new Uint8Array(46 + n.length);
  const cv = new DataView(central.buffer);
  cv.setUint32(0, 0x02014b50, true);
  cv.setUint32(20, d.length, true);
  cv.setUint32(24, d.length, true);
  cv.setUint16(28, n.length, true);
  cv.setUint32(42, 0, true);
  central.set(n, 46);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, 1, true);
  ev.setUint16(10, 1, true);
  ev.setUint32(12, central.length, true);
  ev.setUint32(16, local.length, true);
  const out = new Uint8Array(local.length + central.length + end.length);
  out.set(local, 0);
  out.set(central, local.length);
  out.set(end, local.length + central.length);
  return out;
}
const zipAnswer = (program: string) => () => new Response(storedZip(`${program}-mf.csv`, text(`${program}-mf.csv`)) as unknown as BodyInit, { status: 200 });

// ------------------------------------------------------------------ Census

test("Census: the four headline series from the real files, latest month, month before, changes and update date", () => {
  const got = Object.fromEntries(CENSUS_SERIES.map((s) => [s.id, censusSeries(parseCensusCsv(text(`${s.program}-mf.csv`)), s)!]));
  assert.deepEqual(got.retail.latest, { month: "2026-10", value: 748220 });
  assert.deepEqual(got.retail.prior, { month: "2026-09", value: 746637 });
  assert.deepEqual(got.retail.yearAgo, { month: "2025-10", value: 700427 });
  assert.ok(Math.abs(got.retail.change! - (748220 / 746637 - 1)) < 1e-12);
  assert.equal(got.retail.updated, "2026-11-17");
  assert.match(got.retail.note!, /advance estimate/);
  assert.deepEqual([got.starts.latest, got.starts.prior], [{ month: "2026-10", value: 1309 }, { month: "2026-09", value: 1191 }], "annual-rate starts, seasonally adjusted");
  assert.deepEqual(got.permits.latest, { month: "2026-10", value: 1297 });
  assert.deepEqual(got.newhomes.latest, { month: "2026-10", value: 701 });
  assert.equal(got.newhomes.updated, "2026-11-25");
  assert.deepEqual(CENSUS_PROGRAMS, ["MARTS", "RESCONST", "RESSALES"], "one download per report");
});

test("Census: not-available values are skipped, never read as zero; a gap leaves the month before empty", () => {
  const s = CENSUS_SERIES[0];
  const base = text("MARTS-mf.csv");
  // Mark October (per_idx 418) as not available: the latest becomes September, with August before it.
  const na = base.replace(/^418,1,1,0,1,1,748220/m, "418,1,1,0,1,1,(NA)");
  const r = censusSeries(parseCensusCsv(na), s)!;
  assert.equal(r.latest!.month, "2026-09");
  assert.equal(r.prior!.month, "2026-08");
  // Drop September: October stays latest, the month before is null (not August), and so is the change.
  const gap = base.replace(/^417,1,1,0,1,1,746637\r?\n/m, "");
  const g = censusSeries(parseCensusCsv(gap), s)!;
  assert.deepEqual([g.latest!.month, g.prior, g.change], ["2026-10", null, null]);
  assert.equal(censusSeries(parseCensusCsv("<html>Access denied</html>"), s), null);
  assert.equal(censusSeries(parseCensusCsv(base), { ...s, category: "NOPE" }), null);
  assert.equal(censusMonth("Oct-2026"), "2026-10");
  assert.equal(censusMonth("Q32026"), null);
  assert.equal(censusUpdated("Tuesday, 17-Nov-26 07:30:44 EST"), "2026-11-17");
});

test("Census loader: three keyless zips one at a time, no key anywhere; a refusal pauses the feed for a day", async () => {
  const sql = await memory();
  const ff = fakeFetch([[/programCode=MARTS/, zipAnswer("MARTS")], [/programCode=RESCONST/, zipAnswer("RESCONST")], [/programCode=RESSALES/, zipAnswer("RESSALES")]]);
  const v = await loadCensusIndicators({ sql, fetch: ff.fetch, now: NOW });
  assert.equal(v.off, null);
  assert.deepEqual(ff.calls.map((c) => c.url), CENSUS_PROGRAMS.map((p) => `https://www.census.gov/econ_getzippedfile/?programCode=${p}`));
  assert.ok(ff.calls.every((c) => !/key=/i.test(c.url)));
  assert.deepEqual(v.data!.map((r) => r.id), ["retail", "starts", "permits", "newhomes"]);
  await loadCensusIndicators({ sql, fetch: ff.fetch, now: NOW + 3600_000 });
  assert.equal(ff.calls.length, 3, "kept copy within 12 hours");

  const sql2 = await memory();
  const refuse = fakeFetch([[/programCode=MARTS/, zipAnswer("MARTS")], [/census\.gov/, status(429)]]);
  const r = await loadCensusIndicators({ sql: sql2, fetch: refuse.fetch, now: NOW });
  assert.equal(refuse.calls.length, 2, "stops at the refusal, no retry, no other host");
  assert.match(r.note!, /US Census Bureau turned a request down just now \(answer 429\)/);
  await loadCensusIndicators({ sql: sql2, fetch: refuse.fetch, now: NOW + 3600_000 });
  assert.equal(refuse.calls.length, 2, "paused for a day");
});

// ------------------------------------------------------------------ Crop Progress

test("Crop Progress: the newest release on the ESMIS page by its own date", () => {
  const html = text("esmis-crop-progress.html");
  assert.deepEqual(latestCropProgressTxt(html), { url: "https://esmis.nal.usda.gov/sites/default/release-files/796172/prog4826.txt", date: "2026-11-30" });
  const rows = html.split(/(?=<tr[\s>])/);
  assert.equal(latestCropProgressTxt([rows[0], ...rows.slice(1).reverse()].join(""))!.date, "2026-11-30", "not by its place on the page");
  assert.equal(latestCropProgressTxt('<tr><time datetime="2026-12-01T12:00:00Z"></time><a href="https://elsewhere.example/prog4926.txt">'), null, "only ESMIS files");
  assert.equal(latestCropProgressTxt("nothing"), null);
});

test("Crop Progress, September report: corn and soybean condition (five classes, week and year before) and progress against last year and the average", () => {
  const r = parseCropProgress(text("prog3926.txt"), "u")!;
  assert.equal(r.released, "2026-09-28");
  const corn = r.crops.find((c) => c.crop === "Corn")!;
  assert.deepEqual(corn.classes, { veryPoor: 6, poor: 11, fair: 26, good: 44, excellent: 13 });
  assert.deepEqual([corn.weekEnding, corn.goodExcellent, corn.poorVeryPoor, corn.goodExcellentPrevWeek, corn.goodExcellentYearAgo], ["2026-09-27", 57, 17, 57, 66]);
  assert.deepEqual(corn.progress.find((p) => p.stage === "harvested"), { stage: "harvested", lastYear: 17, prevWeek: 13, pct: 18, avg5: 18 });
  const soy = r.crops.find((c) => c.crop === "Soybeans")!;
  assert.equal(soy.goodExcellent, 58, "'Soybean Condition' is the soybean table");
  assert.deepEqual(soy.progress.map((p) => p.stage), ["dropping leaves", "harvested"]);
  const wheat = r.crops.find((c) => c.crop === "Winter wheat")!;
  assert.equal(wheat.classes, null, "no winter wheat condition in late September");
  assert.equal(wheat.goodExcellent, null);
  assert.deepEqual(wheat.progress.find((p) => p.stage === "planted"), { stage: "planted", lastYear: 32, prevWeek: 17, pct: 27, avg5: 34 });
  assert.deepEqual([r.notIn, r.seasonNote], [[], null]);
});

test("Crop Progress, last report of the season: what it covers, what it does not, and its own end-of-season sentence", () => {
  const r = parseCropProgress(text("prog4826.txt").replace(/\n/g, "\r\n"), "https://esmis.nal.usda.gov/x/prog4826.txt")!;
  assert.equal(r.released, "2026-11-30");
  assert.deepEqual(r.crops.map((c) => c.crop), ["Corn", "Winter wheat"]);
  assert.deepEqual(r.notIn, ["Soybeans"]);
  const w = r.crops[1];
  assert.deepEqual([w.weekEnding, w.goodExcellent, w.goodExcellentPrevWeek, w.goodExcellentYearAgo, w.poorVeryPoor], ["2026-11-29", 57, 54, 48, 11]);
  assert.deepEqual(r.crops[0].progress, [{ stage: "harvested", lastYear: 99, prevWeek: 94, pct: 97, avg5: 99 }]);
  assert.match(r.seasonNote!, /first weekly report for 2027 will be released in early April 2027/);
  assert.equal(w.released, "2026-11-30");
  assert.equal(w.reportUrl, "https://esmis.nal.usda.gov/x/prog4826.txt");
});

test("Crop Progress: '-' is zero by the report's footnote, a missing or withheld cell is null, and a sum with a missing class is null", () => {
  assert.equal(cropCell("-"), 0);
  assert.equal(cropCell("(NA)"), null);
  assert.equal(cropCell("(D)"), null);
  assert.equal(cropCell(""), null);
  assert.equal(cropCell("46"), 46);
  // The national winter wheat row with its Excellent cell blanked: Excellent and good+excellent go null, not zero.
  const t = text("prog4826.txt").replace("18 States ......:     3           8          32          46          11     ", "18 States ......:     3           8          32          46                 ");
  const w = parseCropProgress(t)!.crops.find((c) => c.crop === "Winter wheat")!;
  assert.equal(w.classes!.excellent, null);
  assert.equal(w.classes!.good, 46);
  assert.equal(w.goodExcellent, null);
  assert.equal(w.poorVeryPoor, 11);
  assert.equal(usDate("November 29, 2026"), "2026-11-29");
  assert.equal(parseCropProgress("<html>challenge</html>"), null);
});

test("Crop Progress loader: page then the newest text file, keyless; rows keep the explosive board's shape; a refusal pauses", async () => {
  const sql = await memory();
  const ff = fakeFetch([[/publication\/crop-progress$/, text("esmis-crop-progress.html")], [/prog4826\.txt$/, text("prog4826.txt")]]);
  const v = await loadCropProgress({ sql, fetch: ff.fetch, now: NOW });
  assert.deepEqual(ff.calls.map((c) => c.url), ["https://esmis.nal.usda.gov/publication/crop-progress", "https://esmis.nal.usda.gov/sites/default/release-files/796172/prog4826.txt"]);
  assert.equal(v.off, null);
  for (const r of v.data!) for (const k of ["crop", "weekEnding", "goodExcellent", "poorVeryPoor"]) assert.ok(k in r, k);
  const stored = await (sql as unknown as (s: TemplateStringsArray) => Promise<Array<{ key: string }>>)`select key from kv`;
  assert.deepEqual(stored.map((r) => r.key), ["feed:nass-crops"], "the key the explosive board reads");
  assert.equal((await loadKeyed("crops", { sql, fetch: ff.fetch, now: NOW + 60_000 })).data!.length, 2);

  const sql2 = await memory();
  const refuse = fakeFetch([[/esmis/, status(403)]]);
  const r = await loadCropProgress({ sql: sql2, fetch: refuse.fetch, now: NOW });
  assert.match(r.note!, /USDA NASS Crop Progress turned a request down just now \(answer 403\)/);
  await loadCropProgress({ sql: sql2, fetch: refuse.fetch, now: NOW + 3600_000 });
  assert.equal(refuse.calls.length, 1, "never asked again within the day, never another host");
});

// ------------------------------------------------------------------ the lists

test("Sources, connections and the source watch: both keyless, no key named for them anywhere", () => {
  for (const id of ["census-currentdata", "esmis-crop-progress"]) {
    const c = CONNECTIONS.find((x) => x.id === id)!;
    assert.ok(c, id);
    assert.equal(c.needsKey, null);
  }
  assert.ok(!CONNECTIONS.some((c) => c.host === "api.census.gov"));
  assert.ok(!KEYED.some((k) => /CENSUS/.test(k.env)));
  // Feeds round 2 (2026-12-08): the owner added a Quick Stats key; that reader is separate and the ESMIS path stays keyless.
  assert.equal(CONNECTIONS.find((c) => c.host === "quickstats.nass.usda.gov")?.needsKey, "NASS_API_KEY");
  assert.ok(!SOURCES_MISSING.some((s) => /Census Bureau economic|NASS/.test(s.name)));
  assert.equal(FEED_MAX_AGE_HOURS["feed:census-currentdata"], 96);
  assert.equal(FEED_MAX_AGE_HOURS["feed:nass-crops"], 240);
});

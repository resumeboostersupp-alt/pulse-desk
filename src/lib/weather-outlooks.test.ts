import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeFetch, fixture, fixtureText, memory, status } from "./__fixtures__/free-feeds/kit.ts";
import { loadCpcOutlooks, loadNhcOutlooks, loadNwsAlerts, loadNwsDiscussions, loadTides, loadWeatherOutlooks } from "./weather-outlooks.server.ts";
import { afdSections, alertsUrl, excerpt, parseAfd, parseAlerts } from "./outside/nws-alerts-afd.ts";
import { cpcAt, inRing, parseCpcKml } from "./outside/cpc-outlooks.ts";
import { parseTwo } from "./outside/nhc-outlook.ts";
import { nextTides, parsePredictions, parseWaterLevel, predictedAt, predictionsUrl, tideRead, TIDE_STATIONS } from "./outside/tides.ts";
import { FORWARD_STATIONS } from "./weather-forward.ts";

const NOW = Date.parse("2026-12-05T19:40:00Z");

const ALERTS = {
  type: "FeatureCollection",
  features: [
    { properties: { id: "urn:a", event: "Wind Advisory", severity: "Minor", headline: "Wind Advisory until 6 PM", onset: "2026-12-07T09:00:00-05:00", ends: "2026-12-07T18:00:00-05:00", senderName: "NWS Upton NY" } },
    { properties: { id: "urn:b", event: "Coastal Flood Advisory", severity: "Minor", effective: "2026-12-07T05:00:00-05:00", ends: null, expires: "2026-12-07T10:00:00-05:00" } },
    { properties: { id: "urn:a", event: "Wind Advisory" } },
    { properties: { event: "" } },
  ],
};

test("NWS alerts: events with start and end, soonest ending first, duplicates and blanks dropped; none is [] and junk is null", () => {
  const a = parseAlerts(ALERTS)!;
  assert.deepEqual(a.map((x) => x.event), ["Coastal Flood Advisory", "Wind Advisory"]);
  assert.equal(a[0].ends, "2026-12-07T15:00:00.000Z", "expires stands in for a missing end");
  assert.equal(a[1].starts, "2026-12-07T14:00:00.000Z");
  assert.deepEqual(parseAlerts(fixture("nws-alerts-none.json")), []);
  assert.equal(parseAlerts({}), null);
  assert.equal(parseAlerts(null), null);
  assert.equal(alertsUrl(41.79, -87.75), "https://api.weather.gov/alerts/active?point=41.7900,-87.7500");
});

test("NWS discussion: the key messages of the live New York bulletin, cut at a sentence; synopsis when there are none", () => {
  const d = parseAfd(fixture("nws-afd-okx.json"), "OKX")!;
  assert.equal(d.section, "Key messages");
  assert.match(d.excerpt, /^1\) Unseasonably mild conditions/);
  assert.match(d.excerpt, /coastal flooding/i);
  assert.equal(d.issued, "2026-12-05T17:29:00.000Z");
  const syn = parseAfd({ productText: "AFDXXX\n\n.UPDATE...\nNothing new.\n&&\n\n.SYNOPSIS...\nHigh pressure builds in.\nDry through Tuesday.\n\n&&\n.AVIATION...\nVFR.\n&&\n$$", issuanceTime: "2026-12-05T10:00:00Z" }, "XXX")!;
  assert.equal(syn.section, "Synopsis");
  assert.equal(syn.excerpt, "High pressure builds in. Dry through Tuesday.");
  assert.equal(parseAfd({ productText: "" }, "X"), null);
  assert.equal(parseAfd({ productText: ".AVIATION...\nVFR.\n&&" }, "X"), null, "only aviation: nothing to show");
  assert.deepEqual(afdSections(".A...\none\n&&\n.B... two\n$$").map((s) => s.name), ["A", "B"]);
  const long = excerpt("First sentence here. " + "word ".repeat(300), 40);
  assert.equal(long.truncated, true);
  assert.equal(long.text, "First sentence here. …");
});

const ring = (x0: number, y0: number, x1: number, y1: number) => `${x0},${y0},0 ${x1},${y0},0 ${x1},${y1},0 ${x0},${y1},0 ${x0},${y0},0`;
const placemark = (label: string, coords: string[]) =>
  `<Placemark id="p"><name>${label}</name><description><![CDATA[x]]></description><MultiGeometry>${coords.map((c) => `<Polygon><outerBoundaryIs><LinearRing><coordinates> ${c} </coordinates></LinearRing></outerBoundaryIs></Polygon>`).join("")}</MultiGeometry></Placemark>`;
const KML = `<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document id="d">
  <name>6-10 Day Temperature Outlook - Created: 12/04/2026 - Valid: 12/10/2026 - 12/14/2026</name><Folder>
  ${placemark("40.0&#37; Chance of Above Normal Temperature", [ring(-90, 35, -70, 45)])}
  ${placemark("60.0&#37; Chance of Above Normal Temperature", [ring(-80, 38, -72, 43)])}
  ${placemark("33.0&#37; Chance of Below Normal Temperature", [ring(-125, 30, -110, 40), ring(-100, 25, -95, 30)])}
  ${`<Placemark id="q"><name>odd label</name><description><![CDATA[<tr><td>Probability</td>\n<td>36</td></tr><tr><td>Category</td>\n<td>Normal</td></tr>]]></description><MultiGeometry><Polygon><outerBoundaryIs><LinearRing><coordinates>${ring(-82, 24, -79, 27)}</coordinates></LinearRing></outerBoundaryIs></Polygon></MultiGeometry></Placemark>`}
  </Folder></Document></kml>`;

test("CPC outlook KML: dates from the title, bands from the labels (or the table), the highest band containing a point", () => {
  const o = parseCpcKml(KML)!;
  assert.deepEqual([o.created, o.validFrom, o.validTo], ["2026-12-04", "2026-12-10", "2026-12-14"]);
  assert.equal(o.bands.length, 4);
  assert.deepEqual(cpcAt(o, 40.78, -73.97), { category: "above", prob: 0.6 }, "New York sits in the nested 60% band");
  assert.deepEqual(cpcAt(o, 41.79, -87.75), { category: "above", prob: 0.4 });
  assert.deepEqual(cpcAt(o, 33.94, -118.41), { category: "below", prob: 0.33 });
  assert.deepEqual(cpcAt(o, 25.8, -80.29), { category: "near", prob: 0.36 }, "category read from the description table");
  assert.deepEqual(cpcAt(o, 47, -100), { category: null, prob: null }, "outside every band: equal chances");
  assert.equal(inRing([[0, 0], [1, 0], [1, 1], [0, 1]], 0.5, 0.5), true);
  assert.equal(inRing([[0, 0], [1, 0], [1, 1], [0, 1]], 1.5, 0.5), false);
  assert.equal(parseCpcKml("not kml"), null);
});

test("NHC outlook: the live off-season Atlantic bulletin, and an in-season one with two systems", () => {
  const at = parseTwo(fixtureText("nhc-twoat.xml"), "at")!;
  assert.equal(at.systems.length, 0);
  assert.equal(at.summary, "Tropical cyclone formation is not expected during the next 7 days.");
  assert.equal(at.offSeason, true);
  assert.equal(at.issued, "2026-11-30T23:09:57.000Z");
  const body = [
    "000", "ABPZ20 KNHC 051200", "TWOEP", "", "Tropical Weather Outlook", "", "For the eastern and central North Pacific east of 180 longitude:", "",
    "1. South of Southern Mexico (EP90):", "Showers and thunderstorms have become better organized.", "* Formation chance through 48 hours...medium...40 percent.", "* Formation chance through 7 days...high...70 percent.", "",
    "2. Far Eastern Pacific:", "A tropical wave could form a low later this week.", "* Formation chance through 48 hours...low...near 0 percent.", "* Formation chance through 7 days...low...20 percent.", "",
    "$$", "Forecaster X",
  ].join("<br />");
  const xml = `<rss><channel><item><title>T</title><description><![CDATA[${body}]]></description><pubDate>Sat, 05 Dec 2026 12:00:00 +0000</pubDate></item></channel></rss>`;
  const ep = parseTwo(xml, "ep")!;
  assert.equal(ep.systems.length, 2);
  assert.match(ep.systems[0].title, /^South of Southern Mexico \(EP90\): Showers/);
  assert.deepEqual([ep.systems[0].chance48h, ep.systems[0].chance7d], [0.4, 0.7]);
  assert.deepEqual([ep.systems[1].chance48h, ep.systems[1].chance7d], [0, 0.2], "'near 0 percent' reads as 0");
  assert.equal(ep.offSeason, false);
  assert.equal(parseTwo("<rss></rss>", "at"), null);
});

const preds = (startIso: string, n: number, f: (i: number) => number) => ({
  predictions: Array.from({ length: n }, (_, i) => {
    const d = new Date(Date.parse(startIso) + i * 6 * 60_000).toISOString();
    return { t: `${d.slice(0, 10)} ${d.slice(11, 16)}`, v: f(i).toFixed(3) };
  }),
});
// A sine tide with a 12.4-hour period around 2.5 ft, starting an hour before NOW.
const PRED = preds("2026-12-05T18:40:00Z", 260, (i) => 2.5 + 2 * Math.sin((2 * Math.PI * i * 6) / (12.42 * 60)));

test("tides: the live latest reading, the predicted level for that minute, the gap, and the next high and low", () => {
  const w = parseWaterLevel(fixture("tides-battery-latest.json"))!;
  assert.deepEqual(w, { at: "2026-12-05T19:36:00.000Z", feet: 2.877, name: "The Battery" });
  const p = parsePredictions(PRED)!;
  assert.equal(p.length, 260);
  const at = predictedAt(p, w.at)!;
  assert.ok(Number.isFinite(at));
  assert.equal(predictedAt(p, "2026-12-01T00:00:00Z"), null, "nothing within six minutes");
  const nx = nextTides(p, NOW);
  assert.ok(nx.high && nx.low && nx.high.feet > 4.4 && nx.low.feet < 0.6);
  const r = tideRead(TIDE_STATIONS[0], fixture("tides-battery-latest.json"), PRED, NOW)!;
  assert.equal(r.departure, Math.round((2.877 - at) * 100) / 100);
  assert.equal(tideRead(TIDE_STATIONS[0], { error: { message: "No data" } }, { error: {} }, NOW), null);
  assert.equal(parseWaterLevel({ data: [{ t: "bad", v: "1" }] }), null);
  assert.match(predictionsUrl("8518750", NOW), /begin_date=20261205%2018%3A40&range=26&interval=6/);
});

test("loaders: one request per station, kept for their refresh time; a refusal pauses only that feed", async () => {
  const sql = await memory();
  let afdCode = 200;
  const ff = fakeFetch([
    [/alerts\/active/, (url: string) => new Response(JSON.stringify(url.includes("40.78") ? ALERTS : fixture("nws-alerts-none.json")), { status: 200 })],
    [/products\/types\/AFD/, () => (afdCode === 200 ? new Response(JSON.stringify(fixture("nws-afd-okx.json")), { status: 200 }) : status(afdCode)())],
    [/cpc\.ncep\.noaa\.gov.*610temp/, KML],
    [/cpc\.ncep\.noaa\.gov/, status(404)],
    [/TWOAT/, fixtureText("nhc-twoat.xml")],
    [/TWOEP/, status(500)],
    [/product=water_level/, fixture("tides-battery-latest.json")],
    [/product=predictions/, PRED],
  ]);
  const a = await loadNwsAlerts({ sql, fetch: ff.fetch, now: NOW });
  assert.equal(ff.calls.length, FORWARD_STATIONS.length);
  assert.equal(ff.calls[0].headers.Accept, "application/geo+json");
  assert.match(ff.calls[0].headers["User-Agent"], /^PulseDesk\/1\.0/);
  assert.equal(a.data!.find((s) => s.station === "KNYC")!.alerts!.length, 2);
  await loadNwsAlerts({ sql, fetch: ff.fetch, now: NOW + 5 * 60_000 });
  assert.equal(ff.calls.length, FORWARD_STATIONS.length, "kept for ten minutes");

  const n0 = ff.calls.length;
  const d = await loadNwsDiscussions({ sql, fetch: ff.fetch, now: NOW });
  assert.equal(ff.calls.length - n0, 7);
  assert.equal(d.data!.length, 7);
  afdCode = 429;
  const d2 = await loadNwsDiscussions({ sql, fetch: ff.fetch, now: NOW + 2 * 3600_000 });
  assert.match(d2.note!, /429/);
  assert.equal(d2.data!.length, 7, "last discussions kept");

  const c = await loadCpcOutlooks({ sql, fetch: ff.fetch, now: NOW });
  assert.ok(c.data!.periods["610temp"]);
  assert.equal(c.data!.periods["814prcp"], undefined);
  assert.deepEqual(c.data!.stations.find((s) => s.station === "KNYC")!.at["610temp"], { category: "above", prob: 0.6 });

  const t = await loadNhcOutlooks({ sql, fetch: ff.fetch, now: NOW });
  assert.deepEqual(t.data!.map((o) => o.basin), ["at"], "one basin failing leaves the other");

  const n1 = ff.calls.length;
  const tides = await loadTides({ sql, fetch: ff.fetch, now: NOW });
  assert.equal(ff.calls.length - n1, TIDE_STATIONS.length * 2);
  assert.equal(tides.data!.length, TIDE_STATIONS.length);

  const all = await loadWeatherOutlooks({ sql, fetch: ff.fetch, now: NOW + 60_000 });
  assert.ok(all.alerts.data && all.cpc.data && all.tropics.data && all.tides.data);
  assert.match(all.discussions.note!, /not asking it again for a day/);
});

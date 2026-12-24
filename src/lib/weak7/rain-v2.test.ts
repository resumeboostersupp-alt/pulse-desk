// weak7 item A (owner yes 2026-12-24): rain-month-v2 with NOAA's rain normals, and the one-time store route.
// Register 2026-12-24-weak7-rain-month-normals-forward. No network: every NOAA answer here is a fake.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { rainChallenger } from "../weak4/rain-month.ts";
import { weak4ChallengerParams } from "../weak4/challengers-params.ts";
import { challengerCounts } from "../weak4/forward-counts.ts";
import { normalPart, rainChallengerV2, sumShape } from "./rain-month-v2.ts";
import { RAIN_NORMALS_STATIONS, monthTotals, normalRainBetween, parseRainNormals, rainNormalsUrl, type RainNormals } from "./rain-normals.ts";
import { rainV2Params } from "./rain-v2-params.ts";

aliasImports();
globalThis.fetch = (async (input: unknown) => {
  throw new Error(`no network in this test (asked ${String(input)})`);
}) as typeof fetch;
const { rainNormalsJob, readRainNormals, KEY_RAIN_NORMALS } = await import("./rain-normals.server.ts");

/** A year of NOAA-shaped rows: a flat `perDay` inches a day, the month-to-date normal climbing through each month. */
function noaaRows(ghcnd: string, name: string, perDay = 0.1): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = [];
  for (let t = Date.parse("2010-01-01T00:00:00Z"); t < Date.parse("2011-01-01T00:00:00Z"); t += 86_400_000) {
    const d = new Date(t);
    const md = d.toISOString().slice(5, 10);
    out.push({ STATION: ghcnd, DATE: md, NAME: name, "MTD-PRCP-NORMAL": (d.getUTCDate() * perDay).toFixed(2) });
  }
  return out;
}
const flat = (perDay = 0.1): RainNormals => parseRainNormals(noaaRows("USW00023174", "LOS ANGELES INTL AP, CA US", perDay), "USW00023174")!;
const rows = [{ ticker: "R0", label: "Above 0.5 inches" }, { ticker: "R1", label: "Above 1 inches" }, { ticker: "R3", label: "Above 3 inches" }];

test("the host and file are the normals service the site already reads, one station a request, rain only", () => {
  assert.equal(rainNormalsUrl("USW00014765"), "https://www.ncei.noaa.gov/access/services/data/v1?dataset=normals-daily-1991-2020&stations=USW00014765&startDate=2010-01-01&endDate=2010-12-31&dataTypes=MTD-PRCP-NORMAL&format=json&units=standard&includeStationName=true");
  assert.deepEqual(Object.keys(RAIN_NORMALS_STATIONS), ["KLAX", "KPVD"]);
  // KLAX's id is the one the Weather page's temperature normals already use.
  assert.match(readFileSync(new URL("../outside/nbm-normals.ts", import.meta.url), "utf8"), /KLAX: "USW00023174"/);
});

test("parse: only the station's own rows, a year of them, missing values left out", () => {
  const n = flat();
  assert.equal(Object.keys(n.mtd).length, 365);
  assert.equal(n.name, "LOS ANGELES INTL AP, CA US");
  assert.equal(monthTotals(n)["12"], 3.1);
  assert.equal(parseRainNormals(noaaRows("USW00099999", "X"), "USW00023174"), null);
  const holes = noaaRows("USW00023174", "L").map((r, i) => (i % 10 === 0 ? { ...r, "MTD-PRCP-NORMAL": "-7777" } : r));
  assert.equal(parseRainNormals(holes, "USW00023174"), null, "a year with 37 missing days is not stored");
});

test("normal rain between two days: month-to-date difference, the 1st counted from 0, never across months", () => {
  const n = flat();
  assert.equal(normalRainBetween(n, "2027-01-01", "2027-01-31"), 3.1);
  assert.ok(Math.abs(normalRainBetween(n, "2027-01-11", "2027-01-31")! - 2.1) < 1e-9);
  assert.equal(normalRainBetween(n, "2027-02-01", "2027-01-31"), 0);
  assert.equal(normalRainBetween(n, "2027-01-30", "2027-02-02"), null);
});

test("the sum's shape: 0.6 when either part is 0, 1.2 for two equal parts", () => {
  assert.equal(sumShape(0.5, 0, 0.6, 0.6), 0.6);
  assert.equal(sumShape(0, 0.5, 0.6, 0.6), 0.6);
  assert.ok(Math.abs(sumShape(0.5, 0.5, 0.6, 0.6) - 1.2) < 1e-12);
  assert.equal(sumShape(0, 0, 0.6, 0.6), 0.6);
});

test("with the grid reaching the month's end, v2's chance is v1's exactly", () => {
  const n = flat();
  for (const [soFar, through, extra] of [[1.2, "2031-01-25", 0.5], [0, "2031-01-27", 0], [0.3, "2031-01-28", 2.4]] as const) {
    const v1 = rainChallenger(rows, { soFar, through, extra, nextMonth: "2031-02-01" });
    const v2 = rainChallengerV2(rows, { soFar, through, extra, gridLast: "2031-02-02", nextMonth: "2031-02-01" }, n);
    for (const r of rows) {
      assert.equal(v2.byTicker.get(r.ticker)?.oursRain2, v1.byTicker.get(r.ticker)?.oursRain, `${r.ticker} ${through}`);
      assert.equal(v2.byTicker.get(r.ticker)?.rainNormal, 0);
      assert.equal(v2.byTicker.get(r.ticker)?.rainDaysLeft, v1.byTicker.get(r.ticker)?.rainDaysLeft);
    }
  }
});

test("before the last week v1 is silent and v2 speaks, adding the normal rain past the grid's last day", () => {
  const n = flat(0.1);
  const inputs = { soFar: 0.4, through: "2031-01-09", extra: 0.3, gridLast: "2031-01-16", nextMonth: "2031-02-01" };
  assert.equal(rainChallenger(rows, inputs).why, "the grid does not reach the month's end");
  const v2 = rainChallengerV2(rows, inputs, n);
  const r1 = v2.byTicker.get("R1")!;
  // Days 17 to 31: 15 days at 0.1.
  assert.ok(Math.abs(r1.rainNormal - 1.5) < 1e-9, String(r1.rainNormal));
  assert.equal(r1.rainDaysLeft, 22);
  assert.equal(r1.rainGridLast, "2031-01-16");
  assert.ok(r1.rainShape2 > 0.6 && r1.rainShape2 < 1.2);
  const r0 = v2.byTicker.get("R0")!.oursRain2;
  assert.ok(r0 > 0.9 && r0 < 0.99, `0.4 so far with 1.8 more expected clears 0.5 most of the time (${r0})`);
  // A drier normal lowers the chance of clearing 3 inches.
  const dry = rainChallengerV2(rows, inputs, flat(0.02)).byTicker.get("R3")!.oursRain2;
  assert.ok(dry < v2.byTicker.get("R3")!.oursRain2, `${dry}`);
  // The last day counted past the grid's last day: the normal starts after it.
  assert.ok(Math.abs(normalPart({ ...inputs, through: "2031-01-20" }, n)! - 1.1) < 1e-9);
});

test("v2 is silent without normals, the grid's last day or the month so far", () => {
  const inputs = { soFar: 0.4, through: "2031-01-09", extra: 0.3, gridLast: "2031-01-16", nextMonth: "2031-02-01" };
  assert.equal(rainChallengerV2(rows, inputs, null).why, "no rain normals stored for this station");
  assert.equal(rainChallengerV2(rows, { ...inputs, gridLast: null }, flat()).why, "the grid's last day is not known");
  assert.equal(rainChallengerV2(rows, null, flat()).why, "no rain so far or no grid figure");
});

test("frozen: v1's figures unchanged, v2's set apart, neither reads the exchange price", () => {
  assert.deepEqual({ ...weak4ChallengerParams.rain }, { registerId: "2026-12-24-weak4-rain-month-forward", version: "rain-month-v1", maxDaysLeft: 7, shape: 0.6, minMean: 0.02 });
  assert.equal(rainV2Params.version, "rain-month-v2");
  assert.equal(rainV2Params.registerId, "2026-12-24-weak7-rain-month-normals-forward");
  const reg = JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")) as { entries: Array<{ id: string; test?: string }> };
  assert.match(reg.entries.find((e) => e.id === rainV2Params.registerId)!.test!, /rainDaysLeft > 7/);
  assert.doesNotMatch(readFileSync(new URL("../weak4/rain-month.ts", import.meta.url), "utf8"), /import[^\n]*weak7/);
  for (const f of ["rain-month-v2.ts", "rain-normals.ts", "rain-v2-params.ts"]) {
    const src = readFileSync(new URL(`./${f}`, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    assert.doesNotMatch(src, /\bcrowd\b|\bquoted\b|yes_bid|yes_ask|last_price|kalshi|polymarket/i, f);
  }
});

test("the ledger writes v2's fields beside v1's, and the counts read them", () => {
  // The ledger spreads card.rain's entry for the contract (or { oursRain: null }); v2's fields ride in that entry.
  assert.match(readFileSync(new URL("../ledger.server.ts", import.meta.url), "utf8"), /card\.rain \? \(card\.rain\.byTicker\[row\.ticker\] \?\? \{ oursRain: null \}\)/);
  assert.match(readFileSync(new URL("../market.functions.ts", import.meta.url), "utf8"), /card\.rain\.byTicker\[ticker\] = \{ \.\.\.\(card\.rain\.byTicker\[ticker\] \?\? \{ oursRain: null \}\), \.\.\.v2 \}/);
  const now = Date.now();
  const at = (h: number) => new Date(now + h * 3600_000).toISOString();
  const c = challengerCounts([
    { made_at: at(-2), due_at: at(200), graded: false, group: "Climate", ours: null, oursRain: null, oursRain2: 0.3, rainDaysLeft: 20 },
    { made_at: at(-2), due_at: at(100), graded: false, group: "Climate", ours: null, oursRain: 0.2, oursRain2: 0.2, rainDaysLeft: 5 },
  ], now);
  assert.equal(c.weak4Rain.rows, 1);
  assert.equal(c.weak7Rain.rows, 2);
  assert.equal(c.weak7RainEarly.rows, 1);
});

/** A fake NOAA: answers each station's file, or a status, and counts what it was asked. */
function fakeNoaa(answer: (url: string) => { status: number; body?: unknown }) {
  const asked: string[] = [];
  const f = async (url: string) => {
    asked.push(url);
    const a = answer(url);
    return new Response(a.body == null ? "" : JSON.stringify(a.body), { status: a.status, headers: { "content-type": "application/json" } });
  };
  return { asked, fetch: f };
}
const named = (url: string) => (url.includes("USW00023174") ? noaaRows("USW00023174", "LOS ANGELES INTL AP, CA US", 0.07) : noaaRows("USW00014765", "PROVIDENCE T F GREEN AP, RI US", 0.14));

test("route: dry asks nothing; write asks once a station and stores; a second write asks nothing", async () => {
  const sql = await migratedDb();
  const noaa = fakeNoaa((url) => ({ status: 200, body: named(url) }));
  const dry = await rainNormalsJob(sql, { write: false, fetch: noaa.fetch });
  assert.equal(noaa.asked.length, 0);
  assert.equal(dry.wouldAsk, 2);
  assert.equal(dry.stations.length, 2);
  assert.match(dry.note, /nothing asked/);
  const w = await rainNormalsJob(sql, { write: true, fetch: noaa.fetch });
  assert.equal(noaa.asked.length, 2);
  assert.equal(w.ok, true);
  assert.equal(w.stored, 2);
  assert.deepEqual(w.stations.map((s) => [s.station, s.days, s.monthTotals?.["12"]]), [["KLAX", 365, 2.17], ["KPVD", 365, 4.34]]);
  const again = await rainNormalsJob(sql, { write: true, fetch: noaa.fetch });
  assert.equal(noaa.asked.length, 2);
  assert.equal(again.asked, 0);
  const kept = await readRainNormals(sql, Date.now() + 3600_000);
  assert.equal(Object.keys(kept.KPVD.mtd).length, 365);
});

test("route: a 429 stops at once and pauses both NOAA readers a day; a pause from the temperature page is honoured", async () => {
  const sql = await migratedDb();
  const noaa = fakeNoaa(() => ({ status: 429 }));
  const w = await rainNormalsJob(sql, { write: true, fetch: noaa.fetch });
  assert.equal(noaa.asked.length, 1, "the second station is not asked after a refusal");
  assert.equal(w.ok, false);
  const kv = await sql<{ key: string; value: { pausedAt?: number } }>`select key, value from kv where key in (${KEY_RAIN_NORMALS}, 'weather-normals') order by key`;
  assert.equal(kv.length, 2);
  for (const r of kv) assert.equal(typeof (typeof r.value === "string" ? JSON.parse(r.value) : r.value).pausedAt, "number");
  const later = await rainNormalsJob(sql, { write: true, fetch: noaa.fetch });
  assert.equal(noaa.asked.length, 1);
  assert.equal(later.asked, 0);

  const sql2 = await migratedDb();
  await sql2`insert into kv (key, value) values ('weather-normals', ${JSON.stringify({ pausedAt: Date.now() - 3600_000 })}::jsonb)`;
  const n2 = fakeNoaa((url) => ({ status: 200, body: named(url) }));
  assert.equal((await rainNormalsJob(sql2, { write: true, fetch: n2.fetch })).asked, 0);
  assert.equal(n2.asked.length, 0);
});

test("route: a wrong station name or a short year is not stored", async () => {
  const sql = await migratedDb();
  const noaa = fakeNoaa((url) => ({ status: 200, body: url.includes("USW00023174") ? noaaRows("USW00023174", "SOMEWHERE ELSE") : noaaRows("USW00014765", "PROVIDENCE T F GREEN AP, RI US").slice(0, 100) }));
  const w = await rainNormalsJob(sql, { write: true, fetch: noaa.fetch });
  assert.equal(w.stored, 0);
  assert.match(w.stations.map((s) => s.note ?? "").join(" | "), /does not include LOS ANGELES INTL AP.*not a year/);
});

test("the job route takes the mode, dry by default", () => {
  const src = readFileSync(new URL("../../routes/api/bets14.ts", import.meta.url), "utf8");
  assert.match(src, /mode === "rain-normals"/);
  assert.match(src, /write: url\.searchParams\.get\("write"\) === "1"/);
});

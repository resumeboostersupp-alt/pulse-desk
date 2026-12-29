// weak48: the forward weather log's short wait and the ACIS dry count, on an in-memory database. No network.
import "../../../scripts/no-real-fetch.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { heldWhy } from "../audit17/nasdaq-held.ts";
import { TWENTIETH_SESSION } from "../audit17/nasdaq-held.ts";
import { isSession, addDays } from "../nyse-calendar.ts";
import { migratedDb } from "../test-pglite.ts";
import { FORWARD_STATIONS, KIND } from "../weather-forward.ts";
import { acisDryCounts } from "./acis-dry.server.ts";
import { refusalLine, SHORT_WAIT_FROM, waitOver } from "./weather-wait.ts";

const H = 3_600_000;
const NWS = "api.weather.gov";
const T = SHORT_WAIT_FROM + 5 * H;

test("a 403 or 429 from the Weather Service is waited out; every other hold stays until a person clears it", () => {
  const line = refusalLine(NWS, 403, false, T + 10 * 60_000, T);
  assert.equal(waitOver(NWS, line, T + H - 1, false), false, "never sooner than an hour");
  assert.equal(waitOver(NWS, line, T + H, false), true);
  assert.equal(waitOver(NWS, line, T + H, true), false, "the site-wide wait still runs");
  assert.equal(waitOver(NWS, refusalLine(NWS, 403, false, T + 4 * H, T), T + 3 * H, false), false, "a wait the gate has doubled");
  assert.equal(waitOver(NWS, refusalLine(NWS, 429, false, T + 90_000, T), T + 90_000, false), true, "a 429: what the host asks");
  assert.equal(waitOver(NWS, refusalLine(NWS, 429, false, null, T), T + H - 1, false), false, "else an hour");
  for (const [host, status, bot] of [[NWS, 403, true], [NWS, 451, false], [NWS, 200, false], ["api.open-meteo.com", 429, false]] as const) assert.equal(waitOver(host, refusalLine(host, status, bot, null, T), T + 400 * 24 * H, false), false, `${host} ${status}`);
  assert.equal(waitOver(NWS, `${new Date(SHORT_WAIT_FROM - H).toISOString()} status 403`, T + 48 * H, false), false, "a stop from before the amendment");
});

test("the amendment and the dry entry are registered, and the wait counts from the amendment's own time", () => {
  const { entries } = JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")) as { entries: Array<{ id: string; registeredAt: string; rule: string }> };
  const of = (id: string) => entries.find((e) => e.id === id)!;
  assert.equal(Date.parse(of("2026-12-29-weak48-weather-forward-short-wait-amendment").registeredAt), SHORT_WAIT_FROM);
  assert.match(of("2026-12-29-weak48-weather-forward-acis-dry").rule, /^DRY ONLY\. Nothing is written/);
});

test("ACIS beside the climate report: counts only, late reads only, and nothing is written", async () => {
  const sql = await migratedDb();
  const cli = (station: string, day: string, high: number, low: number, final = true) => sql`insert into climate_reports (station, day, source, high, low, final) values (${station}, ${day}::date, 'cli', ${high}, ${low}, ${final})`;
  const acis = (station: string, day: string, high: number, low: number, readAt: string) => sql`insert into climate_acis (station, day, high, low, read_at) values (${station}, ${day}::date, ${high}, ${low}, ${readAt}::timestamptz)`;
  await cli("KMDW", "2026-12-01", 40, 30);
  await acis("KMDW", "2026-12-01", 40, 99, "2026-12-02T18:00:00Z"); // the low is not this station's figure
  await cli("KMDW", "2026-12-02", 41, 30);
  await acis("KMDW", "2026-12-02", 42, 30, "2026-12-04T00:00:00Z");
  await cli("KMDW", "2026-12-03", 41, 30);
  await acis("KMDW", "2026-12-03", 41, 30, "2026-12-04T17:59:00Z"); // read a minute under 12 hours after the day ended
  await cli("KNYC", "2026-12-01", 50, 33);
  await acis("KNYC", "2026-12-01", 99, 33, "2026-12-03T00:00:00Z");
  await cli("KNYC", "2026-12-02", 50, 33, false); // not final
  await acis("KNYC", "2026-12-02", 50, 33, "2026-12-05T00:00:00Z");
  await cli("KDEN", "2026-12-01", 50, 33); // not a station of the log
  await acis("KDEN", "2026-12-01", 50, 33, "2026-12-05T00:00:00Z");
  const row = (subject: string, slot: string) => sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${KIND}, ${subject}, ${slot}, ${`${slot}T12:00:00Z`}::timestamptz, 0.4, '{"pick":"secret"}'::jsonb)`;
  await row("KMDW|crowd", "2026-12-02");
  await row("KMDW|nws", "2026-12-02");
  await row("KBOS|crowd", "2026-12-02");
  await row("KBOS|crowd", "2026-12-20");
  const before = await sql`select count(*)::int as n, count(graded_at)::int as g from estimates`;
  const out = await acisDryCounts(sql, Date.parse("2026-12-10T00:00:00Z"));
  assert.deepEqual(out.stations, [{ station: "KMDW", both: 2, same: 1, different: 1 }, { station: "KNYC", both: 1, same: 1, different: 0 }]);
  assert.deepEqual(out.total, { both: 3, same: 2, different: 1 });
  assert.equal(out.draftDropped, null, "under 100 station-days nothing is decided");
  assert.deepEqual(out.waiting, { stationDays: 2, acisHolds: 1 });
  assert.doesNotMatch(JSON.stringify(out), /secret|40|42/);
  assert.deepEqual(await sql`select count(*)::int as n, count(graded_at)::int as g from estimates`, before);
  assert.equal(FORWARD_STATIONS.length, 7);
});

test("the four option records say when their own rule ends them, and the twentieth session is the calendar's", () => {
  let n = 0;
  let day = "2026-12-07";
  while (n < 20) if (isSession((day = addDays(day, 1)))) n++;
  assert.equal(day, TWENTIETH_SESSION);
  const why = heldWhy("options-card-day");
  if (why) assert.match(why, /still refusing on 2027-01-06 \(20 sessions\).*too few to tell on 2027-09-30/);
  assert.doesNotMatch(heldWhy("earnings-beat") ?? "", /20 sessions/);
});

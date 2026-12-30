// algo22: the Weather card's three made-up endings (passed, failed, too few) walked from the kept answer to the words on
// the card, for both tests; the switch; and that the board's own chance, which the ledger writes, never changes.
import { aliasImports } from "../test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Sql } from "../db.ts";
import { DAY, freshStore, H, iso } from "../algo11/made-up.ts";
import { asShown, CARD_TESTS, cardSwitch, passedWords } from "./weather-yes.ts";
import type { WeatherCity } from "../weather.functions.ts";

aliasImports();
const { cardTest, withPassed } = await import("./weather-yes.server.ts");
const { judgesOn, setJudge } = await import("../algo21/switch.server.ts");
const { weatherShownPick } = await import("../stack.ts");
const { verdictFor } = await import("../test-ledger.ts");
globalThis.fetch = (async (input: unknown) => { throw new Error(`no network in this test (asked ${String(input)})`); }) as typeof fetch;

const NOW = Date.parse("2027-03-15T16:00:00Z"), [NBM, JOINT] = CARD_TESTS.map((t) => t.id);
const strike = (floor: number) => ({ type: "between", floor, cap: floor + 1 });
const city = (): WeatherCity => ({
  series: "KXHIGHCHI", place: "Chicago Midway", station: "KMDW", kind: "high", shift: 0.5, spread: 2, sample: 20, within2: 12, stdOffset: 6, today: "2027-03-15", readAt: iso(NOW - H), failed: null,
  voices: { n: 21, apart: [0.2, -0.1, 0], logGap: 0.3 } as unknown as WeatherCity["voices"],
  days: ["2027-03-15", "2027-03-16"].map((day) => ({ eventId: `E${day}`, day, closes: iso(NOW + DAY), nws: 50, settled: false, center: 50.5, ensemble: 50, members: 3, models: [50, 51, 49], rows: [48, 50, 52, 54].map((f) => ({ label: `${f}° to ${f + 1}°`, crowd: f === 50 ? 0.5 : 0.15, ours: f === 50 ? 0.4 : 0.2, ticker: `T-${day}-${f}`, closes: iso(NOW + DAY), strike: strike(f) })) })) as unknown as WeatherCity["days"],
});
const bulletin = { at: NOW - 2 * H, data: { fetchedAt: NOW - 2 * H, rows: [{ id: "KMDW", cycle: iso(NOW - 3 * H), temps: ["2027-03-15", "2027-03-16"].map((date) => ({ kind: "high", date, p10: 51, p50: 55, p90: 58, mean: 55, sd: 2, validAt: iso(NOW + DAY) })) }] } };
const keep = (sql: Sql, id: string, date: string, cell: object, k = 0) => sql`insert into kv (key, value, at) values (${`algo7-look:${id}:${k}`}, ${JSON.stringify({ registerId: id, checkpoint: k, date, readAt: iso(NOW), cell })}::jsonb, now()) on conflict (key) do update set value = excluded.value`;
const says = (word: string) => ({ verdict: async () => word });
const passedCell = { rows: 1234, barsOk: true, enough: true };
async function bed() {
  const sql = await freshStore();
  const { bp5Params } = await import("../bp5/params.ts");
  await sql`insert into kv (key, value, at) values (${bp5Params.nbm.key}, ${JSON.stringify(bulletin)}::jsonb, now())`;
  return sql;
}
/** The card's pick box as the page draws it (desk.tsx dayBlock). */
const card = (c: WeatherCity, i = 1) => {
  const d = asShown([c])[0].days[i], top = [...d.rows].sort((a, b) => b.crowd - a.crowd)[0], ours = [...d.rows].filter((r) => r.ours != null).sort((a, b) => b.ours! - a.ours!)[0];
  return { centre: d.center, ...weatherShownPick(top, { label: ours.label, ours: ours.ours! }, d.settled, (p) => `${Math.round(p * 100)}%`, d.passed ? passedWords(d.passed) : null) };
};

test("switched off, nothing changes, whatever was kept", async () => {
  const sql = await bed(), before = [city()];
  await keep(sql, NBM, "2027-03-15", passedCell);
  assert.equal(await withPassed(sql, before, NOW, says("passed")), before);
  assert.equal(asShown(before), before, "the page draws the very same board");
});
test("passed: the card shows the passed forecast on days not yet begun, and the board's own chance stays as written", async () => {
  const sql = await bed(), own = card(city());
  await keep(sql, NBM, "2027-03-15", passedCell); await setJudge(sql, cardSwitch(NBM), true);
  const [c] = await withPassed(sql, [city()], NOW, says("passed"));
  assert.deepEqual(c.days.map((d) => d.rows.map((r) => r.ours)), city().days.map((d) => d.rows.map((r) => r.ours)), "the ledger's chance");
  assert.equal(c.days[0].passed, undefined, "a day already under way keeps our own"); assert.equal(c.days[1].passed!.centre, 55);
  const now = card(c);
  assert.deepEqual([own.ours, now.ours, now.centre], ["50° to 51°", "54° to 55°", 55]);
  assert.match(now.oursSub, /by the National Weather Service's blended forecast/); assert.match(now.note!, /on 1,234 settled contracts.*not against the price/);
  assert.doesNotMatch(JSON.stringify([now, passedWords(c.days[1].passed!)]), /\bbuy\b/i);
});
test("failed, too few, or not yet on the Tests list: the card stays ours", async () => {
  const sql = await bed(); await setJudge(sql, cardSwitch(NBM), true);
  const same = async (word: string) => assert.deepEqual(card((await withPassed(sql, [city()], NOW, says(word)))[0]), card(city()));
  await same("passed"); // no answer kept yet
  await keep(sql, NBM, "2027-03-15", { rows: 900, barsOk: false, enough: true }); await same("did not pass"); await same("passed");
  await keep(sql, NBM, "2027-03-15", { rows: 40, barsOk: false, enough: false }); await same("too few to tell");
  await keep(sql, NBM, "2027-03-15", passedCell); await same("running"); await same("did not pass");
  assert.equal(await cardTest(sql), null, "today's Tests list has it open");
  assert.equal((await verdictFor(NBM, [])).verdict, "running");
});
test("both passed: the one read first stays; a fault or a silent forecast leaves the card ours", async () => {
  const sql = await bed();
  for (const id of [NBM, JOINT]) await setJudge(sql, cardSwitch(id), true);
  await keep(sql, JOINT, "2027-03-31", passedCell);
  assert.equal((await cardTest(sql, says("passed")))!.id, JOINT);
  assert.deepEqual(card((await withPassed(sql, [city()], NOW, says("passed")))[0]), card(city()), "no rain and wind kept: silent");
  await keep(sql, NBM, "2027-03-15", passedCell);
  assert.equal((await cardTest(sql, says("passed")))!.id, NBM);
  const boom = { verdict: async () => { throw new Error("made up"); } }, b = [city()];
  assert.equal(await withPassed(sql, b, NOW, boom), b);
  assert.equal((await setJudge(sql, "card:made-up", true)).ok, false); assert.equal((await judgesOn(sql)).size, 2);
});
test("the joint forecast walks to the card too", async () => {
  const sql = await bed(), { wxJoint } = await import("../algo6/params.ts");
  await sql`insert into kv (key, value, at) values (${wxJoint.key}, ${JSON.stringify(await airCopy())}::jsonb, now()) on conflict (key) do update set value = excluded.value`;
  await keep(sql, JOINT, "2027-03-31", passedCell); await setJudge(sql, cardSwitch(JOINT), true);
  const [c] = await withPassed(sql, [city()], NOW, says("passed"));
  assert.equal(c.days[1].passed?.registerId, JOINT); assert.match(card(c).oursSub, /our three models adjusted together/);
});
test("the page draws the board through asShown and passes the words on; no after-fee answer is read", () => {
  const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8"), desk = src("../../components/desk.tsx");
  assert.match(desk, /askWeather\(\)\.then\(\(cities\) => asShown\(cities\)\)/); assert.match(desk, /forecast\.passed \? passedWords\(forecast\.passed\) : null/);
  assert.doesNotMatch(src("./weather-yes.server.ts") + src("./weather-yes.ts"), /after-fees-forward/);
});
async function airCopy() { return { at: NOW - H, data: { fetchedAt: NOW - H, rows: [{ id: "KMDW", days: [["2027-03-16", [0.1, 2, 3]]], past: [0.2, 1, 1], pastDays: 21 }] } }; }

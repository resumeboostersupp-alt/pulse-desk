// algo21 item 6: the 16 overlapping tests end at their next look. The list is held to its register entry and to each
// test's own next look; nothing stops before its answer is kept, and nothing another test reads stops at all.
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { looksOf, type Entry } from "../algo10/calendar.ts";
import { explainSilence } from "../algo2/silence.ts";
import { gateOf } from "../algo7/looks.ts";
import { sequentialLedgerRead } from "../bp7/sequential-looks.ts";
import { designOf } from "../bp7/sequential.ts";
import { ENDED_WHY, endedDetail, endedOf, STOPS, STOPS_ID, stopOf, stopWords } from "./stops.ts";

aliasImports();
const { endedTests } = await import("./stops.server.ts");
const { readLooks } = await import("../algo7/looks.server.ts");
const { algo10Calendar } = await import("../algo10/calendar.server.ts");
const { verdictFor, verdictState } = await import("../test-ledger.ts");
const register = (JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")) as { entries: Entry[] }).entries;
const entry = (id: string) => register.find((e) => e.id === id)!;
const WIDTH = "2026-12-28-algo5-weather-width-forward", NWS = "2026-12-24-models1-weather-nws-blend-forward", VOICES = "2026-12-25-models3-weather-voices-ensemble-forward", NBM = "2026-12-26-bp5-weather-nbm-centre-forward";

test("the list is the register's 16, each at its own next look, and says when and why on the Tests list", async () => {
  const mine = entry(STOPS_ID).tests as Array<{ id: string; nextLook: string }>;
  assert.equal(STOPS.length, 16);
  assert.deepEqual(STOPS.map((s) => [s.id, s.look]), mine.map((t) => [t.id, t.nextLook]));
  for (const s of STOPS) {
    assert.equal(looksOf(entry(s.id))[0].date, s.look, s.id);
    const v = await verdictFor(s.id, register as never);
    if (verdictState(v.verdict) === "open") assert.ok(v.said!.startsWith(stopWords(s)), v.said!);
    for (const other of s.until ?? []) assert.ok(entry(other), other);
  }
  assert.match(stopWords(stopOf(NWS)!), /ends at its next result date, 15 February 2027: another test does the same/);
  assert.equal(stopOf(NBM), null, "a test that was not named goes on");
  assert.doesNotMatch((await verdictFor(NBM, register as never)).said!, /ends at its next result date/);
});

test("nothing stops before its answer is kept, nor while another test still reads its chance", async () => {
  const sql = await migratedDb();
  assert.equal((await endedTests(sql)).size, 0);
  const keep = (key: string) => sql`insert into kv (key, value, at) values (${`algo7-look:${key}`}, '{}'::jsonb, now())`;
  await keep(`${NWS}:0`);
  assert.deepEqual([...(await endedTests(sql))], [], "the NOAA test and the voices still print it");
  await keep(`${VOICES}:0`); await keep(`${WIDTH}:0`); await keep("2026-12-27-algo2-learning-rule-forward#Props:0");
  assert.deepEqual([...(await endedTests(sql))], ["2026-12-27-algo2-learning-rule-forward"], "the family reading keeps the width chance");
  await keep(`${NBM}:0`);
  assert.deepEqual([...(await endedTests(sql))].sort(), [NWS, VOICES, "2026-12-27-algo2-learning-rule-forward"].sort());
  assert.deepEqual([...endedOf(new Set(STOPS.map((s) => s.id)))].includes(WIDTH), false);
  const broken = Object.assign(() => Promise.reject(new Error("down")), { query: () => Promise.reject(new Error("down")) }) as never;
  assert.equal((await endedTests(broken)).size, 0, "a failed read ends nothing");
});

test("a stopped chance leaves the row, with a reason the engine reads as meant; the shown chance and every other stay", () => {
  const row = JSON.stringify({ group: "Weather", ours: 0.4, oursNws: 0.41, oursEns: 0.42, oursNbm: 0.43, nwsV: "wx-nws-v1" });
  assert.equal(endedDetail(row, new Set()), row);
  assert.equal(endedDetail(JSON.stringify({ ours: 0.4 }), new Set([NWS])), JSON.stringify({ ours: 0.4 }));
  const d = JSON.parse(endedDetail(row, new Set([NWS])));
  assert.deepEqual([d.ours, d.oursNws, d.oursEns, d.oursNbm], [0.4, null, 0.42, 0.43]);
  assert.equal(explainSilence("oursNws", [{ speaks: {}, whys: { oursNwsWhy: d.oursNwsWhy } }]).level, "info");
  const code = readFileSync(new URL("../ledger.server.ts", import.meta.url), "utf8");
  assert.ok(code.indexOf("r[5] = endedDetail(r[5], ended)") > 0 && code.indexOf("r[5] = endedDetail(r[5], ended)") < code.indexOf("await writeEstimates(sql, rows);"));
});

test("one look and no later one: the route stays shut, the calendar drops the later dates, and no pass there is too few to tell", async () => {
  const sql = await migratedDb(), e = entry(WIDTH) as Parameters<typeof designOf>[0], design = designOf(e);
  let read = 0;
  const list = [{ entry: e, counts: async () => ({ units: 9000, graded: 9000, dueDays: 180 }), cell: async () => { read++; return { rows: 9000, dueDays: 180, meanD: 0, t: 0, z: 0, halves: [], barsOk: false }; } }];
  const look = { checkpoint: 0, date: "2027-04-01", rows: 3100, z: 1, otherBarsOk: true };
  const later = Date.parse("2027-07-05T00:00:00Z");
  const shut = (await readLooks(sql, list, later, { looks: { [WIDTH]: [look] } })).entries[0];
  assert.deepEqual([shut.gate.open, shut.gate.why, shut.look, read], [false, ENDED_WHY, null, 0]);
  assert.equal(gateOf(design, 1, 9000, "2027-07-05").open, true, "without the list it would open again");
  const first = (await readLooks(sql, list, Date.parse("2027-04-01T01:00:00Z"), { looks: {} })).entries[0];
  assert.ok(first.look && read === 1, "its one look is read");
  const word = (z: number) => sequentialLedgerRead(e, "2027-07-05", { [WIDTH]: [{ ...look, z }] });
  assert.deepEqual([word(1).verdict, word(9).verdict], ["too few to tell", "passed"]);
  assert.match(word(1).said, /Read once and ended there/);
  assert.equal(sequentialLedgerRead(e, "2027-03-01", {}).verdict, "running");
  const cal = await algo10Calendar(sql, Date.parse("2027-01-02T00:00:00Z"), "2027", { register: async () => register });
  const mine = cal.looks.filter((l) => l.id === WIDTH);
  assert.deepEqual(mine.map((l) => [l.date, l.of, "endsHere" in l]), [["2027-03-31", 1, true]]);
  assert.equal(cal.looks.filter((l) => l.id === "2026-12-28-algo6-weather-joint-forward").length, 4);
});

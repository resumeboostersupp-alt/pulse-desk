// bp13 (2026-12-28): own-fees-v1, the map of gates, their power, the board's one sentence and the owner's route.
//   node --experimental-strip-types --test src/lib/bp13/bp13.test.ts   (run by scripts/bp13-suite.test.mjs)
import "../../../scripts/no-real-fetch.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { feeFields, feesCell, ownFees, type Flagged } from "./own-fees.ts";
import { FAMILIES_MAP, GATES, gatePower, nextAnswer, noBuySentence, type Gate } from "./map.ts";
import { brierUnit, GOOD, modelNeeded, moneyUnit, passChance, unitsNeeded } from "./power.ts";
import { designHash, designOf } from "../bp7/sequential.ts";
import { admitMark } from "../outside-ledger.ts";
import { SPECS } from "../bet-models/types.ts";
import { holdClockBefore } from "../test-clock.ts";

// These tests read open records before their judge date.
holdClockBefore("2027-04-15");

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
type Entry = { id: string; registered: string; sequential?: { checkpoints: Array<{ date: string }>; hash: string } };
const reg = new Map((JSON.parse(read("../../../research/register.json")) as { entries: Entry[] }).entries.map((e) => [e.id, e]));
const at = (ms: number) => new Date(ms).toISOString();
const NOW = Date.now();

test("own-fees-v1: buys Yes, buys No or says nothing by the frozen rule, at the asking price with the fee", () => {
  const yes = feeFields(0.6, 0.44, 0.46, at(NOW), NOW);
  assert.deepEqual([yes.feesSide, yes.bid, yes.ask, yes.feesV], ["yes", 0.44, 0.46, ownFees.version]);
  assert.ok(yes.feesCost! > 0.46 + 0.017 && yes.feesCost! < 0.46 + 0.02, "the ask and Kalshi's fee");
  const no = feeFields(0.3, 0.44, 0.46, at(NOW), NOW);
  assert.equal(no.feesSide, "no");
  assert.ok(no.feesCost! > 0.56, "a No costs one dollar less the bid, and the fee");
  assert.equal(feeFields(0.5, 0.44, 0.46, at(NOW), NOW).feesSide, undefined, "inside the range, the fee and the margin: silent");
  assert.equal(feeFields(0.54, 0.44, 0.46, at(NOW), NOW).feesSide, undefined, "0.49 less 0.4775 is under 2 cents");
});

test("own-fees-v1: no quote stores nothing; an old quote, a one-sided or wide quote or no chance never flags", () => {
  assert.deepEqual(feeFields(0.6, undefined, 0.46, at(NOW), NOW), {});
  assert.deepEqual(feeFields(0.6, NaN, 0.46, at(NOW), NOW), {});
  for (const f of [feeFields(0.9, 0.44, 0.46, at(NOW - 31 * 60_000), NOW), feeFields(0.9, 0.44, 0.46, null, NOW), feeFields(0.9, 0.44, 0.46, at(NOW + 5 * 60_000), NOW), feeFields(0.9, 0, 0.06, at(NOW), NOW), feeFields(0.9, 0.3, 0.46, at(NOW), NOW), feeFields(null, 0.44, 0.46, at(NOW), NOW)]) {
    assert.equal(f.feesV, ownFees.version);
    assert.equal(f.feesSide, undefined);
  }
});

test("feesCell: pays 1 or 0 less the cost, clusters by due day, and splits the days in halves", () => {
  const rows: Flagged[] = [
    { day: "d1", side: "yes", cost: 0.5, yes: true }, { day: "d1", side: "no", cost: 0.4, yes: true },
    { day: "d2", side: "no", cost: 0.6, yes: false }, { day: "d3", side: "yes", cost: 0.3, yes: false }, { day: "d4", side: "yes", cost: 0.2, yes: true },
  ];
  const c = feesCell(rows);
  assert.equal(c.flags, 5);
  assert.equal(c.days, 4);
  assert.ok(Math.abs(c.mean! - (0.5 - 0.4 + 0.4 - 0.3 + 0.8) / 5) < 1e-12);
  assert.ok(Math.abs(c.halves[0]! - 0.5 / 3) < 1e-12 && Math.abs(c.halves[1]! - 0.25) < 1e-12);
  assert.equal(feesCell([]).mean, null);
});

test("every gate in the map is a register entry; the two new designs hash as registered and give the map's first date", () => {
  for (const g of Object.values(GATES)) assert.ok(reg.has(g.id), g.id);
  for (const g of [GATES.weatherOwn, GATES.propsOwn]) {
    const e = reg.get(g.id)!;
    const d = designOf(e);
    assert.equal(designHash(d), e.sequential!.hash);
    assert.equal(d.checkpoints[0].date, g.firstOn);
    assert.equal(d.plannedRows, g.expected);
    assert.equal(d.checkpoints.at(-1)!.date, g.fullOn);
    assert.equal(d.minRows, g.needs);
  }
  for (const f of ["crypto", "weather", "sports", "fed", "econ"] as const) {
    const g = (Object.values(GATES) as Gate[]).find((x) => x.id === SPECS[f].testId);
    assert.ok(g, f);
    assert.equal(g.needs, SPECS[f].minFlags);
  }
});

test("the Weather fair-value gate can hold no row: the outside record refuses both of its forecasts", () => {
  const q = { title: "Highest temperature in Chicago?", rules: "", closesAt: at(NOW + 48 * 3600_000) };
  for (const id of ["open-meteo-corrected", "open-meteo-ensemble"]) assert.equal(admitMark({ id, method: "how" }, q, NOW), false, id);
  // If a later round feeds it another way, the map's words must change with it.
  assert.equal(GATES.weatherFlags.expected, null);
  assert.match(GATES.weatherFlags.why ?? "", /no row can be written/);
});

test("power: the integral agrees with a simulation, and a useless forecast passes about as often as the bar says", () => {
  let seed = 20261228;
  const u = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return (seed + 0.5) / 4294967296; };
  const z = () => Math.sqrt(-2 * Math.log(u())) * Math.cos(2 * Math.PI * u());
  for (const [mean, n, t, h] of [[0.02, 4000, 2, 0], [0.02, 2000, 2, 1], [0, 300, 2, 0]] as const) {
    const m = (mean / moneyUnit.sd) * Math.sqrt(n / 2);
    let hit = 0;
    for (let i = 0; i < 20000; i++) { const a = m + z(); const b = m + z(); if (a >= h && b >= h && (a + b) / Math.SQRT2 >= t) hit += 1; }
    assert.ok(Math.abs(hit / 20000 - passChance(mean, moneyUnit.sd, n, t, h)) < 0.015, `${mean} ${n} ${t} ${h}`);
  }
  assert.ok(Math.abs(passChance(0, 1, 500, 2) - 0.02275) < 1e-3);
  assert.ok(Math.abs(passChance(moneyUnit.mean, moneyUnit.sd, unitsNeeded(moneyUnit.mean, moneyUnit.sd, 2), 2) - 0.8) < 0.01);
  assert.ok(Math.abs(brierUnit().mean - GOOD.distance ** 2) < 1e-12);
});

test("power: a gate that cannot fill passes nobody; 300 flags with 2 errors in each half pass a good forecast under 1 time in 20", () => {
  assert.deepEqual(gatePower(GATES.weatherFlags), { good: 0, useless: 0, canPass2027: false });
  assert.deepEqual(gatePower(GATES.fedFlags), { good: 0, useless: 0, canPass2027: false });
  assert.ok(gatePower(GATES.cryptoFlags).good < 0.05);
  const own = gatePower(GATES.weatherOwn);
  assert.ok(own.good > 0.9 && own.useless < 0.03);
  const props = gatePower(GATES.propsOwn);
  assert.ok(props.good > 0.2 && props.good < 0.5, "games of one day move together, so Props needs more seasons than its count suggests");
  // The props gate's blend: our own chance has to be extreme before the blend leaves the fee behind.
  assert.ok(modelNeeded(0.0677, GOOD.distance) > 0.94 && modelNeeded(0.0677, GOOD.fee + GOOD.halfSpread) > 0.83);
  assert.ok(Math.abs(modelNeeded(1, 0.05) - 0.55) < 1e-9);
});

test("the board's sentence: one sentence, says why and when, promises nothing, and moves on once a date has passed", () => {
  for (const s of [null, "", "Politics", "Economy", "Weather", "Sports", "Crypto", "Culture", "Other", "Something new"]) {
    const w = noBuySentence(s, "2026-12-28");
    assert.match(w, /^No BUY/);
    assert.equal(w.match(/\./g)!.length, 1, w);
    assert.doesNotMatch(w, /undefined|null|will (be|earn|pay)|soon/);
  }
  assert.match(noBuySentence("Weather", "2026-12-28"), /Mar 31, 2027/);
  assert.match(noBuySentence("Politics", "2026-12-28"), /no forecast of our own/);
  assert.equal(nextAnswer("Economy", "2026-12-28"), null, "a gate that cannot reach its count is not due an answer");
  assert.equal(nextAnswer("Weather", "2027-04-01"), null);
  assert.doesNotMatch(noBuySentence("Weather", "2027-04-01"), /2027/);
  assert.equal(nextAnswer(null, "2027-02-18")!.gate.id, GATES.weatherOwn.id);
  assert.equal(FAMILIES_MAP.length, 8);
});

test("the writers: Weather, the extra stations and Props pass their own quote; the board carries the sentence only where it has no BUY", () => {
  const ledger = read("../ledger.server.ts");
  assert.equal(ledger.match(/\.\.\.feeFields\(row\.ours, row\.bid, row\.ask, /g)!.length, 2);
  assert.match(read("../src7/more.ts"), /\.\.\.feeFields\(row\.ours, row\.bid, row\.ask, city\.readAt, writeAt\)/);
  assert.match(read("../bets-board.server.ts"), /=== 0 \? \{ why: \(ctx\?\.afterWords \? noBuySentenceNow : noBuySentence\)\(/);
  assert.match(read("../../components/bet-board.tsx"), /board\.bets\?\.why && /);
});

test("mode=bp13-map: every family, tonight's counts, no result of an open record, and nothing written", async () => {
  aliasImports();
  const { bp13Map, ownFeesCounts } = await import("./map.server.ts");
  const sql = await migratedDb();
  const add = (kind: string, subject: string, hit: boolean | null, detail: Record<string, unknown>) =>
    sql.query(`insert into estimates (kind, subject, slot, due_at, quoted, hit, graded_at, detail) values ($1, $2, 's', now() + interval '1 day', 0.45, $3, case when $3::boolean is null then null else now() end, $4::jsonb)`, [kind, subject, hit, JSON.stringify(detail)]);
  await add("crowd", "KXHIGHCHI-1", true, { group: "Weather", ours: 0.6, ...feeFields(0.6, 0.44, 0.46, at(NOW), NOW) });
  await add("crowd", "KXHIGHCHI-2", null, { group: "Weather", ours: 0.46, ...feeFields(0.46, 0.44, 0.46, at(NOW), NOW) });
  await add("wx-more", "KXHIGHNY-1", null, { group: "Weather more", ours: 0.3, ...feeFields(0.3, 0.44, 0.46, at(NOW), NOW) });
  await add("crowd", "KXNFLREC-1", null, { group: "Props", ours: 0.6 });
  const counts = await ownFeesCounts(sql);
  assert.deepEqual(counts.map((c) => [c.group, c.rows, c.quoted, c.flagged, c.contracts]), [["Props", 1, 0, 0, 0], ["Weather", 2, 2, 1, 1], ["Weather more", 1, 1, 1, 1]]);
  const before = await sql.query(`select (select count(*) from estimates)::int as e, (select count(*) from kv)::int as k`);
  const out = await bp13Map(sql, NOW);
  assert.deepEqual(await sql.query(`select (select count(*) from estimates)::int as e, (select count(*) from kv)::int as k`), before);
  assert.equal(out.families.length, 8);
  for (const part of [out.fairValue, out.outsideMarks14d, out.settledBySubject, out.ownAfterFees]) assert.ok(!("error" in (part as object)), JSON.stringify(part));
  assert.equal((out.families[0].againstPrice as { n: number }).n, 1);
  const src = read("./map.server.ts");
  assert.doesNotMatch(src, /\b(insert into|update |delete from)\b/);
  assert.doesNotMatch(src.slice(src.indexOf("ownFeesCounts"), src.indexOf("settledCounts")), /\bhit\b|graded_at/);
});

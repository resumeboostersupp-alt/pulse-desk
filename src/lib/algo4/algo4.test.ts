// algo4 (the learning engine, round 4 of 175, 2026-12-27): closing line value v2 (register
// 2026-12-27-algo4-clv-v2-props-last-price-forward), its censoring read, conformal intervals (2026-12-27-algo4-conformal-
// intervals-read, -conformal-weather-coverage-forward), the search that skips repeats (2026-12-27-algo4-search-skips-
// repeats-read) and the props-offline rows. An in-memory Postgres; no network; clocks injected.
import { closeAfter } from "../test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Sql } from "../db.ts";
import { fitFamily, proposals, searchCandidates, type Row } from "../algo1/scan.ts";
import { setAlgoEngine } from "../algo1/engine.server.ts";
import { RECORD_ONLY_KINDS } from "../call-scorecard.ts";
import { JUDGE_FENCE } from "../algo1/params.ts";
import { runAlgoNightly } from "../algo2/nightly.server.ts";
import { designOf } from "../bp7/sequential.ts";
import { boundedClose, censoring, closesV2, forwardAgreementV2, forwardCountsV2, type PriceRow } from "./clv2.ts";
import { calibrationFor, forwardCoverage, nightQ, quantile, replay, unitsOf, type CUnit, type StoredQ } from "./conformal.ts";
import { algo4Check, algo4Dry, readPriceRows } from "./engine.server.ts";
import { offlineRows, offlineSlot } from "./offline.ts";
import { keepOffline } from "./offline.server.ts";
import { algo4Params, censorRule, clv2Rule, conformalRule, coverageRule, offlineParams, searchRule } from "./params.ts";
import { repeatCheck } from "./search.ts";

globalThis.fetch = (async (input: unknown) => {
  throw new Error(`no network in this test (asked ${String(input)})`);
}) as typeof fetch;

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const code = (p: string) => src(p).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
const H = 3600_000;
const DAY = 86400_000;
const TODAY = Math.floor(Date.now() / DAY) * DAY;
const iso = (ms: number) => new Date(ms).toISOString();
const register = () => (JSON.parse(src("../../../research/register.json")) as { entries: Array<Record<string, unknown> & { id: string }> }).entries;

// ------------------------------------------------------------------------------------------ closing line value v2
const KICK = "2026-12-20T18:00:00.000Z";
const T = "KXNFLRECYDS-26DEC20AAABBB-AAAPLAYER1-50";
const pr = (kind: string, made: string, quoted: number, extra: Partial<PriceRow> = {}): PriceRow => ({ kind, subject: T, made, due: "2026-12-22T20:00:00.000Z", quoted, group: "Props", ours: 0.6, kickoffAt: KICK, priceAt: made, ...extra });

test("v2: the close is the last stored exchange price before kickoff over the three kinds; our own late chance is never a price", () => {
  const rows = [
    pr("crowd", "2026-12-17T00:08:00.000Z", 0.4),
    pr("props-offline", "2026-12-20T00:10:00.000Z", 0.45),
    pr("props-news", "2026-12-20T16:40:00.000Z", 0.5),
    pr("props-offline", "2026-12-20T18:00:00.000Z", 0.99), // at kickoff: not before it
    pr("props-inj-late2", "2026-12-20T17:00:00.000Z", 0.7), // our own late chance
  ];
  const { contracts, byKind } = closesV2(rows);
  assert.equal(contracts.length, 1);
  assert.equal(contracts[0].open, 0.4);
  assert.equal(contracts[0].close, 0.5);
  assert.equal(contracts[0].closeKind, "props-news");
  assert.equal(contracts[0].crowdWrites, 1);
  assert.ok(Math.abs((contracts[0].clvOurs as number) - 0.1) < 1e-12);
  assert.deepEqual(byKind, { "props-news": 1 });
  // Only the late chance after the open: no close at all.
  const none = closesV2([rows[0], rows[4]]);
  assert.equal(none.contracts.length, 0);
  assert.equal(none.noClose, 1);
  // A second write of the same price copy is not a later price; a later read is.
  assert.equal(closesV2([rows[0], pr("props-news", "2026-12-17T01:00:00.000Z", 0.4, { priceAt: "2026-12-17T00:08:00.000Z" })]).contracts.length, 0);
  assert.equal(closesV2([rows[0], pr("props-news", "2026-12-17T01:00:00.000Z", 0.4, { priceAt: null })]).contracts.length, 1);
  // A store row cannot open a contract: without a crowd row there is none.
  assert.equal(closesV2([rows[1], rows[2]]).contracts.length, 0);
});

test("v2 forward rows: counts only before the first checkpoint, the agreement refused; the history of v1 is not re-read as forward", () => {
  const f = (i: number, made: string, kind = "crowd", q = 0.4) => pr(kind, made, q, { subject: `KXNFLREC-27JAN03AAABBB-P${i}-5`, due: "2027-01-05T20:00:00.000Z", kickoffAt: "2027-01-03T18:00:00.000Z" });
  const rows = [f(1, "2026-12-31T00:08:00.000Z"), f(1, "2027-01-03T16:40:00.000Z", "props-offline", 0.5), f(2, "2026-12-31T00:08:00.000Z"), f(3, "2026-12-29T00:08:00.000Z"), f(3, "2027-01-02T00:08:00.000Z")];
  const cl = closesV2(rows);
  const before = forwardCountsV2(cl, rows, Date.parse("2027-01-03T17:00:00Z"));
  assert.equal(before.contractsWritten, 2, "a contract first written before 12-30 is not forward");
  assert.equal(before.started, 0, "the game has not started: its close can still come");
  const after = forwardCountsV2(cl, rows, Date.parse("2027-01-03T18:00:00Z"));
  assert.deepEqual([after.started, after.withClose, after.share, after.withV1Close], [2, 1, 0.5, 0]);
  assert.ok(!("agree" in after));
  assert.throws(() => forwardAgreementV2(cl.contracts, new Map(), "2027-01-29"), /first checkpoint is 2027-01-30/);
  assert.equal(forwardAgreementV2(cl.contracts, new Map([[rows[0].subject, 1]]), "2027-01-30").units, 0);
});

test("the censoring read: a replacing rung bounds the price from one side only, on history rows only", () => {
  assert.equal(boundedClose(0.4, 50, 60, 0.5), 0.5, "a higher rung at 0.5: the old one is worth at least 0.5");
  assert.equal(boundedClose(0.5, 50, 60, 0.45), null, "a higher rung below the open says nothing");
  assert.equal(boundedClose(0.6, 50, 40, 0.5), 0.5, "a lower rung at 0.5: the old one is worth at most 0.5");
  assert.equal(boundedClose(0.4, 50, 40, 0.5), null);
  assert.equal(boundedClose(0.4, 50, 50, 0.6), null);
  const sib = T.replace(/50$/, "60");
  const rows = [pr("crowd", "2026-12-17T00:08:00.000Z", 0.4), pr("crowd", "2026-12-18T00:08:00.000Z", 0.52, { subject: sib }), pr("crowd", "2026-12-20T19:00:00.000Z", 0.9, { subject: sib })];
  const c = censoring(rows, new Map());
  assert.deepEqual([c.oneWrite, c.laterRung, c.knownDirection, c.up, c.down], [2, 1, 1, 1, 0], "the write after kickoff is not used");
  assert.equal(c.bounded.medianAbsMove, 0.12);
  const fwd = censoring(rows.map((r) => ({ ...r, made: r.made.replace("2026-12", "2027-01") })), new Map());
  assert.equal(fwd.oneWrite, 0, "forward rows never reach it");
});

// ------------------------------------------------------------------------------------------ props-offline rows
test("props-offline: a written contract the board no longer shows keeps its price once a UTC day and once 85 to 10 minutes before kickoff", () => {
  const kick = TODAY + 5 * DAY + 18 * H;
  assert.equal(offlineSlot(kick, kick - 86 * 60_000), iso(kick).slice(0, 10));
  assert.equal(offlineSlot(kick, kick - 85 * 60_000), "inactives");
  assert.equal(offlineSlot(kick, kick - 10 * 60_000), "inactives");
  assert.equal(offlineSlot(kick, kick - 9 * 60_000), null);
  const due = iso(kick + 50 * H);
  const readAt = iso(kick - 3 * DAY);
  const tracked = ["A", "B", "C", "D"].map((subject) => ({ subject, due }));
  const rungs = new Map([["A", { mid: 0.2, when: iso(kick) }], ["B", { mid: 0.5, when: iso(kick) }], ["C", { mid: 0.3, when: null }], ["E", { mid: 0.4, when: iso(kick) }]]);
  const rows = offlineRows(tracked, new Set(["B"]), rungs, readAt);
  assert.deepEqual(rows.map((r) => r.subject), ["A"], "B is shown, C has no kickoff, D has no quote, E was never written");
  assert.deepEqual(rows[0], { subject: "A", slot: readAt.slice(0, 10), due, quoted: 0.2, detail: { group: "Props", v: offlineParams.version, kickoffAt: iso(kick), priceAt: readAt } });
});

async function memoryDb(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec(`
    create table kv (key text primary key, value jsonb, at timestamptz default now());
    create table estimates (
      id bigserial primary key, kind text not null, subject text not null, slot text not null,
      made_at timestamptz not null default now(), due_at timestamptz not null, quoted double precision,
      detail jsonb not null, graded_at timestamptz, hit boolean, outcome jsonb, unique (kind, subject, slot));
    ${src("../../../migrations/0355_algo1_engine.sql")} ${src("../../../migrations/0356_algo2_rule.sql")} ${src("../../../migrations/0357_algo3_skeptic.sql")}`);
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return sql;
}

test("props-offline in the store: written once per slot, only for ungraded Props crowd contracts; a store that fails never throws", async () => {
  const sql = await memoryDb();
  const kick = TODAY + 4 * DAY;
  const ins = (kind: string, subject: string, group: string, graded = false) => sql`insert into estimates (kind, subject, slot, made_at, due_at, quoted, detail, graded_at) values (${kind}, ${subject}, 'a', ${iso(TODAY - DAY)}::timestamptz, ${iso(kick + 50 * H)}::timestamptz, 0.4, ${JSON.stringify({ group })}::jsonb, ${graded ? iso(TODAY) : null}::timestamptz)`;
  await ins("crowd", "GONE", "Props");
  await ins("crowd", "SHOWN", "Props");
  await ins("crowd", "GRADED", "Props", true);
  await ins("crowd", "WX", "Weather");
  const rungs = new Map(["GONE", "SHOWN", "GRADED", "WX"].map((s) => [s, { mid: 0.3, when: iso(kick) }] as const));
  const at = iso(TODAY + 8 * H);
  assert.deepEqual(await keepOffline(sql, rungs, new Set(["SHOWN"]), at), { tracked: 2, wrote: 1 });
  assert.deepEqual(await keepOffline(sql, rungs, new Set(["SHOWN"]), iso(TODAY + 9 * H)), { tracked: 2, wrote: 0 }, "once a day");
  assert.equal((await keepOffline(sql, rungs, new Set(["SHOWN"]), iso(kick - 60 * 60_000))).wrote, 1, "and once before kickoff");
  const [r] = await sql<{ subject: string; quoted: number; hit: boolean | null; at: string }>`select subject, quoted, hit, detail->>'priceAt' as at from estimates where kind = 'props-offline' order by id limit 1`;
  assert.deepEqual(r, { subject: "GONE", quoted: 0.3, hit: null, at });
  const broken = (async () => {
    throw new Error("store down");
  }) as unknown as Sql;
  assert.equal((await keepOffline(broken, rungs, new Set(), at)).error, "store down");
  // The board read hands it the quotes it already has, and is served whatever happens to it.
  const board = code("../props.functions.ts");
  assert.match(board, /try \{[\s\S]{0,200}await keepOffline\(await getSql\(\), rungs, shown, readAt\);\s*\} catch/);
  assert.ok(RECORD_ONLY_KINDS.has(offlineParams.kind), "ungraded by design: the health page must not call these rows stuck");
  assert.equal((board.match(/await kalshi\(/g) ?? []).length, 1, "no new exchange request");
});

// ------------------------------------------------------------------------------------------ conformal intervals
const cu = (day: string, r: number): CUnit => ({ group: "Weather", key: "K", day, n: 3, g: 0, c: 0, s: 1, r });

test("the conformal quantile weighs due days, not units, and says so when it has too few days", () => {
  assert.equal(quantile([cu("2026-01-01", 1), cu("2026-01-02", 2), cu("2026-01-03", 3)], 0.8), null, "three days cannot reach 80%");
  assert.equal(quantile([1, 2, 3, 4].map((x) => cu(`2026-01-0${x}`, x)), 0.8), 4);
  assert.equal(quantile([1, 2, 3, 4, 5, 6, 7, 8].map((x) => cu(`2026-01-0${x}`, x)), 0.9), null, "eight days cannot reach 90%");
  // One day with fifty tiny scores counts as one day.
  const crowded = [...Array.from({ length: 50 }, () => cu("2026-01-01", 0.01)), ...[2, 3, 4, 5].map((x) => cu(`2026-01-0${x}`, x))];
  assert.equal(quantile(crowded, 0.8), 5);
  assert.deepEqual(calibrationFor([cu("2026-01-01", 1), cu("2026-01-02", 1), cu("2026-01-03", 1)], "2026-01-03").map((u) => u.day), ["2026-01-01"], "two days' gap");
});

/** Station-days whose outcomes are drawn from the price itself (seeded), so the price is right on average. */
function weatherRows(firstDay: string, days: number, seed = 7): Row[] {
  let s = seed;
  const rnd = () => ((s = (s * 48271) % 2147483647) / 2147483647);
  const out: Row[] = [];
  for (let d = 0; d < days; d++) {
    const day = iso(Date.parse(`${firstDay}T00:00:00Z`) + d * DAY).slice(0, 10);
    for (const st of ["KXHIGHCHI", "KXHIGHMIA", "KXHIGHAUS", "KXHIGHLAX"]) for (let k = 0; k < 6; k++) {
      const p = 0.05 + 0.9 * rnd();
      out.push({ t: `${st}-${day}-${k}`, p, o: Math.min(0.98, Math.max(0.02, p + 0.3 * (rnd() - 0.5))), y: rnd() < p ? 1 : 0, day, hl: 40, hour: 0, g: "Weather" });
    }
  }
  return out;
}

test("units, scale and the replay: only earlier due days calibrate, units due from 2026-12-28 are never judged, coverage is near its level", () => {
  const rows = weatherRows("2026-09-01", 118);
  const u = unitsOf(rows, "Weather")[0];
  const rs = rows.filter((r) => r.day === u.day && r.t.startsWith(`${u.key}-`));
  assert.ok(Math.abs(u.g - rs.reduce((a, r) => a + (r.o - r.y) ** 2 - (r.p - r.y) ** 2, 0) / 6) < 1e-12);
  assert.ok(Math.abs(u.c - rs.reduce((a, r) => a + (r.o - r.p) ** 2, 0) / 6) < 1e-12);
  assert.ok(Math.abs(u.s - 0.005 - Math.sqrt(rs.reduce((a, r) => a + 4 * (r.o - r.p) ** 2 * r.p * (1 - r.p), 0)) / 6) < 1e-12);
  const [a80, a90] = replay(rows, "Weather");
  assert.ok(a80.covered! > 0.74 && a80.covered! < 0.86, JSON.stringify(a80));
  assert.ok(a90.covered! > 0.85 && a90.covered! < 0.95, JSON.stringify(a90));
  assert.ok(a80.meanWidth! < a90.meanWidth!);
  // Later rows, whatever they hold, change nothing in the replay.
  const wild = weatherRows("2026-12-28", 30, 11).map((r) => ({ ...r, o: 0.99, y: 0 }));
  assert.deepEqual(replay([...rows, ...wild], "Weather"), replay(rows, "Weather"));
  // A unit under its minimum rows is not a unit.
  assert.equal(unitsOf(rows.slice(0, 2), "Weather").length, 0);
  // Tonight's q uses units due up to the day before the night only.
  const night = nightQ(rows, "2026-11-01").find((x) => x.group === "Weather")!;
  assert.equal(night.newestCalDay, "2026-10-31");
  assert.ok(night.q["80"]! < night.q["90"]!);
  assert.deepEqual(nightQ(rows, "2026-11-01").find((x) => x.group === "Props"), { group: "Props", calDays: 0, calUnits: 0, newestCalDay: null, q: { "80": null, "90": null } });
});

test("the forward coverage is refused before its judge date and uses only the q of a night before the due day", () => {
  const rows = weatherRows("2026-12-25", 70);
  const q = (v: number): StoredQ[] => [{ group: "Weather", calDays: 20, calUnits: 80, newestCalDay: null, q: { "80": v, "90": v } }];
  assert.throws(() => forwardCoverage(rows, new Map(), "2027-03-02"), /judged on 2027-03-03/);
  // The night of the due day itself holds a q that would cover everything: it must not be used.
  const late = forwardCoverage(rows, new Map([["2026-12-29", q(0)], ["2027-02-28", q(1e9)]]), "2027-03-03");
  assert.equal(late.covered, 0);
  assert.equal(late.units, 61 * 4, "due 2026-12-30 to 2027-02-28");
  assert.equal(late.barsBeforeBh, false);
  const wide = forwardCoverage(rows, new Map([["2026-12-29", q(1e9)]]), "2027-03-03");
  assert.equal(wide.covered, 1);
  assert.equal(wide.barsBeforeBh, false, "covering everything by being wide is not a pass");
  assert.equal(forwardCoverage(rows, new Map([["2027-01-10", q(1)]]), "2027-03-03").noNight, 12 * 4, "no earlier night: left out and counted");
  const good = nightQ(weatherRows("2026-10-01", 80, 5), "2026-12-29");
  const r = forwardCoverage(rows, new Map([["2026-12-29", good]]), "2027-03-03");
  assert.ok(r.covered! > 0.7 && r.covered! < 0.9 && r.enough, JSON.stringify(r));
});

// ------------------------------------------------------------------------------------------ the search that skips repeats
/** Props rows whose stored chance is over-spread, so calibration families help on held-out days. */
function overSpread(): Row[] {
  let s = 99;
  const rnd = () => ((s = (s * 48271) % 2147483647) / 2147483647);
  const out: Row[] = [];
  for (let d = 0; d < 24; d++) for (let k = 0; k < 80; k++) {
    const q = 0.2 + 0.6 * rnd();
    const x = 3 * Math.log(q / (1 - q));
    out.push({ t: `KXNFLREC-D${d}-${k}`, p: q, o: 1 / (1 + Math.exp(-x)), y: rnd() < q ? 1 : 0, day: iso(Date.UTC(2026, 9, 1 + d)).slice(0, 10), hl: 100, hour: 13, g: "Props" });
  }
  return out;
}

test("the search skips a repeat before any held-out row is scored; without the check it is algo1's search", () => {
  const rows = overSpread();
  const old = searchCandidates(rows, { registerCount: 500 });
  assert.equal(old.repeats.length, 0);
  assert.ok(old.tries.some((t) => t.key === "recal|Props|lead|72-120" && t.worthALook));
  const now = searchCandidates(rows, { registerCount: 500, repeat: repeatCheck([]) });
  assert.equal(now.tries.length + now.repeats.length, old.tries.length);
  const why = (k: string) => now.repeats.find((r) => r.key === k);
  assert.equal(why("recal|Props|all|all")?.kind, "registered");
  assert.equal(why("recal|Props|lead|72-120")?.kind, "rule member");
  assert.ok((why("recal|Props|lead|72-120")?.corr ?? 0) >= searchRule.overlapCorr);
  assert.equal(now.m, 500 + now.tries.length, "a skip is not a try");
  // Held-out outcomes cannot move the choice: flip every held-out grade and the same cuts are skipped.
  const days = [...new Set(rows.map((r) => r.day))].sort();
  const held = new Set(days.slice(Math.floor(days.length * 0.6)));
  const flipped = searchCandidates(rows.map((r) => (held.has(r.day) ? { ...r, y: 1 - r.y } : r)), { registerCount: 500, repeat: repeatCheck([]) });
  assert.deepEqual(flipped.repeats, now.repeats);
  // And the check is never handed a held-out row.
  let asked = 0;
  searchCandidates(rows, { registerCount: 500, repeat: ({ train, groupTrain }) => {
    asked++;
    assert.ok(train.length > 0 && groupTrain.length >= train.length);
    assert.ok(![...train, ...groupTrain].some((r) => held.has(r.day)), "a held-out row reached the repeat check");
    return null;
  } });
  assert.equal(asked, old.tries.length);
});

test("a stored proposal is not tried again, and an idea that repeats another is skipped while a new one is scored", () => {
  const rows = overSpread();
  const train = rows.slice(0, 500);
  const base = { group: "Props", dim: "lead", cell: "72-120", train, groupTrain: train, trainId: "x" };
  const stored = { key: "shift|Props|hour|12-16", family: "shift" as const, group: "Props", dim: "hour", cell: "12-16", params: { a: 0.9, b: 1 }, firstNight: "2026-10-20" };
  const shift = (a: number) => ({ family: "shift" as const, params: { a, b: 1 }, apply: (o: number) => 1 / (1 + Math.exp(-(Math.log(o / (1 - o)) + a))) });
  assert.equal(repeatCheck([stored])({ ...base, key: stored.key, fitted: shift(0.9) })?.kind, "proposed");
  assert.equal(repeatCheck([stored])({ ...base, key: "shift|Props|lead|72-120", fitted: shift(0.8) })?.reason, `repeats ${stored.key}`);
  // Nothing like it stored: kept, and the next one like it is then a repeat of it.
  const check = repeatCheck([]);
  assert.equal(check({ ...base, key: "a", fitted: shift(0.9) }), null);
  assert.equal(check({ ...base, key: "b", fitted: shift(0.8) })?.reason, "repeats a");
  // Under half of its rows shared: not a comparison.
  const few = { ...stored, key: "few", dim: "hour", cell: "16-20" };
  const mixed = (k: number) => train.map((r, i) => (i < k ? { ...r, hour: 17 } : r));
  assert.equal(repeatCheck([few])({ ...base, train: mixed(249), key: "c", fitted: shift(0.9) }), null, "249 of 500 rows shared");
  assert.equal(repeatCheck([few])({ ...base, train: mixed(250), key: "c", fitted: shift(0.9) })?.reason, "repeats few", "half of them");
  assert.ok(fitFamily("recal", train).params.b < 1);
});

// ------------------------------------------------------------------------------------------ the register, the fence, the night
test("the fixed figures match their register entries, and the engine's count never exceeds the register", () => {
  const by = new Map(register().map((e) => [e.id, e]));
  const v2 = by.get(clv2Rule.registerId)!;
  assert.equal(designOf(v2 as never).checkpoints[0].date, clv2Rule.firstLook);
  for (const k of clv2Rule.kinds) assert.match(String(v2.rule), new RegExp(`'${k}'`));
  assert.match(String(v2.rule), /NOT USED: props-inj-late2/);
  assert.match(String(v2.test), new RegExp(clv2Rule.forwardFrom.slice(0, 16)));
  assert.match(String(by.get(censorRule.registerId)!.claim), new RegExp(censorRule.before.slice(0, 16)));
  const conf = String(by.get(conformalRule.registerId)!.rule);
  for (const w of [conformalRule.version, `s = ${conformalRule.floor}`, "at least 2 days earlier", String(conformalRule.rivalZ[0]), conformalRule.replayBefore]) assert.ok(conf.includes(w), w);
  const cov = by.get(coverageRule.registerId)!;
  for (const w of [coverageRule.dueFrom, coverageRule.dueTo]) assert.ok(String(cov.test).includes(w), w);
  for (const w of [coverageRule.judgeOn, "at least 200 units on at least 30 due days", "above 0.70 in both halves", "at most 0.90"]) assert.ok(String(cov.passRule).includes(w), w);
  assert.match(String(by.get(searchRule.registerId)!.rule), /correlate at 0\.8 or more/);
  assert.ok(algo4Params.registerCount <= by.size);
});

test("every registered challenger that writes a chance on a stored row is in the fence", () => {
  const fenced = new Set(JUDGE_FENCE.map((f) => f.field));
  const missing = new Set<string>();
  for (const e of register()) {
    if (!/forward/.test(e.id) || String(e.registered) < "2026-12-24") continue;
    // oursRef is the card's own same-day chance (bp4), not a challenger; ...Why fields are reasons.
    for (const f of JSON.stringify(e).match(/\bours[A-Z][A-Za-z0-9]*/g) ?? []) if (f !== "oursRef" && !f.endsWith("Why") && !fenced.has(f)) missing.add(`${f} (${e.id})`);
  }
  assert.deepEqual([...missing], []);
});

test("the night stores the algo4 block once beside the others; the dry route writes nothing; the reads never select a grade", async () => {
  const sql = await memoryDb();
  for (let d = 1; d <= 8; d++) for (let k = 0; k < 4; k++) {
    const made = iso(TODAY - (d + 2) * DAY);
    await sql`insert into estimates (kind, subject, slot, made_at, due_at, quoted, detail, graded_at, hit) values ('crowd', ${`KXHIGHCHI-D${d}-${k}`}, 'a', ${made}::timestamptz, ${iso(TODAY - d * DAY)}::timestamptz, 0.4, ${JSON.stringify({ group: "Weather", ours: 0.3 + 0.05 * k, hoursLeft: 40 })}::jsonb, ${iso(TODAY - d * DAY + H)}::timestamptz, ${(d + k) % 3 === 0})`;
  }
  await setAlgoEngine(sql, true, TODAY);
  const at = TODAY + 40 * 60_000;
  const dry = await algo4Dry(sql, at);
  assert.equal(dry.wrote, false);
  assert.equal(dry.conformal.tonight.find((x) => x.group === "Weather")?.calDays, 8);
  assert.equal((await sql<{ n: number }>`select count(*)::int as n from algo_nightly`)[0].n, 0);
  const note = await runAlgoNightly(sql, at);
  assert.match(note, /algo4: 0 Props contracts with a v2 close, intervals from Weather 8 days, Props 0 days/, note);
  assert.match(await runAlgoNightly(sql, at + H), /done today/);
  // A night that has everything but this block gets only this block.
  await sql`update algo_nightly set summary = summary - 'algo4'`;
  assert.match(await runAlgoNightly(sql, at + 2 * H), /rule already updated tonight; algo3 block stored; algo4: /);
  const chk = await algo4Check(sql);
  assert.equal(chk.nightsWithBlock.length, 1);
  assert.equal(chk.nightsWithBlock[0].calDays, 8);
  assert.equal(chk.nightsWithBlock[0].skipped, 0);
  assert.ok(Number(chk.nightsWithBlock[0].q80) > 0);
  assert.doesNotMatch(JSON.stringify(chk), /"(agree|covered)"/);
  assert.deepEqual(await readPriceRows(sql), []);
  const eng = code("./engine.server.ts");
  assert.doesNotMatch(eng.slice(eng.indexOf("export async function readPriceRows"), eng.indexOf("type StoredSearch")), /\bhit\b|outcome|graded_at/);
  const jobs = code("../../routes/api/jobs.ts");
  const block = jobs.slice(jobs.indexOf('modeArg === "algo4-dry"'), jobs.indexOf('modeArg === "algo4-dry"') + 900);
  assert.match(block, /tickWindowOpen\(new Date\(\)\)\) return Response\.json\(\{ ok: false, note: "outside the database window" \}, \{ status: 409 \}\)/);
  assert.doesNotMatch(jobs, /algo4Store/, "the routes never write");
  assert.equal(proposals([]).length, 0);
});

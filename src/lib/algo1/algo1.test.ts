// algo1 (the learning engine, round 1 of 75, 2026-12-26; register 2026-12-26-algo1-learning-engine-read): the scan,
// the drift watch, the candidate search, the store and the routes. An in-memory Postgres; no network; clock injected.
import { closeAfter } from "../test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import type { Sql } from "../db.ts";
import { firstRows, type BoardRow } from "../bp2/scoreboard.ts";
import { OPS_TABLES } from "../data-status/registry.ts";
import { algo1Params as P, JUDGE_FENCE, REGISTERED_COVERS } from "./params.ts";
import {
  applyFrozen, attentionPlan, bhAdjust, blindSpots, cells, coveredBy, trackRecord, driftWatch, fitFamily, nightSummary, PRICE_FREE_DIMS, proposals, rankWeaknesses, scoredRows, searchCandidates,
  studentUpper, type DriftRow, type Row,
} from "./scan.ts";
import { algo1Check, algo1Dry, algo1Run, FENCE_FIELDS, readBoard, readDrift, REGISTER_COUNT_AT_BUILD, setAlgoEngine } from "./engine.server.ts";

globalThis.fetch = (async (input: unknown) => {
  throw new Error(`no network in this test (asked ${String(input)})`);
}) as typeof fetch;

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const code = (p: string) => src(p).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
const H = 3600_000;
const DAY = 86400_000;
// An injected clock, relative to the real one so the test never goes stale (CI also runs it 120 days ahead).
const NOW = Math.floor(Date.now() / DAY) * DAY + 7 * H + 4 * 60_000;
const iso = (ms: number) => new Date(ms).toISOString();

/** A seeded generator, so every run builds the same rows. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/**
 * Board rows over `days` due days: Props (three stats) and Weather (two stations). The truth is q; the price sees q
 * with small noise; ours sees q with more noise and, on receptions, too spread out (the fault a recal can fix).
 */
function board(days = 20, perDay = 60, seed = 7): BoardRow[] {
  const r = rng(seed);
  const out: BoardRow[] = [];
  const stats = ["KXNFLRECYDS", "KXNFLRSHYDS", "KXNFLREC"];
  for (let d = 0; d < days; d++) {
    const due = NOW - (days - d + 1) * DAY;
    for (let i = 0; i < perDay; i++) {
      const props = i % 3 !== 0;
      const q = 0.1 + 0.8 * r();
      const y = r() < q;
      const price = Math.min(0.97, Math.max(0.03, q + (r() - 0.5) * 0.1));
      let ours = Math.min(0.97, Math.max(0.03, q + (r() - 0.5) * 0.3));
      const stat = stats[i % 3];
      if (props && stat === "KXNFLREC") ours = Math.min(0.99, Math.max(0.01, 0.5 + (ours - 0.5) * 1.8));
      const subject = props ? `${stat}-D${d}-${i}` : `${i % 2 ? "KXHIGHCHI" : "KXHIGHMIA"}-D${d}-${i}`;
      const made = due - (props ? 100 : 40) * H;
      out.push({ subject, made: iso(made), due: iso(due), quoted: price, hit: y, group: props ? "Props" : "Weather", ours, hoursLeft: (due - made) / H });
      // A later repeat row of the same contract: never the scored one.
      out.push({ subject, made: iso(made + 6 * H), due: iso(due), quoted: 0.5, hit: y, group: props ? "Props" : "Weather", ours: 0.5, hoursLeft: (due - made) / H - 6 });
    }
  }
  return out;
}

test("the scored rows are bp2's first rows, keeping the write hour; repeats, ungraded and price-at-the-edge rows are not scored", () => {
  const b = board(6, 30);
  b.push({ subject: "KXNFLREC-WAIT", made: iso(NOW - 10 * H), due: iso(NOW + DAY), quoted: 0.4, hit: null, group: "Props", ours: 0.3, hoursLeft: 34 });
  b.push({ subject: "KXNFLREC-EDGE", made: iso(NOW - 10 * H), due: iso(NOW - H), quoted: 1, hit: true, group: "Props", ours: 0.3, hoursLeft: 9 });
  const mine = scoredRows(b);
  const theirs = firstRows(b);
  for (const [g, rs] of theirs.scored) assert.equal(mine.rows.filter((r) => r.g === g).length, rs.length, g);
  assert.deepEqual(mine.waiting, theirs.waiting);
  assert.ok(mine.rows.every((r) => r.p !== 0.5 || r.o !== 0.5), "a repeat row was scored");
  assert.equal(mine.rows.find((r) => r.t === b[2].subject)?.hour, new Date(Date.parse(b[2].made)).getUTCHours());
});

test("cells: every dimension, the Brier lost to the price sums to the group's; candidate cells never use the price", () => {
  const { rows } = scoredRows(board());
  const cs = cells(rows);
  for (const g of ["Props", "Weather"]) {
    const all = cs.find((c) => c.group === g && c.dim === "all")!;
    const subs = cs.filter((c) => c.group === g && c.dim === "sub");
    assert.ok(Math.abs(subs.reduce((a, c) => a + (c.lost ?? 0), 0) - (all.lost ?? 0)) < 0.01, g);
    assert.ok(all.gap! > 0, "the noisier ours trails the price");
  }
  assert.ok(cs.some((c) => c.dim === "price") && cs.some((c) => c.dim === "side"));
  assert.deepEqual(PRICE_FREE_DIMS, ["all", "sub", "lead", "hour"]);
  const rec = cs.find((c) => c.group === "Props" && c.cell === "receptions")!;
  const rsh = cs.find((c) => c.group === "Props" && c.cell === "rushing yards")!;
  assert.ok(rec.calExcess! > rsh.calExcess!, "the over-spread stat shows the calibration excess");
});

test("the weakness list: silent writers first, then gap cells by Brier lost, overlapping cuts allowed, at most ten", () => {
  const { rows } = scoredRows(board());
  const cs = cells(rows);
  const w = rankWeaknesses(cs, [{ kind: "writer silent", level: "flag", group: "Climate", text: "Climate silent", evidence: {} }]);
  assert.equal(w[0].kind, "drift");
  assert.equal(w[0].key, "Climate|writer silent|");
  const gaps = w.filter((x) => x.kind === "gap");
  for (let i = 1; i < gaps.length; i++) assert.ok((gaps[i - 1].evidence.lost as number) >= (gaps[i].evidence.lost as number));
  assert.ok(w.length <= P.topN);
  assert.deepEqual(w.map((x) => x.rank), w.map((_, i) => i + 1));
});

function driftRows(): DriftRow[] {
  const out: DriftRow[] = [];
  for (let d = 0; d < 8; d++) {
    const day = iso(NOW - (8 - d) * DAY + 0.5 * H).slice(0, 10);
    for (let i = 0; i < 20; i++) {
      const last = d === 7;
      const made = `${day}T00:08:00.000Z`;
      out.push({
        day, made, group: "Props", ours: last && i < 15 ? null : 0.4, quoted: 0.45, keys: last ? ["group", "ours", "newKey"] : ["group", "ours", "seasonAt"],
        speaks: { oursRole: !last, oursInj2: true }, stamps: { priceAt: made, seasonAt: last ? iso(Date.parse(made) - 10 * DAY) : iso(Date.parse(made) - DAY) },
      });
      out.push({ day, made, group: "Weather", ours: last ? 0.7 : 0.2, quoted: 0.2 + (i % 3) * 0.001, keys: ["group", "ours"], speaks: {}, stamps: { forecastAt: iso(Date.parse(made) - 0.5 * H) } });
    }
  }
  return out;
}

test("the drift watch flags a silent writer (only one that once spoke), ours going quiet, a divergence jump, a lost key, a silent challenger and a stale input", () => {
  const out = driftWatch(driftRows(), NOW, { Climate: iso(NOW - 30 * DAY), Politics: null, Props: iso(NOW - DAY) }, ["oursRole", "oursInj2"]);
  const kinds = (k: string) => out.flags.filter((f) => f.kind === k);
  assert.deepEqual(kinds("writer silent").map((f) => f.group), ["Climate"], "Politics never had an own chance: not silent");
  assert.deepEqual(kinds("ours stopped speaking").map((f) => f.group), ["Props"]);
  assert.deepEqual(kinds("divergence jump").map((f) => f.group), ["Weather"]);
  assert.ok(kinds("format change").some((f) => f.level === "flag" && (f.evidence.gone as string[]).includes("seasonAt")));
  assert.ok(kinds("format change").some((f) => f.level === "info" && (f.evidence.added as string[]).includes("newKey")));
  // Two days after its registration date the "has spoken on none since" flag names the same field as well (2026-12-28).
  assert.deepEqual([...new Set(kinds("challenger silent").map((f) => f.field))], ["oursRole"]);
  assert.deepEqual(kinds("input stale").map((f) => `${f.group} ${f.field}`), ["Props seasonAt"]);
  assert.equal(out.inputs.Weather.forecastAt.medianHours, 0.5);
  // A group whose rows say why they carry no own chance (bp4's Climate oursWhy) is reported, not flagged.
  const day = iso(NOW - 0.5 * DAY).slice(0, 10);
  const why = Array.from({ length: 10 }, (_, i): DriftRow => ({ day, made: `${day}T00:08:00.000Z`, group: "Climate", ours: null, quoted: 0.3, keys: ["group"], speaks: {}, stamps: {}, why: i < 9 ? "crowd only by design" : null }));
  const stated = driftWatch(why, NOW, { Climate: iso(NOW - 30 * DAY) }, []).flags.filter((f) => f.kind === "writer silent");
  assert.equal(stated.length, 1);
  assert.equal(stated[0].level, "info");
  assert.equal(stated[0].evidence.statedWhy, "crowd only by design");
});

test("the candidate search: split by due day, fitted without the price, capped, covered entries marked, BH over everything", () => {
  const { rows } = scoredRows(board(20, 90));
  const res = searchCandidates(rows, { registerCount: 500 });
  assert.ok(res.tries.length > 0 && res.tries.length <= P.search.maxTriesPerNight);
  for (const t of res.tries) {
    const cell = rows.filter((r) => r.g === t.group);
    const trainDays = [...new Set(cell.map((r) => r.day))].sort().slice(0, t.trainDays);
    assert.ok(trainDays.every((d) => d < t.splitDay), `${t.key}: a training day on or after the split`);
    assert.ok(["all", "sub", "lead", "hour"].includes(t.dim), `${t.key} chosen by the price`);
  }
  // The price never reaches a fit: a different price gives the same parameters and the same gain over ours.
  const moved = rows.map((r) => ({ ...r, p: 1 - r.p }));
  const again = searchCandidates(moved, { registerCount: 500 });
  assert.deepEqual(again.tries.map((t) => [t.key, t.params, t.testGain, t.testT]), res.tries.map((t) => [t.key, t.params, t.testGain, t.testT]));
  // The over-spread receptions: a recalibration helps on the held-out days, and it is already registered (weak3).
  const rec = res.tries.find((t) => t.key === "recal|Props|sub|receptions")!;
  assert.ok(rec.testGain! > 0 && rec.params.b < 1, JSON.stringify(rec));
  assert.equal(rec.coveredBy, "2026-12-24-weak3-props-stat-recalibrated-forward");
  assert.equal(coveredBy("recal", "Weather", "all"), "2026-12-23-models8-bet-pick-recalibrated-held-out");
  assert.equal(coveredBy("shift", "Props", "lead"), null);
  // m counts the register, the stored tries and tonight's; a cap of 4 holds.
  const capped = searchCandidates(rows, { registerCount: 500, priorPs: [0.5, 0.9], maxTries: 4 });
  assert.equal(capped.tries.length, 4);
  assert.equal(capped.m, 506);
  // Worth a look needs held-out gain, t >= 2 and training gain; the register bar needs BH <= 0.05 on top.
  for (const t of res.tries) {
    if (t.testT != null) assert.ok(Math.abs(t.p - studentUpper(t.testT, t.testDays - 1)) < 2e-3, `${t.key}: p is not Student t on the held-out days`);
    assert.equal(t.worthALook, (t.testGain ?? 0) > 0 && (t.testT ?? 0) >= 2 && (t.trainGain ?? 0) > 0);
    if (t.clearsRegisterBar) assert.ok(t.worthALook && (t.bh ?? 1) <= 0.05);
  }
});

test("Student t with few days is far wider than the normal; BH with untried hypotheses at p = 1", () => {
  assert.ok(Math.abs(studentUpper(4, 4) - 0.00807) < 2e-4);
  assert.ok(Math.abs(studentUpper(2.228, 10) - 0.025) < 2e-4);
  assert.ok(Math.abs(studentUpper(1, 1) - 0.25) < 1e-6);
  assert.ok(Math.abs(studentUpper(-2, 10) - (1 - studentUpper(2, 10))) < 1e-9);
  assert.deepEqual(bhAdjust([0.01, 0.04, 0.03]).map((x) => Math.round(x * 1e4) / 1e4), [0.03, 0.04, 0.04]);
  assert.deepEqual(bhAdjust([0.001], 99), [0.1]);
});

test("a shrink fit picks its weight on the training rows; proposals carry a rule, evidence and an expected answer", () => {
  const rows: Row[] = Array.from({ length: 200 }, (_, i) => ({ t: `X-${i}`, p: 0.5, o: i % 2 ? 0.9 : 0.1, y: i % 4 === 0 ? 1 : 0, day: `2026-01-${String(1 + (i % 20)).padStart(2, "0")}`, hl: 50, hour: 0, g: "Props" }));
  const f = fitFamily("shrink", rows);
  assert.ok(f.params.w < 1 && Math.abs(f.params.base - 0.25) < 1e-9);
  const ps = proposals([
    { key: "shift|Props|lead|72-120", family: "shift", group: "Props", dim: "lead", cell: "72-120", params: { a: 0.2, b: 1 }, trainRows: 300, trainDays: 9, testRows: 200, testDays: 6, splitDay: "2026-01-10", trainGain: 0.001, testGain: 0.004, testT: 2.5, testGapToPrice: 0.01, p: 0.03, bh: 0.9, coveredBy: null, worthALook: true, clearsRegisterBar: false, testHalvesPositive: true },
    { key: "recal|Props|sub|receptions", family: "recal", group: "Props", dim: "sub", cell: "receptions", params: { a: 0, b: 0.7 }, trainRows: 300, trainDays: 9, testRows: 200, testDays: 6, splitDay: "2026-01-10", trainGain: 0.001, testGain: 0.004, testT: 2.5, testGapToPrice: 0.01, p: 0.03, bh: 0.9, coveredBy: "2026-12-24-weak3-props-stat-recalibrated-forward", worthALook: true, clearsRegisterBar: false, testHalvesPositive: true },
    { key: "shrink|Props|all|all", family: "shrink", group: "Props", dim: "all", cell: "all", params: { w: 1, base: 0.3 }, trainRows: 300, trainDays: 9, testRows: 200, testDays: 6, splitDay: "2026-01-10", trainGain: 0, testGain: 0, testT: null, testGapToPrice: 0.01, p: 1, bh: 1, coveredBy: null, worthALook: false, clearsRegisterBar: false, testHalvesPositive: false },
  ]);
  assert.equal(ps.length, 2);
  assert.match(ps[0].rule, /hours left 72-120: p' = sigmoid\(logit\(ours\) \+ 0\.2\)/);
  assert.match(ps[0].expected, /PASSES against ours .* THE PRICE BETTER/);
  assert.match(ps[1].expected, /^Already registered as 2026-12-24-weak3-props-stat-recalibrated-forward/);
  assert.ok(ps.every((p) => p.status === "proposed"));
});

test("the fence: every registered challenger field is listed with a real register entry, and no scoring or drift query can read one against a grade", () => {
  const reg = new Set((JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")).entries as Array<{ id: string }>).map((e) => e.id));
  for (const f of JUDGE_FENCE) assert.ok(reg.has(f.registerId), `${f.field}: ${f.registerId} is not in the register`);
  for (const c of REGISTERED_COVERS) assert.ok(reg.has(c.registerId), c.registerId);
  assert.ok(reg.has(P.registerId));
  assert.ok(REGISTER_COUNT_AT_BUILD <= reg.size, "the BH count must not exceed the register (a stale higher count would be wrong the other way)");
  const eng = code("./engine.server.ts");
  // The scoring read is bp2's query, character for character.
  const q = (s: string, from: string) => s.slice(s.indexOf("select distinct on (subject)", s.indexOf(from)), s.indexOf("order by subject, made_at", s.indexOf(from)));
  assert.equal(q(eng, "export async function readBoard"), q(code("../bp2/scoreboard.server.ts"), "export async function bpScoreboard"));
  const drift = eng.slice(eng.indexOf("export async function readDrift"), eng.indexOf("export async function readNewestOurs"));
  for (const w of ["hit", "outcome", "graded_at"]) assert.doesNotMatch(drift, new RegExp(`\\b${w}\\b`), `the drift read selects ${w}`);
  for (const f of FENCE_FIELDS) {
    assert.doesNotMatch(eng, new RegExp(`'${f}'`), `${f} is selected by name`);
    assert.doesNotMatch(code("./scan.ts"), new RegExp(`\\b${f}\\b`), `${f} reaches the scan`);
  }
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
    ${src("../../../migrations/0355_algo1_engine.sql")}`);
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return sql;
}

async function seed(sql: Sql) {
  const b = board(20, 60);
  for (const r of b) {
    const slot = r.made;
    const detail = { group: r.group, ours: r.ours, hoursLeft: r.hoursLeft, priceAt: r.made, oursRole: 0.4, roleV: "v" };
    await sql`insert into estimates (kind, subject, slot, made_at, due_at, quoted, detail, graded_at, hit) values ('crowd', ${r.subject}, ${slot}, ${r.made}::timestamptz, ${r.due}::timestamptz, ${r.quoted}, ${JSON.stringify(detail)}::jsonb, ${r.due}::timestamptz, ${r.hit})`;
  }
  // Climate spoke a month ago and not since; a props-gate row under a Props ticker is another kind and never read.
  await sql`insert into estimates (kind, subject, slot, made_at, due_at, quoted, detail) values ('crowd', 'KXRAINNYCM-1', 'a', ${iso(NOW - 30 * DAY)}::timestamptz, ${iso(NOW - 20 * DAY)}::timestamptz, 0.3, ${JSON.stringify({ group: "Climate", ours: 0.2 })}::jsonb)`;
  await sql`insert into estimates (kind, subject, slot, made_at, due_at, quoted, detail) values ('crowd', 'KXRAINNYCM-2', 'a', ${iso(NOW - 2 * DAY)}::timestamptz, ${iso(NOW + 20 * DAY)}::timestamptz, 0.3, ${JSON.stringify({ group: "Climate" })}::jsonb)`;
  // A crowd row whose detail is not an object must not break the drift read.
  await sql`insert into estimates (kind, subject, slot, made_at, due_at, quoted, detail) values ('crowd', 'ODD-1', 'a', ${iso(NOW - DAY)}::timestamptz, ${iso(NOW + DAY)}::timestamptz, 0.3, '"text"'::jsonb)`;
  await sql`insert into estimates (kind, subject, slot, made_at, due_at, quoted, detail, hit) values ('props-gate', 'KXNFLREC-D0-2', 'a', ${iso(NOW - 30 * DAY)}::timestamptz, ${iso(NOW - 20 * DAY)}::timestamptz, 0.3, ${JSON.stringify({ group: "Props", ours: 0.99 })}::jsonb, true)`;
}

test("the store: off writes nothing; on writes one night once; proposals upsert without touching status; the check counts", async () => {
  const sql = await memoryDb();
  await seed(sql);
  // algo4: the search now skips an idea already under test (every cut of the over-spread receptions is one), so the
  // stored proposals come from a fault nothing registered covers: two stations wrong in opposite directions.
  const r = rng(21);
  for (let d = 0; d < 20; d++) for (let i = 0; i < 60; i++) {
    const low = i % 2 === 0;
    const due = NOW - (21 - d) * DAY;
    const q = (low ? 0.38 : 0.02) + 0.6 * r();
    await sql`insert into estimates (kind, subject, slot, made_at, due_at, quoted, detail, graded_at, hit) values ('crowd', ${`${low ? "KXHIGHAUS" : "KXHIGHLAX"}-D${d}-${i}`}, 'a', ${iso(due - 40 * H)}::timestamptz, ${iso(due)}::timestamptz, ${q}, ${JSON.stringify({ group: "Weather", ours: q + (low ? -0.25 : 0.25), hoursLeft: 40 })}::jsonb, ${iso(due)}::timestamptz, ${r() < q})`;
  }
  const off = await algo1Run(sql, NOW);
  assert.equal(off.ran, false);
  assert.equal((await sql<{ n: number }>`select count(*)::int as n from algo_nightly`)[0].n, 0);
  const dry = await algo1Dry(sql, NOW);
  assert.equal(dry.wrote, false);
  assert.ok(dry.scored.Props > 0 && !("props-gate" in dry.scored));
  assert.ok(dry.drift.flags.some((f) => f.kind === "writer silent" && f.group === "Climate"));
  // The Climate row due 20 days ago was never graded: grading stuck (counted, no outcome read).
  const stuck = dry.drift.flags.find((f) => f.kind === "grading stuck");
  assert.equal(stuck?.group, "Climate");
  assert.equal(stuck?.evidence.rows, 1);
  assert.equal((await sql<{ n: number }>`select count(*)::int as n from algo_nightly`)[0].n, 0, "the dry scan wrote");
  await setAlgoEngine(sql, true, NOW);
  const on = await algo1Run(sql, NOW);
  assert.equal(on.ran, true, JSON.stringify(on).slice(0, 300));
  const again = await algo1Run(sql, NOW + 60_000);
  assert.equal(again.ran, false);
  assert.match(String(again.note), /already ran/);
  const [n] = await sql<{ tries: number; len: number }>`select tries, cardinality(tries_p)::int as len from algo_nightly`;
  assert.equal(n.tries, n.len);
  const props = await sql<{ key: string; status: string; nights: number }>`select key, status, nights from algo_proposals order by key`;
  assert.deepEqual(props.map((p) => p.key), ["shift|Weather|sub|KXHIGHAUS", "shift|Weather|sub|KXHIGHLAX"], "the two opposite station faults should be worth a look");
  await sql`update algo_proposals set status = 'registered', registered_as = 'x' where key = ${props[0].key}`;
  await sql`update algo_proposals set status = 'dropped' where key = ${props[1].key}`;
  const next = await algo1Run(sql, NOW + DAY);
  assert.equal(next.ran, true);
  const [p0] = await sql<{ status: string; nights: number }>`select status, nights from algo_proposals where key = ${props[0].key}`;
  assert.equal(p0.status, "registered", "the engine changed a proposal's status");
  assert.equal(p0.nights, 1, "a stored proposal is not tried again (algo4); its track record follows it");
  const [p1] = await sql<{ status: string; nights: number }>`select status, nights from algo_proposals where key = ${props[1].key}`;
  assert.deepEqual(p1, { status: "dropped", nights: 2 }, "a dropped one is tried and upserted, its status untouched");
  // The second night's BH counts the first night's tries.
  const second = await algo1Dry(sql, NOW + 2 * DAY);
  const [both] = await sql<{ tries: number; nights: number }>`select sum(tries)::int as tries, count(*)::int as nights from algo_nightly`;
  assert.equal(both.nights, 2);
  assert.ok(both.tries > n.tries, "the second night's own tries count too");
  assert.equal(second.priorTries, both.tries);
  // (a) the track record: one row per proposal per night, never a verdict from the engine.
  const tr = await sql<{ n: number; verdicts: number }>`select count(*)::int as n, count(verdict)::int as verdicts from algo_track`;
  assert.equal(tr[0].n, props.length - 1, "one row for the stored proposal, none for the dropped one");
  assert.equal(tr[0].verdicts, 0);
  const chk = await algo1Check(sql);
  assert.equal(chk.switch, "on");
  assert.equal(chk.nights?.n, 2);
  assert.ok(!JSON.stringify(chk).includes("brier"), "the check prints a score");
  await setAlgoEngine(sql, false, NOW);
  assert.equal((await algo1Run(sql, NOW + 3 * DAY)).ran, false);
});

test("the drift read sees the challenger fields only as speaking or not", async () => {
  const sql = await memoryDb();
  await seed(sql);
  const d = await readDrift(sql, NOW);
  assert.ok(d.length > 0);
  assert.ok(d.every((r) => !("hit" in r) && Object.values(r.speaks).every((x) => typeof x === "boolean")));
  assert.ok(d.some((r) => r.speaks.oursRole === true));
  const b = await readBoard(sql);
  assert.ok(b.every((r) => !Object.keys(r).some((k) => k.startsWith("ours") && k !== "ours")));
});

test("plumbing: the migration's tables are in the registry, the route is window-guarded, no workflow calls it yet, and it is off by default", () => {
  const mig = src("../../../migrations/0355_algo1_engine.sql");
  for (const t of ["algo_nightly", "algo_proposals"]) {
    assert.match(mig, new RegExp(`create table if not exists ${t}`));
    assert.ok(OPS_TABLES[t], `${t} missing from OPS_TABLES`);
  }
  const jobs = code("../../routes/api/jobs.ts");
  const at = jobs.indexOf('modeArg === "algo1-dry"');
  assert.ok(at > 0);
  assert.match(jobs.slice(at, at + 900), /tickWindowOpen\(new Date\(\)\)\) return Response\.json\(\{ ok: false, note: "outside the database window" \}, \{ status: 409 \}\)/);
  // No workflow calls the engine this round (owner, 12-26 night: the nightly compute job is Wave A's T2, an owner step to enable).
  assert.ok(!existsSync(new URL("../../../.github/workflows/algo-engine.yml", import.meta.url)));
  assert.equal(P.modeKey, "algo-engine");
  assert.match(code("./engine.server.ts"), /if \(!\(await algoEngineOn\(sql\)\)\) return \{ ok: true, ran: false/);
});

test("the whole night is pure and repeatable for the same rows and clock", () => {
  const input = { board: board(12, 40), drift: driftRows(), newestOurs: { Props: iso(NOW - H) }, now: NOW, registerCount: 574, fenceFields: ["oursRole"] };
  const a = nightSummary(input);
  const b = nightSummary(input);
  assert.deepEqual(a, b);
  assert.equal(a.night, iso(NOW).slice(0, 10));
  assert.ok(a.weaknesses.length > 0 && a.gapTable.length > 0 && a.calibration.Props);
});

/** A night before every judge date in the fence: the day before the earliest one. */
const FENCED_NIGHT = iso(Date.parse(JUDGE_FENCE.map((f) => f.judgeOn).sort()[0]) - DAY).slice(0, 10);

test("self-awareness: the track record scores frozen rules only on rows due after they were made; blind spots and the attention plan say why", () => {
  const { rows } = scoredRows(board(20, 90));
  const days = [...new Set(rows.map((r) => r.day))].sort();
  const first = days[9];
  const good = { key: "recal|Props|sub|receptions", family: "recal" as const, group: "Props", dim: "sub", cell: "receptions", params: { a: 0, b: 0.55 }, firstNight: first };
  const bad = { key: "shift|Props|sub|rushing yards", family: "shift" as const, group: "Props", dim: "sub", cell: "rushing yards", params: { a: 1.5, b: 1 }, firstNight: first };
  const late = { ...good, key: "late", firstNight: days[days.length - 2] };
  const [g, b, l] = trackRecord(rows, [good, bad, late]);
  const after = rows.filter((r) => r.day > first && r.g === "Props" && r.t.startsWith("KXNFLREC-"));
  assert.equal(g.n, after.length);
  assert.equal(g.status, "holding");
  assert.equal(b.status, "fading");
  assert.equal(l.status, "too few since");
  assert.ok(g.ci95 && g.ci95[0]! <= g.gain! && g.gain! <= g.ci95[1]!);
  assert.ok(Math.abs(applyFrozen("shrink", { w: 0.5, base: 0.2 })(0.6) - 0.4) < 1e-12);
  const cs = cells(rows);
  assert.ok(cs.every((c) => c.ci95 == null || (c.ci95[0]! <= c.gap! + 1e-4 && c.gap! <= c.ci95[1]! + 1e-4)), "(b) every cell carries its interval");
  const blind = blindSpots({ rows, cells: cs, waiting: { Props: 4 }, flags: [{ kind: "grading stuck", level: "flag", group: "Props", text: "Props: 9 stuck", evidence: { rows: 9 } }], thin: [{ group: "Weather", dim: "hour", cell: "0-4", testRows: 3, testDays: 1 }], newestOurs: { Politics: null, Props: iso(NOW) }, night: FENCED_NIGHT });
  const kinds = new Set(blind.map((x) => x.kind));
  // After a judge date the field leaves the fence (no clock: the night is taken from the fence itself).
  const afterJudge = blindSpots({ rows, cells: cs, waiting: {}, flags: [], thin: [], newestOurs: {}, night: "9999-12-31" });
  assert.equal(afterJudge.filter((x) => x.kind === "fenced until judge date").length, 0);
  for (const k of ["no own chance", "too few held-out days", "fenced until judge date", "grading stuck", "waiting for grades"]) assert.ok(kinds.has(k as never), k);
  assert.ok(blind.some((x) => x.kind === "fenced until judge date" && x.where === "Props oursRole"));
  const plan = attentionPlan([g, b, l], blind, cs, []);
  assert.equal(plan[0].from, "track record");
  assert.match(plan[0].look, /rushing yards/);
  assert.ok(plan.some((a) => a.look.startsWith("grading stuck")));
  assert.ok(plan.length <= 5 && plan.every((a, i) => a.rank === i + 1 && a.why.length > 0));
});

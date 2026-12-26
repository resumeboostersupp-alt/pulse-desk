// bp7 (beat the price, round 7 of 40, 2026-12-26): the register's sequential design (sequential.ts, its looks record
// and the whole-register correction's cells) and the Props news timing (news.ts, the crowd step's news fields and
// rows, the read-only check). An in-memory Postgres; no network; every clock injected.
import { closeAfter } from "../test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Sql } from "../db.ts";
import { boundaries, canonical, designHash, designOf, designProblems, fractionOf, judgeSequential, lookDue, normCdf, normInv, sequentialCells, sequentialP, spent, studentCdf, tToZ, SEQUENTIAL_FROM, type Look, type SequentialDesign } from "./sequential.ts";
import { SEQUENTIAL_LOOKS, sequentialLedgerRead, sequentialOutcomes, sequentialRegisterCells } from "./sequential-looks.ts";
import { bp7News, filePostAt, newsFields, newsFlag, newsSlot, shownNewsFlag } from "./news.ts";
import { bp7Check } from "./check.server.ts";

globalThis.fetch = (async (input: unknown) => {
  throw new Error(`no network in this test (asked ${String(input)})`);
}) as typeof fetch;

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const code = (p: string) => src(p).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
const MIN = 60_000;
const H = 60 * MIN;
const DAY = 24 * H;
const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);
// Every date below is relative to the clock, so the clock-ahead run (120 days on) reads the same.
const NOW = Date.now();
const TODAY = dayOf(NOW);
const plus = (days: number) => dayOf(NOW + days * DAY);

function design(over: Partial<SequentialDesign> = {}): SequentialDesign {
  return {
    version: "seq-v1",
    alpha: 0.025,
    spending: "obf",
    plannedRows: 400,
    checkpoints: [{ date: plus(10), rows: 100 }, { date: plus(20), rows: 200 }, { date: plus(30), rows: 300 }, { date: plus(40) }],
    minRows: 80,
    statistic: "mean d, clustered t by due UTC day (CR1), to z through the Student tail with G - 1 df",
    ...over,
  };
}
const withHash = (d: SequentialDesign) => ({ ...d, hash: designHash(d) });

// ------------------------------------------------------------------ the maths

test("normal and Student helpers match published values", () => {
  assert.ok(Math.abs(normCdf(1.959964) - 0.975) < 1e-6);
  assert.ok(Math.abs(normInv(0.975) - 1.959964) < 1e-5);
  assert.ok(Math.abs(normInv(0.001) + 3.090232) < 1e-5);
  assert.ok(Math.abs(studentCdf(2, 10) - 0.963306) < 1e-5);
  assert.ok(Math.abs(studentCdf(-1, 5) - 0.181609) < 1e-5);
  // A t of 4 on 5 days is a z of about 2.41, not 4 (algo1's point: few clusters, fat tails).
  assert.ok(Math.abs((tToZ(4, 5) ?? 0) - 2.406) < 0.005);
  assert.equal(tToZ(3, 2), null, "fewer than 3 clusters: no z");
});

test("Lan-DeMets boundaries reproduce the published O'Brien-Fleming and Pocock values (one-sided 0.025, 4 equal looks)", () => {
  const obf = boundaries([0.25, 0.5, 0.75, 1], 0.025, "obf");
  [4.333, 2.963, 2.359, 2.014].forEach((c, i) => assert.ok(Math.abs(obf.bounds[i] - c) < 0.006, `OBF look ${i + 1}: ${obf.bounds[i]} vs ${c}`));
  assert.ok(Math.abs(obf.spentAt[3] - 0.025) < 1e-9);
  const poc = boundaries([0.25, 0.5, 0.75, 1], 0.025, "pocock");
  for (const c of poc.bounds) assert.ok(c > 2.3 && c < 2.42, `Pocock ${c}`);
  // One look at t = 1 is the fixed one-sided bar.
  assert.ok(Math.abs(boundaries([1], 0.025, "obf").bounds[0] - 1.96) < 0.005);
  assert.equal(spent(0, 0.025, "obf"), 0);
  assert.ok(Math.abs(spent(1, 0.025, "pocock") - 0.025) < 1e-12);
  assert.throws(() => boundaries([0.5, 0.4], 0.025, "obf"), /increase/);
});

test("the stagewise p is the level spent at the boundary, under the level exactly when the look crossed", () => {
  const ts = [0.25, 0.5, 0.75, 1];
  const { bounds, spentAt } = boundaries(ts, 0.025, "obf");
  for (let k = 0; k < 4; k++) assert.ok(Math.abs(sequentialP(ts, bounds, k, bounds[k]) - spentAt[k]) < 2e-4, `look ${k}`);
  assert.ok(sequentialP(ts, bounds, 3, bounds[3] - 0.05) > 0.025);
  assert.ok(sequentialP(ts, bounds, 3, bounds[3] + 0.05) < 0.025);
  // Stopping earlier with a bigger z is stronger than stopping later.
  assert.ok(sequentialP(ts, bounds, 1, 3.2) < sequentialP(ts, bounds, 2, 3.2));
});

test("under the null the design's false-pass rate is its level; the fixed bar read at every look is not", async () => {
  const { run } = await import("../../../scripts/bp7-sequential-sim.mjs");
  assert.equal(typeof run, "function");
  // A small seeded copy of the simulation (the full one is research/bp7/sequential.md's table).
  const ts = [0.25, 0.5, 0.75, 1];
  const { bounds } = boundaries(ts, 0.025, "obf");
  let a = 0x9e3779b9;
  const u = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const g = () => Math.sqrt(-2 * Math.log(u() || 1e-12)) * Math.cos(2 * Math.PI * u());
  let seq = 0, naive = 0;
  const N = 20_000;
  for (let s = 0; s < N; s++) {
    let b = 0, prev = 0, hs = false, hn = false;
    for (let k = 0; k < 4; k++) {
      b += Math.sqrt(ts[k] - prev) * g();
      prev = ts[k];
      const z = b / Math.sqrt(ts[k]);
      if (z >= bounds[k]) hs = true;
      if (z >= 2) hn = true;
    }
    if (hs) seq++;
    if (hn) naive++;
  }
  assert.ok(seq / N > 0.019 && seq / N < 0.031, `sequential ${seq / N}`);
  assert.ok(naive / N > 0.048, `naive ${naive / N}`);
});

// ------------------------------------------------------------------ reading only at the registered checkpoints

test("a look before its checkpoint's date is refused, and nothing is due before the first checkpoint", () => {
  const d = design();
  assert.equal(lookDue(d, 0, TODAY), null);
  assert.equal(lookDue(d, 0, plus(9)), null);
  assert.equal(lookDue(d, 0, plus(10)), 0);
  assert.equal(lookDue(d, 1, plus(15)), null);
  assert.equal(lookDue(d, 4, plus(99)), null);
  const early: Look = { checkpoint: 0, date: plus(9), rows: 120, z: 5, otherBarsOk: true };
  assert.throws(() => judgeSequential(d, [early], plus(9)), /before its checkpoint/);
  // A look dated in the future (after "today") is refused too.
  assert.throws(() => judgeSequential(d, [{ ...early, date: plus(12) }], plus(11)), /before its checkpoint|after today/);
});

test("looks are read in order, once each, never after a pass, and wait for their row targets", () => {
  const d = design();
  const l0: Look = { checkpoint: 0, date: plus(10), rows: 110, z: 1.0, otherBarsOk: true };
  const l1: Look = { checkpoint: 1, date: plus(20), rows: 210, z: 1.5, otherBarsOk: true };
  assert.throws(() => judgeSequential(d, [l1], plus(20)), /in order/);
  assert.throws(() => judgeSequential(d, [{ ...l0, rows: 90 }], plus(10)), /short of its target/);
  const passed: Look = { ...l0, z: 4.9 };
  assert.equal(judgeSequential(d, [passed], plus(10)).verdict, "PASSES");
  assert.throws(() => judgeSequential(d, [passed, l1], plus(20)), /already passed/);
  const cont = judgeSequential(d, [l0, l1], plus(20));
  assert.equal(cont.verdict, "CONTINUE");
  assert.equal(cont.p, null);
  assert.match(cont.said, /next is not before/);
});

test("the verdicts: an early pass needs the strict boundary, the final look spends the rest, and the other bars count", () => {
  const d = design();
  const looks: Look[] = [
    { checkpoint: 0, date: plus(10), rows: 100, z: 3.5, otherBarsOk: true },
    { checkpoint: 1, date: plus(20), rows: 200, z: 2.5, otherBarsOk: true },
    { checkpoint: 2, date: plus(30), rows: 300, z: 2.2, otherBarsOk: true },
    { checkpoint: 3, date: plus(40), rows: 400, z: 2.05, otherBarsOk: true },
  ];
  // z 3.5 at a quarter of the information is under OBF's 4.33: no pass, though it clears t >= 2 by far.
  assert.equal(judgeSequential(d, looks.slice(0, 1), plus(10)).verdict, "CONTINUE");
  const fin = judgeSequential(d, looks, plus(40));
  assert.equal(fin.verdict, "PASSES");
  assert.ok(fin.p != null && fin.p <= 0.025);
  const halvesFail = judgeSequential(d, [...looks.slice(0, 3), { ...looks[3], otherBarsOk: false }], plus(40));
  assert.equal(halvesFail.verdict, "DID NOT PASS");
  assert.ok(halvesFail.p != null && halvesFail.p <= 0.025, "the z alone would have crossed; the verdict is still no");
  const low = judgeSequential(d, [...looks.slice(0, 3), { ...looks[3], z: 1.5 }], plus(40));
  assert.equal(low.verdict, "DID NOT PASS");
  assert.ok((low.p ?? 0) > 0.025);
  const few = judgeSequential({ ...d, minRows: 500 }, [...looks.slice(0, 3), { ...looks[3], rows: 450 }], plus(40));
  assert.equal(few.verdict, "TOO FEW TO TELL");
  // The final look's information is 1 whatever its rows.
  assert.equal(fractionOf(d, 3, 50), 1);
  assert.equal(fractionOf(d, 0, 100), 0.25);
});

// ------------------------------------------------------------------ the design cannot move after registration

test("the hash sees every change to the spending, the level, the checkpoints and the planned rows", () => {
  const d = design();
  const h = designHash(d);
  assert.match(h, /^[0-9a-f]{16}$/);
  assert.equal(designHash({ ...d }), h, "same design, same hash");
  assert.equal(canonical({ b: 1, a: [2, { d: 3, c: 4 }] }), '{"a":[2,{"c":4,"d":3}],"b":1}');
  for (const changed of [design({ spending: "pocock" }), design({ alpha: 0.05 }), design({ plannedRows: 401 }), design({ minRows: 81 }), design({ checkpoints: [{ date: plus(11), rows: 100 }, { date: plus(20), rows: 200 }, { date: plus(30), rows: 300 }, { date: plus(40) }] })]) {
    assert.notEqual(designHash(changed), h);
  }
  assert.deepEqual(designProblems(d), []);
  assert.ok(designProblems(design({ alpha: 0.2 })).length);
  assert.ok(designProblems(design({ checkpoints: [{ date: plus(20) }, { date: plus(10) }] })).length);
});

test("designOf refuses a changed design, an existing entry, and a first checkpoint not after registration", () => {
  const d = design();
  const reg = TODAY >= SEQUENTIAL_FROM ? TODAY : SEQUENTIAL_FROM;
  const entry = { id: "x", registered: reg, sequential: withHash({ ...d, checkpoints: d.checkpoints.map((c, i) => ({ ...c, date: dayOf(Date.parse(reg) + (i + 1) * 10 * DAY) })) }) };
  assert.equal(designOf(entry).spending, "obf");
  const moved = { ...entry, sequential: { ...entry.sequential, spending: "pocock" } };
  assert.throws(() => designOf(moved), /design changed after registration/);
  assert.throws(() => designOf({ ...entry, registered: "2026-12-20" }), /never applies to an existing entry/);
  const same = { ...entry, sequential: withHash({ ...entry.sequential, checkpoints: [{ date: reg }] }) };
  assert.throws(() => designOf(same), /after the registration day/);
});

test("the register: no entry registered before the framework carries a design; every design and recorded look is valid", () => {
  const entries = JSON.parse(src("../../../research/register.json")).entries.filter((e: { id?: unknown }) => e && typeof e.id === "string");
  for (const e of entries) {
    const reg = typeof e.registered === "string" ? e.registered : "";
    if (reg < SEQUENTIAL_FROM) assert.equal(e.sequential, undefined, `${e.id} predates the sequential design`);
    if (e.sequential != null) designOf(e);
  }
  const lastLook = Object.values(SEQUENTIAL_LOOKS).flat().map((l) => l.date).sort().pop() ?? TODAY;
  assert.doesNotThrow(() => sequentialOutcomes(entries, lastLook > TODAY ? lastLook : TODAY));
  for (const id of Object.keys(SEQUENTIAL_LOOKS)) assert.ok(entries.some((e: { id: string; sequential?: unknown }) => e.id === id && e.sequential != null), `${id} has looks but no design`);
});

test("the whole-register correction takes a sequential verdict's stagewise p and skips an entry still running", async () => {
  const reg = TODAY >= SEQUENTIAL_FROM ? TODAY : SEQUENTIAL_FROM;
  const base = Date.parse(reg);
  const d = withHash(design({ checkpoints: [{ date: dayOf(base + 10 * DAY), rows: 100 }, { date: dayOf(base + 20 * DAY) }] }));
  const entries = [{ id: "s-pass", registered: reg, sequential: d }, { id: "s-run", registered: reg, sequential: d }, { id: "fixed", registered: "2026-12-01" }];
  const looks = { "s-pass": [{ checkpoint: 0, date: dayOf(base + 10 * DAY), rows: 150, z: 4.0, otherBarsOk: true }], "s-run": [{ checkpoint: 0, date: dayOf(base + 10 * DAY), rows: 150, z: 1.0, otherBarsOk: true }] };
  const today = dayOf(base + 12 * DAY);
  const cells = sequentialRegisterCells(entries, today, looks);
  assert.deepEqual(cells.map((c) => c.registerId), ["s-pass"]);
  assert.ok(cells[0].p < 0.01);
  assert.equal(sequentialLedgerRead(entries[0], today, looks).verdict, "passed");
  assert.equal(sequentialLedgerRead(entries[1], today, looks).verdict, "running");
  assert.deepEqual(sequentialCells([{ registerId: "f", outcome: { verdict: "TOO FEW TO TELL", at: 1, bounds: [], p: null, said: "" } }]), [{ registerId: "f", label: "sequential stagewise p (look 2)", p: 1 }]);
  const { compute } = await import("../../../scripts/m6-register-fdr.mjs");
  const { bh, holm } = await import("../../../scripts/edge-ledger.mjs");
  const verdicts = new Map([["s-pass", "passed"], ["fixed", "passed"]]);
  const out = compute([{ id: "s-pass" }, { id: "fixed" }], verdicts, [], bh, holm, cells);
  assert.equal(out.m, 2);
  assert.equal(out.sequentialCells, 1);
  assert.equal(out.addedAtOne, 1, "only the fixed entry is filled in at p = 1");
  assert.equal(out.perEntry.find((x: { registerId: string }) => x.registerId === "s-pass")?.word, "survives the whole-register correction");
  const plain = compute([{ id: "fixed" }], new Map([["fixed", "passed"]]), [], bh, holm);
  assert.equal("sequentialCells" in plain, false, "with no sequential entry the generated file is unchanged");
});

// ------------------------------------------------------------------ Props news timing

const KICK = Date.UTC(2027, 0, 3, 18, 0); // a Sunday 1 pm ET kickoff (the pure functions take the clock as input)

test("the injuries file's newest rewrite and the news flag of each chance", () => {
  assert.equal(new Date(filePostAt(Date.UTC(2027, 0, 3, 6, 59))).toISOString(), "2027-01-02T07:00:00.000Z");
  assert.equal(new Date(filePostAt(Date.UTC(2027, 0, 3, 7, 0))).toISOString(), "2027-01-03T07:00:00.000Z");
  const after = newsFlag(KICK, KICK - 80 * MIN, KICK - 10 * H, true)!;
  assert.equal(after.newsKind, "inactives");
  assert.equal(after.newsStale, true);
  assert.match(after.newsWhy, /16:30Z/);
  const ownBefore = newsFlag(KICK, KICK - 3 * H, null, false)!;
  assert.equal(ownBefore.newsStale, false, "the site's own chance reads no report, so before inactives nothing it reads is newer");
  const oldCopy = newsFlag(KICK, Date.UTC(2027, 0, 3, 9, 0), Date.UTC(2027, 0, 3, 1, 38), true)!;
  assert.equal(oldCopy.newsStale, true);
  assert.match(oldCopy.newsWhy, /07:00Z.*01:38Z/);
  assert.equal(newsFlag(KICK, Date.UTC(2027, 0, 3, 9, 0), Date.UTC(2027, 0, 3, 8, 8), true)!.newsStale, false);
  assert.equal(newsFlag(KICK, KICK + MIN, 0, true), null, "after kickoff: no flag");
  assert.equal(newsFlag(null, KICK, 0, true), null);
  const f = newsFields(KICK, KICK - 30 * MIN, KICK - 6 * H);
  assert.equal(f.oursNewsStale, true);
  assert.equal(f.newsKind, "inactives");
  assert.deepEqual(newsFields(null, KICK, null), { newsV: bp7News.version, newsAt: null });
});

test("the news writes are due right after inactives and once a day after a newer report copy", () => {
  assert.equal(newsSlot(KICK, KICK - 95 * MIN, Date.UTC(2027, 0, 3, 1, 38)), null, "before inactives are posted (and the copy predates the day's rewrite)");
  assert.equal(newsSlot(KICK, KICK - 95 * MIN, KICK - 2 * H), "report|2027-01-03", "before inactives, a copy newer than the day's rewrite");
  assert.equal(newsSlot(KICK, KICK - 84 * MIN, KICK - 2 * H), "inactives");
  assert.equal(newsSlot(KICK, KICK - 11 * MIN, KICK - 2 * H), "inactives");
  assert.equal(newsSlot(KICK, KICK - 9 * MIN, KICK - 2 * H), null);
  assert.equal(newsSlot(KICK, KICK + MIN, KICK - 2 * H), null);
  const at = Date.UTC(2027, 0, 2, 9, 7);
  assert.equal(newsSlot(KICK, at, Date.UTC(2027, 0, 2, 8, 8)), "report|2027-01-02");
  assert.equal(newsSlot(KICK, at, Date.UTC(2027, 0, 2, 1, 38)), null, "the copy predates the day's rewrite");
  assert.equal(newsSlot(KICK + 3 * DAY, at, Date.UTC(2027, 0, 2, 8, 8)), null, "more than 48 hours ahead");
  assert.equal(newsSlot(KICK, at, at + MIN), null, "a copy read after the write is never used");
  const shown = shownNewsFlag(new Date(KICK).toISOString(), KICK - 30 * MIN);
  assert.equal(shown?.stale, true);
  assert.equal(shownNewsFlag(new Date(KICK).toISOString(), KICK - 3 * H), null);
  assert.equal(shownNewsFlag(null, KICK), null);
});

test("the crowd step stores the news fields on every Props row and the news rows after the crowd rows; the record is not graded", async () => {
  const ledger = code("../ledger.server.ts");
  const propsPush = ledger.match(/rows\.push\(\["crowd", row\.ticker, day, dueOf\(row\.closes!\), row\.crowd, JSON\.stringify\(\{ group: "Props",[^\n]*\n/)?.[0] ?? "";
  assert.match(propsPush, /seasonBehind\.missing : null, \.\.\.newsFields\(kickMs, writeAt, reportAt\), \.\.\.\(inj\.get/, "the news fields sit before the challengers' fields, so each challenger's tail match holds");
  assert.match(ledger, /if \(slot\) news\.push\(\[bp7News\.kind, row\.ticker, slot,/);
  assert.match(ledger, /await writeEstimates\(sql, rows\);\s*if \(news\.length\) await writeEstimates\(sql, news\)\.catch\(\(\) => undefined\);/);
  assert.match(ledger, /reportAt = injAt;/);
  assert.doesNotMatch(code("./news.ts"), /quoted|\.crowd\b|priceAt/, "news.ts never reads a price");
  const { RECORD_ONLY_KINDS, KIND_LINKS } = await import("../call-scorecard.ts");
  assert.ok(RECORD_ONLY_KINDS.has("props-news"));
  assert.deepEqual(KIND_LINKS["props-news"].steps, ["crowd"]);
  assert.match(src("../../components/props-week.tsx"), /news: shownNewsFlag\(g\.when, now\)/);
});

async function memoryDb(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec(`
    create table kv (key text primary key, value jsonb, at timestamptz default now());
    create table estimates (
      id bigserial primary key, kind text not null, subject text not null, slot text not null,
      made_at timestamptz not null default now(), due_at timestamptz not null, quoted double precision,
      detail jsonb not null, graded_at timestamptz, hit boolean, outcome jsonb, unique (kind, subject, slot));`);
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return sql;
}

test("the read-only check: the price's and our chance's move across inactives, and the flags by day; no outcome read", async () => {
  const sql = await memoryDb();
  const day = dayOf(NOW - DAY);
  const first = new Date(Date.parse(`${day}T00:38:00Z`)).toISOString();
  const late = new Date(Date.parse(`${day}T16:38:00Z`)).toISOString();
  const due = new Date(Date.parse(`${day}T00:00:00Z`) + 3 * DAY).toISOString();
  const ins = (kind: string, subject: string, slot: string, made: string, quoted: number, detail: unknown, hit: boolean | null = null) =>
    sql`insert into estimates (kind, subject, slot, made_at, due_at, quoted, detail, graded_at, hit) values (${kind}, ${subject}, ${slot}, ${made}::timestamptz, ${due}::timestamptz, ${quoted}, ${JSON.stringify(detail)}::jsonb, ${hit == null ? null : first}::timestamptz, ${hit})`;
  await ins("crowd", "T-1", day, first, 0.4, { group: "Props", ours: 0.3, newsV: "props-news-v1", oursNewsStale: false, reportNewsStale: true }, true);
  await ins("crowd", "T-2", day, first, 0.5, { group: "Props", ours: 0.5, newsV: "props-news-v1", oursNewsStale: false, reportNewsStale: false }, false);
  await ins("props-news", "T-1", "inactives", late, 0.55, { ours: 0.3, oursRole: 0.35 });
  await ins("props-news", "T-2", "inactives", late, 0.48, { ours: 0.5, oursRole: null });
  await ins("props-news", "T-2", `report|${day}`, first, 0.5, { ours: 0.5 });
  const out = await bp7Check(sql);
  assert.equal(out.ok, true);
  assert.deepEqual(out.news.map((r) => [r.slot, r.rows, r.role]), [["inactives", 2, 1], ["report", 1, 0]]);
  assert.equal(out.across?.rows, 2);
  assert.equal(out.across?.meanAbsPriceMove, 0.085);
  assert.equal(out.across?.priceMoved5c, 1);
  assert.equal(out.across?.meanAbsOursMove, 0);
  assert.equal(out.across?.meanMinutesAfterFirstRow, 960);
  assert.deepEqual(out.flags.map((f) => [f.rows, f.flagged, f.oursStale, f.reportStale]), [[2, 2, 0, 1]]);
  assert.doesNotMatch(code("./check.server.ts"), /\bhit\b|outcome|graded_at/, "the check selects no outcome");
});

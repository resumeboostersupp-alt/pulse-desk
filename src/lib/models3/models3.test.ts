// models3 (prediction models audit, round 3 of 40, 2026-12-25): the tie row's void (owner YES, item A), the late Props
// injury write (owner YES, item B) and the Weather voices' mean (wx-ens-v1). An in-memory Postgres; no network.
import { closeAfter } from "../test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Sql } from "../db.ts";
import { scoreOf, tieVoidPlan, TIE_VOID, type GameRow } from "./tie-void.ts";
import { tieVoidRun } from "./tie-void.server.ts";
import { ensChallenger, ensFields, voiceFigure } from "./weather-ens.ts";
import { lateRows, nyDate, type LateBoardGame } from "./props-late.ts";
import { gradePropsLate, writePropsLate, LATE_KIND } from "./props-late.server.ts";
import { models3Params } from "./params.ts";
import { weak4ChallengerParams } from "../weak4/challengers-params.ts";
import { injuryChallenger } from "../weak4/props-injury.ts";

globalThis.fetch = (async (input: unknown) => {
  throw new Error(`no network in this test (asked ${String(input)})`);
}) as typeof fetch;

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

async function memoryDb(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec(`
    create table estimates (
      id bigserial primary key, kind text not null, subject text not null, slot text not null,
      made_at timestamptz not null default now(), due_at timestamptz not null, quoted double precision,
      detail jsonb not null, graded_at timestamptz, hit boolean, outcome jsonb, unique (kind, subject, slot));
    create table kv (key text primary key, value jsonb not null, at timestamptz not null default now());`);
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return sql;
}

// ---------------------------------------------------------------- item A: the tie row

/** The stored row as read on 2026-12-25 05:32Z (id 408996), and a few ordinary graded rows. */
const TIE: GameRow = { id: 408996, subject: "2026_15_BAL_PIT", slot: "line", hit: false, graded_at: "2026-12-20T23:01:38.437587+00:00", outcome: { score: "home 13, away 13", source: "nflverse", winner: null }, detail: { game: "BAL at PIT", line: "PIT -2.5", side: "home", team: "PIT", homeWin: 0.5597945707997065 } };
const won: GameRow = { id: 5, subject: "2026_15_DAL_NYG", slot: "line", hit: true, graded_at: "2026-12-20T23:01:38Z", outcome: { score: "home 20, away 17", source: "nflverse", winner: "home" }, detail: { side: "home" } };

test("the tie rule reaches exactly the one listed row, and the void keeps what was stored", () => {
  assert.deepEqual(scoreOf(TIE.outcome), [13, 13]);
  const plan = tieVoidPlan([TIE, won, { ...won, id: 6, graded_at: null, hit: null, outcome: null }], "2026-12-25T06:00:00.000Z");
  assert.equal(plan.ok, true);
  assert.equal(plan.changes.length, 1);
  const c = plan.changes[0];
  assert.equal(c.id, 408996);
  assert.equal(c.after.hit, null);
  assert.equal(c.after.outcome.tie, true);
  assert.equal(c.after.outcome.reason, "tie: the line's two-way chance leaves ties out");
  const v = c.after.outcome.voided as Record<string, unknown>;
  assert.deepEqual([v.by, v.rule, v.ownerYes], [TIE_VOID.registerId, "2026-12-24-models2-nfl-favourite-tie-void", "2026-12-25"]);
  assert.deepEqual(v.before, { hit: false, outcome: TIE.outcome, gradedAt: TIE.graded_at });
});

test("a level game the amendment does not list is reported and stops the write", () => {
  const other: GameRow = { ...TIE, id: 9, subject: "2026_16_KC_DEN" };
  const plan = tieVoidPlan([TIE, other], "2026-12-25T06:00:00.000Z");
  assert.equal(plan.ok, false);
  assert.deepEqual(plan.unlisted, ["2026_16_KC_DEN"]);
  assert.match(plan.why ?? "", /does not list: 2026_16_KC_DEN/);
});

test("the route: dry changes nothing, write changes the one row once, a second write finds it void", async () => {
  const sql = await memoryDb();
  for (const r of [TIE, won]) {
    await sql.query(`insert into estimates (id, kind, subject, slot, due_at, quoted, detail, graded_at, hit, outcome) values ($1, 'game', $2, $3, now(), 0.56, $4::jsonb, $5::timestamptz, $6, $7::jsonb)`, [r.id, r.subject, r.slot, JSON.stringify(r.detail), r.graded_at, r.hit, JSON.stringify(r.outcome)]);
  }
  const dry = await tieVoidRun(sql, { write: false, now: Date.parse("2026-12-25T06:01:00Z") });
  assert.equal(dry.dry, true);
  assert.equal(dry.found, 1);
  assert.equal(dry.wrote, 0);
  assert.equal(dry.rows[0].before.hit, false);
  assert.equal(dry.rows[0].after.hit, null);
  const [still] = await sql<{ hit: boolean | null }>`select hit from estimates where id = 408996`;
  assert.equal(still.hit, false, "dry writes nothing");
  const w = await tieVoidRun(sql, { write: true, now: Date.parse("2026-12-25T06:02:00Z") });
  assert.equal(w.wrote, 1);
  const [after] = await sql<{ hit: boolean | null; outcome: Record<string, unknown>; graded_at: string }>`select hit, outcome, graded_at::text as graded_at from estimates where id = 408996`;
  assert.equal(after.hit, null);
  assert.equal(after.outcome.tie, true);
  assert.equal((after.outcome.voided as { at: string }).at, "2026-12-25T06:02:00.000Z");
  const [other] = await sql<{ hit: boolean | null }>`select hit from estimates where id = 5`;
  assert.equal(other.hit, true, "no other row is touched");
  const again = await tieVoidRun(sql, { write: true, now: Date.parse("2026-12-25T06:03:00Z") });
  assert.deepEqual([again.found, again.wrote, again.alreadyVoid], [0, 0, [408996]]);
  const [same] = await sql<{ outcome: Record<string, unknown> }>`select outcome from estimates where id = 408996`;
  assert.equal((same.outcome.voided as { at: string }).at, "2026-12-25T06:02:00.000Z", "idempotent: the first void's record stays");
});

test("the route is wired: secret-guarded jobs mode, database window, write only with write=1", () => {
  const jobs = src("../../routes/api/jobs.ts");
  assert.match(jobs, /modeArg === "models3-tie-void"/);
  assert.match(jobs, /tieVoidRun\(sql, \{ write: params\.get\("write"\) === "1"/);
});

// ---------------------------------------------------------------- G1: wx-ens-v1

const city = { shift: 1.2, spread: 2.0, readAt: "2026-12-25T00:00:00Z" };
const day = { rows: [
  { ticker: "T-B57.5", strike: { type: "between", floor: 57, cap: 58 } },
  { ticker: "T-B59.5", strike: { type: "between", floor: 59, cap: 60 } },
  { ticker: "T-T61", strike: { type: "greater", floor: 60, cap: null } },
] };
const at = "2026-12-24T17:30:00Z";
const shifted = (center: number) => ({ center: center - 2, shifted: { v: "wx-fwd-shift-v1", center } });

test("wx-ens-v1: the plain mean of shifted NBM, shifted HRRR and the Weather Service's figure, at our own spread", () => {
  assert.equal(voiceFigure("nbm", shifted(58)), 58);
  assert.equal(voiceFigure("nbm", { center: 56 }), null, "an unshifted voice row does not count");
  assert.equal(voiceFigure("hrrr", { center: 56, shifted: { v: "wx-fwd-shift-v0", center: 58 } }), null, "only the registered shift version");
  assert.equal(voiceFigure("nws", { center: 59 }), 59);
  const r = ensChallenger(city, day, { nbm: { figure: 58, madeAt: at }, hrrr: { figure: 60, madeAt: at }, nws: { figure: 59, madeAt: at } }, Date.parse("2026-12-25T00:10:00Z"));
  assert.equal(r.why, null);
  assert.equal(r.rows.get("T-B59.5")!.centreEns, 59);
  assert.deepEqual(r.rows.get("T-B59.5")!.ensVoices, { nbm: 58, hrrr: 60, nws: 59 });
  const total = [...r.rows.values()].reduce((a, x) => a + x.oursEns, 0);
  assert.ok(total > 0.5 && total < 1, "chances of the listed ranges");
  assert.deepEqual(ensFields(r, "T-B59.5").ensV, "wx-ens-v1");
});

test("wx-ens-v1 is silent, with a reason, on a missing voice, a later row, no correction or voices far apart", () => {
  const ok = { nbm: { figure: 58, madeAt: at }, hrrr: { figure: 60, madeAt: at }, nws: { figure: 59, madeAt: at } };
  const t = Date.parse("2026-12-25T00:10:00Z");
  assert.equal(ensChallenger(city, day, { ...ok, hrrr: undefined }, t).why, "no hrrr figure stored");
  assert.equal(ensChallenger(city, day, { ...ok, nws: { figure: 59, madeAt: "2026-12-25T01:00:00Z" } }, t).why, "nws row written after the write");
  assert.equal(ensChallenger({ ...city, shift: null }, day, ok, t).why, "no station correction");
  assert.equal(ensChallenger({ ...city, readAt: "2026-12-25T01:00:00Z" }, day, ok, t).why, "board read after the write");
  assert.equal(ensChallenger(city, day, { ...ok, hrrr: { figure: 72, madeAt: at } }, t).why, "the voices too far apart");
  const silent = ensFields(ensChallenger(city, day, { ...ok, nbm: undefined }, t), "T-B59.5");
  assert.deepEqual(silent, { oursEns: null, oursEnsWhy: "no nbm figure stored", ensV: "wx-ens-v1" });
});

test("wx-ens-v1's parameters are frozen and it never reads a price", () => {
  assert.deepEqual(models3Params.weather, { registerId: "2026-12-25-models3-weather-voices-ensemble-forward", version: "wx-ens-v1", shiftVersion: "wx-fwd-shift-v1", voices: ["nbm", "hrrr", "nws"], maxApartF: 12 });
  const code = src("./weather-ens.ts");
  assert.doesNotMatch(code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, ""), /crowd|quoted|price/i);
  const ledger = src("../ledger.server.ts");
  assert.match(ledger, /ensChallenger\(city, forecast, ensVoicesFor\(city\.station, forecast\.day\), writeAt\)/);
  assert.match(ledger, /\.\.\.ensFields\(ens, row\.ticker\)/);
});

// ---------------------------------------------------------------- item B: inj-props-late-v1

const kick = Date.parse("2026-12-27T18:00:00Z");
const season = {
  throughWeek: 16,
  pos: { p1: "WR", p2: "WR" },
  reserve: {},
  games: [14, 15, 16].map((week) => ({ week, lines: [
    { pid: "p1", name: "Alpha One", team: "BAL", ra: 0, ry: 0, rtd: 0, tgt: 8, rec: 6, recy: 70, rectd: 0 },
    { pid: "p2", name: "Beta Two", team: "BAL", ra: 0, ry: 0, rtd: 0, tgt: 6, rec: week === 15 ? 5 : 4, recy: 40, rectd: 0 },
  ] })),
};
const report = [{ name: "Alpha One", team: "BAL", pos: "WR", week: 17, status: "Out" }];
const cal = { a: 0, b: 1 } as never;
const game = (when: number, ticker = "KXNFLREC-26DEC27BALPIT-BTWO4"): LateBoardGame => ({ key: "2026-12-27|BALPIT", day: "2026-12-27", label: "BAL at PIT", when: new Date(when).toISOString(), rows: [{ player: "Beta Two", team: "BAL", stat: "rec", threshold: 4, ours: 0.5, ticker, closes: new Date(when + 4 * 3600_000).toISOString() }] });

test("inj-props-late-v1: weak4's frozen rule after the pre-kickoff read, only before each game's one-hour freeze", () => {
  const read = { kind: "pre-kickoff" as const, at: kick - 100 * 60_000 };
  const now = kick - 80 * 60_000;
  const plan = lateRows([game(kick), game(kick + 3.5 * 3600_000, "LATE-GAME"), game(kick - 50 * 60_000, "FROZEN")], kick - 120 * 60_000, season as never, report, read, kick, cal, now);
  assert.equal(plan.day, "2026-12-27");
  assert.deepEqual(plan.rows.map((r) => r.ticker).sort(), ["KXNFLREC-26DEC27BALPIT-BTWO4", "LATE-GAME"], "the game 30 minutes from kickoff is past its freeze");
  const same = injuryChallenger([{ key: "2026-12-27|BALPIT", rows: [{ player: "Beta Two", team: "BAL", stat: "rec", threshold: 4, ours: 0.5, ticker: "X" }] }], season as never, report, read.at, cal);
  assert.equal(plan.rows[0].oursLate, same.get("X")!.oursInj, "the same frozen rule as inj-props-v1");
  assert.ok(plan.rows[0].oursLate > 0.5, "a listed-out teammate with more catches raises his chance");
  assert.equal(plan.rows[0].detail.changed, true);
  assert.deepEqual(plan.rows[0].detail.reportRead, { kind: "pre-kickoff", at: new Date(read.at).toISOString() });
});

test("inj-props-late-v1 is silent before the game day's read and on another day's read", () => {
  const now = kick - 80 * 60_000;
  assert.equal(lateRows([game(kick)], 0, season as never, report, { kind: "core", at: now - 3600_000 }, kick, cal, now).why, "no pre-kickoff read stored");
  assert.equal(lateRows([game(kick)], 0, season as never, report, { kind: "pre-kickoff", at: kick - 26 * 3600_000 }, kick, cal, now).why, "the pre-kickoff read is not this game day's");
  assert.equal(nyDate(Date.parse("2026-12-28T01:20:00Z")), "2026-12-27", "a night game is the same New York day");
});

test("inj-props-late-v1's parameters are frozen beside weak4's, and it never reads a price", () => {
  assert.deepEqual(models3Params.propsLate, { registerId: "2026-12-25-models3-props-injury-late-forward", version: "inj-props-late-v1", baseVersion: weak4ChallengerParams.props.version, freezeMs: 3_600_000, minDiff: weak4ChallengerParams.props.minDiff });
  const code = src("./props-late.ts") + src("./props-late.server.ts");
  assert.doesNotMatch(code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, ""), /\.crowd\b|yes_bid|yes_ask/);
  const inj = src("../nfl-injury.server.ts");
  assert.match(inj, /writePropsLate\(sql, \{ now \}\)/);
  assert.match(inj, /gradePropsLate\(sql, now\)/);
});

test("the late write: once per ticker and game day; graded from the ticker's crowd row, void when void", async () => {
  const sql = await memoryDb();
  const read = kick - 100 * 60_000;
  await sql.query(`insert into kv (key, value) values ('nfl-desk-core', $1::jsonb), ('page:props', $2::jsonb)`, [
    JSON.stringify({ at: read - 4 * 3600_000, data: { report }, preKickoff: { at: read, kickoff: kick, changed: 2, week: 17 } }),
    JSON.stringify({ v: 1, at: read - 600_000, refreshMs: 600_000, data: { games: [game(kick)] } }),
  ]);
  const deps = { now: kick - 85 * 60_000, season: async () => season as never, cal };
  assert.match(await writePropsLate(sql, deps), /props late 2026-12-27: wrote 1 of 1 \(1 differ from ours\)/);
  assert.match(await writePropsLate(sql, { ...deps, now: kick - 75 * 60_000 }), /wrote 0 of 1/);
  const [row] = await sql<{ quoted: number; slot: string; detail: Record<string, unknown> }>`select quoted, slot, detail from estimates where kind = ${LATE_KIND}`;
  assert.equal(row.slot, "2026-12-27");
  assert.equal(row.detail.v, "inj-props-late-v1");
  assert.equal(row.quoted, row.detail.oursLate, "quoted is our own chance, never a price");
  assert.equal(await gradePropsLate(sql, kick + 7 * 3600_000), "", "no graded crowd row yet: nothing graded");
  await sql.query(`insert into estimates (kind, subject, slot, due_at, quoted, detail, graded_at, hit, outcome) values ('crowd', 'KXNFLREC-26DEC27BALPIT-BTWO4', '2026-12-27', now(), 0.55, '{}'::jsonb, now(), true, '{"result":"yes"}'::jsonb)`);
  assert.equal(await gradePropsLate(sql, kick + 7 * 3600_000), "; props late graded 1");
  const [g] = await sql<{ hit: boolean; outcome: Record<string, unknown> }>`select hit, outcome from estimates where kind = ${LATE_KIND}`;
  assert.equal(g.hit, true);
  assert.equal(g.outcome.from, "crowd");
});

test("no late row without the game day's read", async () => {
  const sql = await memoryDb();
  await sql.query(`insert into kv (key, value) values ('nfl-desk-core', $1::jsonb)`, [JSON.stringify({ at: kick - 3 * 3600_000, data: { report } })]);
  assert.equal(await writePropsLate(sql, { now: kick - 85 * 60_000, season: async () => season as never, cal }), "");
  const [n] = await sql<{ n: number }>`select count(*)::int as n from estimates`;
  assert.equal(n.n, 0);
});

// ---------------------------------------------------------------- the round's read-only check

test("the check route reads only: the tie plan, buy grade sessions, spark and swing misses with the runs' own notes", async () => {
  const { models3Check, swingNotes } = await import("./check.server.ts");
  assert.deepEqual(swingNotes([{ at: "2026-12-17T10:00Z", note: "scan ok · swing candidates 2026-12-16: 120 charts read, 80 to go; reads paused: yahoo · x" }, { at: "2026-12-17T13:30Z", note: "swing candidates 2026-12-16: 0 of 0 read stocks qualify" }]), { "2026-12-16": { at: "2026-12-17T13:30Z", note: "swing candidates 2026-12-16: 0 of 0 read stocks qualify" } });
  const sql = await memoryDb();
  await sql.query(`create table closes_daily (symbol text, day date, close float8)`);
  await sql.query(`create table collector_runs (id bigserial primary key, at timestamptz not null default now(), ok boolean, ms int, note text)`);
  await sql.query(`insert into closes_daily values ('SPY', '2026-12-24', 1)`);
  await sql.query(`insert into collector_runs (note) values ('swing candidates 2026-12-23: 0 of 0 read stocks qualify')`);
  const ins = (kind: string, slot: string, detail: unknown) => sql.query(`insert into estimates (kind, subject, slot, due_at, detail) values ($1, $2, $3, now(), $4::jsonb)`, [kind, kind.startsWith("explosive") || kind.startsWith("screener") ? "stocks" : "day", slot, JSON.stringify(detail)]);
  await ins("screener4-best-day", "2026-12-22", {});
  await ins("screener3-opps-day", "2026-12-21", {});
  await ins("explosive-top-day", "2026-12-22", { n: 52 });
  await ins("explosive-top-day", "2026-12-24", { n: 142 });
  await ins("explosive-spark-day", "2026-12-24", { n: 142 });
  await ins("swing-setups-day", "2026-12-23", {});
  const before = await sql<{ n: number }>`select count(*)::int as n from estimates`;
  const out = await models3Check(sql, Date.parse("2026-12-25T06:00:00Z"));
  assert.deepEqual(out.buys.bestBuys5[0], { day: "2026-12-22", writtenAt: out.buys.bestBuys5[0].writtenAt, gradeSession: "2026-12-30", closeStored: false, graded: false });
  assert.equal(out.buys.opportunities20[0].gradeSession, "2027-01-21");
  assert.deepEqual(out.misses.sparkMissing, [{ day: "2026-12-22", boardNames: 52 }]);
  assert.equal(out.misses.swing2Missing[0].day, "2026-12-23");
  assert.match(out.misses.swing2Missing[0].lastNote!.note, /0 of 0 read stocks qualify/);
  assert.equal(out.tieVoid.found, 0);
  const after = await sql<{ n: number }>`select count(*)::int as n from estimates`;
  assert.equal(after[0].n, before[0].n, "nothing written");
});

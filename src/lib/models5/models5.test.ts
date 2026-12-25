// models5 (prediction models audit, round 5 of 40, 2026-12-25): inj-props-v2, weak4's Props injury rule with the
// week being played read per team (register 2026-12-25-models5-props-injury-team-week-forward), at the daily crowd
// write and at models3's late write; and the round's read-only check. An in-memory Postgres; no network.
import { closeAfter } from "../test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Sql } from "../db.ts";
import { injuryChallenger } from "../weak4/props-injury.ts";
import { weak4ChallengerParams } from "../weak4/challengers-params.ts";
import { lateRows, type LateBoardGame } from "../models3/props-late.ts";
import { gradePropsLate, writePropsLate, LATE_KIND } from "../models3/props-late.server.ts";
import { gradePropsLateV2, writePropsLateV2, LATE2_KIND } from "./late.server.ts";
import { models3Params } from "../models3/params.ts";
import { injuryChallengerTeamWeek, lastWeekByTeam, teamKey, teamWeekReport } from "./team-week.ts";
import { lateRowsTeamWeek } from "./late.ts";
import { models5Params } from "./params.ts";
import { repeatPairs } from "./check.server.ts";

globalThis.fetch = (async (input: unknown) => {
  throw new Error(`no network in this test (asked ${String(input)})`);
}) as typeof fetch;

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const code = (p: string) => src(p).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
const P = models5Params.propsInjTeamWeek;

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

// The 2026-12-25 shape: week 16's first game (DEN at LA, Thursday) is in the record, so throughWeek is 16, while BAL
// and PIT play week 16 on Sunday 12-27; the stored report is each team's week-16 report.
const kick = Date.parse("2026-12-27T18:00:00Z");
const ln = (pid: string, name: string, team: string, rec: number, recy: number) => ({ pid, name, team, ra: 0, ry: 0, rtd: 0, tgt: 8, rec, recy, rectd: 0 });
const season = {
  throughWeek: 16,
  pos: { p1: "WR", p2: "WR", d1: "WR" },
  reserve: {},
  games: [
    ...[13, 14, 15].map((week) => ({ week, lines: [ln("p1", "Alpha One", "BAL", 6, 70), ln("p2", "Beta Two", "BAL", week === 15 ? 5 : 4, 40), ln("d1", "Den One", "DEN", 5, 60)] })),
    { week: 16, lines: [ln("d1", "Den One", "DEN", 5, 60), ln("x1", "Ram One", "LA", 3, 30)] },
  ],
};
const report = [
  { name: "Alpha One", team: "BAL", pos: "WR", week: 16, status: "Out" },
  { name: "Den One", team: "DEN", pos: "WR", week: 16, status: "Questionable" },
];
const cal = { a: 0, b: 1 } as never;
const row = { player: "Beta Two", team: "BAL", stat: "rec" as const, threshold: 4, ours: 0.5, ticker: "KXNFLREC-26DEC27BALPIT-BTWO4" };

test("each team's last finished week, with the two spellings of a team as one", () => {
  assert.deepEqual(Object.fromEntries(lastWeekByTeam(season as never)), { BAL: 15, DEN: 16, LA: 16 });
  assert.equal(teamKey("LAR"), teamKey("LA"));
  assert.equal(teamKey(" jax "), teamKey("JAC"));
  assert.deepEqual(teamWeekReport(season as never, [...report, { name: "Ram Two", team: "LAR", pos: "WR", week: 16, status: "Out" }]).map((r) => r.name), ["Alpha One"], "DEN and LA have played week 16: their week-16 lines are last week's news");
  assert.deepEqual(teamWeekReport(season as never, [{ name: "Old", team: "BAL", pos: "WR", week: 15, status: "Out" }]), [], "a report of a week the team has finished never counts");
});

test("inj-props-v1 goes silent on the weekend once the week's first game is in; inj-props-v2 speaks", () => {
  const games = [{ key: "2026-12-27|BALPIT", rows: [row] }];
  assert.equal(injuryChallenger(games, season as never, report, kick - 86400_000, cal).size, 0, "the defect: league-wide throughWeek 16 drops every week-16 line");
  const v2 = injuryChallengerTeamWeek(games, season as never, report, kick - 86400_000, cal);
  assert.equal(v2.get(row.ticker)!.injWhy, "1 teammate out");
  assert.ok(v2.get(row.ticker)!.oursInj > 0.5, "a listed-out teammate with more catches raises his chance");
  // Before the week's first game (throughWeek 15, no week-16 game in) the two agree exactly.
  const before = { ...season, throughWeek: 15, games: season.games.filter((g) => g.week < 16) };
  assert.deepEqual(injuryChallengerTeamWeek(games, before as never, report, kick - 86400_000, cal), injuryChallenger(games, before as never, report, kick - 86400_000, cal));
});

test("inj-props-late-v2: models3's late timing with the team week; v1's late plan is empty on the same day", () => {
  const read = { kind: "pre-kickoff" as const, at: kick - 100 * 60_000 };
  const g: LateBoardGame = { key: "2026-12-27|BALPIT", day: "2026-12-27", label: "BAL at PIT", when: new Date(kick).toISOString(), rows: [{ ...row, closes: new Date(kick + 4 * 3600_000).toISOString() }] };
  const v1 = lateRows([g], kick - 120 * 60_000, season as never, report, read, kick, cal, kick - 80 * 60_000);
  assert.deepEqual([v1.rows.length, v1.why], [0, "no line with a usable report"]);
  const v2 = lateRowsTeamWeek([g], kick - 120 * 60_000, season as never, report, read, kick, cal, kick - 80 * 60_000);
  assert.equal(v2.rows.length, 1);
  assert.deepEqual([v2.rows[0].detail.v, v2.rows[0].detail.registerId, v2.rows[0].detail.baseVersion], [P.lateVersion, P.registerId, P.version]);
  assert.equal(v2.rows[0].detail.changed, true);
});

test("the late write stores v2 rows in their own kind, once each, and grades them; inj-props-late-v1 is untouched", async () => {
  const sql = await memoryDb();
  const read = kick - 100 * 60_000;
  const g = { key: "2026-12-27|BALPIT", day: "2026-12-27", label: "BAL at PIT", when: new Date(kick).toISOString(), rows: [{ ...row, closes: new Date(kick + 4 * 3600_000).toISOString() }] };
  await sql.query(`insert into kv (key, value) values ('nfl-desk-core', $1::jsonb), ('page:props', $2::jsonb)`, [
    JSON.stringify({ at: read - 4 * 3600_000, data: { report }, preKickoff: { at: read, kickoff: kick, changed: 2, week: 16 } }),
    JSON.stringify({ v: 1, at: read - 600_000, refreshMs: 600_000, data: { games: [g] } }),
  ]);
  const deps = { now: kick - 85 * 60_000, season: async () => season as never, cal };
  assert.equal(await writePropsLate(sql, deps), "props late: no line with a usable report", "the defect: v1 is silent on the game day");
  assert.equal(await writePropsLateV2(sql, deps), "props late v2 2026-12-27: wrote 1 of 1 (1 differ from ours)");
  assert.match(await writePropsLateV2(sql, { ...deps, now: kick - 75 * 60_000 }), /props late v2 2026-12-27: wrote 0 of 1/);
  const rows = await sql<{ kind: string; quoted: number; detail: Record<string, unknown> }>`select kind, quoted, detail from estimates order by kind`;
  assert.deepEqual(rows.map((r) => r.kind), [LATE2_KIND]);
  assert.equal(LATE2_KIND, P.lateKind);
  assert.equal(rows[0].quoted, rows[0].detail.oursLate, "quoted is our own chance, never a price");
  assert.equal(rows[0].detail.v, P.lateVersion);
  await sql.query(`insert into estimates (kind, subject, slot, due_at, quoted, detail) values ($1, 'V1-ROW', '2026-12-27', $2::timestamptz, 0.5, '{}'::jsonb)`, [LATE_KIND, new Date(kick).toISOString()]);
  await sql.query(`insert into estimates (kind, subject, slot, due_at, quoted, detail, graded_at, hit, outcome) values ('crowd', $1, '2026-12-27', now(), 0.55, '{}'::jsonb, now(), true, '{"result":"yes"}'::jsonb), ('crowd', 'V1-ROW', '2026-12-27', now(), 0.4, '{}'::jsonb, now(), false, '{"result":"no"}'::jsonb)`, [row.ticker]);
  assert.equal(await gradePropsLateV2(sql, kick + 7 * 3600_000), "; props late v2 graded 1");
  assert.equal(await gradePropsLateV2(sql, kick + 8 * 3600_000), "", "graded once");
  const got = await sql<{ kind: string; graded: boolean; hit: boolean | null }>`select kind, graded_at is not null as graded, hit from estimates where kind <> 'crowd' order by kind`;
  assert.deepEqual(got.map((r) => [r.kind, r.graded, r.hit]), [[LATE_KIND, false, null], [LATE2_KIND, true, true]], "v1's row is left to v1's own grader");
});

test("no v2 late row without the game day's read", async () => {
  const sql = await memoryDb();
  await sql.query(`insert into kv (key, value) values ('nfl-desk-core', $1::jsonb)`, [JSON.stringify({ at: kick - 3 * 3600_000, data: { report } })]);
  assert.equal(await writePropsLateV2(sql, { now: kick - 85 * 60_000, season: async () => season as never, cal }), "");
});

test("the daily crowd write carries inj-props-v2 beside inj-props-v1, which is unchanged", () => {
  const ledger = code("../ledger.server.ts");
  assert.match(ledger, /injuryChallenger\(props\.games, season, report, injAt, propsResults\.calibration\)/, "inj-props-v1 as registered");
  assert.match(ledger, /injuryChallengerTeamWeek\(props\.games, season, report, injAt, propsResults\.calibration\)/);
  assert.match(ledger, /\.\.\.inj2Fields\(inj2, row\.ticker\)/);
  const inj = code("../nfl-injury.server.ts");
  assert.match(inj, /writePropsLate\(sql, \{ now \}\)[\s\S]{0,400}writePropsLateV2\(sql, \{ now \}\)/, "v2 written right after v1");
  assert.match(inj, /gradePropsLate\(sql, now\)[\s\S]{0,400}gradePropsLateV2\(sql, now\)/);
});

test("the frozen versions are untouched and nothing here reads a price", () => {
  assert.deepEqual(models3Params.propsLate.version, "inj-props-late-v1");
  assert.equal(weak4ChallengerParams.props.version, "inj-props-v1");
  assert.match(src("../weak4/props-injury.ts"), /report\.filter\(\(r\) => r\.week >= season\.throughWeek \+ 1\)/, "inj-props-v1's own week test stays as registered");
  assert.deepEqual(P, { registerId: "2026-12-25-models5-props-injury-team-week-forward", version: "inj-props-v2", lateVersion: "inj-props-late-v2", lateKind: "props-inj-late2", baseVersion: "inj-props-v1", minDiff: weak4ChallengerParams.props.minDiff });
  const all = code("./team-week.ts") + code("./late.ts") + code("./late.server.ts");
  assert.doesNotMatch(all, /\.crowd\b|yes_bid|yes_ask/);
  const reg = JSON.parse(src("../../../research/register.json")) as { entries: Array<{ id: string; registeredAt: string }> };
  assert.ok(reg.entries.some((e) => e.id === P.registerId), "registered before the code");
});

test("repeat pairs: a chance carried unchanged to the next due day is counted on that row's write day", () => {
  const r = (made: string, due: string, label: string, ours: number | null) => ({ made, due, label, ours });
  const out = repeatPairs([
    r("2026-12-15T00:08:00", "2026-12-16", "A 4+ rec", 0.4), r("2026-12-15T06:00:00", "2026-12-16", "A 4+ rec", 0.45),
    r("2026-12-22T00:08:00", "2026-12-23", "A 4+ rec", 0.4), r("2026-12-29T00:08:00", "2026-12-30", "A 4+ rec", 0.42),
    r("2026-12-22T00:08:00", "2026-12-23", "B 50+ recyds", null),
  ]);
  assert.deepEqual(out, [{ day: "2026-12-22", pairs: 1, identical: 1 }, { day: "2026-12-29", pairs: 1, identical: 0 }]);
});

test("the check route counts only, writes nothing, and is wired inside the database window", async () => {
  const sql = await memoryDb();
  const ins = (kind: string, subject: string, slot: string, made: string, detail: unknown, graded: string | null = null) =>
    sql.query(`insert into estimates (kind, subject, slot, made_at, due_at, detail, graded_at) values ($1, $2, $3, $4, '2026-12-28T00:00:00Z', $5::jsonb, $6)`, [kind, subject, slot, made, JSON.stringify(detail), graded]);
  await ins("crowd", "P-1", "2026-12-25", "2026-12-25T07:03:00Z", { group: "Props", label: "A 4+ rec", ours: 0.4, throughWeek: 16, seasonAt: "2026-12-25T06:31:41Z", seasonFrom: "database", oursInj: null, oursInj2: 0.43 });
  await ins("crowd", "P-2", "2026-12-25", "2026-12-25T00:03:00Z", { group: "Props", label: "B 50+ recyds", ours: 0.5, throughWeek: 15, seasonAt: "2026-12-24T17:46:47Z", seasonFrom: "database", oursInj: 0.5 }, "2026-12-26T05:00:00Z");
  await ins("crowd", "W-1", "2026-12-26", "2026-12-26T00:08:00Z", { group: "Weather", oursNws: 0.2, oursEns: null, oursEnsWhy: "no nbm figure stored", oursObs: 0.1, obsTrail: { v: "wx-obs-trail-v1" } });
  await ins(P.lateKind, "P-1", "2026-12-27", "2026-12-27T16:15:00Z", { changed: true });
  const before = await sql<{ n: number }>`select count(*)::int as n from estimates`;
  const { models5Check } = await import("./check.server.ts");
  const out = await models5Check(sql, Date.parse("2026-12-27T17:00:00Z"));
  assert.deepEqual(out.propsSeason.byDay, [{ day: "2026-12-25", rows: 2, fromDatabase: 2, fromFile: 0, unstamped: 0, week: 16, maxAgeH: 6.3 }]);
  assert.deepEqual(out.injury.byDay, [{ day: "2026-12-25", rows: 2, v1: 1, v2: 1, v2Only: 1, differ: 0 }]);
  assert.deepEqual(out.injury.late, [{ kind: P.lateKind, slot: "2026-12-27", rows: 1, changed: 1, graded: 0 }]);
  assert.deepEqual(out.recal.byStat, [{ stat: "rec", rows: 1, graded: 0 }, { stat: "recyds", rows: 1, graded: 1 }]);
  assert.deepEqual(out.weather.byDay, [{ day: "2026-12-26", rows: 1, nws: 1, ens: 0, obs: 1, trail: 1 }]);
  assert.deepEqual(out.weather.silent, [{ field: "ens", why: "no nbm figure stored", n: 1 }]);
  assert.doesNotMatch(code("./check.server.ts"), /\bhit\b|outcome|insert into|update estimates/i);
  const after = await sql<{ n: number }>`select count(*)::int as n from estimates`;
  assert.equal(after[0].n, before[0].n);
  assert.match(src("../../routes/api/jobs.ts"), /modeArg === "models5-check"[\s\S]{0,400}tickWindowOpen/);
});

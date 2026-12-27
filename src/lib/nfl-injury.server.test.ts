// The injury section's collector step, forward record, grading and page view against an in-memory Postgres with
// every migration applied and a fake github.com. No network.
//   node --experimental-strip-types --test src/lib/nfl-injury.server.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import { aliasImports, migratedDb } from "./test-pglite.ts";
import type { Sql } from "./db.ts";
import type { GameLine, TeamHistory, UsageHistory } from "./outside/nflverse-history.ts";

aliasImports();
const { collectNflInjury, gradeNflInjury, loadInjuryView, githubPaused, reserveSink, HISTORY_KEY, RESERVE_KEY, TRAIL_KEY, lastKey } = await import("./nfl-injury.server.ts");
const { INJ_KIND } = await import("./nfl-injury.ts");

const put = (sql: Sql, key: string, value: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value`;
const kv = async <T,>(sql: Sql, key: string): Promise<T | null> => {
  const [r] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return r ? ((typeof r.value === "string" ? JSON.parse(r.value) : r.value) as T) : null;
};

const KICK = Date.parse("2026-12-14T18:00:00Z");
const NOW = KICK - 2 * 86400_000;
const players = { a: { name: "Al Alpha", pos: "WR" }, b: { name: "Bo Beta", pos: "WR" }, t: { name: "Ty End", pos: "TE" }, r: { name: "Ray Back", pos: "RB" } } as const;
const withA: Record<string, GameLine> = { a: [0.9, 10, 0], b: [0.7, 5, 0], t: [0.8, 3, 0], r: [0.6, 2, 18] };
const week = (w: number, p: Record<string, GameLine>) => ({ w, s: true, tgt: Object.values(p).reduce((x, l) => x + l[1], 0), car: Object.values(p).reduce((x, l) => x + l[2], 0), p });
const kcTable = (extra: Array<Record<string, GameLine>> = []): TeamHistory => ({ players: { ...players }, weeks: [...Array.from({ length: 13 }, (_, i) => week(i + 1, withA)), ...extra.map((p, i) => week(14 + i, p))] });
const history = (t: TeamHistory, through = 13): UsageHistory => ({ season: 2026, throughWeek: through, snapWeek: through, teams: { KC: t }, others: {} });
const core = {
  season: 2026, week: 14, lastPlayedWeek: 13, teams: [], results: [], depthAt: "2026-12-12", injuryWeek: 14, leftOut: [], firstSpread: {},
  moved: { week: 13, elo: [], epa: [], lines: [], qb: [], injuries: [] },
  matchups: [{ id: "2026_14_DEN_KC", season: 2026, week: 14, kickoff: KICK, played: false, home: { team: "KC" }, away: { team: "DEN" } }],
  report: [
    { id: "a", name: "Al Alpha", team: "KC", pos: "WR", week: 14, status: "Out", practice: "Did Not Participate In Practice", injury: "Hamstring" },
    { id: "x", name: "Lin Man", team: "KC", pos: "T", week: 14, status: "", practice: "Full Participation in Practice", injury: "Rest" },
  ],
  chart: { KC: { WR: [{ id: "a", name: "Al Alpha" }, { id: "b", name: "Bo Beta" }], TE: [{ id: "t", name: "Ty End" }], RB: [{ id: "r", name: "Ray Back" }] } },
};
const ROSTER = gzipSync(Buffer.from([
  "season,team,position,status,full_name,gsis_id,week,status_description_abbr",
  "2026,KC,WR,RES,Old Wideout,w9,12,R01",
  "2026,KC,RB,RES,Hurt Back,r9,13,R01",
  "2026,KC,TE,ACT,Ty End,t,13,A01",
  "2026,DEN,QB,RES,Bench Arm,q9,13,R04",
  "2026,DEN,WR,RES,Gone Guy,g9,13,R02",
].join("\n")));

function fakeGithub(answer: (url: string) => Response) {
  const asked: string[] = [];
  return { asked, fetch: async (url: string) => (asked.push(url), answer(url)) };
}
const gz = (b: Buffer) => new Response(new Uint8Array(b), { status: 200, headers: { "content-type": "application/octet-stream" } });

async function seeded(): Promise<Sql> {
  const sql = await migratedDb();
  await put(sql, "nfl-desk-core", { at: NOW - 3600_000, data: core });
  await put(sql, HISTORY_KEY, { at: NOW - 3600_000, history: history(kcTable()) });
  return sql;
}

test("the reserve sink keeps the newest week's IR, PUP and NFI rows only", () => {
  const got = { week: 0, rows: [] as Array<{ code: string; name: string }> };
  const sink = reserveSink(got as never);
  const rows = ["season,team,position,status,full_name,gsis_id,week,status_description_abbr", "2026,KC,WR,RES,Old,w9,12,R01", "2026,KC,RB,RES,Hurt,r9,13,R01", "2026,DEN,QB,RES,Pup,q9,13,R04", "2026,DEN,WR,RES,Retired,g9,13,R02"].map((l) => l.split(","));
  const handler = sink((name) => rows[0].indexOf(name));
  for (const r of rows.slice(1)) handler(r);
  assert.equal(got.week, 13);
  assert.deepEqual(got.rows.map((r) => [r.name, r.code]), [["Hurt", "R01"], ["Pup", "R04"]]);
});

test("collector: reads the reserve list and last season once, keeps the trail, writes the listed starter's case; frozen in the last hour", async () => {
  const sql = await seeded();
  const gh = fakeGithub((url) => (url.includes("roster_weekly") ? gz(ROSTER) : new Response("", { status: 404 })));
  const note = await collectNflInjury(sql, { now: NOW, fetch: gh.fetch, force: true, usage: async () => null });
  assert.match(note, /nfl injury week 14: 1 starter cases on the board, wrote 1 of 1 due/);
  assert.match(note, /reserve list week 13: 2 players/);
  assert.match(note, /last season's table: no 2025 files/);
  assert.deepEqual(gh.asked.map((u) => u.split("/").pop()), ["roster_weekly_2026.csv.gz", "stats_player_week_2025.csv.gz"]);
  const reserve = await kv<{ week: number; rows: Array<{ name: string }> }>(sql, RESERVE_KEY);
  assert.deepEqual(reserve!.rows.map((r) => r.name), ["Hurt Back", "Bench Arm"]);
  assert.equal((await kv<{ missing?: boolean }>(sql, lastKey(2025)))?.missing, true);
  const trail = await kv<{ trail: Record<string, unknown[]> }>(sql, TRAIL_KEY);
  assert.deepEqual(trail!.trail["14|KC|a"], [{ d: "2026-12-12", p: "DNP", s: "Out" }]);
  assert.match(note, /practice status: 2 new/);
  const practice = await sql<{ player_key: string; practice: string; status: string }>`select player_key, practice, status from nfl_practice_status order by player_key`;
  assert.deepEqual(practice, [{ player_key: "a", practice: "DNP", status: "Out" }, { player_key: "x", practice: "Full", status: "" }], "the read's practice words are kept (bp9)");
  const rows = await sql<{ subject: string; slot: string; due_at: string; detail: { top: string; depthNext: string; starter: { status: string }; list: Array<{ key: string; basis: string }> } }>`select subject, slot, due_at::text as due_at, detail from estimates where kind = ${INJ_KIND}`;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].subject, "2026|14|KC|a");
  assert.equal(rows[0].detail.starter.status, "Out");
  assert.equal(rows[0].detail.depthNext, "b");
  assert.deepEqual(rows[0].detail.list.map((e) => [e.key, e.basis]), [["b", "depth chart only"], ["t", "depth chart only"]], "WR out: the next WR, then the tight end (a back is not in a receiver's group)");

  // A second turn a day later asks github.com nothing (reserve inside 20 hours is false here: 24 h later it is due again).
  const again = await collectNflInjury(sql, { now: NOW + 3600_000, fetch: gh.fetch, force: true, usage: async () => null });
  assert.match(again, /wrote 1 of 1 due/);
  assert.equal(gh.asked.length, 2, "reserve read under 20 hours ago; last season marked missing");
  // Inside the last hour before kickoff the row is frozen.
  const late = await collectNflInjury(sql, { now: KICK - 30 * 60_000, fetch: gh.fetch, force: true, usage: async () => null });
  assert.match(late, /wrote 0 of 0 due/);
  await sql`update kv set value = jsonb_set(value, '{data,report,0,status}', '"Questionable"') where key = 'nfl-desk-core'`;
  const frozen = await collectNflInjury(sql, { now: KICK - 50 * 60_000, fetch: gh.fetch, force: true, usage: async () => null });
  assert.match(frozen, /wrote 0 of 0 due/);
  const [kept] = await sql<{ detail: { starter: { status: string } } }>`select detail from estimates where kind = ${INJ_KIND}`;
  assert.equal(kept.detail.starter.status, "Out");
});

test("a refusal pauses github.com for a day for this step and the NFL desk's loaders", async () => {
  const sql = await seeded();
  const gh = fakeGithub(() => new Response("", { status: 429 }));
  const note = await collectNflInjury(sql, { now: NOW, fetch: gh.fetch, force: true, usage: async () => null });
  assert.match(note, /reserve list paused for a day: github.com refused \(429\)/);
  assert.equal(gh.asked.length, 1, "nothing after the refusal");
  assert.equal(await githubPaused(sql, NOW + 3600_000), true);
  const next = await collectNflInjury(sql, { now: NOW + 2 * 3600_000, fetch: gh.fetch, force: true, usage: async () => null });
  assert.equal(gh.asked.length, 1, "no request while paused");
  assert.match(next, /github.com is paused after a refusal/);
  const { loadNflCore } = await import("./nfl-data.server.ts");
  let asked = 0;
  const desk = await loadNflCore(NOW + 7 * 3600_000, { sql, fetch: async () => (asked++, new Response("", { status: 200 })) });
  assert.equal(asked, 0, "the desk's own loader respects the pause");
  assert.match(desk.note ?? "", /turned a request down/);
});

test("grading from the stored table, the tally and the page view", async () => {
  const sql = await seeded();
  const gh = fakeGithub((url) => (url.includes("roster_weekly") ? gz(ROSTER) : new Response("", { status: 404 })));
  await collectNflInjury(sql, { now: NOW, fetch: gh.fetch, force: true, usage: async () => null });
  const due = KICK + 36 * 3600_000;
  assert.equal(await gradeNflInjury(sql, KICK + 3600_000), "grade nfl injury: nothing due");
  assert.equal(await gradeNflInjury(sql, due + 60_000), "grade nfl injury: 0 graded of 1 due", "week 14 not stored yet");
  // Week 14 lands: Al Alpha sat; Bo Beta took 11 of 22 targets plus carries... (b 11 tgt; t 4; r 3 tgt + 18 car -> 18 tgt + 18 car = 36).
  const kc14 = history(kcTable([{ b: [0.95, 11, 0], t: [0.85, 4, 0], r: [0.6, 3, 18] }]), 14);
  await put(sql, HISTORY_KEY, { at: due, history: kc14 });
  // graderfix 2026-12-09: KC's week is in but the other team of the game (DEN) is not: the table is half-updated, wait.
  assert.equal(await gradeNflInjury(sql, due + 90_000), "grade nfl injury: 0 graded of 1 due");
  await put(sql, HISTORY_KEY, { at: due, history: { ...kc14, teams: { ...kc14.teams, DEN: { players: { d: { name: "Dee Wide", pos: "WR" } }, weeks: [week(14, { d: [0.9, 8, 0] })] } } } });
  assert.equal(await gradeNflInjury(sql, due + 120_000), "grade nfl injury: 1 graded of 1 due");
  const [row] = await sql<{ outcome: { kind: string; d: number | null; e: number | null; actual: Record<string, { opp: number }> } }>`select outcome from estimates where kind = ${INJ_KIND}`;
  assert.equal(row.outcome.kind, "case");
  assert.ok(Math.abs(row.outcome.actual.b.opp - 11 / 36) < 1e-9);
  assert.equal(row.outcome.d, null, "top-ranked is the depth chart's next man");
  assert.ok(row.outcome.e != null);
  const view = await loadInjuryView(sql, NOW);
  assert.equal(view.week, 14);
  const kc = view.teams.find((t) => t.team === "KC")!;
  assert.deepEqual(kc.rows.map((r) => [r.name, r.reserve ?? r.status]), [["Al Alpha", "Out"], ["Lin Man", ""]], "Hurt Back is on IR but played no game this season, so he is not listed");
  assert.equal(kc.cases.length, 1);
  assert.equal(view.tally.written, 1);
  assert.equal(view.tally.cases, 1);
  assert.equal(view.tally.a.agree, 1);
  assert.equal(view.reserveWeek, 13);
  assert.equal(view.paused, false);
});

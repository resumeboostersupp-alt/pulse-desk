// src6 (free sources round 6 of 10, 2026-12-26; register 2026-12-26-src6-props-exam-injury-site-read): the props gate's
// exam weeks' injury lists read by the site itself. A hand-made file of nflverse's injuries shape (the columns the
// season file carries; the names are made up), an in-memory Postgres with every migration and a fake github.com.
//   node --experimental-strip-types --test src/lib/src6/src6.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import type { Sql } from "../db.ts";

aliasImports();
const ex = await import("./exam-injuries.ts");
const srv = await import("./exam-injuries.server.ts");
const { rowsOfText } = await import("../nfl-data.ts");

const HEAD = "season,game_type,team,week,gsis_id,position,full_name,first_name,last_name,report_primary_injury,report_secondary_injury,report_status,practice_primary_injury,practice_secondary_injury,practice_status,date_modified";
const row = (season: number, type: string, team: string, week: number, name: string, status: string) => `${season},${type},${team},${week},00-1,WR,${name},A,B,Knee,,${status},Knee,,Did Not Participate In Practice,2026-12-20T00:00:00Z`;
const FILE_ROWS = [
  row(2026, "REG", "KC", 12, "Old Week", "Out"),
  row(2026, "REG", "KC", 13, "Zed Zulu", "Out"),
  row(2026, "REG", "KC", 13, "Abe Able", "Doubtful"),
  row(2026, "REG", "KC", 13, "Que Quest", "Questionable"),
  row(2026, "REG", "LA", 13, "Ram Runner", "Out"),
  row(2026, "REG", "WAS", 14, "Com Mander", "Out"),
  row(2026, "REG", "DEN", 14, "Bron Co", " Out "),
  row(2026, "REG", "DEN", 15, "Fit Guy", ""),
  row(2026, "REG", "BUF", 16, "Bill Snow", "Out"),
  row(2026, "POST", "BUF", 19, "Play Off", "Out"),
  row(2025, "REG", "KC", 13, "Last Year", "Out"),
];
const csv = (rows: string[]) => [HEAD, ...rows].join("\n");
const gz = (text: string, headers: Record<string, string> = {}) => new Response(new Uint8Array(gzipSync(Buffer.from(text))), { status: 200, headers: { "content-type": "application/octet-stream", "last-modified": "Sat, 26 Dec 2026 07:05:00 GMT", ...headers } });

const parse = (text: string) => {
  const read = { rowsByWeek: {} as Record<string, number>, lists: {} as Record<string, Array<{ name: string; status: string }>> };
  rowsOfText(text, ex.examSink(read));
  return read;
};

test("the sink keeps 2026 regular-season weeks 13 to 18, Out or Doubtful only, with the season file's team codes", () => {
  const r = parse(csv(FILE_ROWS));
  assert.deepEqual(r.rowsByWeek, { "13": 4, "14": 2, "15": 1, "16": 1 });
  assert.deepEqual(Object.keys(r.lists).sort(), ["13|KC", "13|LAR", "14|DEN", "14|WSH", "16|BUF"]);
  assert.deepEqual(r.lists["13|KC"].map((x) => x.status).sort(), ["Doubtful", "Out"]);
  assert.equal(r.lists["14|DEN"][0].status, "Out", "the status is trimmed before it is judged");
  assert.ok(!JSON.stringify(r.lists).includes("Questionable"));
});

test("the due rule: never before the freeze, never with the switch off, only for a completed week not kept, 20 hours apart, never while paused", () => {
  const frozenAt = "2026-12-26T07:31:08.511Z";
  const F = Date.parse(frozenAt);
  const desk = { season: 2026, week: 17, lastPlayedWeek: 16 };
  const base = { now: F + 3600_000, frozenAt, switchOn: true, desk, store: null, paused: false };
  assert.deepEqual(ex.dueRead(base), { due: true, weeks: [13, 14, 15, 16] });
  assert.equal(ex.dueRead({ ...base, frozenAt: null }).due, false);
  assert.equal(ex.dueRead({ ...base, now: F - 1 }).due, false);
  assert.equal(ex.dueRead({ ...base, now: F }).due, false, "a read must start after the freeze, not at it");
  assert.equal(ex.dueRead({ ...base, switchOn: false }).due, false);
  assert.equal(ex.dueRead({ ...base, paused: true }).due, false);
  assert.equal(ex.dueRead({ ...base, desk: { ...desk, season: 2027 } }).due, false);
  assert.equal(ex.dueRead({ ...base, desk: { ...desk, week: 13 } }).due, false, "week 13 is not complete while the desk is in it");
  const store = { ...ex.emptyStore(frozenAt), weeks: [13, 14, 15, 16], triedAt: base.now - 3600_000 };
  assert.deepEqual(ex.dueRead({ ...base, store }), { due: false, why: "no completed exam week is missing" });
  const next = { ...base, desk: { ...desk, week: 18 }, store };
  assert.deepEqual(ex.dueRead(next), { due: false, why: "read less than 20 hours ago" });
  assert.deepEqual(ex.dueRead({ ...next, now: base.now + 20 * 3600_000 }), { due: true, weeks: [17] });
  assert.deepEqual(ex.completeWeeks({ season: 2026, week: 19, lastPlayedWeek: 18 }), [13, 14, 15, 16, 17, 18], "week 18 once a playoff game is pending");
});

test("the merge is append-only: a kept week is never rewritten, a different later copy is counted, a week with no rows is not added", () => {
  const frozenAt = "2026-12-26T07:31:08.511Z";
  const first = ex.mergeRead(ex.emptyStore(frozenAt), parse(csv(FILE_ROWS)), [13, 14, 15, 16, 17], "2026-12-29T12:00:00.000Z", "Tue, 29 Dec 2026 07:05:00 GMT");
  assert.deepEqual(first.added, [13, 14, 15, 16]);
  assert.deepEqual(first.absent, [17]);
  assert.deepEqual(first.store.reads, [{ readAt: "2026-12-29T12:00:00.000Z", lastModified: "Tue, 29 Dec 2026 07:05:00 GMT", weeks: [13, 14, 15, 16], rowsByWeek: { "13": 4, "14": 2, "15": 1, "16": 1 } }]);
  assert.deepEqual(first.store.lists["13|KC"], [{ name: "Abe Able", status: "Doubtful" }, { name: "Zed Zulu", status: "Out" }], "sorted by name");
  const changed = csv([...FILE_ROWS.filter((r) => !r.includes("Zed Zulu")), row(2026, "REG", "KC", 17, "New Week", "Out")]);
  const second = ex.mergeRead(first.store, parse(changed), [17], "2027-01-05T12:00:00.000Z", null);
  assert.deepEqual(second.added, [17]);
  assert.deepEqual(second.differs, { "13": 1 });
  assert.deepEqual(second.store.lists["13|KC"], first.store.lists["13|KC"], "the kept list is unchanged");
  assert.deepEqual(second.store.weeks, [13, 14, 15, 16, 17]);
  assert.equal(second.store.reads.length, 2);
  assert.deepEqual(second.store.differs, { readAt: "2027-01-05T12:00:00.000Z", byWeek: { "13": 1 } });
  const none = ex.mergeRead(second.store, parse(changed), [], "2027-01-06T12:00:00.000Z", null);
  assert.equal(none.store.reads.length, 2, "a read that adds nothing adds no read line");
});

test("the union: committed weeks first and never replaced; a week only the site holds comes from the site; both-held differences counted", () => {
  const committed = { weeks: [13, 14, 15], reads: [{ readAt: "2026-12-26T07:37:16Z", weeks: [13, 14, 15] }], lists: { "13|KC": [{ name: "Hand Read", status: "Out" }], "14|DEN": [{ name: "Bron Co", status: "Out" }] } };
  const site = ex.mergeRead(ex.emptyStore("2026-12-26T07:31:08.511Z"), parse(csv(FILE_ROWS)), [13, 14, 15, 16], "2026-12-29T12:00:00.000Z", null).store;
  const u = ex.unionDoc(committed, site);
  assert.deepEqual(u.weeks, [13, 14, 15, 16]);
  assert.deepEqual(u.fromSite, [16]);
  assert.deepEqual(u.lists["13|KC"], [{ name: "Hand Read", status: "Out" }], "the committed list is kept");
  assert.deepEqual(u.lists["16|BUF"], [{ name: "Bill Snow", status: "Out" }]);
  assert.ok(!("13|LAR" in u.lists), "a committed week takes nothing from the site");
  assert.deepEqual(u.bothDiffer, { "13": 2, "14": 1 });
  assert.deepEqual(u.reads, [...committed.reads, { readAt: "2026-12-29T12:00:00.000Z", weeks: [16] }]);
  assert.deepEqual(ex.unionDoc(committed, null).weeks, [13, 14, 15]);
});

test("the Props page's line, and nothing for an empty or broken store", () => {
  const s = ex.mergeRead(ex.emptyStore("2026-12-26T07:31:08.511Z"), parse(csv(FILE_ROWS)), [13, 14, 15, 16], "2026-12-29T12:00:00.000Z", null).store;
  assert.deepEqual(ex.examInjuryLine(s), { weeks: [13, 14, 15, 16], teamWeeks: 5, players: 6, asOf: "2026-12-29T12:00:00.000Z", source: ex.EXAM_INJ_SOURCE, differing: 0 });
  assert.equal(ex.examInjuryLine(null), null);
  assert.equal(ex.examInjuryLine(ex.emptyStore("x")), null);
  assert.equal(ex.examInjuryLine({ weeks: [13], lists: {}, reads: [{ readAt: "not a time" }] }), null);
  assert.equal(ex.weeksWords([16, 13, 14, 15]), "13 to 16");
  assert.equal(ex.weeksWords([13, 15]), "13, 15");
  assert.equal(ex.weeksWords([16]), "16");
});

// ---------------------------------------------------------------- the step and the routes, against the store

const put = (sql: Sql, key: string, value: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value`;
const kv = async (sql: Sql, key: string) => {
  const [r] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return r ? (typeof r.value === "string" ? JSON.parse(r.value) : r.value) : null;
};
const FROZEN_AT = "2026-12-26T07:31:08.511Z";
const AFTER = Date.parse(FROZEN_AT) + 2 * 86400_000;

function fakeGithub(answer: (url: string) => Response) {
  const asked: string[] = [];
  return { asked, fetch: async (url: string) => (asked.push(url), answer(url)) };
}

async function seeded(opts: { frozen?: boolean; on?: boolean; week?: number } = {}): Promise<Sql> {
  const sql = await migratedDb();
  if (opts.frozen !== false) await put(sql, "props-gate-frozen", { frozenAt: FROZEN_AT, b: 0.06768, version: "gate-v1" });
  if (opts.on !== false) await put(sql, ex.EXAM_INJ_SWITCH, { on: true });
  await put(sql, "nfl-desk-core", { at: AFTER - 3600_000, data: { season: 2026, week: opts.week ?? 17, lastPlayedWeek: (opts.week ?? 17) - 1 } });
  return sql;
}

test("the step reads once after the freeze, keeps the weeks with the read time, then asks nothing until another week completes", async () => {
  const sql = await seeded();
  const gh = fakeGithub(() => gz(csv(FILE_ROWS)));
  const note = await srv.refreshExamInjuries(sql, { now: AFTER, fetch: gh.fetch });
  assert.equal(note, "exam injury report: added weeks 13, 14, 15, 16");
  assert.deepEqual(gh.asked, ["https://github.com/nflverse/nflverse-data/releases/download/injuries/injuries_2026.csv.gz"]);
  const s = await kv(sql, ex.EXAM_INJ_KEY);
  assert.deepEqual(s.weeks, [13, 14, 15, 16]);
  assert.equal(s.reads[0].readAt, new Date(AFTER).toISOString());
  assert.equal(s.reads[0].lastModified, "Sat, 26 Dec 2026 07:05:00 GMT");
  assert.equal(s.frozenAt, FROZEN_AT);
  assert.equal(s.registerId, ex.EXAM_INJ_REGISTER_ID);
  assert.equal(await srv.refreshExamInjuries(sql, { now: AFTER + 30 * 3600_000, fetch: gh.fetch }), null, "nothing missing: no request");
  assert.equal(gh.asked.length, 1);
  await put(sql, "nfl-desk-core", { data: { season: 2026, week: 18, lastPlayedWeek: 17 } });
  const later = await srv.refreshExamInjuries(sql, { now: AFTER + 31 * 3600_000, fetch: gh.fetch });
  assert.equal(later, "exam injury report: added no week; weeks 17 not in the file yet");
  assert.equal(await srv.refreshExamInjuries(sql, { now: AFTER + 40 * 3600_000, fetch: gh.fetch }), null, "20 hours between reads");
  const withWeek17 = fakeGithub(() => gz(csv([...FILE_ROWS.filter((r) => !r.includes("Bill Snow")), row(2026, "REG", "BUF", 16, "Other Bill", "Out"), row(2026, "REG", "KC", 17, "New Week", "Out")])));
  const third = await srv.refreshExamInjuries(sql, { now: AFTER + 52 * 3600_000, fetch: withWeek17.fetch });
  assert.equal(third, "exam injury report: added weeks 17; week 16: 1 team-weeks differ (kept list unchanged)");
  const s2 = await kv(sql, ex.EXAM_INJ_KEY);
  assert.deepEqual(s2.lists["16|BUF"], [{ name: "Bill Snow", status: "Out" }]);
  assert.deepEqual(s2.weeks, [13, 14, 15, 16, 17]);
});

test("no request before the freeze, without the freeze row, or with the switch off", async () => {
  for (const [opts, now] of [[{ frozen: false }, AFTER], [{ on: false }, AFTER], [{}, Date.parse(FROZEN_AT) - 60_000]] as const) {
    const sql = await seeded(opts);
    const gh = fakeGithub(() => gz(csv(FILE_ROWS)));
    assert.equal(await srv.refreshExamInjuries(sql, { now, fetch: gh.fetch }), null);
    assert.deepEqual(gh.asked, []);
    assert.equal(await kv(sql, ex.EXAM_INJ_KEY), null);
  }
});

test("a refusal sets the shared github.com pause, stores no week, and the next turn asks nothing", async () => {
  const sql = await seeded();
  const gh = fakeGithub(() => new Response("slow down", { status: 429 }));
  assert.equal(await srv.refreshExamInjuries(sql, { now: AFTER, fetch: gh.fetch }), "exam injury report: github.com refused (429); paused for a day");
  const { githubPaused } = await import("../nfl-injury.server.ts");
  assert.equal(await githubPaused(sql, AFTER + 3600_000), true);
  assert.deepEqual((await kv(sql, ex.EXAM_INJ_KEY)).weeks, []);
  assert.equal(await srv.refreshExamInjuries(sql, { now: AFTER + 21 * 3600_000, fetch: gh.fetch }), null);
  assert.equal(gh.asked.length, 1);
  const page = fakeGithub(() => new Response("<html>", { status: 200, headers: { "content-type": "text/html" } }));
  const sql2 = await seeded();
  assert.match(String(await srv.refreshExamInjuries(sql2, { now: AFTER, fetch: page.fetch })), /refused/);
});

test("the dry route reads once, stores nothing, and compares the committed weeks", async () => {
  const sql = await seeded({ on: false });
  const gh = fakeGithub(() => gz(csv(FILE_ROWS)));
  const committed = { weeks: [13, 14, 15], reads: [], lists: { "13|KC": [{ name: "Abe Able", status: "Doubtful" }, { name: "Zed Zulu", status: "Out" }], "13|LAR": [{ name: "Ram Runner", status: "Out" }], "14|DEN": [{ name: "Bron Co", status: "Out" }], "14|WSH": [{ name: "Com Mander", status: "Out" }] } };
  const out = await srv.src6ExamInjuriesDry(sql, { now: AFTER, fetch: gh.fetch, committed });
  assert.equal(out.ok, true);
  assert.equal(gh.asked.length, 1);
  assert.equal(await kv(sql, ex.EXAM_INJ_KEY), null, "nothing stored");
  assert.deepEqual((out.wouldAdd as Array<{ week: number }>).map((w) => w.week), [13, 14, 15, 16]);
  assert.match(String(out.verdict), /^passes: 0 team-weeks differ/);
  const off = await srv.src6ExamInjuriesDry(sql, { now: AFTER, fetch: gh.fetch, committed: { ...committed, lists: { "13|KC": [{ name: "Someone Else", status: "Out" }] } } });
  assert.match(String(off.verdict), /^does not pass: 4 team-weeks differ/);
  const early = await srv.src6ExamInjuriesDry(sql, { now: Date.parse(FROZEN_AT) - 1, fetch: gh.fetch });
  assert.equal(early.ok, false);
  assert.equal(gh.asked.length, 2, "no read before the freeze");
});

test("the check route and the switch read the store only", async () => {
  const sql = await seeded({ on: false });
  assert.deepEqual(await srv.setExamInjuries(sql, true), { ok: true, on: true });
  const before = await srv.src6ExamInjuriesCheck(sql, { now: AFTER });
  assert.equal(before.switchOn, true);
  assert.deepEqual(before.due, { due: true, weeks: [13, 14, 15, 16] });
  assert.equal(before.stored, null);
  const gh = fakeGithub(() => gz(csv(FILE_ROWS)));
  await srv.refreshExamInjuries(sql, { now: AFTER, fetch: gh.fetch });
  const after = await srv.src6ExamInjuriesCheck(sql, { now: AFTER + 3600_000, committed: { weeks: [13, 14, 15], reads: [], lists: {} } });
  assert.deepEqual((after.union as { fromSite: number[] }).fromSite, [16]);
  assert.deepEqual((after.stored as { byWeek: Record<string, unknown> }).byWeek["13"], { teamWeeks: 2, players: 3 });
  assert.deepEqual(await srv.loadExamInjuryLine(sql), { weeks: [13, 14, 15, 16], teamWeeks: 5, players: 6, asOf: new Date(AFTER).toISOString(), source: ex.EXAM_INJ_SOURCE, differing: 0 });
  await srv.setExamInjuries(sql, false);
  assert.equal((await srv.src6ExamInjuriesCheck(sql, { now: AFTER })).switchOn, false);
});

test("the collector's nfl injury step makes the read (and nothing else changes for it)", async () => {
  const sql = await seeded();
  await put(sql, "nfl-desk-core", { at: AFTER - 3600_000, data: { season: 2026, week: 17, lastPlayedWeek: 16, teams: [], results: [], matchups: [], moved: { week: 16, elo: [], epa: [], lines: [], qb: [], injuries: [] }, leftOut: [], firstSpread: {}, depthAt: null, injuryWeek: 17, report: [] } });
  await put(sql, "nfl-injury-history", { at: AFTER - 3600_000, history: { season: 2026, throughWeek: 16, snapWeek: 16, teams: {}, others: {} } });
  await put(sql, "nfl-injury-reserve", { at: AFTER - 3600_000, season: 2026, week: 16, rows: [] });
  await put(sql, "nfl-injury-history-2025", { missing: true });
  const gh = fakeGithub((url) => (url.includes("/injuries/") ? gz(csv(FILE_ROWS)) : new Response("", { status: 404 })));
  const { collectNflInjury } = await import("../nfl-injury.server.ts");
  const note = await collectNflInjury(sql, { now: AFTER, fetch: gh.fetch, force: true, usage: async () => null });
  assert.match(note, /exam injury report: added weeks 13, 14, 15, 16/);
  assert.deepEqual(gh.asked.filter((u) => u.includes("/injuries/")).length, 1);
});

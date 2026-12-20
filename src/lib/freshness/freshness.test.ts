// Freshness end to end (pipeline4): every stored dataset and every file built in the repo has an expected cadence and
// a "stuck" alarm (newest copy older than two cadences, or due with nothing scheduled to rebuild it). First the real
// stuck file it exists for (the NFL season file at week 12 since 2026-12-01, tabs17), then the store against PGlite.
//
//   node --experimental-strip-types --test src/lib/freshness/freshness.test.ts
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { DATASETS } from "../data-status/registry.ts";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { REPO_FILES, inSeason, judgeRepoFile } from "./repo-files.ts";
import { datasetStuck, stuckLevel, stuckList } from "./stuck.ts";

aliasImports();

const file = (id: string) => REPO_FILES.find((f) => f.id === id)!;
const at = (iso: string) => Date.parse(iso);

test("the NFL season file built 2026-12-01 and read 2026-12-20 (tabs17: stuck at week 12, its source refused) is stuck; a newer saved copy makes it fresh", () => {
  // As main stands on 2026-12-20 (nothing scheduled; nfl2's nfl-season.yml is not merged yet).
  const nfl = { ...file("nfl-season"), schedule: null };
  const j = judgeRepoFile(nfl, { file: "2026-12-01T12:53:23.131Z", snapshot: null }, at("2026-12-20T18:00:00Z"));
  assert.equal(j.state, "stuck");
  assert.match(j.text, /19 days old \(expected every 7 days\); nothing is scheduled to rebuild it \(npm run nfl:update\)/);
  // nfl2's daily job keeps newer copies in saved_snapshots (part "nfl-season"); the site reads those first.
  assert.equal(judgeRepoFile(nfl, { file: "2026-12-01T12:53:23.131Z", snapshot: "2026-12-20T11:20:00Z" }, at("2026-12-20T18:00:00Z")).state, "fresh");
  assert.equal(judgeRepoFile(nfl, { file: "2026-12-01T12:53:23.131Z" }, at("2027-07-01T12:00:00Z")).state, "off-season");
  // With a schedule it is still stuck at 19 days: past two weekly cadences.
  assert.equal(judgeRepoFile({ ...nfl, schedule: "nfl-season.yml" }, { file: "2026-12-01T12:53:23.131Z" }, at("2026-12-20T18:00:00Z")).state, "stuck");
  assert.ok(inSeason({ from: "09-01", to: "02-15" }, at("2027-01-10T00:00:00Z")), "the season wraps the new year");
});

test("cadence, schedule and expiry: a file due with a schedule is due, past two cadences stuck; a list running out is stuck before it ends", () => {
  assert.equal(judgeRepoFile(file("universe"), { file: "2026-11-29T18:50:52.468Z" }, at("2026-12-20T00:00:00Z")).state, "fresh", "21 days of 30");
  assert.equal(judgeRepoFile({ ...file("universe"), schedule: null }, { file: "2026-11-29T18:50:52.468Z" }, at("2026-12-30T00:00:00Z")).state, "stuck", "past its month with nothing to rebuild it");
  // lists1: repo-files.yml re-checks it weekly (prune only: its listing feed is refused), so it is due, and stuck past two months.
  const due = judgeRepoFile(file("universe"), { file: "2026-11-29T18:50:52.468Z" }, at("2026-12-30T00:00:00Z"));
  assert.equal(due.state, "due");
  assert.match(due.text, /rebuilt by repo-files\.yml \(the weekly job only re-checks its listings against the symbol file; new listings need the listing feed, api\.nasdaq\.com/);
  assert.equal(judgeRepoFile(file("universe"), { file: "2026-11-29T18:50:52.468Z" }, at("2027-01-29T00:00:00Z")).state, "stuck");
  assert.equal(judgeRepoFile(file("macro"), { file: "2026-12-14T13:03:00Z" }, at("2026-12-19T13:00:00Z")).state, "due", "five days, scheduled by macro.yml");
  assert.equal(judgeRepoFile(file("macro"), { file: "2026-12-14T13:03:00Z" }, at("2026-12-23T13:00:00Z")).state, "stuck", "past two cadences even with a schedule");
  // Mumbai's holiday list ends 2026-12-31: eleven days left on 2026-12-20, under half of the 60 it must be extended ahead.
  const hol = judgeRepoFile(file("world-holidays"), { file: "2026-12-31" }, at("2026-12-20T00:00:00Z"));
  assert.equal(hol.state, "stuck");
  assert.match(hol.text, /covers through 2026-12-31 \(11 days left/);
  assert.equal(judgeRepoFile(file("world-holidays"), { file: "2027-12-31" }, at("2026-12-20T00:00:00Z")).state, "fresh");
  assert.equal(judgeRepoFile(file("universe"), { file: null }, at("2026-12-20T00:00:00Z")).state, "unread");
});

test("lists1: every repo file but the offline catalyst-size backtest has a schedule", () => {
  assert.deepEqual(REPO_FILES.filter((f) => !f.schedule).map((f) => f.id), ["catalyst-size"]);
});

test("every scheduled repo file names a workflow that exists", () => {
  for (const f of REPO_FILES) {
    assert.ok(existsSync(new URL(`../../../${f.file}`, import.meta.url)), `${f.file} exists`);
    if (f.schedule) assert.ok(existsSync(new URL(`../../../.github/workflows/${f.schedule}`, import.meta.url)), `${f.schedule} exists`);
  }
});

test("a dataset is stuck past twice its age rule (live prices: 1.5 h), never when it waits on an owner switch or has no rule", () => {
  const live = DATASETS.find((d) => d.id === "live-quotes")!;
  const now = at("2026-12-18T15:00:00Z");
  assert.equal(datasetStuck(live, "late", new Date(now - 2.5 * 3_600_000).toISOString(), now), null, "late, not stuck");
  assert.match(datasetStuck(live, "stopped", new Date(now - 3.5 * 3_600_000).toISOString(), now)?.text ?? "", /past twice its 1.5 h limit/);
  assert.equal(datasetStuck({ ...live, waiting: "owner switch off" }, "waiting", new Date(now - 30 * 3_600_000).toISOString(), now), null);
  assert.equal(datasetStuck({ ...live, rule: { kind: "none", why: "seasonal" } }, "fresh", new Date(now - 300 * 3_600_000).toISOString(), now), null);
  const items = stuckList([{ d: live, state: "stopped", newestAt: new Date(now - 4 * 3_600_000).toISOString() }], [judgeRepoFile(file("nfl-season"), { file: "2026-11-01T12:00:00Z" }, now)], now);
  assert.deepEqual(items.map((i) => [i.kind, i.id]), [["dataset", "live-quotes"], ["file", "nfl-season"]]);
  assert.equal(stuckLevel(items), "red");
  assert.equal(stuckLevel([]), "green");
});

test("the store: every repo file's own stamp is readable; a saved snapshot is read first; the stuck block joins data_status and the nightly file check", async () => {
  const sql = await migratedDb();
  const { checkRepoFiles, runRepoFiles } = await import("./repo-files.server.ts");
  const now = Date.now();
  const v = await checkRepoFiles(sql, now);
  assert.deepEqual(v.files.filter((f) => f.state === "unread").map((f) => f.id), [], "every stamp read from its module");
  assert.equal(v.files.length, REPO_FILES.length);
  await sql`insert into saved_snapshots (part, saved_at, source, hash, body) values ('nfl-season', ${new Date(now - 3_600_000).toISOString()}::timestamptz, 'test', 'h', '{}'::jsonb)`;
  const again = await runRepoFiles(sql, now);
  const nfl = again.files.find((f) => f.id === "nfl-season")!;
  assert.equal(nfl.from, "snapshot");
  assert.ok(nfl.state === "fresh" || nfl.state === "off-season", nfl.state);
  // A dataset whose newest row is two days old against a 1.5-hour rule, as the data-status step stored it.
  await sql`insert into data_status (dataset, checked_at, state, newest_at, age_hours) values ('live-quotes', now(), 'stopped', now() - interval '2 days', 48)`;
  const { stuckBlock } = await import("./stuck.server.ts");
  const b = await stuckBlock(sql, now);
  assert.equal(b.level, "red");
  assert.ok(b.items.some((i) => i.kind === "dataset" && i.id === "live-quotes"));
  assert.equal(b.filesCheckedAt, again.at);
});

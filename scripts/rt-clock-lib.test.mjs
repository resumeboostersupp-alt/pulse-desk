// rt2: the clock's rules (rt-clock-lib.mjs), against this repository's own workflow files and fixed run lists.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { upkeepDue, beatOf, cadenceMin, chainOf, clockJobs, dueStarts, earliestPending, lateDue, NEVER, nudgeDue, onStart, otherMissing, standInDue, successorOf, watchStarted } from "./rt-clock-lib.mjs";

const dir = new URL("../.github/workflows/", import.meta.url);
const texts = Object.fromEntries(readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)).map((f) => [f, readFileSync(new URL(f, dir), "utf8")]));
const at = (iso) => Date.parse(iso);
const MIN = 60_000;

test("the clock keeps time only for half-hourly and hourly jobs that can be started by hand, never its own or the checks", () => {
  const files = clockJobs(texts).map((j) => j.file);
  for (const f of ["collect.yml", "bets-grade.yml", "marketstack.yml", "universe.yml", "market-refresh.yml", "sentiment-score.yml"]) assert.ok(files.includes(f), f);
  for (const f of ["backup.yml", "health-daily.yml", "media6-features.yml", "crypto-dev.yml", "rt-clock.yml", "actions-upkeep.yml", "health-alert.yml"]) assert.ok(!files.includes(f), f);
  assert.ok(files.every((f) => !NEVER.has(f)));
  assert.equal(cadenceMin(["7,37 * * * *"]), 30);
  assert.equal(cadenceMin(["*/5 13-20 * * 1-5"]), 5);
  assert.equal(cadenceMin(["48 * * * *"]), 60);
  assert.equal(cadenceMin(["40 13 * * *"]), Infinity);
});

test("a job is started a minute after its cron time when GitHub has not started it, once, and never after its window", () => {
  const jobs = [{ file: "collect.yml", crons: ["7,37 * * * *"] }, { file: "bets-grade.yml", crons: ["2,32 * * * *"] }];
  const t = at("2026-12-19T21:08:00Z");
  const none = dueStarts(jobs, [], t);
  assert.deepEqual(none.map((d) => [d.file, d.started]), [["collect.yml", false], ["bets-grade.yml", false]]);
  // GitHub started the Watch at 21:07:40: nothing to do for it.
  const ran = dueStarts(jobs, [{ file: "collect.yml", createdMs: at("2026-12-19T21:07:40Z") }], t);
  assert.equal(ran.find((d) => d.file === "collect.yml").started, true);
  // A run from the previous half hour does not count.
  assert.equal(dueStarts(jobs, [{ file: "collect.yml", createdMs: at("2026-12-19T20:37:40Z") }], t).find((d) => d.file === "collect.yml").started, false);
  // Inside the first minute GitHub gets its chance; past six minutes it is too late for the window.
  assert.equal(dueStarts(jobs, [], at("2026-12-19T21:07:30Z")).filter((d) => d.file === "collect.yml").length, 0);
  assert.equal(dueStarts(jobs, [], at("2026-12-19T21:13:30Z")).filter((d) => d.file === "collect.yml").length, 0);
  // Asked once: the same fire is not judged again.
  const asked = new Set(none.map((d) => d.key));
  assert.equal(dueStarts(jobs, [], t + 30_000, asked).length, 0);
  assert.equal(earliestPending(jobs, t), at("2026-12-19T21:02:00Z"));
  assert.equal(earliestPending(jobs, t, asked), null);
});

test("the nudge comes at the Watch's minutes, once a half hour", () => {
  assert.equal(nudgeDue(at("2026-12-19T21:07:15Z"), null), true);
  assert.equal(nudgeDue(at("2026-12-19T21:07:05Z"), null), false, "ten seconds in, so the Watch's own start comes first");
  assert.equal(nudgeDue(at("2026-12-19T21:07:45Z"), at("2026-12-19T21:07:15Z")), false);
  assert.equal(nudgeDue(at("2026-12-19T21:37:15Z"), at("2026-12-19T21:07:15Z")), true);
  assert.equal(nudgeDue(at("2026-12-19T21:20:15Z"), null), false);
});

const run = (id, chain, status, created, started = created) => ({ id, display_title: `Clock ${chain}`, status, created_at: created, run_started_at: started });

test("algo35: chain b looks once a half hour, in minute 9 or 39, and only a Watch of this half hour counts", () => {
  const day = at("2026-12-31T00:00:00Z"), looks = [];
  for (let t = day, last = null; t < day + 86_400_000; t += 15_000) if (standInDue(t, last)) looks.push((last = t));
  assert.equal(looks.length, 48);
  for (const t of looks) assert.equal(new Date(t).getUTCMinutes() % 30, 9);
  // 2026-12-31: the Watch of 19:08:01 ran; chain a's machine was then lost, and the next Watch began at 20:04:38.
  const runs = [{ createdMs: at("2026-12-31T19:08:01Z") }];
  assert.equal(watchStarted(runs, at("2026-12-31T19:09:00Z")), true, "an ordinary half hour: nothing to do");
  assert.equal(watchStarted(runs, at("2026-12-31T19:39:00Z")), false, "the lost one: b starts it");
  assert.equal(watchStarted([...runs, { createdMs: at("2026-12-31T19:37:34Z") }], at("2026-12-31T19:39:00Z")), true, "GitHub's own start counts");
  const clock = readFileSync(new URL("./rt-clock.mjs", import.meta.url), "utf8");
  assert.match(clock, /if \(chain === "b" && standInDue\(now, lastStandIn\)\)/, "chain b alone looks");
  assert.match(clock, /\?\.on !== true\) return[\s\S]*await sleep\(20_000\);\n  if \(await started\(\)\) return;\n  await dispatch\(WATCH_FILE\)/, "the switch is asked and a second look taken before a start");
});

test("kpm174: the late read is asked for once a half hour, in minute 12 or 42, inside the lanes' 13 minutes", () => {
  const day = at("2026-12-31T00:00:00Z"), calls = [];
  for (let t = day, last = null; t < day + 86_400_000; t += 15_000) if (lateDue(t, last)) calls.push((last = t));
  assert.equal(calls.length, 48);
  for (const t of calls) assert.equal(new Date(t).getUTCMinutes() % 30, 12);
  const clock = readFileSync(new URL("./rt-clock.mjs", import.meta.url), "utf8");
  assert.equal(clock.match(/mode=late-bets/g).length, 1);
  assert.match(clock, /if \(chain === "a"\) \{[\s\S]*lateDue\(now, lastLate\)[\s\S]*\}\n    await beat\(now\);/, "one chain asks, not both");
});

test("chains: a backup start starts what is missing; a duplicate leaves; a successor waits; each chain restarts the other", () => {
  const now = at("2026-12-19T22:00:00Z");
  assert.equal(chainOf({ display_title: "Clock b" }), "b");
  assert.equal(chainOf({ display_title: "CI" }), null);
  const both = [run(1, "a", "in_progress", "2026-12-19T20:00:00Z"), run(2, "b", "in_progress", "2026-12-19T19:00:00Z")];
  assert.deepEqual(onStart(both, { id: 9, chain: "start", createdMs: now }, now), { act: "ensure", start: [] });
  assert.deepEqual(onStart([both[0]], { id: 9, chain: "start", createdMs: now }, now), { act: "ensure", start: ["b"] });
  // A run 6 hours old is GitHub-stopped whatever its status says.
  assert.deepEqual(onStart([run(1, "a", "in_progress", "2026-12-19T15:30:00Z")], { id: 9, chain: "start", createdMs: now }, now).start, ["a", "b"]);
  assert.equal(onStart(both, { id: 5, chain: "a", createdMs: now }, now).act, "exit");
  // The older run is handing over (past 340 minutes): the new one runs, after it leaves.
  const old = [run(1, "a", "in_progress", "2026-12-19T16:15:00Z")];
  assert.deepEqual(onStart(old, { id: 5, chain: "a", createdMs: now }, now), { act: "run", waitFor: "1" });
  assert.deepEqual(onStart([], { id: 5, chain: "a", createdMs: now }, now), { act: "run" });
  // While running.
  const me = { id: 1, chain: "a", createdMs: at("2026-12-19T16:15:00Z") };
  assert.equal(successorOf([...old, run(5, "a", "in_progress", "2026-12-19T21:55:00Z")], me, now)?.id, 5);
  assert.equal(successorOf([...old, run(5, "a", "queued", "2026-12-19T21:55:00Z")], me, now), null, "a queued successor is not working yet");
  assert.equal(otherMissing(old, me, now), "b");
  assert.equal(otherMissing([...old, run(2, "b", "queued", "2026-12-19T21:59:00Z")], me, now), null, "a queued restart is enough");
  assert.equal(otherMissing([...old, run(2, "b", "completed", "2026-12-19T21:00:00Z")], me, now), "b");
});

test("the heartbeat carries counts and times only", () => {
  const b = beatOf({ id: "77", chain: "a", createdMs: at("2026-12-19T20:00:00Z") }, { nudges: 3, starts: [{ file: "collect.yml", due: "x", at: "y" }], watch: { checks: 4, restarted: [] }, apiCalls: 40 }, at("2026-12-19T21:08:30Z"));
  assert.deepEqual(Object.keys(b).sort(), ["apiCalls", "at", "chain", "nudges", "runId", "startedAt", "starts", "v", "watch"]);
});

test("the workflow: two chains by input, the backup schedule, six hours at most, the job token only", () => {
  const y = texts["rt-clock.yml"];
  assert.match(y, /run-name: "Clock \$\{\{ inputs\.chain \|\| 'start' \}\}"/);
  assert.match(y, /timeout-minutes: 358/);
  assert.match(y, /cron: "23,53 \* \* \* \*"/);
  assert.match(y, /GITHUB_TOKEN: \$\{\{ github\.token \}\}/);
  assert.doesNotMatch(y, /contents: write/);
});

test("the clock starts the upkeep each quarter hour, so the daily and weekly jobs no longer wait on GitHub's schedule either", () => {
  assert.equal(upkeepDue(at("2026-12-19T21:04:10Z"), null), true);
  assert.equal(upkeepDue(at("2026-12-19T21:04:40Z"), at("2026-12-19T21:04:10Z")), false);
  assert.equal(upkeepDue(at("2026-12-19T21:19:00Z"), at("2026-12-19T21:04:10Z")), true);
  assert.equal(upkeepDue(at("2026-12-19T21:10:00Z"), null), false);
});

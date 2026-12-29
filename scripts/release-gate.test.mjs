// The release gate (cicd5 1, 2026-12-29): a production build of a commit whose checks are not green stops before it
// migrates anything. Every answer here is made up; nothing leaves this machine.
//   NODE_OPTIONS="--import ./scripts/no-real-fetch.mjs" node --test scripts/release-gate.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { CHECKS, EMERGENCY, MARK_PREFIX, NO_CI_MS, POLL_MS, WAIT_MS, checkState, emergencyOf, releaseGate, retryAt } from "./release-gate-lib.mjs";
import { REQUIRED_CHECKS } from "./actions-upkeep-lib.mjs";

const SHA = "a".repeat(40);
const T0 = Date.parse("2026-12-29T18:00:00Z");
const PROD = { VERCEL: "1", VERCEL_ENV: "production", VERCEL_GIT_COMMIT_SHA: SHA };
const at = (min) => new Date(T0 + min * 60_000).toISOString();
/** One check run; `end` in minutes from the build's start (null: still going). */
const row = (name, conclusion, end = -10, more = {}) => ({ name, head_sha: SHA, app: { slug: "github-actions" }, status: end == null ? "in_progress" : "completed", conclusion: end == null ? null : conclusion, started_at: at((end ?? 0) - 1), completed_at: end == null ? null : at(end), ...more });
const answer = (rows, headers = {}) => new Response(JSON.stringify({ total_count: rows.length, check_runs: rows }), { status: 200, headers: { "x-ratelimit-remaining": "50", ...headers } });
const refused = (status, headers) => new Response("{}", { status, headers });

/** Runs the gate on a made-up clock. reply(name, minute, read) -> Response | rows | throws. */
async function gate({ env = PROD, reply = () => [], mark = "", message = "a release" }) {
  let now = T0;
  const log = [];
  const urls = [];
  let marks = 0;
  const got = await releaseGate(env, {
    now: () => now,
    sleep: async (ms) => {
      assert.ok(ms >= 0 && Number.isFinite(ms), `a wait of ${ms}`);
      now += ms;
    },
    log: (l) => log.push(l),
    message: () => message,
    mark: async () => {
      marks++;
      if (mark instanceof Error) throw mark;
      return mark;
    },
    fetch: async (url) => {
      urls.push(url);
      const r = await reply(new URL(url).searchParams.get("check_name"), (now - T0) / 60_000, urls.length);
      return r instanceof Response ? r : answer(r);
    },
  });
  return { ...got, log: log.join("\n"), urls, marks, minutes: (now - T0) / 60_000 };
}
const green = (name) => [row(name, "success")];

test("the normal release: green on the release branch, main's own second run still going; two reads and no wait", async () => {
  const g = await gate({ reply: (n) => [row(n, "success"), row(n, null, null)] });
  assert.deepEqual([g.pass, g.by, g.minutes, g.urls.length, g.marks], [true, "checks", 0, 2, 0]);
  for (const u of g.urls) assert.match(u, new RegExp(`/commits/${SHA}/check-runs\\?check_name=ci-(check|safety)&filter=all`));
});

test("a skipped or cancelled newer run (the nightly one) is no verdict: neither a pass nor a stop", async () => {
  for (const c of ["skipped", "cancelled", "neutral"]) {
    assert.equal((await gate({ reply: (n) => [row(n, c, -1), row(n, "success", -600)] })).by, "checks", c);
    const only = await gate({ reply: (n) => [row(n, c, -1)] });
    assert.deepEqual([only.pass, only.by], [false, "no-ci"], c);
  }
});

test("either check red stops at once, and says what to do", async () => {
  for (const bad of CHECKS) for (const c of ["failure", "timed_out", "startup_failure", "action_required", "stale"]) {
    const g = await gate({ reply: (n) => (n === bad ? [row(n, c)] : green(n)), mark: SHA });
    assert.deepEqual([g.pass, g.by, g.minutes], [false, "red", 0], `${bad} ${c}`);
    assert.match(g.note, new RegExp(`${bad} FAILED`));
    assert.match(g.note, /live site is unchanged/);
  }
});

test("red then green on a re-run passes; green then red (the calendar broke a test) stops; red with a re-run going waits for it", async () => {
  assert.equal((await gate({ reply: (n) => [row(n, "failure", -60), row(n, "success", -5)] })).pass, true);
  assert.equal((await gate({ reply: (n) => [row(n, "failure", -5), row(n, "success", -60)] })).by, "red");
  const wait = (end) => gate({ reply: (n, min) => [row(n, "failure", -60), min < 9 ? row(n, null, null) : row(n, end, 9)] });
  const ok = await wait("success");
  assert.deepEqual([ok.pass, ok.minutes], [true, 10]);
  assert.equal((await wait("failure")).by, "red");
});

test("checks still running: waits and passes when they end green; a check that never ends stops inside the build's own limit", async () => {
  const slow = await gate({ reply: (n, min) => (min < 15.4 ? (n === "ci-safety" ? green(n) : []) : green(n)) });
  assert.deepEqual([slow.pass, slow.minutes], [true, 16]);
  const never = await gate({ reply: (n) => [row(n, null, null)] });
  assert.deepEqual([never.pass, never.by], [false, "unfinished"]);
  assert.ok(never.minutes <= WAIT_MS / 60_000 && never.urls.length <= 30, `${never.minutes} min, ${never.urls.length} reads of the 60 an hour`);
  assert.ok(WAIT_MS <= 30 * 60_000, "Vercel ends a build at 45 minutes; building takes a few");
});

test("no CI on the commit at all stops after six minutes", async () => {
  const g = await gate({ reply: () => [] });
  assert.deepEqual([g.pass, g.by, g.minutes], [false, "no-ci", NO_CI_MS / 60_000]);
  assert.equal((await gate({ reply: () => refused(422, {}) })).by, "no-ci", "a commit GitHub does not know");
});

test("GitHub's hourly limit: not asked again before its reset; the mark lets a good release on; no mark stops at once", async () => {
  const late = () => refused(403, { "x-ratelimit-remaining": "0", "x-ratelimit-reset": String((T0 + 50 * 60_000) / 1000) });
  const good = await gate({ reply: late, mark: SHA });
  assert.deepEqual([good.pass, good.by, good.urls.length], [true, "mark", 1]);
  const none = await gate({ reply: late });
  assert.deepEqual([none.pass, none.by, none.urls.length, none.minutes], [false, "unreadable", 1, 0]);
  const other = await gate({ reply: late, mark: "b".repeat(40) });
  assert.equal(other.pass, false, "a mark naming another commit");
  // A reset inside the wait: asked again after it, never before.
  const asked = [];
  const soon = await gate({
    reply: (n, min) => {
      asked.push(min);
      return min < 10 ? refused(429, { "retry-after": "600" }) : green(n);
    },
  });
  assert.deepEqual([soon.pass, soon.by], [true, "checks"]);
  assert.deepEqual(asked, [0, 10, 10]);
  const mute = await gate({ reply: () => refused(403, {}) });
  assert.deepEqual([mute.pass, mute.urls.length], [false, 1], "a refusal that names no time is not asked again");
});

test("GitHub down or slow: three tries, then the mark, then waits; back in time passes, never back stops", async () => {
  const faults = [() => refused(502, {}), () => { throw Object.assign(new Error("x"), { name: "TimeoutError" }); }, () => { throw new TypeError("fetch failed"); }, () => new Response("<html>", { status: 200 }), () => new Response('{"message":"hm"}', { status: 200 })];
  for (const f of faults) {
    const good = await gate({ reply: f, mark: SHA });
    assert.deepEqual([good.pass, good.by, good.urls.length], [true, "mark", 3]);
    const never = await gate({ reply: f });
    assert.deepEqual([never.pass, never.by], [false, "unreadable"]);
    assert.ok(never.minutes <= WAIT_MS / 60_000);
    const back = await gate({ reply: (n, min) => (min < 5 ? f() : green(n)) });
    assert.deepEqual([back.pass, back.by], [true, "checks"]);
    assert.ok(back.minutes < 5 + (2 * POLL_MS) / 60_000);
  }
  const blip = await gate({ reply: (n, _m, read) => (read === 1 ? refused(500, {}) : green(n)) });
  assert.deepEqual([blip.pass, blip.by, blip.marks], [true, "checks", 0]);
  const noGit = await gate({ reply: faults[0], mark: new Error("git is missing") });
  assert.equal(noGit.pass, false);
});

test("a red answer already read is never passed over by the mark when the other check cannot be read", async () => {
  const g = await gate({ reply: (n) => (n === "ci-check" ? [row(n, "failure")] : refused(502, {})), mark: SHA });
  assert.equal(g.by, "red");
});

test("only GitHub Actions' own check of that name on that commit counts", () => {
  const ok = row("ci-check", "success");
  assert.equal(checkState([ok], "ci-check", SHA), "green");
  assert.equal(checkState([{ ...ok, app: { slug: "someone-else" } }], "ci-check", SHA), "absent");
  assert.equal(checkState([{ ...ok, head_sha: "b".repeat(40) }], "ci-check", SHA), "absent");
  assert.equal(checkState([ok], "ci-safety", SHA), "absent");
  for (const bad of [null, undefined, {}, [null], [{}]]) assert.equal(checkState(bad, "ci-check", SHA), "absent");
});

test("a commit with more than 100 check runs is read to the end", async () => {
  const many = Array.from({ length: 100 }, () => row("ci-check", "skipped", -1));
  const g = await gate({
    reply: (n) => new Response(JSON.stringify({ total_count: 101, check_runs: many.map((r) => ({ ...r, name: n })) })),
  });
  assert.equal(g.by, "no-ci");
  let pages = 0;
  const h = await gate({ reply: (n) => new Response(JSON.stringify({ total_count: 101, check_runs: pages++ % 2 ? green(n) : many })) });
  assert.deepEqual([h.pass, h.urls.length], [true, 4]);
});

test("previews and builds off Vercel are left alone; a build that cannot name itself or its commit stops; nothing is read", async () => {
  for (const [env, pass, by] of [
    [{}, true, "not-a-release"],
    [{ VERCEL: "1", VERCEL_ENV: "preview" }, true, "not-a-release"],
    [{ VERCEL: "1" }, false, "unknown-build"],
    [{ VERCEL: "1", VERCEL_ENV: "production" }, false, "unknown-commit"],
    [{ ...PROD, VERCEL_GIT_COMMIT_SHA: "main" }, false, "unknown-commit"],
  ]) {
    const g = await gate({ env });
    assert.deepEqual([g.pass, g.by, g.urls.length], [pass, by, 0]);
  }
});

test("the emergency line: today's date and a reason, for that commit on that day; it is named as such", async () => {
  const say = (line) => `fix the page\n\n${line}\n\nmore`;
  const g = await gate({ message: say(`${EMERGENCY}: 2026-12-29 GitHub Actions is down and the site is broken`), reply: (n) => [row(n, "failure")] });
  assert.deepEqual([g.pass, g.by, g.urls.length], [true, "emergency", 0]);
  assert.match(g.note, /WITHOUT its checks.*GitHub Actions is down/);
  for (const line of [`${EMERGENCY}: 2026-12-27 GitHub Actions is down and the site is broken`, `${EMERGENCY}: 2027-12-29 GitHub Actions is down and the site`, `${EMERGENCY}: the site is broken, please`, `${EMERGENCY}: 2026-12-29 asap`, `${EMERGENCY}: 2026-12-29`, `${EMERGENCY}:`, `> ${EMERGENCY}: 2026-12-29 quoted in another message`]) {
    const bad = await gate({ message: say(line), reply: (n) => [row(n, "failure")] });
    assert.deepEqual([bad.pass, bad.by], [false, "red"], line);
  }
  assert.equal(emergencyOf("a plain message", T0), null);
  // A line this file or a runbook quotes cannot reach a message by itself, and a redeploy next week does not reuse it.
  assert.equal(emergencyOf(`${EMERGENCY}: 2026-12-29 a reason long enough`, T0 + 7 * 86_400_000).ok, false);
});

test("retryAt reads GitHub's own time", () => {
  assert.equal(retryAt(new Headers({ "retry-after": "60" }), T0), T0 + 60_000);
  assert.equal(retryAt(new Headers({ "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(T0 / 1000 + 9) }), T0), T0 + 14_000);
  assert.equal(retryAt(new Headers({ "x-ratelimit-remaining": "7", "x-ratelimit-reset": String(T0 / 1000 + 9) }), T0), Infinity);
});

test("the build starts with the gate and every later step waits for it; the gate's checks are CI's required two", () => {
  const { build } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).scripts;
  const steps = build.split(/\s*&&\s*/);
  assert.equal(steps[0], "node scripts/release-gate.mjs");
  assert.ok(steps.indexOf("npm run db:migrate") > 0);
  assert.doesNotMatch(build, /\|\||;|(^|[^&])&([^&]|$)/, "no step may run after a refusal");
  assert.deepEqual([...CHECKS], REQUIRED_CHECKS);
  assert.match(MARK_PREFIX, /^refs\/[a-z-]+\/$/);
  assert.doesNotMatch(readFileSync(new URL("./release-gate.mjs", import.meta.url), "utf8"), /RELEASE_GATE_|SKIP_/, "no environment switch turns it off");
});

test("run as the build runs it: a refusal exits 1 before anything else; off Vercel it exits 0", () => {
  const run = (env) => spawnSync(process.execPath, [fileURLToPath(new URL("./release-gate.mjs", import.meta.url))], { encoding: "utf8", env: { PATH: process.env.PATH, NODE_OPTIONS: `--import ${new URL("./no-real-fetch.mjs", import.meta.url).href}`, ...env } });
  const bad = run({ VERCEL: "1", VERCEL_ENV: "production" });
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /BUILD REFUSED: this build does not name its commit/);
  const off = run({});
  assert.equal(off.status, 0, off.stderr);
});

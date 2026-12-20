// cicd4 (2026-12-20): the integrator's release steps (scripts/ship-lib.mjs), against a fake git, gh and curl.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ship, servesBuild, buildOf, parsePages, ShipRefused, PAGES, LIMITS } from "./ship-lib.mjs";

const SHA = "a".repeat(40);
const MAIN = "b".repeat(40);

/** A fake world: answers each command from the state; records every call. */
function world(over = {}) {
  const s = { main: MAIN, mainAfter: MAIN, ancestor: true, runAppearsAfter: 1, ciStates: ["in_progress ", "completed success"], live: ["1", "0"], versions: ['{"build":"bbbbbbbb"}', `{"build":"${SHA.slice(0, 12)}"}`], codes: {}, ...over };
  const calls = [];
  let finds = 0;
  let fetches = 0;
  const run = (cmd, args) => {
    calls.push([cmd, ...args].join(" "));
    const a = args.join(" ");
    if (cmd === "git") {
      if (a.startsWith("rev-parse --verify")) return `${SHA}\n`;
      if (a === "fetch -q origin") return (fetches++, "");
      if (a === "rev-parse refs/remotes/origin/main") return `${fetches > 1 ? s.mainAfter : s.main}\n`;
      if (a.startsWith("merge-base --is-ancestor")) {
        if (!s.ancestor) throw new Error("not ancestor");
        return "";
      }
      if (a.startsWith("push")) return "";
    }
    if (cmd === "gh") {
      if (a.startsWith("run list -R") && a.includes("-w CI")) return finds++ >= s.runAppearsAfter ? "50000001\n" : "\n";
      if (a.startsWith("run view 50000001") && a.includes("status,conclusion")) return `${s.ciStates.length > 1 ? s.ciStates.shift() : s.ciStates[0]}\n`;
      if (a.startsWith("run view 50000001") && a.includes("jobs")) return "ci-tests (2) failure\nci-check failure\n";
      if (a.includes("-w live-check.yml")) return `${s.live.length > 1 ? s.live.shift() : s.live[0]}\n`;
    }
    if (cmd === "curl") {
      const url = args.at(-1);
      if (url.endsWith("/api/version")) return s.versions.length > 1 ? s.versions.shift() : s.versions[0];
      const path = url.replace(/^https:\/\/[^/]+/, "");
      return s.codes[path] ?? "200";
    }
    throw new Error(`unexpected: ${cmd} ${a}`);
  };
  const slept = [];
  return { s, calls, run, sleep: async (ms) => slept.push(ms), slept, log: () => {} };
}
const go = (w, extra = {}) => ship({ sha: "HEAD", run: w.run, sleep: w.sleep, log: w.log, ...extra });

test("ships: integrator branch, CI by head sha, waits out a Live check, main unmoved, fast-forward to main, live, pages 200", async () => {
  const w = world();
  const r = await go(w);
  assert.deepEqual(r, { ciRun: "50000001", live: SHA });
  const pushes = w.calls.filter((c) => c.startsWith("git push"));
  assert.deepEqual(pushes, [`git push -q -f origin ${SHA}:refs/heads/builder/integrator`, `git push -q origin ${SHA}:refs/heads/main`], "main is never force-pushed");
  const order = (needle) => w.calls.findIndex((c) => c.includes(needle));
  assert.ok(order("refs/heads/builder/integrator") < order("-w CI") && order("-w CI") < order("run view 50000001") && order("run view 50000001") < order("live-check.yml") && order("live-check.yml") < order("refs/heads/main") && order("refs/heads/main") < order("/api/version"));
  assert.equal(w.calls.filter((c) => c.startsWith("curl") && !c.endsWith("/api/version")).length, PAGES.length);
  assert.ok(w.slept.includes(LIMITS.ciEveryMs), "CI read every 3 minutes");
  assert.ok(w.slept.includes(LIMITS.liveEveryMs), "waited for the running Live check");
  assert.ok(!w.calls.some((c) => / watch /.test(c)), "never gh run watch");
});

test("refuses: CI red, no CI run, main moved, a release without main, a Live check that never ends", async () => {
  await assert.rejects(go(world({ ciStates: ["completed failure"] })), (e) => e instanceof ShipRefused && /CI is not green \(completed failure\):\nci-tests \(2\) failure/.test(e.message));
  await assert.rejects(go(world({ runAppearsAfter: 999 })), /no CI run found/);
  const moved = world({ mainAfter: "c".repeat(40) });
  await assert.rejects(go(moved), /main moved \(bbbbbbbb -> cccccccc\)/);
  assert.ok(!moved.calls.some((c) => c.includes("refs/heads/main")), "nothing pushed to main");
  await assert.rejects(go(world({ ancestor: false })), /does not contain main/);
  await assert.rejects(go(world({ live: ["1"] }), { limits: { liveMaxMs: 240_000 } }), /a Live check is still running after 4 minutes/);
  await assert.rejects(go(world({ ciStates: ["in_progress "] }), { limits: { ciMaxMs: 360_000 } }), /still in_progress after 6 minutes/);
});

test("after main: the build must reach the site, and every page must answer 200", async () => {
  await assert.rejects(go(world({ versions: ['{"build":"bbbbbbbb"}'] }), { limits: { versionTries: 3 } }), /still serves bbbbbbbb after 3 reads/);
  await assert.rejects(go(world({ codes: { "/?tab=deals": "500" } })), /1 page did not answer 200: \/\?tab=deals 500/);
});

test("dry run reads everything and pushes nothing", async () => {
  const w = world({ runAppearsAfter: 0 });
  const r = await go(w, { dryRun: true });
  assert.equal(r.dryRun, true);
  assert.ok(!w.calls.some((c) => c.startsWith("git push")));
  assert.ok(!w.calls.some((c) => c.startsWith("curl")));
});

test("helpers: build match, version body, page list", () => {
  assert.ok(servesBuild("aaaaaaaa", SHA));
  assert.ok(servesBuild(SHA, "aaaaaaa"));
  assert.ok(!servesBuild("aaaaaa", SHA), "under 7 characters is no match");
  assert.ok(!servesBuild("bbbbbbbb", SHA));
  assert.ok(!servesBuild(null, SHA));
  assert.equal(buildOf('{"build":"abc1234"}'), "abc1234");
  assert.equal(buildOf("<html>"), null);
  assert.deepEqual(parsePages(""), [...PAGES]);
  assert.deepEqual(parsePages("/, /?tab=x"), ["/", "/?tab=x"]);
  assert.throws(() => parsePages("https://elsewhere.example/"), ShipRefused);
});

test("the tool reads no secret and calls only git, gh and curl", () => {
  for (const f of ["./ship-lib.mjs", "./ship.mjs"]) {
    const src = readFileSync(new URL(f, import.meta.url), "utf8").replace(/^\s*\/\/.*$/gm, "");
    assert.doesNotMatch(src, /process\.env\.[A-Z_]*(?:SECRET|TOKEN|KEY)/, f);
    const cmds = new Set([...src.matchAll(/run\("([a-z]+)"/g)].map((m) => m[1]));
    for (const c of cmds) assert.ok(["git", "gh", "curl"].includes(c), `${f} runs ${c}`);
  }
});

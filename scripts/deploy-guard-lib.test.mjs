import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MIN_NEW_PAGES, brokenTargets, confirmJudge, deploymentOf, firstJudge, issueBody, onlyFor, targetOf } from "./deploy-guard-lib.mjs";

const report = (build, failing, extra = {}) => ({ summary: { build, buildMatched: true, ...extra }, failing });
const f = (where, kind) => ({ where, kind, text: "x" });

test("a target is the where without its width", () => {
  assert.equal(targetOf("today/top@wide"), "today/top");
  assert.equal(targetOf("markets:equity@narrow"), "markets:equity");
});

test("only breaking kinds count; console noise and run-level findings do not", () => {
  const r = report("b", [f("a/x@wide", "console"), f("a/y@wide", "loading"), f("a/z@narrow", "error-boundary"), f("run", "load"), f("b/q@wide", "blank")]);
  assert.deepEqual([...brokenTargets(r)].sort(), ["a/z", "b/q"]);
});

test("no rollback outside a deploy, without an earlier report, or against the same build", () => {
  const cur = report("bbbbbbb1", [f("today/top@wide", "load")]);
  assert.equal(firstJudge({ current: cur, previous: report("aaaaaaa", []), expected: null }).verdict, "pass");
  assert.equal(firstJudge({ current: cur, previous: null, expected: "bbbbbbb1" }).verdict, "pass");
  assert.equal(firstJudge({ current: cur, previous: report("bbbbbbb9", []), expected: "bbbbbbb1" }).verdict, "pass");
  assert.equal(firstJudge({ current: { ...cur, summary: { ...cur.summary, buildMatched: false } }, previous: report("aaaaaaa", []), expected: "bbbbbbb1" }).verdict, "pass");
});

test("pages the earlier build already broke never undo a deploy", () => {
  const broken = ["x/1@wide", "x/2@wide", "x/3@wide", "today/top@wide"].map((w) => f(w, "status"));
  const j = firstJudge({ current: report("bbbbbbb", broken), previous: report("aaaaaaa", broken), expected: "bbbbbbb" });
  assert.equal(j.verdict, "pass");
});

test("Today newly broken, or MIN_NEW_PAGES pages, asks for a second load; fewer is only watched", () => {
  const prev = report("aaaaaaa", []);
  assert.equal(firstJudge({ current: report("bbbbbbb", [f("today/top@narrow", "not-started")]), previous: prev, expected: "bbbbbbb" }).verdict, "confirm");
  const two = [f("x/1@wide", "load"), f("x/2@wide", "load")];
  assert.equal(firstJudge({ current: report("bbbbbbb", two), previous: prev, expected: "bbbbbbb" }).verdict, "watch");
  const many = Array.from({ length: MIN_NEW_PAGES }, (_, i) => f(`x/${i}@wide`, "status"));
  const j = firstJudge({ current: report("bbbbbbb", many), previous: prev, expected: "bbbbbbb" });
  assert.equal(j.verdict, "confirm");
  assert.equal(onlyFor(j.newlyBroken), "x/0,x/1,x/2");
});

test("the second load decides: a flake undoes nothing, lasting breakage rolls back", () => {
  const newly = ["x/0", "x/1", "x/2"];
  assert.equal(confirmJudge({ newlyBroken: newly, again: null }).rollback, false);
  assert.equal(confirmJudge({ newlyBroken: newly, again: report("b", [f("x/0@wide", "load")]) }).rollback, false);
  const all = confirmJudge({ newlyBroken: newly, again: report("b", newly.map((t) => f(`${t}@wide`, "load"))) });
  assert.equal(all.rollback, true);
  assert.deepEqual(all.stillBroken, newly);
  assert.equal(confirmJudge({ newlyBroken: ["today/top"], again: report("b", [f("today/top@wide", "blank")]) }).rollback, true);
});

test("the promoted deployment is the newest ready production one of the commit", () => {
  const ds = [
    { url: "a.vercel.app", readyState: "READY", created: 1, meta: { githubCommitSha: "abcdef1234" } },
    { url: "b.vercel.app", readyState: "ERROR", created: 3, meta: { githubCommitSha: "abcdef1234" } },
    { url: "c.vercel.app", readyState: "READY", created: 2, meta: { githubCommitSha: "abcdef1234" } },
    { url: "d.vercel.app", readyState: "READY", created: 9, meta: { githubCommitSha: "0000000000" } },
  ];
  assert.equal(deploymentOf(ds, "abcdef1")?.url, "c.vercel.app");
  assert.equal(deploymentOf(ds, "abc"), null);
});

test("the issue names the commit and the pages and says what to do, in plain words", () => {
  const body = issueBody({ sha: "abcdef1234", stillBroken: ["today/top"], rolledBack: true, why: "", runUrl: "https://example.invalid/run", nowIso: "2026-12-19T00:00:00Z" });
  assert.match(body, /abcdef1/);
  assert.match(body, /- today\/top/);
  assert.match(body, /promotes the next deploy/);
  const held = issueBody({ sha: "abcdef1234", stillBroken: ["x"], rolledBack: false, why: "no secrets", runUrl: "", nowIso: "t" });
  assert.match(held, /NOT rolled back: no secrets/);
});

test("the live check runs the guard's three steps on deploys only, and never passes the token on a command line", () => {
  const wf = readFileSync(new URL("../.github/workflows/live-check.yml", import.meta.url), "utf8");
  for (const m of ["promote", "judge", "act"]) assert.match(wf, new RegExp(`deploy-guard\\.mjs ${m}`));
  assert.match(wf, /issues: write/);
  assert.doesNotMatch(wf, /--token/);
  const src = readFileSync(new URL("./deploy-guard.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(src, /--token/);
});

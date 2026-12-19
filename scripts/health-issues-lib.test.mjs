// One issue per red key: opened once, updated while red, closed after 6 hours not red, reopened not duplicated.
//   node --test scripts/health-issues-lib.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { CLOSE_AFTER_HOURS, REOPEN_WITHIN_DAYS, bodyOf, issuePlan, keyOf, lastRedOf } from "./health-issues-lib.mjs";

const T = Date.parse("2026-12-19T12:00:00Z");
const H = 3_600_000;
const row = (id, text = `${id} is down`) => ({ id, group: "jobs", level: "red", text, todo: "Read /api/health.", since: "2026-12-19T10:00:00Z" });
const issue = (number, id, state, lastRedMs, closedAt = null) => ({ number, state, closed_at: closedAt, body: bodyOf(row(id), new Date(lastRedMs).toISOString(), "") });

test("a new red key opens one issue with its key, plain words and what to do", () => {
  const p = issuePlan([row("job-collect")], [], T);
  assert.equal(p.length, 1);
  assert.equal(p[0].op, "open");
  assert.match(p[0].title, /job-collect is red/);
  assert.match(p[0].body, /What to do:\*\* Read \/api\/health\./);
  assert.equal(keyOf({ body: p[0].body }), "job-collect");
  assert.equal(lastRedOf({ body: p[0].body }), T);
});

test("a key still red updates its open issue (no second issue, no email); another key's issue is left alone while red", () => {
  const p = issuePlan([row("a"), row("b")], [issue(7, "a", "open", T - 2 * H), issue(8, "b", "open", T - 2 * H)], T);
  assert.deepEqual(p.map((x) => [x.op, x.number]), [["update", 7], ["update", 8]]);
  assert.equal(lastRedOf({ body: p[0].body }), T, "the last-red stamp moves on");
});

test("not red: closed only after the hold, so a flapping key does not open and close every run", () => {
  const recent = issuePlan([], [issue(7, "a", "open", T - 2 * H)], T);
  assert.deepEqual(recent, [], `red ${2} hours ago: kept open (hold ${CLOSE_AFTER_HOURS} hours)`);
  const old = issuePlan([], [issue(7, "a", "open", T - CLOSE_AFTER_HOURS * H)], T);
  assert.deepEqual(old.map((x) => [x.op, x.number, x.id]), [["close", 7, "a"]]);
});

test("red again: the recently closed issue is reopened; after the reopen window a new one is opened", () => {
  const soon = issuePlan([row("a")], [issue(7, "a", "closed", T - 30 * H, new Date(T - 24 * H).toISOString())], T);
  assert.deepEqual(soon.map((x) => [x.op, x.number]), [["reopen", 7]]);
  const late = issuePlan([row("a")], [issue(7, "a", "closed", T - 40 * 86_400_000, new Date(T - (REOPEN_WITHIN_DAYS + 1) * 86_400_000).toISOString())], T);
  assert.deepEqual(late.map((x) => x.op), ["open"]);
});

test("an issue without this job's marker is never touched; an open one beats a closed duplicate", () => {
  assert.deepEqual(issuePlan([], [{ number: 3, state: "open", body: "someone's own issue" }], T), []);
  const p = issuePlan([row("a")], [issue(5, "a", "closed", T - 30 * H, new Date(T - 20 * H).toISOString()), issue(9, "a", "open", T - H)], T);
  assert.deepEqual(p.map((x) => [x.op, x.number]), [["update", 9]]);
});

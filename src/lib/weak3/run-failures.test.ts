// weak3 (W5): the fold behind /api/jobs?runs=failures. Pure: made-up run rows in the collector's note shape.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { freshFailures } from "./run-failures.ts";

test("only runs stored not ok count; standing refusals are left out; new failures keep their step and note", () => {
  const rows = [
    { at: "2026-12-23T11:00:00Z", ok: false, note: "prices 40 stored · crowd failed: the board read timed out (12.0 s) · growth any stopped: api.nasdaq.com refused the request" },
    { at: "2026-12-23T10:30:00Z", ok: false, note: "growth any stopped: api.nasdaq.com refused the request" },
    { at: "2026-12-23T10:00:00Z", ok: true, note: "prices 40 stored · crowd 120 rows" },
    { at: "2026-12-23T09:30:00Z", ok: false, note: "crowd failed: Kalshi answered 429" },
  ];
  const r = freshFailures(rows);
  assert.equal(r.runs, 4);
  assert.equal(r.notOk, 3);
  assert.deepEqual(r.failures.map((f) => [f.at, f.step]), [["2026-12-23T11:00:00Z", "crowd"], ["2026-12-23T09:30:00Z", "crowd"]]);
  assert.match(r.failures[0].note, /the board read timed out/);
  assert.deepEqual(r.byStep, { crowd: 2 });
});

test("the route serves it behind the jobs secret and reads only", () => {
  const route = readFileSync(new URL("../../routes/api/jobs.ts", import.meta.url), "utf8");
  const at = route.indexOf('params.get("runs") === "failures"');
  assert.ok(at > 0 && route.lastIndexOf("if (!allowed(request))", at) > 0, "behind the secret");
  const sqlText = readFileSync(new URL("./run-failures.ts", import.meta.url), "utf8");
  assert.match(sqlText, /RUN_FAILURES_SQL = "select at::text as at, ok, note from collector_runs/);
  assert.doesNotMatch(sqlText, /\b(insert|update|delete)\b/i);
});

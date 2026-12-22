// ratings5: the What works list of every idea searched is worded from the results files only.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { searchHeadline, searchRows } from "./words.ts";
import { ratings5EdgeRun } from "./edge-results.ts";
import { learn8Edges } from "../learn/learn8-arms.ts";

test("learn8's six ideas read as tried and failed, ratings5's as their run says, the insider record as forward", () => {
  const rows = searchRows(learn8Edges, ratings5EdgeRun);
  assert.equal(rows.filter((r) => r.registerId === "2026-12-21-learn8-edge-scan").length, 6);
  assert.ok(rows.filter((r) => r.registerId === "2026-12-21-learn8-edge-scan").every((r) => r.group === "failed"));
  assert.equal(rows.filter((r) => r.registerId === "2026-12-22-ratings5-edge-family").length, 6);
  assert.equal(rows.at(-1)?.group, "forward record");
  if (!ratings5EdgeRun) assert.ok(rows.filter((r) => r.registerId === "2026-12-22-ratings5-edge-family").every((r) => r.group === "not yet run"));
  else {
    // the one run (2026-12-22): no cell survived, so no row says survived and the headline says none did
    assert.equal(ratings5EdgeRun.survived.length, 0);
    assert.ok(rows.every((r) => r.group !== "survived, forward test needed"));
    assert.match(searchHeadline(rows), /none survived/);
    assert.match(rows.find((r) => r.id === "LAG-SHORT-120")!.line, /as a short after costs/);
  }
  assert.match(searchHeadline(rows), /tested on past prices after costs/);
});

test("a made-up run: a survivor is never called an edge, a failure says why", () => {
  const fake = { registerId: "2026-12-22-ratings5-edge-family", cells: [
    { id: "SPIN-120", unit: "quarter", verdict: "survives", why: "paid after costs in both periods", later: { mean: 0.03, t: 4.1, n: 20 } },
    { id: "NOTICE-60", unit: "month", verdict: "did not survive", why: "lost in the later period", later: { mean: -0.01, t: -1, n: 40 } },
  ] };
  const rows = searchRows(null, fake);
  const s = rows.find((r) => r.id === "SPIN-120")!;
  assert.equal(s.group, "survived, forward test needed");
  assert.match(s.line, /\+3\.00% a trade after costs/);
  assert.match(rows.find((r) => r.id === "NOTICE-60")!.line, /Lost in the later period/);
  assert.match(searchHeadline(rows), /1 survived and wait for a forward test/);
});

test("the page component types no figure and no plain BUY", () => {
  const src = readFileSync(new URL("../../components/edge-search.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(src, /\d+(\.\d+)?%/);
  assert.doesNotMatch(src, /\bBUY\b/);
  assert.match(src, /searchRows\(/);
});

test("ratings6: the attack's breaks and the dividend cells are worded from their own run; nothing reads as an edge", async () => {
  const { ratings6Run } = await import("../ratings6/results.ts");
  const rows = searchRows(learn8Edges, ratings5EdgeRun, ratings6Run);
  const lag = rows.find((r) => r.id === "LAG-SHORT-120")!;
  if (ratings6Run?.attack?.verdict === "broken") assert.match(lag.line, /it broke on /);
  const div = rows.filter((r) => r.registerId === "2026-12-22-ratings6-dividend-family");
  assert.equal(div.length, 4);
  assert.ok(rows.every((r) => r.group !== "survived, forward test needed"));
  assert.equal(rows.filter((r) => r.group === "forward record").length, 2);
  const noRun = searchRows(learn8Edges, ratings5EdgeRun, null);
  assert.ok(noRun.filter((r) => r.registerId === "2026-12-22-ratings6-dividend-family").every((r) => r.group === "not yet run"));
  assert.match(noRun.find((r) => r.id === "LAG-SHORT-120")!.line, /not run yet/);
});

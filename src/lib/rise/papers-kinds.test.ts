// rise8: which kind a stored paper is, and whether it stands beside a day.
import assert from "node:assert/strict";
import { test } from "node:test";
import { paperOf, papersOn } from "./papers-kinds.ts";
import { paperKinds } from "./papers.server.ts";

test("each served paper has one kind; amended papers, reports and late notices have none", () => {
  assert.deepEqual(["6-K", "425", "SC TO-T", "SC 14D9", "DEFM14A", "PREM14C", "20-F", "25-NSE", "15-12G", "8-K 2.03", "8-K 2.06", "8-K 5.07", "8-K 4.02"].map(paperOf), ["foreign-news", "takeover-paper", "takeover-paper", "takeover-paper", "takeover-paper", "takeover-paper", "foreign-year", "listing-paper", "listing-paper", "debt", "write-down", "other-8-K", "other-8-K"]);
  assert.deepEqual(["6-K/A", "425/A", "10-Q", "10-K", "NT 10-Q", "SC TO-T/A"].map(paperOf), [null, null, null, null, null, null]);
  for (const k of [...paperKinds("6-K", ""), ...paperKinds("F-4", ""), ...paperKinds("8-K", "2.05,5.07,2.02")]) assert.ok(paperOf(k), k);
});
test("the day and the session before count, nothing later", () => {
  const rows = [[8, "foreign-news"], [9, "debt"], [10, "foreign-news"], [11, "takeover-paper"]] as const;
  assert.deepEqual(papersOn(rows, 10), ["foreign-news", "debt"]); assert.deepEqual(papersOn(rows, 7), []); assert.deepEqual(papersOn(undefined, 7), []);
});

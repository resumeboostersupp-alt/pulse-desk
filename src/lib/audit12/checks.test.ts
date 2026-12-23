// audit12: data-check rules that disagreed with the code they check (research/audit12/audit.md, section A).
import { test } from "node:test";
import assert from "node:assert/strict";
import { CHECKS, PROFILE_SLACK_DAYS } from "../audit1/checks.ts";
import { REREAD_PAYER_DAYS, readOrder } from "../dividends.ts";

const DAY = 86_400_000;

test("div-profile-stale counts a payer only once its due re-read is PROFILE_SLACK_DAYS late (it was 10 days against a 14-day re-read)", () => {
  const c = CHECKS.find((x) => x.id === "div-profile-stale")!;
  const days = Number(/interval '(\d+) days'/.exec(c.bad)?.[1]);
  assert.equal(days, REREAD_PAYER_DAYS + PROFILE_SLACK_DAYS);
  assert.ok(days > REREAD_PAYER_DAYS, "a payer the reader is not yet due to re-read is never counted stale");
  // The reader's own rule: a payer read 12 days ago is not due; one read 15 days ago is.
  const now = Date.parse("2030-01-20T00:00:00Z");
  const have = new Map([["A", { at: now - 12 * DAY, ok: true, payer: true }], ["B", { at: now - 15 * DAY, ok: true, payer: true }]]);
  assert.deepEqual(readOrder(["A", "B"], have, now), ["B"]);
});

test("insider-bad-rows lists the rows the Insider trades card leaves out, each with its filing", () => {
  const c = CHECKS.find((x) => x.id === "insider-bad-rows")!;
  assert.equal(c.family, "fundamentals");
  for (const col of ["accession", "symbol", "shares", "price", "cause"]) assert.match(c.bad, new RegExp(`\\b${col}\\b`));
  assert.match(c.bad, /price < 0 or shares <= 0/);
});

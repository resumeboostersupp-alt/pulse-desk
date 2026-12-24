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

test("the crowd step's note while Kalshi cools off after a refusal is a step cut short, not a new failure", async () => {
  const { unreadNote } = await import("../board-reads.ts");
  const { noteState, splitFailures } = await import("../collector-budget.ts");
  const groups = ["Rates", "Inflation", "Jobs", "Fuel", "NBA", "NFL"];
  // main: the same words whether Kalshi failed or was not asked, so /api/health named "crowd" a new failure
  const failed = `crowd 105; ${unreadNote("Kalshi", groups)}`;
  assert.equal(noteState(failed), "failed");
  const cooling = `crowd 105; ${unreadNote("Kalshi", groups, true)}`;
  assert.equal(noteState(cooling), "degraded");
  assert.deepEqual(splitFailures(cooling).fresh, []);
  assert.equal(unreadNote("Kalshi", [], true), "");
});

test("props-book's writer, stopped by Kalshi's wait signal, reads as cut short", async () => {
  const { noteState } = await import("../collector-budget.ts");
  const { kalshiWaitReason } = await import("../kalshi-grade-pace.ts");
  const wait = kalshiWaitReason(new Error("Kalshi is cooling off after a refusal"));
  assert.equal(noteState(`props-book partial: ${wait}, the rest wait for the next run`), "degraded");
  // audit17 (brief 2026-12-24, audit16's ranked list): the pause written in failure words is read as the pause it is.
  assert.equal(noteState("props-book failed: Kalshi is cooling off after a refusal"), "degraded");
  assert.equal(noteState("props-book failed: Kalshi is cooling off after a refusal; props-book failed: Bovada 503"), "failed");
  const fs = await import("node:fs");
  assert.match(fs.readFileSync(new URL("../props-book-line.server.ts", import.meta.url), "utf8"), /props-book partial: \$\{wait\}/);
});

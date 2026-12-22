// polish1 item 4: /api/health's dataCheck block (datacheck1, standing.ts judgeStanding) reaches the site's health list
// (site-health.ts healthItems), so the header's Health pill shows it and the Health alert (scripts/health-alert.mjs)
// raises its issue when a sampled table starts to disagree with its stored rows or the check stops running.
import assert from "node:assert/strict";
import { test } from "node:test";
import { healthItems, judgeAlert } from "../site-health.ts";
import { judgeStanding, type Standing } from "../datacheck1/standing.ts";

const NOW = Date.parse("2026-12-22T21:00:00Z");
const iso = (minAgo: number) => new Date(NOW - minAgo * 60_000).toISOString();
const body = (dataCheck: unknown) => ({ ok: true, checks: [{ id: "collector", ok: true, text: "ran" }], dataCheck });
const tally = (bad: number, prevBad: number | null) => ({ bad, checked: 93, at: iso(10), prevBad, prevAt: prevBad == null ? null : iso(40), check: "formulas" as const, text: "Best bets: each leg's fee", examples: [] });
const standing = (minAgo: number, tallies: Standing["tallies"]): Standing => ({ v: 1, at: iso(minAgo), ran: ["formulas"], errors: [], tallies });
const block = (s: Standing) => {
  const v = judgeStanding(s, NOW);
  return { level: v.level, text: v.text, at: v.at, ageMin: v.ageMin, items: v.items.filter((i) => i.level !== "green").slice(0, 12) };
};

test("disagreements that rose since the last reading are a red health item, and fail the alert", () => {
  const items = healthItems(body(block(standing(10, { "formulas:best-leg-fee": tally(6, 4) }))));
  const red = items.filter((i) => i.id.startsWith("datacheck"));
  assert.equal(red.length, 1);
  assert.equal(red[0].level, "red");
  assert.match(red[0].text, /6 of 93 disagree/);
  assert.equal(judgeAlert(items, {}, NOW).fail, true);
});

test("no run for six hours is red; standing disagreements are one amber item that never fails the alert", () => {
  const late = healthItems(body(block(standing(7 * 60, {})))).filter((i) => i.id.startsWith("datacheck"));
  assert.deepEqual(late.map((i) => i.level), ["red"]);
  assert.match(late[0].text, /last ran 7 hours ago/);
  const standingOnly = healthItems(body(block(standing(10, { "formulas:best-leg-fee": tally(4, 4), "prices:closes-gaps": tally(1, 1) })))).filter((i) => i.id.startsWith("datacheck"));
  assert.deepEqual(standingOnly.map((i) => [i.id, i.level]), [["datacheck", "amber"]]);
  assert.equal(judgeAlert(standingOnly, {}, NOW).fail, false);
  const green = healthItems(body(block(standing(10, { "formulas:best-leg-fee": tally(0, 0) })))).filter((i) => i.id.startsWith("datacheck"));
  assert.deepEqual(green.map((i) => i.level), ["green"]);
  assert.deepEqual(healthItems(body(undefined)).filter((i) => i.id.startsWith("datacheck")), [], "no block (an older server): no item");
});

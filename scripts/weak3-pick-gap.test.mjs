// weak3: the pick-gap read's pure parts (register 2026-12-24-weak3-pick-gap-why-read). Made-up rows; no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { eligibleRows, pickGap, statOf } from "./weak3-pick-gap.mjs";

const row = (id, subject, made, group, ours, quoted, hit, extra = {}) => ({ id, kind: "crowd", subject, made_at: made, due_at: `2026-12-${String(10 + (id % 5)).padStart(2, "0")}T00:00:00Z`, quoted, hit, detail: { group, ours, hoursLeft: 50, title: "Miami International high, Dec 9", label: "A Player 60+ recyds", ...extra } });

test("first made row per subject, models8's eligibility, Props and Weather only", () => {
  const rows = eligibleRows([
    row(1, "S1", "2026-12-02", "Props", 0.4, 0.5, true),
    row(2, "S1", "2026-12-01", "Props", 0.3, 0.5, true),
    row(3, "S2", "2026-12-01", "Props", 1, 0.5, true),
    row(4, "S3", "2026-12-01", "Economy", 0.4, 0.5, true),
    row(5, "S4", "2026-12-01", "Weather", 0.4, 0.5, null),
  ]);
  assert.deepEqual(rows.map((r) => [r.subject, r.ours]), [["S1", 0.3]]);
  assert.equal(statOf("A Player 5+ rec"), "receptions");
  assert.equal(statOf("A Player 60+ recyds"), "receiving yards");
  assert.equal(statOf("A Player 50+ rush"), "rushing yards");
});

test("the Murphy parts and the clustered gap: a price that always says what happens beats a coin", () => {
  const rows = [];
  for (let i = 0; i < 200; i++) rows.push(row(i, `W${i}`, "2026-12-01", "Weather", 0.5, i % 2 ? 0.95 : 0.05, i % 2 === 1));
  const g = pickGap(eligibleRows(rows)).Weather;
  assert.equal(g.rows, 200);
  assert.equal(g.ours.brier, 0.25);
  assert.equal(g.ours.resolution, 0);
  assert.ok(g.price.resolution > 0.2 && g.price.reliability < 0.01);
  assert.ok(g.all.gap > 0.24 && g.all.days === 5);
  assert.equal(g.byLead["over 48 h"].n, 200);
  assert.equal(pickGap(eligibleRows(rows.slice(0, 10))).Weather.all.note, "too few");
});

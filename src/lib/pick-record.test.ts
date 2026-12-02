import test from "node:test";
import assert from "node:assert/strict";
import { pickLine, pickRecord, type PickRow } from "./pick-record.ts";

const row = (group: string, title: string, slot: string, label: string, crowd: number, ours: number | null, hit: boolean): PickRow => ({ group, title, slot, label, crowd, ours, hit });

test("one pick per event, from the first day it was written down", () => {
  const rows = [
    row("Weather", "Chicago high, Dec 1", "2026-11-30", "40 to 41", 0.6, 0.3, true),
    row("Weather", "Chicago high, Dec 1", "2026-11-30", "42 to 43", 0.3, 0.5, false),
    // A later day for the same event is ignored.
    row("Weather", "Chicago high, Dec 1", "2026-12-01", "40 to 41", 0.1, 0.9, true),
    row("Weather", "Miami high, Dec 1", "2026-11-30", "80 to 81", 0.5, 0.6, false),
    row("Weather", "Miami high, Dec 1", "2026-11-30", "82 to 83", 0.4, 0.3, true),
  ];
  const [t] = pickRecord(rows);
  assert.equal(t.events, 2);
  assert.equal(t.crowdRight, 1);
  assert.equal(t.oursRight, 0);
  assert.equal(t.differed, 1);
  assert.equal(t.crowdRightWhenDiffered, 1);
  assert.equal(t.rows, 4);
  assert.ok(t.crowdMiss != null && t.oursMiss != null && t.crowdMiss < t.oursMiss);
});

test("props are one yes-or-no pick per line; rows without our chance are left out", () => {
  const rows = [
    row("Props", "KC at DEN", "2026-11-29", "Kelce 5+ rec", 0.6, 0.4, false),
    row("Props", "KC at DEN", "2026-11-29", "Mahomes 250+ yds", 0.55, 0.7, true),
    row("Props", "KC at DEN", "2026-11-29", "Rookie 2+ rec", 0.5, null, true),
    row("Climate", "Solo", "2026-11-29", "only row", 0.5, 0.5, true),
  ];
  const props = pickRecord(rows).find((t) => t.group === "Props");
  assert.deepEqual([props?.events, props?.crowdRight, props?.oursRight, props?.differed, props?.oursRightWhenDiffered], [2, 1, 2, 1, 1]);
  // A single-row event names no pick, and Climate is counted as Weather.
  assert.equal(pickRecord(rows).find((t) => t.group === "Weather")?.events, 0);
});

test("the sentence says who leads and when there is too little to say", () => {
  assert.match(pickLine(undefined), /no score/);
  const t = pickRecord([row("Props", "g", "d", "a", 0.6, 0.4, false)])[0];
  assert.match(pickLine(t), /ours has been right more often/);
  assert.match(pickLine(t), /620 to 780/);
});

test("under the pick rule the shown pick is the crowd's, counted as deferred and never as a win", () => {
  const before = pickRecord([row("Props", "g", "d", "a", 0.6, 0.4, false)])[0];
  assert.equal(before.deferred, 0);
  assert.equal(before.shownRight, 1);
  const after = pickRecord([{ ...row("Props", "g", "d", "a", 0.6, 0.4, false), b: 0 }])[0];
  assert.equal(after.deferred, 1);
  assert.equal(after.shownRight, 0);
  assert.equal(after.oursRight, 1);
  assert.match(pickLine(after), /shown as ours at the time was the crowd/);
});

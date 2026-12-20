// nfl2 (2026-12-20): each injury-report row says since when the site has read the player's status, and from where
// (the official report's week via nflverse, or the weekly roster's reserve list). nflverse's injury file carries no
// report date, so the date is the New York day the status reached the site.
//   node --experimental-strip-types --test src/lib/nfl2-injury.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { statusSince, statusSource, type TrailStep } from "./nfl-injury.ts";

const trail: TrailStep[] = [
  { d: "2026-12-16", p: "DNP", s: "" },
  { d: "2026-12-17", p: "Limited", s: "" },
  { d: "2026-12-18", p: "Limited", s: "Questionable" },
  { d: "2026-12-19", p: "Limited", s: "Out" },
  { d: "2026-12-20", p: "", s: "Out" },
];

test("the status date is the first day of the unbroken run of that status at the end of the trail", () => {
  assert.equal(statusSince(trail, "Out"), "2026-12-19");
  assert.equal(statusSince(trail.slice(0, 3), "Questionable"), "2026-12-18");
  assert.equal(statusSince(trail, "Questionable"), null, "no longer his status");
  assert.equal(statusSince([], "Out"), null);
  assert.equal(statusSince(trail, ""), null);
});

test("each status names its source", () => {
  assert.equal(statusSource({ status: "Out", reserve: null }, 15, 15), "NFL injury report week 15, via nflverse");
  assert.equal(statusSource({ status: "", reserve: "IR" }, 15, 15), "reserve list, nflverse weekly roster week 15");
  assert.equal(statusSource({ status: "", reserve: null }, null, null), "on the report, no game status yet");
});

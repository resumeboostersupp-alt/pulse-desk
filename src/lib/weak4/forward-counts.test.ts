// weak4: the four challengers' forward counts read no outcome.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { challengerCounts, WEAK3_FORWARD_FROM, type CountRow } from "./forward-counts.ts";

const now = Date.now();
const from = Date.parse(WEAK3_FORWARD_FROM);
const iso = (ms: number) => new Date(ms).toISOString();
const row = (over: Partial<CountRow>): CountRow => ({ made_at: iso(from + 3600_000), due_at: iso(from + 30 * 3600_000), graded: false, group: "Weather", ours: 0.3, ...over });

test("counts each challenger's rows, due days, graded and past due", () => {
  const rows = [
    row({}),
    row({ made_at: iso(from - 60_000) }),
    row({ group: "Weather", oursObs: 0.4, graded: true, due_at: iso(from + 54 * 3600_000) }),
    row({ group: "Props", ours: 0.5, oursInj: 0.5 }),
    row({ group: "Props", ours: 0.5, oursInj: 0.6, due_at: iso(now - 60_000) }),
    row({ group: "Props", ours: null }),
    row({ group: "Economy", ours: null, oursGas: 0.4 }),
    row({ group: "Economy", ours: null, oursGas: null }),
    row({ group: "Climate", ours: null, oursRain: 0.2 }),
  ];
  const c = challengerCounts(rows, now);
  assert.equal(c.weak3Weather.rows, 2, "the row made before weak3's start is left out");
  assert.equal(c.weak3Weather.dueDays, 2);
  assert.equal(c.weak3Weather.graded, 1);
  assert.equal(c.weak3Props.rows, 2);
  assert.equal(c.weak4Weather.rows, 1);
  assert.equal(c.weak4Props.rows, 2);
  assert.equal(c.weak4PropsChanged.rows, 1);
  assert.equal(c.weak4PropsChanged.pastDue, 1);
  assert.equal(c.weak4Gas.rows, 1);
  assert.equal(c.weak4Rain.rows, 1);
});

test("the read selects no hit or outcome", () => {
  const src = readFileSync(new URL("./forward-counts.server.ts", import.meta.url), "utf8").replace(/\/\/.*$/gm, "");
  assert.doesNotMatch(src, /\bhit\b|\boutcome\b/);
  assert.match(src, /graded_at is not null as graded/);
});

test("the route serves the counts only with dry=1, inside the window, behind the secret", () => {
  const route = readFileSync(new URL("../../routes/api/bets14.ts", import.meta.url), "utf8");
  assert.match(route, /mode === "challengers" && url\.searchParams\.get\("dry"\) !== "1"/);
  assert.ok(route.indexOf("tickWindowOpen") < route.indexOf("readChallengerCounts"), "the window is checked first");
  assert.ok(route.indexOf("CRON_SECRET") < route.indexOf("readChallengerCounts"));
});

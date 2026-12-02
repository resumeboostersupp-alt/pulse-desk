// Checks of the pure helpers in scripts/backtest-props-sportsbook-line.mjs and scripts/backtest-props-gate.mjs.
// Run: node --test scripts/props-tests-scripts.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { unitsFrom as bookUnits, report, headlineOf } from "./backtest-props-sportsbook-line.mjs";
import { unitsFrom as gateUnits, mergeFrozen, yardstick } from "./backtest-props-gate.mjs";

test("sportsbook line: export rows become units; tallies give the no-exact-match share and wide drops by week", () => {
  const rows = [
    { subject: "26DEC03KCLA|rec|travis kelce", detail: JSON.stringify({ game: "26DEC03KCLA", stat: "rec", player: "Travis Kelce", pos: null, week: 13, season: 2026, kickoff: "2026-12-04T01:15:00Z", hoursBefore: 5.2, crowd: 0.6, book: 0.587 }), outcome: { result: "yes" } },
    { subject: "x", detail: { game: "g", stat: "rush", crowd: "nope", book: 0.5 } },
  ];
  const units = bookUnits(rows, () => "TE");
  assert.equal(units.length, 1);
  assert.equal(units[0].pos, "TE");
  assert.equal(units[0].result, "yes");
  const rep = report(units, [{ detail: { season: 2026, week: 13, players: 10, noExactMatch: 3, wideDrops: 2 } }]);
  assert.equal(rep.noExactMatchShare, 0.3);
  assert.deepEqual(rep.wideByWeek, { "2026-w13": 2 });
  assert.deepEqual(rep.byHours.map((b) => b.units), [0, 1, 0, 0]);
  assert.match(headlineOf({ verdict: "running", units: 1 }), /Still collecting/);
});

test("model gate: the freeze is append-only and reports a changed copy instead of writing it", () => {
  const row = (crowd) => ({ subject: "g|rush|a", detail: { game: "g", stat: "rush", player: "A", season: 2026, week: 10, phase: "learn", kickoffDay: "2026-11-15", threshold: 50, crowd, wide: false }, outcome: { result: "no" } });
  const first = mergeFrozen([], gateUnits([row(0.5)]));
  assert.equal(first.added, 1);
  const again = mergeFrozen(first.units, gateUnits([row(0.5)]));
  assert.equal(again.added, 0);
  assert.deepEqual(again.conflicts, []);
  const changed = mergeFrozen(first.units, gateUnits([row(0.7)]));
  assert.deepEqual(changed.conflicts, ["g|rush|a"]);
  assert.equal(changed.units[0].crowd, 0.5);
});

test("model gate: the yardstick keeps non-playing units, clusters by game and counts wide drops by week and stat", () => {
  const u = (game, crowd, result, extra = {}) => ({ key: `${game}${crowd}`, game, stat: "rec", week: 10, crowd, wide: false, result, played: true, ...extra });
  const units = [u("a", 0.6, "yes"), u("a", 0.4, "no"), u("b", 0.5, "no", { played: false }), u("b", 0.5, "yes", { wide: true }), u("c", 0.5, "unsettled")];
  const y = yardstick(units);
  assert.equal(y.settled, 4);
  assert.equal(y.priced, 3);
  assert.equal(y.nonPlaying, 1);
  assert.equal(y.games, 2);
  assert.deepEqual(y.wideDropsByWeekStat, { "w10 rec": 1 });
  assert.ok(Math.abs(y.crowdBrier - (0.16 + 0.16 + 0.25) / 3) < 1e-12);
  assert.ok(Math.abs(y.nonPlayingCrowdBrier - 0.25) < 1e-12);
  assert.deepEqual(y.unitsByWeek, { w10: 5 });
  assert.equal(y.t6AfterGameDay, 0);
  assert.equal(yardstick([u("d", 0.5, "no", { t6AfterGameDay: true })]).t6AfterGameDay, 1);
});

test("model gate: an export row carries the after-game-day check through", () => {
  const row = { subject: "g|rec|a", detail: { game: "g", stat: "rec", player: "A", season: 2026, week: 10, phase: "learn", kickoffDay: "2026-11-15", threshold: 4, crowd: 0.5, wide: false, t6AfterGameDay: true }, outcome: { result: "yes" } };
  assert.equal(gateUnits([row])[0].t6AfterGameDay, true);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { buildIndex, impliedPoints, points, project, scoreSeason, type GameRec, type Line, type Pos } from "./nfl-model.ts";

const line = (pid: string, team: string, ry: number, recy = 0, rec = 0, td = 0): Line => ({ pid, name: pid, team, ra: 10, ry, rtd: td, tgt: rec, rec, recy, rectd: 0 });
const pos: Record<string, Pos> = { a1: "RB", a2: "RB", b1: "RB", b2: "RB" };

/** A is always the better back on his team by a wide margin; same for B. */
function season(weeks: number): GameRec[] {
  const out: GameRec[] = [];
  for (let week = 1; week <= weeks; week++) {
    out.push({
      id: `g${week}`, week, home: "AAA", away: "BBB", homePts: 24, awayPts: 17, total: 41, homeSpread: -3, indoor: false,
      lines: [line("a1", "AAA", 100 + week), line("a2", "AAA", 20), line("b1", "BBB", 80), line("b2", "BBB", 15 + week)],
    });
  }
  return out;
}

test("points counts yards, touchdowns and catches", () => {
  assert.equal(points(line("x", "AAA", 50, 30, 4, 1)), 8 + 6 + 2);
});

test("implied points split the total by the spread", () => {
  assert.equal(impliedPoints(44, -4, true), 24);
  assert.equal(impliedPoints(44, -4, false), 20);
  assert.equal(impliedPoints(null, -4, true), null);
});

test("a projection reads nothing from the week it projects or later", () => {
  const games = season(8);
  const before = project(buildIndex(games, pos, 5), "recent+defense+game-total", "a1", "RB", "AAA", "BBB", 24)!;
  games[4].lines[0].ry = 9999;
  games[7].lines[0].ry = 9999;
  const after = project(buildIndex(games, pos, 5), "recent+defense+game-total", "a1", "RB", "AAA", "BBB", 24)!;
  assert.equal(after.proj, before.proj);
});

test("a player with fewer than two games gets no projection", () => {
  assert.equal(project(buildIndex(season(1), pos, 2), "season-average", "a1", "RB", "AAA", "BBB", null), null);
});

test("adjustments are bounded", () => {
  const made = project(buildIndex(season(8), pos, 9), "recent+defense+game-total", "a1", "RB", "AAA", "BBB", 60)!;
  assert.ok(made.defense >= 0.75 && made.defense <= 1.3);
  assert.ok(made.gameTotal >= 0.8 && made.gameTotal <= 1.25);
});

test("scoring finds the obvious best back and reports the random rate", () => {
  const scores = scoreSeason(season(9), pos)!;
  const used = scores.variants.find((v) => v.variant === scores.best)!;
  assert.equal(used.top1.RB.hits, used.top1.RB.n);
  assert.equal(used.top1.RB.n, 5);
  assert.equal(scores.random1.RB, 0.25);
});

test("touchdowns lean on red-zone role until a player has many games", () => {
  const games = season(4);
  // a1 scored twice on one red-zone look; a2 had six looks inside the 20 a game and never scored.
  for (const game of games) {
    game.lines[0] = { ...game.lines[0], rtd: game.week === 1 ? 2 : 0, rz: game.week === 1 ? 1 : 0, rztd: game.week === 1 ? 1 : 0 };
    game.lines[1] = { ...game.lines[1], rz: 6, rztd: 0 };
    game.lines[2] = { ...game.lines[2], rtd: 1, rz: 4, rztd: 1 };
  }
  const index = buildIndex(games, pos, 5);
  const plain = project(index, "season-average", "a2", "RB", "AAA", "BBB", null)!;
  const role = project(index, "expected-touchdowns", "a2", "RB", "AAA", "BBB", null)!;
  assert.ok(role.expectedTd > 0);
  assert.ok(role.proj > plain.proj, "a heavy red-zone role with no scores yet is projected above his raw average");
  const lucky = project(index, "expected-touchdowns", "a1", "RB", "AAA", "BBB", null)!;
  assert.ok(lucky.proj < project(index, "season-average", "a1", "RB", "AAA", "BBB", null)!.proj);
});

test("a missing teammate adds work only in the methods that use it, and never more than half", () => {
  const index = buildIndex(season(6), pos, 7);
  const alone = project(index, "season+absences", "a2", "RB", "AAA", "BBB", null, ["a1"])!;
  const usual = project(index, "season+absences", "a2", "RB", "AAA", "BBB", null)!;
  assert.ok(alone.absence > 0 && alone.absence <= 0.5 * alone.base + 1e-9);
  assert.equal(usual.absence, 0);
  assert.equal(project(index, "season-average", "a2", "RB", "AAA", "BBB", null, ["a1"])!.absence, 0);
});

test("the usual quarterback is the one who led the team most often", () => {
  const games = season(5).map((g, i) => ({ ...g, qb: { home: { pid: i === 0 ? "q2" : "q1", name: i === 0 ? "Backup" : "Starter" } } }));
  assert.deepEqual(buildIndex(games, pos, 6).usualQb.get("AAA"), { pid: "q1", name: "Starter" });
});

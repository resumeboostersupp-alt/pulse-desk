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

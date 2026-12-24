// weak4: the Props "injury news" challenger (register 2026-12-24-weak4-props-injury-news-forward).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { PROP_INFO, propChance, recalibrate } from "../props.ts";
import { weak4ChallengerParams } from "./challengers-params.ts";
import { injuryChallenger, type InjGame, type InjSeason } from "./props-injury.ts";

const cal = { a: -0.19, b: 0.84 };
const line = (pid: string, name: string, team: string, ry: number, recy: number, rec: number) => ({ pid, name, team, ra: 0, ry, rtd: 0, tgt: 0, rec, recy, rectd: 0 });
// Week 1-4: a WR1 (90 yds) and a WR2 (40 yds) on PIT, a back on PIT.
const season: InjSeason = {
  throughWeek: 4,
  pos: { w1: "WR", w2: "WR", rb: "RB" },
  reserve: {},
  games: [1, 2, 3, 4].map((week) => ({ week, lines: [line("w1", "Alpha One", "PIT", 0, 90, 7), line("w2", "Beta Two", "PIT", 0, 40, 3 + (week % 2)), line("rb", "Gamma Back", "PIT", 70, 10, 2)] as never })),
};
const ours = (hist: number[], t: number) => recalibrate(propChance(hist, t, PROP_INFO.recyds.cv)!, cal);
const games = (): InjGame[] => [{ key: "26JAN05|CLEPIT", rows: [
  { player: "Beta Two", team: "PIT", stat: "recyds", threshold: 45, ours: ours([40, 40, 40, 40], 45), ticker: "B" },
  { player: "Alpha One", team: "PIT", stat: "recyds", threshold: 85, ours: ours([90, 90, 90, 90], 85), ticker: "A" },
  { player: "Gamma Back", team: "PIT", stat: "rush", threshold: 65, ours: 0.55, ticker: "G" },
] }];
const at = Date.now();

test("a listed-out teammate with a higher average raises the chance; the stored chance moves on the log-odds scale", () => {
  const r = injuryChallenger(games(), season, [{ name: "Alpha One", team: "PIT", pos: "WR", week: 5, status: "Out" }], at, cal);
  assert.equal(r.get("A")!.oursInj, weak4ChallengerParams.props.outChance);
  assert.equal(r.get("A")!.injWhy, "own: out");
  const b = r.get("B")!;
  assert.equal(b.injWhy, "1 teammate out");
  assert.ok(b.oursInj > games()[0].rows[0].ours!, "Beta's chance rises");
  // The back is another group: unchanged, exactly the stored chance.
  assert.equal(r.get("G")!.oursInj, 0.55);
  assert.equal(r.get("G")!.injWhy, "no listing");
});

test("the player's own listing scales his games down; a teammate with a lower average does not lift him", () => {
  const r = injuryChallenger(games(), season, [{ name: "Alpha One", team: "PIT", pos: "WR", week: 5, status: "Questionable" }, { name: "Beta Two", team: "PIT", pos: "WR", week: 5, status: "Doubtful" }], at, cal);
  assert.ok(r.get("A")!.oursInj < games()[0].rows[1].ours!);
  assert.equal(r.get("A")!.injWhy, "own: questionable");
  assert.ok(r.get("B")!.oursInj < games()[0].rows[0].ours!);
  assert.equal(r.get("B")!.injWhy, "own: doubtful");
});

test("a report of a finished week, or none, says nothing; a reserve listing counts as out", () => {
  assert.equal(injuryChallenger(games(), season, [{ name: "Alpha One", team: "PIT", pos: "WR", week: 4, status: "Out" }], at, cal).size, 0);
  assert.equal(injuryChallenger(games(), season, [], at, cal).size, 0);
  assert.equal(injuryChallenger(games(), season, [{ name: "X", team: "PIT", pos: "WR", week: 5, status: "Out" }], null, cal).size, 0);
  const r = injuryChallenger(games(), { ...season, reserve: { w1: { team: "PIT", name: "Alpha One" } } }, [{ name: "Nobody", team: "PIT", pos: "WR", week: 5, status: "" }], at, cal);
  assert.equal(r.get("A")!.injWhy, "own: out");
});

test("price-free: the challenger's files never read the crowd's price", () => {
  for (const f of ["props-injury.ts", "challengers-params.ts"]) {
    const src = readFileSync(new URL(`./${f}`, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    assert.doesNotMatch(src, /\bcrowd\b|\bprice\b|\bquoted\b|yes_bid|yes_ask/i, f);
  }
});

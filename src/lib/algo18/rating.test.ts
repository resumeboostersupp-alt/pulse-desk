import assert from "node:assert/strict";
import { test } from "node:test";
import { cutOf, gamesOf, RATING, readRating, splitOf, walkRatings, type Game, type ResultRow } from "./rating.ts";

const H = 3_600_000;
const day = (i: number) => new Date(Date.parse("2026-11-30T12:00:00Z") + i * 24 * H).toISOString().slice(0, 10);
const tick = (d: string) => `26${["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"][Number(d.slice(5, 7)) - 1]}${d.slice(8)}`;
const two = (d: string, away: string, home: string, homeWon: boolean, at = Date.parse(`${d}T12:00:00Z`) + 40 * H): ResultRow[] =>
  [[away, !homeWon], [home, homeWon]].map(([c, yes]) => ({ id: `KXNCAAMBGAME-${tick(d)}${away}${home}-${c}`, yes: yes as boolean, checkedAt: at }));

test("the second code of the ticker is the home side, whichever side is read first", () => {
  const rows = two(day(0), "LAL", "BOS", true);
  for (const r of [rows, [...rows].reverse()]) {
    const [g] = gamesOf(r).games;
    assert.deepEqual([g.away, g.home, g.homeWon], ["LAL", "BOS", true]);
  }
});

test("a game that is not two settled sides with one winner is left out, and says why", () => {
  const d = day(1), ok = two(d, "AA", "BB", false);
  assert.equal(gamesOf(ok.slice(1)).left.notTwoSides, 1);
  assert.equal(gamesOf([{ ...ok[0], yes: null }, ok[1]]).left.notSettled, 1);
  assert.equal(gamesOf(ok.map((r) => ({ ...r, yes: true }))).left.notOneWinner, 1);
  assert.equal(gamesOf([ok[0], { ...ok[1], id: ok[1].id.replace(/-BB$/, "-CC") }]).left.codesDoNotFit, 1);
  assert.equal(gamesOf([{ ...ok[0], checkedAt: null }, ok[1]]).left.noTime, 1);
  assert.equal(gamesOf(ok.map((r) => ({ ...r, id: r.id.replace("NCAAMB", "NCAAWB") }))).games.length, 0);
  assert.equal(gamesOf(two(day(29), "AA", "BB", true)).games.length, 0, "after the last day");
});

test("a rating uses only earlier days whose result was stored before 10:00 Eastern of the game's day", () => {
  assert.equal(new Date(cutOf("2026-12-10")).toISOString(), "2026-12-10T15:00:00.000Z");
  const cut = cutOf(day(3));
  const at = (known: number) => walkRatings([{ event: "a", day: day(0), away: "A", home: "B", homeWon: true, known }, { event: "b", day: day(3), away: "A", home: "B", homeWon: true, known: cut + 1 }], 40, 0)[1];
  assert.deepEqual(at(cut), { p: 0.5, known: 0 });
  const seen = at(cut - 1);
  assert.equal(seen.known, 1);
  assert.ok(Math.abs(seen.p - 1 / (1 + 10 ** (-40 / 400))) < 1e-12, "one win of 20 points each way");
});

test("the result of a game never moves its own chance or that of a game before it", () => {
  const games = season(1, true), i = 300;
  const flip = games.map((g, j) => (j === i ? { ...g, homeWon: !g.homeWon } : g));
  const a = walkRatings(games, 60, 75), b = walkRatings(flip, 60, 75);
  games.forEach((g, j) => { if (g.day <= games[i].day) assert.equal(a[j].p, b[j].p); });
  assert.ok(a.some((x, j) => x.p !== b[j].p), "a later one does move");
});

/** Made up: 60 teams, 28 days, 30 games a day; with `skill`, strengths differ widely. */
function season(seed: number, skill: boolean): Game[] {
  let s = seed;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
  const power = Array.from({ length: 60 }, (_, i) => (skill ? (i - 30) * 25 : 0));
  const out: Game[] = [];
  for (let d = 0; d < 28; d++) {
    const order = power.map((_, i) => i).map((i) => [rnd(), i]).sort((x, y) => x[0] - y[0]).map((x) => x[1]);
    for (let k = 0; k < 60; k += 2) {
      const [a, h] = [order[k], order[k + 1]];
      out.push({ event: `E${String(d).padStart(2, "0")}${String(k).padStart(2, "0")}`, day: day(d), away: `T${a}`, home: `T${h}`, homeWon: rnd() < 1 / (1 + 10 ** (-(power[h] - power[a] + 75) / 400)), known: Date.parse(`${day(d)}T12:00:00Z`) + 40 * H });
    }
  }
  return out;
}

test("made-up seasons: real differences hold, equal teams do not", () => {
  let held = 0, wrong = 0;
  for (let seed = 1; seed <= 20; seed++) {
    if (readRating(season(seed, true)).word === "HOLDS") held += 1;
    if (readRating(season(seed, false)).word === "HOLDS") wrong += 1;
  }
  assert.ok(held >= 18, `${held} of 20`);
  assert.ok(wrong <= 3, `${wrong} of 20`);
});

test("the settings and the flat chance come from the first part alone", () => {
  const games = season(3, true), { inSet } = splitOf(games);
  const flip = games.map((g, i) => (inSet[i] ? g : { ...g, homeWon: !g.homeWon }));
  const a = readRating(games), b = readRating(flip);
  assert.ok("K" in a && "K" in b);
  assert.deepEqual([a.K, a.H, a.flat], [b.K, b.H, b.flat]);
  assert.notEqual(a.check.gain, b.check.gain);
});

test("under the floor nothing is scored", () => {
  const few = readRating(season(1, true).filter((_, i) => i % 6 === 0));
  assert.equal(few.word, "TOO FEW TO TELL");
  assert.ok(!("check" in few));
  assert.equal(RATING.minGames, 150);
});

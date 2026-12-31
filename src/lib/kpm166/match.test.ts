// kpm166: the two programs on real open questions of 31 December 2026 (pairs.fixture.json), each beside its own game and near
// misses: another day, another opponent, the women's game. The bar was registered first: 300 pairs or more, none wrong, 70 in
// 100 found. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { codesOf } from "../algo28/lists.ts";
import type { GameLine } from "./lines.ts";
import { fits, matchA, readTitle, saidDay } from "./match-a.ts";
import { matchB } from "./match-b.ts";
import { bySource, matchBoth } from "./match.ts";
import type { GameQ, Side } from "./question.ts";

type Fx = { lines: Array<[string, GameLine["sport"], GameLine["names"], string, string, string]>; questions: Array<[string, string, string, string, string, string, number | null, Side | null]> };
const fx = JSON.parse(readFileSync(new URL("./pairs.fixture.json", import.meta.url), "utf8")) as Fx;
const DAY = 86_400_000;
const lines = fx.lines.map(([league, sport, names, home, away, start], i): GameLine => ({ source: "the-odds-api", game: `g${i}`, league, sport, names, home, away, start, women: false, books: 5, p: sport === "soccer" ? [0.4, 0.3, 0.3] : [0.6, null, 0.4], low: [0.3, null, 0.3], high: [0.7, null, 0.7], said: start, read: start }));
const key = (l: GameLine) => [l.league, ...[l.home, l.away].sort()].join("~");
const moved = (l: GameLine, d: number): GameLine => ({ ...l, game: `${l.game}${d}`, start: new Date(Date.parse(l.start) + d * DAY).toISOString() });
const near = lines.flatMap((l, i) => {
  const other = [...lines.slice(i + 1), ...lines.slice(0, i)].find((x) => x.league === l.league && ![l.home, l.away].includes(x.away));
  return [moved(l, 1), moved(l, -1), ...(other ? [{ ...l, game: `${l.game}x`, away: other.away }] : [])];
}).filter((d) => !lines.some((l) => key(l) === key(d) && Math.abs(Date.parse(l.start) - Date.parse(d.start)) < 0.75 * DAY));
const women = lines.filter((l) => l.league === "NCAAMB").map((l) => ({ ...l, game: `${l.game}w`, women: true }));
const asked = fx.questions.map(([venue, id, event, outcome, closes, rule, line, side]) => ({ q: { venue, id, event, outcome, closes, rule } as GameQ, line, side }));
const codes = codesOf(asked.filter((a) => a.q.venue === "kalshi").map((a) => a.q));

test("324 real pairs: none wrong, 314 found, with near misses on the list", () => {
  const all = bySource([...lines, ...near, ...women]), only = bySource([...near, ...women]);
  let right = 0, wrong = 0, unsure = 0, nil = 0;
  for (const a of asked) {
    const v = matchBoth(a.q, all, codes);
    if (a.line == null) { if ("found" in v) wrong += 1; else nil += 1; continue; }
    if (!("found" in v)) unsure += 1;
    else if (v.found.line.game === `g${a.line}` && v.found.side === a.side) right += 1;
    else wrong += 1;
    // Without its own game on the list there is nothing to find.
    assert.ok(!("found" in matchBoth(a.q, only, codes)), a.q.id);
  }
  assert.ok(near.length > 300 && women.length > 30 && nil > 100);
  assert.deepEqual({ pairs: right + unsure, right, wrong }, { pairs: 324, right: 314, wrong: 0 });
});

test("both programs are needed: one alone gives no line", () => {
  const a = asked.find((x) => x.q.id.startsWith("KXNBAGAME") && x.line != null)!, src = bySource(lines);
  assert.ok("found" in matchBoth(a.q, src, codes));
  // The ticker says another day than the rule: the first program finds the game, the second does not.
  const late = { ...a.q, id: a.q.id.replace(/-26DEC30|-26DEC31|-27JAN0\d/, "-27FEB20") };
  assert.ok("line" in matchA(late, lines) && !("line" in matchB(late, lines, codes)));
  assert.deepEqual(matchBoth(late, src, codes), { unsure: "only one program finds it" });
});

test("what is not the winner of one whole game, and a computer game, are left out by name", () => {
  const q = (event: string, outcome: string, rule: string, venue = "polymarket", id = "1"): GameQ => ({ venue, id, event, outcome, rule, closes: "2026-12-31T02:00:00.000Z" });
  const no = [
    q("76ers vs. Suns: Spread -5.5", "Suns", 'This market will resolve to "Suns" if the Suns win the game by 6 or more points.'),
    q("76ers vs. Suns: O/U 220.5", "Over", 'This market will resolve to "Over" if the 76ers and Suns combine to score 221 or more points.'),
    q("76ers vs. Suns: 1H Moneyline", "Suns", 'This market will resolve to "Suns" if Suns wins the first half.'),
    q("Arsenal FC vs. Ipswich Town FC - Exact Score", "Arsenal FC 2 - 0 Ipswich Town FC", "x"),
    q("eBasketball: Philadelphia 76ers (Ray) vs Phoenix Suns (Gavi) (RAY vs GAVI (Dec 30))", "Phoenix Suns (Gavi)", "If Phoenix Suns (Gavi) wins the professional Valhalla League eBasketball game originally scheduled for Dec 30, 2026 at 9:00 PM EST", "kalshi", "KXEBASKETBALLGAME-26DEC302100RAYGAVI-GAVI"),
  ];
  for (const x of no) assert.ok(!("found" in matchBoth(x, bySource(lines), codes)), x.event);
  assert.ok(no.every((x) => "no" in readTitle(x)));
});

test("names: a city two clubs share, a school inside another's name, a reserve side", () => {
  assert.equal(fits("Los Angeles C", "Los Angeles Clippers", "pro"), 2);
  assert.equal(fits("Los Angeles C", "Los Angeles Lakers", "pro"), 0);
  assert.equal(fits("Michigan", "Michigan State Spartans", "school and nickname"), 0);
  assert.equal(fits("Michigan St.", "Michigan State Spartans", "school and nickname"), 2);
  assert.equal(fits("Real Sociedad B", "Real Sociedad", "club"), 0);
  assert.equal(fits("Manchester City", "Manchester United", "club"), 0);
  assert.deepEqual(saidDay("originally scheduled for Jan 1, 2027 at 12:05 AM EST, then"), { day: "2027-01-01", minutes: 5 });
});

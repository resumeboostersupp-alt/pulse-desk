// card2 (2026-12-31-card2-names-matched): the fixed table of names and the two programs of kpm166 on real open questions of 31
// December 2026, each beside its own game and near misses: another day, one team swapped, the same teams in the women's game. The
// bar was registered first: 300 pairs or more, none wrong, 80 in 100 of the part kept aside found. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { GameLine } from "../kpm166/lines.ts";
import type { GameQ } from "../kpm166/question.ts";
import { askedOf, besideLines, lineGame, listedStart, namesOf } from "./games.ts";
import { comparable, oneWord, schoolIn, SCHOOLS, WAYS } from "./schools.ts";

type Fx = { lines: Array<[string, string, string, string]>; questions: Array<[0 | 1, string, string, string, string, string, string, number | null, "home" | "away" | null]> };
const fx = JSON.parse(readFileSync(new URL("./pairs.fixture.json", import.meta.url), "utf8")) as Fx, DAY = 86_400_000;
const line = (league: string, home: string, away: string, start: string, game: string): GameLine => ({ source: "the-odds-api", game, league, sport: /BA$|MB$/.test(league) ? "basketball" : league === "NHL" ? "hockey" : "football", names: /^NCAA/.test(league) ? "school and nickname" : "pro", women: false, home, away, start, books: 5, p: [0.6, null, 0.4], low: [0.5, null, 0.3], high: [0.7, null, 0.5], said: start, read: start });
const lines = fx.lines.map(([l, h, a, s], i) => line(l, h, a, s, `g${i}`)), pair = (l: GameLine) => [l.league, ...[l.home, l.away].sort()].join("~");
const near = lines.flatMap((l, i) => {
  const o = [...lines.slice(i + 1), ...lines.slice(0, i)].find((x) => x.league === l.league && ![l.home, l.away].includes(x.away)), moved = (d: number) => ({ ...l, game: `${l.game}${d}`, start: new Date(Date.parse(l.start) + d * DAY).toISOString() });
  return [moved(1), moved(-1), ...(o ? [{ ...l, game: `${l.game}x`, away: o.away }] : []), { ...l, game: `${l.game}w`, women: true }];
}).filter((d) => d.women || !lines.some((l) => pair(l) === pair(d) && Math.abs(Date.parse(l.start) - Date.parse(d.start)) < 0.75 * DAY));
const all = fx.questions.map(([aside, venue, id, event, outcome, closes, rule, i, side]) => ({ aside, i, side, key: `${venue}|${id}`, q: { venue, id, event, outcome, closes, rule } as GameQ }));

test("336 real pairs in two parts: none wrong, all found, with near misses on the list", () => {
  const { asked } = askedOf(all.map((x) => x.q)), both = besideLines(asked, [...lines, ...near]).found, only = besideLines(asked, near).found, n = { building: 0, aside: 0, found: 0, wrong: 0, none: 0 };
  assert.equal(only.size, 0, "without its own game on the list there is nothing to find");
  for (const x of all) {
    const f = both.get(x.key);
    if (x.i == null) { n.none += 1; if (f) n.wrong += 1; continue; }
    n[x.aside ? "aside" : "building"] += 1;
    if (f?.line.game === `g${x.i}` && f.side === x.side) n.found += 1; else if (f) n.wrong += 1;
  }
  assert.ok(n.none > 80 && near.length > 400);
  assert.deepEqual({ ...n, none: 0 }, { building: 293, aside: 43, found: 336, wrong: 0, none: 0 });
});

test("the table: every way to write a school leads to one school, whole names only", () => {
  assert.ok(SCHOOLS.length >= 360 && WAYS > 900);
  assert.equal(new Set(SCHOOLS.map((s) => oneWord(s.school))).size, SCHOOLS.length);
  for (const s of SCHOOLS) assert.equal(schoolIn(`${s.school} ${s.nicknames[0]}`), s.school);
  const same = (a: string, b: string) => assert.equal(schoolIn(a), schoolIn(b), `${a} / ${b}`), known = (a: string) => assert.ok(schoolIn(a), a);
  same("Michigan St.", "Michigan State Spartans"); same("St. John's", "Saint John's Red Storm"); same("Ole Miss", "Ole Miss Rebels"); same("UConn", "Connecticut Huskies"); known("Texas A&M Aggies");
  assert.notEqual(schoolIn("Michigan"), schoolIn("Michigan St."));
  assert.notEqual(schoolIn("Miami (FL)"), schoolIn("Miami (OH)"));
  for (const x of ["State", "Michigan State Wolverines", "North", "Duke Blue", "Arsenal"]) assert.equal(schoolIn(x), null, x);
  assert.equal(comparable("St. Bonaventure"), "saint bonaventure");
  assert.equal(comparable("Morgan St."), "morgan state");
});

test("the league of a title that names none: one league for both teams, or it stays out", () => {
  const pm = (id: string, event: string, outcome: string, rule = ""): GameQ => ({ venue: "polymarket", id, event, outcome, rule, closes: "2027-01-13T00:30:00.000Z" });
  const college = (id: string, series: string): GameQ => ({ venue: "kalshi", id: `${series}-27JAN12DUKEUNC-DUKE`, event: "Duke vs North Carolina (DUKE vs UNC (Jan 12))", outcome: "Duke", rule: id, closes: "2027-01-15T00:30:00.000Z" });
  const why = (qs: GameQ[]) => { const r = askedOf(qs); return r.asked.map((x) => x.league).join() || r.left[0].why; };
  assert.equal(why([pm("1", "Bulls vs. Celtics", "Bulls")]), "NBA");
  assert.equal(why([pm("1", "Bulls vs. Bruins", "Bulls")]), "teams of none of the leagues");
  assert.equal(why([pm("1", "Rangers vs. Giants", "Rangers")]), "another league", "baseball: no list of it is read on time");
  assert.equal(why([pm("1", "Bulls vs. Celtics", "Over")]), "the outcome is neither team");
  assert.equal(why([pm("1", "Bulls vs. Celtics: O/U 220.5", "Over")]), "not the winner of one whole game");
  assert.equal(why([pm("1", "Duke Blue Devils vs. North Carolina Tar Heels", "Duke Blue Devils")]), "two schools, and the league is not known");
  const two = pm("1", "Duke Blue Devils vs. North Carolina Tar Heels", "Duke Blue Devils");
  assert.deepEqual(askedOf([two, college("a", "KXNCAAMBGAME")]).asked.map((x) => [x.q.venue, x.league, x.game]), [["polymarket", "NCAAMB", "GAME|NCAAMB|2027-01-12|Duke|North Carolina"], ["kalshi", "NCAAMB", "GAME|NCAAMB|2027-01-12|Duke|North Carolina"]]);
  assert.deepEqual(askedOf([two, college("a", "KXNCAAMBGAME"), college("b", "KXNCAAWBGAME")]).asked.map((x) => `${x.q.venue} ${x.league}`), ["polymarket NCAAMB", "kalshi NCAAMB"], "the women play the same day: Polymarket marks theirs with (W), and Kalshi's women's series is no league of ours");
  assert.equal(askedOf([two, college("b", "KXNCAAWBGAME")]).asked.length, 0);
  assert.equal(why([two, college("a", "KXNCAAMBGAME"), college("c", "KXNCAAFGAME")]).split(",")[0], "NCAAMB");
  assert.ok(askedOf([two, college("a", "KXNCAAMBGAME"), college("c", "KXNCAAFGAME")]).left.some((x) => x.why === "the teams fit two leagues"));
  assert.equal(askedOf([pm("1", "Duke Blue Devils (W) vs. North Carolina Tar Heels (W)", "Duke Blue Devils (W)"), college("a", "KXNCAAMBGAME")]).left[0].why, "a women's game");
});

test("the start: Polymarket's own, Kalshi's closing time less 48 hours, and only on the ticker's day", () => {
  const k: GameQ = { venue: "kalshi", id: "KXNBAGAME-27JAN12CHIBOS-BOS", event: "Chicago vs Boston (CHI vs BOS (Jan 12))", outcome: "Boston", rule: null, closes: "2027-01-15T00:10:00.000Z" };
  assert.equal(new Date(listedStart(k)!).toISOString(), "2027-01-13T00:10:00.000Z");
  assert.equal(listedStart({ ...k, closes: "2027-01-20T00:10:00.000Z" }), null);
  assert.deepEqual(namesOf(k), ["Chicago", "Boston"]);
  assert.equal(lineGame(line("NBA", "Boston Celtics", "Chicago Bulls", "2027-01-13T00:10:00.000Z", "x")), "GAME|NBA|2027-01-12|BOS|CHI");
  assert.equal(lineGame(line("NCAAMB", "Nowhere Nobodies", "Duke Blue Devils", "2027-01-13T00:10:00.000Z", "x")), null);
  assert.deepEqual(besideLines([], [line("NCAAMB", "Nowhere Nobodies", "Duke Blue Devils", "2027-01-13T00:10:00.000Z", "x")]).unknown, ["Nowhere Nobodies"]);
});

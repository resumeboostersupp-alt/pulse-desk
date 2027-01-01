// kpm187: the four clubs Kalshi writes with two letters: one reading only for every pair, the right club and side, and a wrong club caught.
import { test } from "node:test";
import assert from "node:assert/strict";
import { lineOf, type KeptGame, type KeptLines } from "../algo29/show.ts";
import { askOf, gameOf, type Scheduled } from "../algo29/state.ts";
import { TEAMS } from "../bet-media/teams.ts";
import { ALL, doubt, nhlCodes, pairsOf, SHORT, tallyOf, waysOf, WHY } from "./clubs.ts";

const names = (abbrev: string) => { const t = TEAMS.find((x) => x.league === "NHL" && x.abbr === abbrev)!; return { abbrev, place: t.city.replace(/^(New York) [IR]$/, "$1"), common: t.nick }; };
const game = (away: string, home: string, day = "2030-01-10"): Scheduled => ({ league: "NHL", day, home, away, startsAt: `${day}T23:00:00Z`, homeNames: names(home), awayNames: names(away) });
const said = (abbrev: string) => { const n = names(abbrev); return n.place === "New York" ? `New York ${n.common}` : n.place; }, short = (c: string) => SHORT[c] ?? c;
const bet = (series: string, away: string, home: string, end: string, outcome: string, over: object = {}) => ({ venue: "kalshi", id: `KXNHL${series}-30JAN10${short(away)}${short(home)}-${end}`, eventId: "", event: `${said(away)} vs ${said(home)} (${short(away)} vs ${short(home)} (Jan 10))`, outcome, url: "", ...over });

test("32 clubs, 992 pairs: no row of letters stands for two of them, in Kalshi's letters or in any mix", () => {
  assert.deepEqual([ALL.length, Object.keys(SHORT).every((c) => ALL.includes(c))], [32, true]);
  for (const [codes, size] of [[(c: string) => [short(c)], 992], [nhlCodes, 1252]] as const) {
    const m = pairsOf(ALL, codes);
    assert.deepEqual([m.size, [...m.values()].filter((w) => w.length > 1).length], [size, 0]);
  }
  assert.deepEqual(waysOf("NJSJ"), [{ away: "NJD", home: "SJS", short: true }]);
  assert.deepEqual([waysOf("BOSFLA")[0].short, waysOf("XXXFLA").length], [false, 0]);
  // The check itself finds a pair that can be split two ways.
  assert.equal([...pairsOf(["AB", "C", "A", "BC"], (c) => [c]).values()].filter((w) => w.length > 1).length > 0, true);
});

test("every pair of clubs: the right game, side and line, and with the old reading the same answer as before or none", () => {
  for (const away of ALL) for (const home of ALL) {
    if (away === home) continue;
    const g = [game(away, home)], win = bet("GAME", away, home, short(home), said(home)), by = bet("SPREAD", away, home, `${short(away)}2`, `${said(away)} wins by over 1.5 goals`), all = bet("TOTAL", away, home, "6", "Over 5.5 goals scored");
    const now = [win, by, all].map((b) => askOf(b, g, true)?.ask ?? null), was = [win, by, all].map((b) => askOf(b, g)?.ask ?? null);
    assert.deepEqual(now, [{ kind: "winner", side: "home", line: 0 }, { kind: "spread", side: "away", line: 1.5 }, { kind: "total", side: "over", line: 5.5 }], `${away} at ${home}`);
    assert.deepEqual(was, SHORT[away] || SHORT[home] ? [null, null, null] : now);
  }
});

test("home and away come from the league's schedule, whichever way the exchange writes them", () => {
  const b = bet("GAME", "SJS", "TBL", "SJ", "San Jose");
  assert.equal(askOf(b, [game("SJS", "TBL")], true)!.ask.side, "away");
  assert.equal(askOf(b, [game("TBL", "SJS")], true)!.ask.side, "home");
  assert.equal(tallyOf([b], [game("TBL", "SJS")], (x) => askOf({ ...x, eventId: "", url: "" }, [game("TBL", "SJS")], true)?.g ?? null).otherOrder, 1);
});

test("a wrong club is left out and counted: in the letters, in the text, in the ending", () => {
  const g = [game("NJD", "LAK"), game("VAN", "SJS")], read = (x: { venue: string; id: string; event: string; outcome: string }) => askOf({ ...x, eventId: "", url: "" }, g, true)?.g ?? null;
  const good = bet("GAME", "NJD", "LAK", "LA", "Los Angeles");
  const wrong = [
    { ...good, event: "New Jersey vs Anaheim (NJ vs ANA (Jan 10))" },
    { ...good, event: "Los Angeles vs New Jersey" },
    { ...good, outcome: "New Jersey" },
    { ...good, outcome: "" },
    { ...good, event: "" },
    { ...good, id: good.id.replace(/LA$/, "NJ") },
    bet("SPREAD", "NJD", "LAK", "LA2", "New Jersey wins by over 1.5 goals"),
  ];
  assert.ok(read(good));
  for (const b of wrong) assert.equal(read(b), null, JSON.stringify(b));
  const other = [bet("GAME", "TBL", "SEA", "TB", "Tampa Bay"), bet("TOTAL", "NJD", "LAK", "6", "6 or more"), { ...good, id: "KXNHLGAME-30JAN10QQLA-LA" }, bet("GAME", "BOS", "FLA", "FLA", "Florida"), bet("GOAL", "NJD", "LAK", "LAKOPITAR11-1", "Anze Kopitar: 1+")];
  assert.deepEqual(tallyOf([good, ...wrong, ...other], g, read), { hockey: 12, bets: 10, read: 1, otherOrder: 0, leftOut: { [WHY.names]: 7, [WHY.game]: 1, [WHY.ask]: 1, [WHY.letters]: 1 } });
});

test("a wrong line in our own table would be caught by the names", () => {
  // As if "SJ" stood for St. Louis: the letters would give that game, the text does not.
  assert.equal(doubt({ id: "KXNHLGAME-30JAN10VANSJ-SJ", event: "Vancouver vs San Jose", outcome: "San Jose" }, game("VAN", "STL")), WHY.names);
  assert.equal(doubt({ id: "KXNHLGAME-30JAN10VANSJ-SJ", event: "Vancouver vs San Jose", outcome: "San Jose" }, game("VAN", "SJS")), null);
});

test("a bet the old reading knew is never looked at twice, even without names", () => {
  for (const b of [bet("GAME", "BOS", "FLA", "FLA", "Florida", { event: "" }), { ...bet("GAME", "BOS", "LAK", "LAK", "x"), id: "KXNHLGAME-30JAN10BOSLAK-LAK", event: "" }]) {
    const g = [game("BOS", "FLA"), game("BOS", "LAK")];
    assert.ok(askOf(b, g));
    assert.deepEqual(askOf(b, g, true), askOf(b, g));
  }
});

test("the line under a BUY finds a running game of these clubs only once the kept run read them", () => {
  const g = game("NJD", "LAK"), goal = bet("GOAL", "NJD", "LAK", "LAKOPITAR11-1", "Anze Kopitar: 1+", { event: "New Jersey vs Los Angeles: Goals (NJ vs LA (Jan 10))" });
  const on = { g, pre: false, home: 1, away: 0, homeName: "Kings", awayName: "Devils", clock: "period 2", scoreAt: null, why: null, passed: [] } satisfies KeptGame, kept: KeptLines = { at: "2030-01-10T23:40:00Z", games: [on], lines: {} };
  assert.equal(gameOf(goal, [g]), null);
  assert.equal(lineOf(goal, kept, true), null);
  assert.equal(lineOf(goal, { ...kept, clubs: true }, true)?.homeName, "Kings");
});

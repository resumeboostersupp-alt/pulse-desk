// algo29: reading the state of a game and which bets are about it, on the NHL's stored answer and made-up Polymarket rows.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { askOf, conventions, nhlStates, playedOf, polyGame, polyRaw, polyState, type PolyRaw, type Scheduled } from "./state.ts";

const AT = "2026-12-07T01:05:00.000Z";
const day = JSON.parse(gunzipSync(readFileSync(new URL("../__fixtures__/dfs/nhl-score-2026-12-06.json.gz", import.meta.url))).toString());
const nhl: Scheduled = { league: "NHL", day: "2027-01-09", home: "FLA", away: "BOS", startsAt: "2027-01-10T00:00:00Z", homeNames: { abbrev: "FLA", place: "Florida", common: "Panthers" }, awayNames: { abbrev: "BOS", place: "Boston", common: "Bruins" } };
const nfl: Scheduled = { league: "NFL", day: "2027-01-10", home: "PIT", away: "CAR", startsAt: "2027-01-10T18:00:00Z" };

test("the NHL's own answer: scores, period, clock and who scored; a game not begun gives nothing", () => {
  const states = nhlStates(day, AT);
  assert.ok(states.length > 0 && states.length <= day.games.length);
  for (const s of states) {
    const g = day.games.find((x: any) => s.game === `NHL|${x.gameDate}|${x.awayTeam.abbrev}|${x.homeTeam.abbrev}`);
    assert.deepEqual([s.home, s.away], [g.homeTeam.score, g.awayTeam.score]);
    if (g.periodDescriptor.periodType !== "SO") assert.equal(Object.values(s.players!).reduce((a, p) => a + p.g, 0), s.home + s.away);
  }
  const g = structuredClone(day.games[0]);
  const as = (over: object) => nhlStates({ games: [{ ...g, ...over }] }, AT)[0];
  const live = as({ gameState: "LIVE", periodDescriptor: { number: 2, periodType: "REG" }, clock: { secondsRemaining: 300, inIntermission: false } });
  assert.equal(playedOf(live), 35);
  assert.equal(playedOf(as({ gameState: "LIVE", periodDescriptor: { number: 2, periodType: "REG" }, clock: { secondsRemaining: 900, inIntermission: true } })), 40, "in a break the period named is over");
  assert.equal(as({ gameState: "CRIT", periodDescriptor: { number: 4, periodType: "OT" }, clock: { secondsRemaining: 100 } }).phase, "extra");
  assert.equal(as({ gameState: "FUT" }), undefined);
  assert.deepEqual(nhlStates(null, AT), []);
});

const ev = (over: object = {}) => ({ id: 7, slug: "nfl-car-pit-2027-01-10", title: "Panthers vs. Steelers", score: "10-17", period: "Q3", elapsed: "08:12", live: true, ended: false, ...over });
test("a Polymarket event is kept as written, and only a game with a score", () => {
  assert.deepEqual(polyRaw(ev(), AT), { eventId: "7", league: "NFL", day: "2027-01-10", first: "Panthers", second: "Steelers", score: "10-17", period: "Q3", clock: "08:12", live: true, ended: false, readAt: AT });
  for (const x of [{ score: undefined }, { score: "" }, { slug: "nba-car-pit-2027-01-10" }, { slug: "nfl-car-pit-2027-01-10-more-markets" }, { title: "Who wins?" }]) assert.equal(polyRaw(ev(x), AT), null);
});

const rows = (n: number, down = true, swap = false): { rows: PolyRaw[]; finals: Map<string, [number, number]> } => {
  const list: PolyRaw[] = [], finals = new Map<string, [number, number]>();
  for (let i = 0; i < n; i++) {
    const at = (m: number) => new Date(Date.parse("2026-12-20T18:00:00Z") + m * 60_000).toISOString(), base = { ...polyRaw(ev({ id: i }), AT)! };
    list.push({ ...base, clock: down ? "12:00" : "03:00", readAt: at(0) }, { ...base, clock: down ? "03:00" : "12:00", readAt: at(20) }, { ...base, score: swap ? "20-24" : "24-20", live: false, ended: true, readAt: at(90) });
    finals.set(String(i), [24, 20]);
  }
  return { rows: list, finals };
};
test("which side a score belongs to and which way the clock runs are proved by five cases all alike, or not used", () => {
  const good = rows(5), few = rows(4), other = rows(5, false, true);
  assert.deepEqual(conventions(good.rows, good.finals), { order: "first", clock: "down", orderCases: 5, clockCases: 5 });
  assert.deepEqual(conventions(few.rows, few.finals), { order: null, clock: null, orderCases: 4, clockCases: 4 });
  assert.deepEqual(conventions(other.rows, other.finals), { order: "second", clock: "up", orderCases: 5, clockCases: 5 });
  good.finals.set("0", [20, 24]);
  assert.equal(conventions(good.rows, good.finals).order, null, "one case against is enough");
  const at = polyGame(polyRaw(ev(), AT)!, [nfl])!;
  assert.equal(at.firstIsHome, false);
  const s = (c: object, o: object = {}) => polyState(polyRaw(ev(o), AT)!, at, { order: "first", clock: "down", orderCases: 5, clockCases: 5, ...c });
  assert.deepEqual([s({})!.home, s({})!.away, playedOf(s({})!)], [17, 10, 30 + 15 - 8.2]);
  assert.deepEqual([s({ order: "second" })!.home, s({ order: "second" })!.away], [10, 17]);
  assert.equal(playedOf(s({ clock: null })!), null);
  assert.equal(s({ order: null }), null);
  assert.equal(playedOf(s({}, { period: "HT" })!), 30);
  assert.equal(playedOf(s({}, { period: "End Q1" })!), 15);
  assert.equal(s({}, { period: "OT" })!.phase, "extra");
  assert.equal(s({}, { ended: true, live: false })!.phase, "final");
});

test("which game and which ask a stored bet is about; anything unclear is nothing", () => {
  const k = (id: string, outcome: string) => askOf({ venue: "kalshi", id, eventId: "", event: "", outcome, url: "" }, [nhl, nfl])?.ask ?? null;
  assert.deepEqual(k("KXNHLGAME-27JAN09BOSFLA-FLA", "Florida"), { kind: "winner", side: "home", line: 0 });
  assert.deepEqual(k("KXNFLGAME-27JAN10CARPIT-CAR", "Carolina"), { kind: "winner", side: "away", line: 0 });
  assert.deepEqual(k("KXNHLSPREAD-27JAN09BOSFLA-BOS2", "Boston wins by over 1.5 goals"), { kind: "spread", side: "away", line: 1.5 });
  assert.deepEqual(k("KXNFLTOTAL-27JAN10CARPIT-44", "Over 43.5 points scored"), { kind: "total", side: "over", line: 43.5 });
  assert.equal(k("KXNFLTOTAL-27JAN10CARPIT-44", "44 or more"), null);
  assert.equal(k("KXNHLGAME-27JAN10BOSFLA-FLA", "Florida"), null, "another day");
  assert.equal(k("KXNHLGOAL-27JAN09BOSFLA-FLASREINHART13-1", "Sam Reinhart: 1+"), null);
  const url = "https://polymarket.com/event/nfl-car-pit-2027-01-10";
  const p = (event: string, outcome: string, other: string, u = url) => askOf({ venue: "polymarket", id: "1", eventId: "7", event, outcome, other, url: u }, [nhl, nfl])?.ask ?? null;
  assert.deepEqual(p("Panthers vs. Steelers", "Panthers", "Steelers"), { kind: "winner", side: "away", line: 0 });
  assert.deepEqual(p("Panthers vs. Steelers: O/U 43.5", "Over", "Under"), { kind: "total", side: "over", line: 43.5 });
  assert.deepEqual(p("Panthers vs. Steelers: Spread: Steelers (-3.5)", "Steelers", "Panthers"), { kind: "spread", side: "home", line: 3.5 });
  assert.deepEqual(p("Panthers vs. Steelers: Spread: Steelers (-3.5)", "Panthers", "Steelers"), { kind: "spread", side: "away", line: -3.5 });
  assert.equal(p("Panthers vs. Steelers: 1H O/U 21.5", "Over", "Under"), null, "a half is not the game");
  assert.equal(p("Panthers vs. Steelers", "Yes", "No"), null);
});

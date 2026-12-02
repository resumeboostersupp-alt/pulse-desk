import { test } from "node:test";
import assert from "node:assert/strict";
import motorsportReader, { buildAheadRead, buildPlaceRead, buildRaceRead, canFinish, constructorByName, driverByName, f1Kind, parseConstructorStandings, parseDriverStandings, parseSchedule, pointsLeft, seasonNamed } from "./motorsport.ts";
import type { OutsideQuestion } from "./types.ts";

// Trimmed from https://api.jolpi.ca/ergast/f1/current/driverStandings.json (2026-12-01, after round 22): the top
// eight and four further down; links, numbers, birth dates and nationalities dropped.
const DRIVERS = `{"MRData": {"StandingsTable": {"season": "2026", "round": "22", "StandingsLists": [{"season": "2026", "round": "22", "DriverStandings": [{"position": "1", "points": "427", "wins": "10", "Driver": {"driverId": "antonelli", "code": "ANT", "givenName": "Andrea Kimi", "familyName": "Antonelli"}, "Constructors": [{"constructorId": "mercedes", "name": "Mercedes"}]}, {"position": "2", "points": "316", "wins": "4", "Driver": {"driverId": "max_verstappen", "code": "VER", "givenName": "Max", "familyName": "Verstappen"}, "Constructors": [{"constructorId": "red_bull", "name": "Red Bull"}]}, {"position": "3", "points": "282", "wins": "3", "Driver": {"driverId": "russell", "code": "RUS", "givenName": "George", "familyName": "Russell"}, "Constructors": [{"constructorId": "mercedes", "name": "Mercedes"}]}, {"position": "4", "points": "275", "wins": "1", "Driver": {"driverId": "hamilton", "code": "HAM", "givenName": "Lewis", "familyName": "Hamilton"}, "Constructors": [{"constructorId": "ferrari", "name": "Ferrari"}]}, {"position": "5", "points": "274", "wins": "3", "Driver": {"driverId": "norris", "code": "NOR", "givenName": "Lando", "familyName": "Norris"}, "Constructors": [{"constructorId": "mclaren", "name": "McLaren"}]}, {"position": "6", "points": "256", "wins": "1", "Driver": {"driverId": "leclerc", "code": "LEC", "givenName": "Charles", "familyName": "Leclerc"}, "Constructors": [{"constructorId": "ferrari", "name": "Ferrari"}]}, {"position": "7", "points": "182", "wins": "0", "Driver": {"driverId": "piastri", "code": "PIA", "givenName": "Oscar", "familyName": "Piastri"}, "Constructors": [{"constructorId": "mclaren", "name": "McLaren"}]}, {"position": "8", "points": "126", "wins": "0", "Driver": {"driverId": "hadjar", "code": "HAD", "givenName": "Isack", "familyName": "Hadjar"}, "Constructors": [{"constructorId": "red_bull", "name": "Red Bull"}]}, {"position": "15", "points": "14", "wins": "0", "Driver": {"driverId": "hulkenberg", "code": "HUL", "givenName": "Nico", "familyName": "Hülkenberg"}, "Constructors": [{"constructorId": "audi", "name": "Audi"}]}, {"position": "16", "points": "11", "wins": "0", "Driver": {"driverId": "sainz", "code": "SAI", "givenName": "Carlos", "familyName": "Sainz"}, "Constructors": [{"constructorId": "williams", "name": "Williams"}]}, {"position": "17", "points": "7", "wins": "0", "Driver": {"driverId": "ocon", "code": "OCO", "givenName": "Esteban", "familyName": "Ocon"}, "Constructors": [{"constructorId": "haas", "name": "Haas F1 Team"}]}, {"position": "18", "points": "7", "wins": "0", "Driver": {"driverId": "alonso", "code": "ALO", "givenName": "Fernando", "familyName": "Alonso"}, "Constructors": [{"constructorId": "aston_martin", "name": "Aston Martin"}]}]}]}}}`;
// Trimmed from https://api.jolpi.ca/ergast/f1/current.json (2026-12-01): rounds 2 (a sprint weekend) and 20 to 23.
const SCHEDULE = `{"MRData": {"RaceTable": {"season": "2026", "Races": [{"season": "2026", "round": "2", "raceName": "Chinese Grand Prix", "date": "2026-03-15", "time": "07:00:00Z", "Sprint": {"date": "2026-03-14", "time": "03:00:00Z"}}, {"season": "2026", "round": "20", "raceName": "Brazilian Grand Prix", "date": "2026-11-08", "time": "17:00:00Z"}, {"season": "2026", "round": "21", "raceName": "Las Vegas Grand Prix", "date": "2026-11-22", "time": "04:00:00Z"}, {"season": "2026", "round": "22", "raceName": "Qatar Grand Prix", "date": "2026-11-29", "time": "16:00:00Z"}, {"season": "2026", "round": "23", "raceName": "Abu Dhabi Grand Prix", "date": "2026-12-06", "time": "13:00:00Z"}]}}}`;
// Trimmed from https://api.jolpi.ca/ergast/f1/current/constructorStandings.json (2026-12-01): the top six.
const TEAMS = `{"MRData": {"StandingsTable": {"season": "2026", "round": "22", "StandingsLists": [{"season": "2026", "round": "22", "ConstructorStandings": [{"position": "1", "points": "709", "wins": "13", "Constructor": {"constructorId": "mercedes", "name": "Mercedes"}}, {"position": "2", "points": "531", "wins": "2", "Constructor": {"constructorId": "ferrari", "name": "Ferrari"}}, {"position": "3", "points": "456", "wins": "4", "Constructor": {"constructorId": "red_bull", "name": "Red Bull"}}, {"position": "4", "points": "456", "wins": "3", "Constructor": {"constructorId": "mclaren", "name": "McLaren"}}, {"position": "5", "points": "116", "wins": "0", "Constructor": {"constructorId": "rb", "name": "RB F1 Team"}}, {"position": "6", "points": "87", "wins": "0", "Constructor": {"constructorId": "alpine", "name": "Alpine F1 Team"}}]}]}}}`;

const drivers = parseDriverStandings(JSON.parse(DRIVERS))!;
const schedule = parseSchedule(JSON.parse(SCHEDULE))!;
const teams = parseConstructorStandings(JSON.parse(TEAMS))!;
const NOW = Date.parse("2026-12-02T03:00:00Z");
const q = (over: Partial<OutsideQuestion> = {}): OutsideQuestion => ({
  venue: "polymarket", title: "F1 Drivers' Champion: 4th Place", category: "Sports", closesAt: "2026-12-06T00:00:00Z",
  rules: "This market will resolve according to the listed driver that finishes 4th in the driver standings for the 2026 F1 season.",
  outcomes: [{ label: "Lando Norris", price: 0.5955 }, { label: "Lewis Hamilton", price: 0.22 }, { label: "George Russell", price: 0.175 }, { label: "Kimi Antonelli", price: 0 }], ...over,
});
const ctx = (over: Partial<OutsideQuestion> = {}) => ({ q: q(over), drivers, races: schedule.races, teams, now: NOW });

test("standings and the calendar parse", () => {
  assert.equal(drivers.season, 2026);
  assert.equal(drivers.round, 22);
  assert.equal(drivers.rows[0].family, "Antonelli");
  assert.equal(drivers.rows[0].points, 427);
  assert.equal(teams.rows[2].points, 456);
  assert.equal(schedule.races.length, 5);
  assert.equal(schedule.races[0].sprint, true);
  assert.equal(schedule.races[4].start, "2026-12-06T13:00:00.000Z");
  assert.equal(parseDriverStandings({}), null);
  assert.equal(parseSchedule(null), null);
});

test("points left: 25 a race and 8 a sprint for a driver, 43 and 15 for a team; a fastest-lap point before 2025", () => {
  assert.deepEqual(pointsLeft(2026, 22, schedule.races, "driver"), { races: 1, sprints: 0, max: 25 });
  assert.deepEqual(pointsLeft(2026, 22, schedule.races, "team"), { races: 1, sprints: 0, max: 43 });
  assert.deepEqual(pointsLeft(2026, 1, schedule.races, "driver"), { races: 5, sprints: 1, max: 133 });
  assert.deepEqual(pointsLeft(2024, 22, schedule.races, "driver"), { races: 1, sprints: 0, max: 26 });
});

test("driver and team names are matched strictly", () => {
  assert.equal(driverByName("Kimi Antonelli", drivers.rows)?.id, "antonelli");
  assert.equal(driverByName("Andrea Kimi Antonelli", drivers.rows)?.id, "antonelli");
  assert.equal(driverByName("Verstappen", drivers.rows)?.id, "max_verstappen");
  assert.equal(driverByName("Nico Hulkenberg", drivers.rows)?.family, "Hülkenberg");
  assert.equal(driverByName("ANT", drivers.rows)?.id, "antonelli");
  assert.equal(driverByName("Max", drivers.rows), null);
  assert.equal(driverByName("Oliver Bearman", drivers.rows), null);
  assert.equal(constructorByName("Red Bull Racing", teams.rows)?.id, "red_bull");
  assert.equal(constructorByName("Mercedes", teams.rows)?.id, "mercedes");
  assert.equal(constructorByName("Racing Bulls", teams.rows), null);
});

test("who can still finish in a place: 'cannot' is certain, a tie counts as still possible", () => {
  const p = [427, 316, 282, 275, 274, 256, 182];
  assert.deepEqual(p.map((_, i) => canFinish(p, i, 1, 25)), [true, false, false, false, false, false, false]);
  assert.deepEqual(p.map((_, i) => canFinish(p, i, 4, 25)), [false, false, true, true, true, true, false]);
  assert.equal(canFinish([100, 75], 1, 1, 25), true);
  assert.equal(canFinish([100, 74], 1, 1, 25), false);
});

test("question kinds from real titles, and titles that must not match", () => {
  assert.deepEqual(f1Kind(q()), { kind: "place", who: "driver", place: 4 });
  assert.deepEqual(f1Kind(q({ title: "F1 Drivers' Champion 2026" })), { kind: "place", who: "driver", place: 1 });
  assert.deepEqual(f1Kind(q({ title: "F1 Constructors' Champion: 3rd Place" })), { kind: "place", who: "team", place: 3 });
  assert.deepEqual(f1Kind(q({ title: "F1: Will Carlos Sainz finish ahead of Fernando Alonso in the 2026 Drivers' Championship?" })), { kind: "ahead", a: "Carlos Sainz", b: "Fernando Alonso" });
  assert.deepEqual(f1Kind(q({ title: "Abu Dhabi Grand Prix: Driver Winner", rules: "the winner of the 2026 F1 Abu Dhabi Grand Prix, scheduled for Dec 6, 2026." })), { kind: "race", name: "Abu Dhabi Grand Prix" });
  for (const title of [
    "Abu Dhabi Grand Prix: Driver Pole Position",
    "Abu Dhabi Grand Prix: Practice 1 Fastest Lap",
    "Will there be a safety car during the 2026 F1 Abu Dhabi Grand Prix?",
    "Abu Dhabi Grand Prix: Head-to-Head",
    "Abu Dhabi Grand Prix: Driver Podium Finish",
    "Abu Dhabi Grand Prix: Which Constructor Scores 1st?",
    "Will the 2026 F1 Abu Dhabi Grand Prix take place?",
    "F1 Drivers' Champion: points margin",
  ]) {
    assert.equal(f1Kind(q({ title, rules: "2026 F1 season" })), null, title);
  }
  assert.equal(f1Kind(q({ title: "Valencia Grand Prix winner", rules: "MotoGP race" })), null);
  assert.equal(f1Kind(q({ title: "Who will win the 2026 IndyCar title?", rules: "IndyCar" })), null);
});

test("a place written another way is read as that place, never as the title; ranges and unclear ordinals are refused", () => {
  const place = (title: string) => (f1Kind(q({ title, rules: "2026 F1 season" })) as { place?: number } | null)?.place ?? null;
  assert.equal(place("Will Lando Norris finish 2nd in the 2026 F1 Drivers' Championship?"), 2);
  assert.equal(place("Will George Russell finish third in the F1 Drivers' Championship?"), 3);
  assert.equal(place("Who will finish runner-up in the F1 Drivers' Championship?"), 2);
  assert.equal(place("Will Ferrari finish second place in the Constructors' Championship?"), 2);
  assert.equal(place("2026 F1 Drivers' Champion"), 1);
  for (const title of [
    "Will Max Verstappen finish top 3 in the 2026 F1 Drivers' Championship?",
    "Will Oscar Piastri finish on the podium of the F1 Drivers' Championship?",
    "Will Lewis Hamilton finish last in the 2026 F1 Drivers' Championship?",
    "Will Hamilton finish in the bottom 5 of the F1 Drivers' Championship?",
    "Will Verstappen win a fifth F1 Drivers' Championship?",
    "Will Norris finish 2nd or 3rd in the F1 Drivers' Championship?",
  ]) {
    assert.equal(f1Kind(q({ title, rules: "2026 F1 season" })), null, title);
  }
});

test("a race still to come is counted in the points left even when the standings already carry its round", () => {
  const races = [{ round: 23, name: "Abu Dhabi Grand Prix", date: "2026-12-06", start: "2026-12-06T13:00:00.000Z", sprint: true }];
  assert.deepEqual(pointsLeft(2026, 23, races, "driver"), { races: 0, sprints: 0, max: 0 });
  assert.deepEqual(pointsLeft(2026, 23, races, "driver", Date.parse("2026-12-05T20:00:00Z")), { races: 1, sprints: 1, max: 33 });
});

test("the title, settled by points, is said plainly", () => {
  const read = buildPlaceRead(ctx({ title: "F1 Drivers' Champion", outcomes: [{ label: "Kimi Antonelli", price: 0.999 }, { label: "Max Verstappen", price: 0.001 }] }), "driver", 1)!;
  assert.equal(read.chance, undefined);
  assert.match(read.value, /^Settled by points: Andrea Kimi Antonelli has won the drivers' title, with 25 points left to win$/);
  assert.match(read.detail, /Max Verstappen: can no longer finish there/);
  assert.equal(read.url, "https://www.formula1.com/en/results/2026/drivers");
  assert.equal(read.asOf, "2026-11-29T16:00:00.000Z");
});

test("an open place lists who is still in reach", () => {
  const read = buildPlaceRead(ctx(), "driver", 4)!;
  assert.match(read.value, /^4 still in reach; /);
  assert.match(read.detail, /1 race left: at most 25 points more/);
  assert.match(read.detail, /Lando Norris: still in reach \(Polymarket 59\.6¢\)/);
  assert.match(read.detail, /Kimi Antonelli: can no longer finish there/);
  assert.match(read.detail, /not a forecast/);
  // Constructors: second place is settled, third is between two teams level on points.
  const second = buildPlaceRead(ctx({ title: "F1 Constructors' Champion: 2nd Place", outcomes: [{ label: "Ferrari", price: 0.99 }] }), "team", 2)!;
  assert.match(second.value, /^Settled by points: Ferrari will finish 2nd place/);
  const third = buildPlaceRead(ctx({ title: "F1 Constructors' Champion: 3rd Place", outcomes: [{ label: "Red Bull Racing", price: 0.5 }, { label: "McLaren", price: 0.5 }] }), "team", 3)!;
  assert.match(third.value, /^2 still in reach/);
  // No outcome naming anyone in the standings: nothing.
  assert.equal(buildPlaceRead(ctx({ outcomes: [{ label: "Someone Else", price: 0.5 }] }), "driver", 4), null);
});

test("ahead-of questions: the gap against the points left", () => {
  const read = buildAheadRead(ctx({ title: "F1: Will Carlos Sainz finish ahead of Fernando Alonso in the 2026 Drivers' Championship?", outcomes: [{ label: "x", price: 0.9865 }] }), "Carlos Sainz", "Fernando Alonso")!;
  assert.equal(read.value, "Carlos Sainz ahead by 4 points (11 to 7), with 25 points left to win");
  assert.match(read.detail, /can still close/);
  assert.match(read.detail, /Polymarket prices Yes at 98\.7¢/);
  const settled = buildAheadRead(ctx(), "Lewis Hamilton", "Oscar Piastri")!;
  assert.match(settled.value, /: settled$/);
  assert.equal(buildAheadRead(ctx(), "Carlos Sainz", "Carlos Sainz"), null);
});

test("race-winner questions: the race must be the one on the calendar, still to come", () => {
  const race = { title: "Abu Dhabi Grand Prix: Driver Winner", closesAt: "2026-12-13T13:00:00Z", rules: "This is a polymarket on the winner of the 2026 F1 Abu Dhabi Grand Prix, scheduled for Dec 6, 2026.", outcomes: [{ label: "Kimi Antonelli", price: 0.34 }, { label: "Max Verstappen", price: 0.335 }, { label: "Lando Norris", price: 0.07 }] };
  const read = buildRaceRead(ctx(race), "Abu Dhabi Grand Prix")!;
  assert.equal(read.chance, undefined);
  assert.match(read.value, /^Andrea Kimi Antonelli 10 of 22, Max Verstappen 4 of 22/);
  assert.match(read.detail, /Kimi Antonelli 10 \(Polymarket 34¢\)/);
  assert.match(read.detail, /base rate, not a forecast/);
  assert.equal(buildRaceRead(ctx({ ...race, rules: race.rules.replace("Dec 6", "Dec 13") }), "Abu Dhabi Grand Prix"), null);
  assert.equal(buildRaceRead(ctx(race), "Monaco Grand Prix"), null);
  assert.equal(buildRaceRead({ ...ctx(race), now: Date.parse("2026-12-06T13:05:00Z") }, "Abu Dhabi Grand Prix"), null);
  // A race already in the standings is past.
  assert.equal(buildRaceRead(ctx({ ...race, title: "Qatar Grand Prix: Driver Winner", rules: "the 2026 F1 Qatar Grand Prix, scheduled for Nov 29, 2026." }), "Qatar Grand Prix"), null);
});

test("the season a question names", () => {
  assert.equal(seasonNamed(q()), 2026);
  assert.equal(seasonNamed(q({ title: "2027 F1 Drivers' Champion", rules: "" })), 2027);
  assert.equal(seasonNamed(q({ title: "F1 Drivers' Champion", rules: "" })), null);
});

test("the reader end to end, with the next season's question refused; it never throws", async () => {
  const real = globalThis.fetch;
  const asked: string[] = [];
  globalThis.fetch = (async (url: string) => {
    asked.push(String(url));
    const body = /driverStandings/.test(String(url)) ? DRIVERS : /constructorStandings/.test(String(url)) ? TEAMS : /current\.json$/.test(String(url)) ? SCHEDULE : "";
    return new Response(body, { status: body ? 200 : 404 });
  }) as typeof fetch;
  try {
    const reads = await motorsportReader(q(), NOW);
    assert.equal(reads.length, 1);
    assert.equal(reads[0].id, "jolpica-f1");
    assert.equal(asked.length, 2);
    const team = await motorsportReader(q({ title: "F1 Constructors' Champion: 3rd Place", outcomes: [{ label: "McLaren", price: 0.5 }] }), NOW);
    assert.equal(team.length, 1);
    assert.equal(asked.length, 3, "the standings and calendar are kept; only the constructors' table is new");
    assert.deepEqual(await motorsportReader(q({ title: "2027 F1 Drivers' Champion", rules: "the 2027 F1 season", closesAt: "2027-12-10T00:00:00Z" }), NOW), []);
    assert.deepEqual(await motorsportReader(q({ title: "F1 Drivers' Champion", rules: "Formula 1", closesAt: "2027-12-10T00:00:00Z" }), NOW), []);
    assert.deepEqual(await motorsportReader(q({ category: "Politics" }), NOW), []);
    globalThis.fetch = (async () => { throw new Error("offline"); }) as typeof fetch;
    assert.deepEqual(await motorsportReader({ venue: "kalshi", title: "F1 Drivers' Champion", category: "Sports", closesAt: null, rules: "", outcomes: [] }, NOW + 7200_000), []);
  } finally {
    globalThis.fetch = real;
  }
});

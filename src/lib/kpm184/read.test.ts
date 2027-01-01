// kpm184: whose spread it is, by the rule alone; a sign read the wrong way round is planted and caught; what is not certain is left out.
import { test } from "node:test";
import assert from "node:assert/strict";
import { askOf } from "../algo29/state.ts";
import { askNba } from "../card7/bets.ts";
import { asNamed, formOf, spreadOf, type Held, type PolyListing, type Spread } from "./read.ts";
import { givenByFirst } from "./read-b.ts";

const url = "https://polymarket.com/event/nba-hou-gsw-2027-02-10", GAME = { id: "g", day: "2027-02-10", start: 0, home: "GSW", away: "HOU" };
const bet = (label: string, outcome = "Rockets", other: string | null = "Warriors"): PolyListing => ({ event: `Rockets vs. Warriors${label ? `: ${label}` : ""}`, outcome, other });
const rule = (team: string, by: number, more = "", the = "the "): Held => ({ rule: `This market refers to the NBA game between Rockets and Warriors, originally scheduled for Wednesday, February 10, 2027 at 9:00 PM ET. This market will resolve to "${team}" if ${the}${team} win the game by ${by} or more points.${more}` });
const ok = (x: ReturnType<typeof spreadOf>): Spread => { assert.ok(!("why" in x), JSON.stringify(x)); return x as Spread; };
const given = (s: Spread) => (s.yes ? s.line : -s.line);

test("the rule names the team; the older readers then find the same side and line by themselves", () => {
  const b = bet("Spread -7.5"), s = ok(spreadOf(b, rule("Rockets", 8)));
  assert.deepEqual(s, { team: "Rockets", against: "Warriors", line: 7.5, yes: true });
  assert.equal(askNba({ venue: "polymarket", id: "1", url, ...b }, [GAME]), null, "the older reader takes nothing of the short form");
  assert.deepEqual(askNba({ venue: "polymarket", id: "1", url, ...asNamed(b, s) }, [GAME])?.ask, { kind: "spread", side: "away", line: 7.5 });
  const nfl = { event: "Ravens vs. Bengals: Spread -9.5", outcome: "Bengals", other: "Ravens" }, t = ok(spreadOf(nfl, { rule: null, must: 'This market will resolve to \\"Bengals\\" if Bengals wins the game by 10 or more points.' }));
  const game = { league: "NFL" as const, day: "2027-02-07", home: "CIN", away: "BAL", startsAt: null };
  assert.deepEqual(askOf({ venue: "polymarket", id: "2", eventId: "", url: "https://polymarket.com/event/nfl-bal-cin-2027-02-07", ...asNamed(nfl, t) }, [game])?.ask, { kind: "spread", side: "home", line: 9.5 });
});

test("PLANTED: the rule names the second side. The price then belongs to the team that GETS the points, and a reader that trusts the order is caught", () => {
  const b = bet("Spread -7.5"), held = rule("Warriors", 8), s = ok(spreadOf(b, held));
  assert.deepEqual([s.team, s.yes, given(s)], ["Warriors", false, -7.5]);
  assert.deepEqual(askNba({ venue: "polymarket", id: "1", url, ...asNamed(b, s) }, [GAME])?.ask, { kind: "spread", side: "away", line: -7.5 });
  const byOrder = (x: PolyListing): Spread => ({ team: x.outcome, against: x.other!, line: 7.5, yes: true });
  assert.notEqual(given(byOrder(b)), givenByFirst(b, held), "the second program sees the wrong sign");
  assert.equal(given(s), givenByFirst(b, held));
});

test("both programs say the same of every team, side and line", () => {
  let n = 0;
  for (const names of [["Rockets", "Warriors"], ["Miami (FL)", "Utah"], ["St. John's", "Duke"], ["New York Rangers", "New York Islanders"]])
    for (const [one, two] of [names, [...names].reverse()]) for (const team of names) for (let line = 0.5; line < 30; line++) {
      const b = { event: `${names[0]} vs. ${names[1]}: Spread -${line}`, outcome: one, other: two }, held = { rule: `This market will resolve to "${team}" if ${n % 2 ? "the " : ""}${team} ${n % 2 ? "win" : "wins"} the game by ${line + 0.5} or more ${n % 3 ? "points" : "goals"}.` };
      const s = ok(spreadOf(b, held));
      assert.deepEqual([s.team, given(s)], [team, team === one ? line : -line]);
      assert.equal(givenByFirst(b, held), given(s));
      n++;
    }
  assert.equal(n, 480);
});

test("left out, each with its reason; the second program answers none of them", () => {
  const b = bet("Spread -7.5"), cases: Array<[PolyListing, Held | null, string]> = [
    [b, null, "noRule"], [b, { rule: "" }, "noRule"], [b, { rule: "This market refers to the NBA game between Rockets and Warriors." }, "silent"],
    [b, rule("Rockets", 7), "number"], [bet("Spread -7"), rule("Rockets", 8), "number"], [b, rule("Suns", 8), "team"], [bet("Spread +7.5"), rule("Rockets", 8), "sign"],
    [b, { rule: 'This market will resolve to "Rockets" if the Warriors win the game by 8 or more points.' }, "twoWays"],
    [b, rule("Rockets", 8, ' This market will resolve to "Warriors" if the Warriors win the game by 8 or more points.'), "twoWays"],
    [bet("Spread -7.5", "Rockets", null), rule("Rockets", 8), "names"], [bet("Spread -7.5", "Rockets", "Suns"), rule("Rockets", 8), "names"], [bet("Spread -7.5", "Yes", "No"), rule("Rockets", 8), "names"],
    [bet("1H Spread -7.5"), { rule: 'This market will resolve to "Rockets" if Rockets outscores Warriors by 8 or more points in the first half.' }, "form"], [bet("O/U 220.5", "Over", "Under"), rule("Rockets", 8), "form"],
  ];
  for (const [x, held, why] of cases) assert.deepEqual(spreadOf(x, held), { why }, `${x.event} ${held?.rule}`);
  for (const [x, held, why] of cases.filter(([, , w]) => ["noRule", "silent", "number", "team", "sign", "form"].includes(w))) assert.equal(givenByFirst(x, held), null, why);
  assert.deepEqual(spreadOf(b, rule("Rockets", 8, ' Otherwise, this market will resolve to "Rockets".')), { why: "twoWays" });
  ok(spreadOf(b, rule("Rockets", 8, ' Otherwise, this market will resolve to "Warriors".')));
  assert.deepEqual(spreadOf(b, { rule: 'This market will resolve to "Rockets" if the Rockets win the game by 8…' }), { why: "silent" }, "a rule cut short says nothing");
});

test("every written form has its own name", () => {
  const f = (label: string) => formOf(bet(label).event);
  assert.deepEqual(["", "Spread -7.5", "Spread +7.5", "Spread: Suns (-3.5)", "Arsenal FC (-1.5)", "O/U 220.5", "1H O/U 110.5", "1H Spread -3.5", "1st Half O/U 1.5", "Rockets O/U 110.5", "1H Moneyline", "Kevin Durant: Points O/U 22.5"].map(f),
    ["winner", "spread, no team named", "spread, no team named", "spread, team named", "spread, team named", "total", "part of the game", "part of the game", "part of the game", "team total", "part of the game", "player or other"]);
  assert.equal(formOf("76ers vs. Suns | Kevin Durant: Points O/U 22.5"), "player or other");
});

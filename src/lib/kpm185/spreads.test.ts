// kpm185: a Polymarket spread gets the text its own rule gives, and no other bet does; the same line on both exchanges is one game in
// the judges; on a full basketball day these spreads leave the other rows their places. Made-up bets.
import { test } from "node:test";
import assert from "node:assert/strict";
import { beforeCell, buyCell, buyResults, eachQuestionOnce, figures, plainGains, withoutPolySpreads, type ChanceRow } from "../algo29/judge.server.ts";
import { besideWithout, gains as nbaGains, kindCell, type ChanceRow as NbaRow } from "../card7/judge.server.ts";
import { LIVE } from "../card7/ids.ts";
import { givenByFirst } from "../kpm184/read-b.ts";
import { betKey, DIFFER, nameAll, namedEvent, OTHER_ROWS, questionOf, spreadLeague, spreadsAGame, type League, type Listed } from "./spreads.ts";

const rule = (team: string, by: number): { rule: string | null } => ({ rule: `This market will resolve to "${team}" if ${team} wins the game by ${by} or more goals.` });
const bet = (o: Partial<Listed> = {}): Listed => ({ venue: "polymarket", id: "p1", url: "https://polymarket.com/event/nhl-bos-fla-2027-01-09", event: "Boston Bruins vs. Florida Panthers: Spread -1.5", outcome: "Boston Bruins", other: "Florida Panthers", ...o });
const ALL = new Set<League>(["NBA", "NHL", "NFL"]);

test("only a Polymarket spread that names no team is given a text; every other bet is left as it stands", () => {
  const others = [bet({ venue: "kalshi", id: "KXNHLSPREAD-27JAN09BOSFLA-BOS2", event: "Boston at Florida: Spread", outcome: "Boston wins by over 1.5 goals", url: "" }), bet({ id: "w", event: "Boston Bruins vs. Florida Panthers" }), bet({ id: "t", event: "Boston Bruins vs. Florida Panthers: O/U 5.5", outcome: "Over", other: "Under" }), bet({ id: "n", event: "Boston Bruins vs. Florida Panthers: Spread: Boston Bruins (-1.5)" }), bet({ id: "h", event: "Boston Bruins vs. Florida Panthers: 1H Spread -1.5" }), bet({ id: "c", url: "https://polymarket.com/event/cbb-duke-unc-2027-01-09" })];
  assert.deepEqual(others.map(spreadLeague), others.map(() => null));
  const rows = [...others, bet(), bet({ id: "p2" }), bet({ id: "p3", event: "Boston Bruins vs. Florida Panthers: Spread -2.5" })];
  const { events, tally } = nameAll(rows, new Map([...rows.map((r) => [betKey(r), rule("Boston Bruins", 2)] as const), ["polymarket|p2", { rule: null }]]), ALL);
  assert.deepEqual([...events], [["polymarket|p1", "Boston Bruins vs. Florida Panthers: Spread: Boston Bruins (-1.5)"]]);
  assert.deepEqual(tally, { spreads: 3, named: 1, leftOut: { "no rule is stored for it": 1, "the rule's number is not the listing's": 1 } });
  assert.equal(nameAll(rows, new Map(), new Set<League>(["NBA"])).tally.spreads, 0, "a league that takes none is not looked at");
});

test("PLANTED: a second program with the wrong sign, or none, leaves the bet out", () => {
  const b = bet(), held = rule("Florida Panthers", 2);
  assert.deepEqual(namedEvent(b, held), { event: "Boston Bruins vs. Florida Panthers: Spread: Florida Panthers (-1.5)" });
  assert.deepEqual(namedEvent(b, held, (x, h) => -givenByFirst(x, h)!), { why: DIFFER });
  assert.deepEqual(namedEvent(b, held, () => null), { why: DIFFER });
});

test("a full basketball day: the other rows always fit under the ceiling, and no game gets more than three", () => {
  for (let g = 1; g <= 16; g++) { const n = spreadsAGame(g, LIVE.rowsPerDay, LIVE.perKind); assert.ok(n >= 0 && n <= 3 && g * (OTHER_ROWS + n) <= LIVE.rowsPerDay, `${g} games`); }
  assert.deepEqual([7, 13, 14, 15, 16, 20].map((g) => spreadsAGame(g, LIVE.rowsPerDay, LIVE.perKind)), [3, 3, 2, 1, 0, 0]);
});

const day = (i: number) => new Date(Date.parse("2027-01-09T12:00:00Z") + i * 86_400_000).toISOString().slice(0, 10);
/** Hockey game i: Kalshi's "home by over 1.5" before the start. */
const row = (i: number, over: Partial<ChanceRow> = {}): ChanceRow => { const won = i % 3 === 0; return { venue: "kalshi", id: `S${i}`, at: `${day(i % 70)}T23:05:00.000Z`, game: `NHL|${day(i % 70)}|A${i}|H${i}`, kind: "spread", side: "home", line: 1.5, p: won ? 0.45 : 0.2, p_before: 0, p_pace: 0, p_plain: 0.33, buy_side: won ? "yes" : "no", cost: won ? 0.9 : 0.93, fee: 0.01, final_home: won ? 4 : 2, final_away: 1, ...over }; };

test("the same line on both exchanges is one game for the chance; for BUYs it is two bets, and the judge prints each question once beside", () => {
  const kalshi = Array.from({ length: 60 }, (_, i) => row(i)), poly = kalshi.map((r) => ({ ...r, venue: "polymarket", id: `p${r.id}`, at: r.at.replace("05:00", "05:01") })), both = [...kalshi, ...poly];
  assert.deepEqual(plainGains(both), plainGains(kalshi));
  assert.deepEqual([beforeCell(kalshi, 60), beforeCell(both, 60)].map(figures).map((f) => [f.rows, f.t]), [[60, beforeCell(kalshi, 60).t], [60, beforeCell(kalshi, 60).t]]);
  assert.deepEqual([buyResults(kalshi).length, buyResults(both).length, buyResults(eachQuestionOnce(both)).length, buyResults(withoutPolySpreads(both)).length], [60, 120, 60, 60]);
  const [one, two] = [buyCell(kalshi), buyCell(both)];
  assert.deepEqual([one.enough, two.enough], [false, true], "the count of 100 BUYs is a count of bets, as registered");
  assert.ok(Math.abs(one.t! - two.t!) < 0.02, `the day is the group: counting twice adds no certainty (${one.t} and ${two.t})`);
  // Asked from the other side it is the same question: "away gets 1.5", and No there is Yes here.
  const turned = { ...poly[0], side: "away" as const, line: -1.5, buy_side: "no" as const };
  assert.deepEqual([questionOf({ kind: "spread", side: "away", line: -1.5 }), eachQuestionOnce([kalshi[0], turned]).length, eachQuestionOnce([kalshi[0], { ...turned, buy_side: "yes" as const }]).length], [{ key: "spread|home|1.5", same: false }, 1, 2]);
});

test("basketball: one game is one case with or without these rows, and the figures without them stand beside", () => {
  const rows = Array.from({ length: 30 }, (_, i): NbaRow => ({ venue: "kalshi", game: `G${i}`, day: day(i), kind: "spread", side: "home", line: 4.5, p: i % 2 ? 0.7 : 0.3, p_plain: 0.5, bid: null, ask: null, home: i % 2 ? 110 : 100, away: 101 })), both = [...rows, ...rows.map((r) => ({ ...r, venue: "polymarket" }))];
  assert.deepEqual(nbaGains(both), nbaGains(rows));
  assert.deepEqual([kindCell(both).rows, besideWithout(both).rows, besideWithout(both).t], [30, 30, kindCell(rows).t]);
});

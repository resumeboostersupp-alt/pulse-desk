// The market-anchored NFL figure (register entry 2026-12-06-nfl-game-anchored-forward): it starts at the market's
// chance, moves only by the registered fixed amounts, never more than 5 points, shows "–" for missing inputs, and its
// forward record locks before kickoff and grades against the market. Fixtures: the real nflverse rows of nfl-data.test.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseGamesCsv, parseTeamWeekCsv, normalCdf } from "./nfl-game-model.ts";
import { buildCore, depthSink, injurySink, rowsOfText, type DepthChart, type Injury, type Matchup } from "./nfl-data.ts";
import { nflGameResults } from "./nfl-game-results.ts";
import {
  ANCHOR, ANCHORED_ID, ANCHORED_LOCK_MS, anchoredFor, anchoredPlacebo, anchoredTally, anchoredWrite, localHour, normalInv, siteTz, type AnchoredRow,
} from "./nfl-anchored.ts";

const fixture = (name: string) => readFileSync(new URL(`./__fixtures__/nfl-game-${name}.csv`, import.meta.url), "utf8");
const NOW = Date.parse("2026-12-05T21:00:00Z");

function core() {
  const injuries: Injury[] = [];
  rowsOfText(fixture("injuries"), injurySink(injuries));
  const depth: DepthChart = { at: "", rows: [] };
  rowsOfText(fixture("depth"), depthSink(depth));
  return buildCore({ games: parseGamesCsv(fixture("games")), stats: parseTeamWeekCsv(fixture("team-week")), injuries, depth, fit: nflGameResults.fit, now: NOW })!;
}

/** A plain matchup with nothing firing: market 60%, same time zone, normal rest, indoors. */
function plain(over: Partial<Matchup> = {}): Matchup {
  const side = (team: string) => ({ team, rest: 7, miles: 300, elo: 1500, netRank: 10, passOffRank: 1, rushOffRank: 1, passDefRank: 1, rushDefRank: 1, qb: { qb: { id: "q", name: `${team} QB` }, source: "games file" as const, injury: null, note: null }, qbChange: false, prevQb: null, out: [], questionable: [], startersOut: [] as string[] });
  return {
    id: "2026_14_NYG_PHI", season: 2026, week: 14, type: "REG", day: "2026-12-13", kickoff: Date.parse("2026-12-13T18:00:00Z"),
    home: side("PHI"), away: side("NYG"), neutral: false, div: true, stadiumId: "PHI00", stadium: "Lincoln Financial Field", roof: "dome",
    played: false, homeScore: null, awayScore: null, model: { home: 0.6, margin: 3 }, eloHome: 0.6,
    market: { home: 0.6, spread: 3, total: 44, homeMl: -150, awayMl: 130 }, firstSpread: 3, notes: [], ...over,
  };
}

test("the inverse normal undoes the normal CDF", () => {
  for (const p of [0.001, 0.02, 0.1, 0.3, 0.5, 0.7, 0.9, 0.98, 0.999]) assert.ok(Math.abs(normalCdf(normalInv(p)) - p) < 1e-6, String(p));
  assert.equal(normalInv(0.5), 0);
});

test("nothing firing: the figure equals the market's chance", () => {
  const a = anchoredFor(plain(), null);
  assert.ok(Math.abs(a.home! - 0.6) < 1e-6);
  assert.ok(Math.abs(a.gap!) < 1e-6);
  assert.equal(a.points, 0);
  assert.equal(a.shrink, 1);
});

test("no market: no figure, and the chips still show with – for what is missing", () => {
  const m = plain({ market: { home: null, spread: null, total: null, homeMl: null, awayMl: null }, firstSpread: null });
  m.home.rest = null;
  m.home.startersOut = null;
  const a = anchoredFor(m, null);
  assert.equal(a.home, null);
  assert.equal(a.gap, null);
  assert.equal(a.chips.find((c) => c.key === "rest")!.value, "–");
  assert.equal(a.chips.find((c) => c.key === "out-PHI")!.value, "–");
  assert.equal(a.chips.find((c) => c.key === "line")!.value, "–");
});

test("each rule moves the margin by its registered amount, in the right direction", () => {
  const sd = ANCHOR.sd;
  const at = (pts: number) => normalCdf((sd * normalInv(0.6) + pts) / sd);
  const qb = plain();
  qb.home.qbChange = true;
  assert.ok(Math.abs(anchoredFor(qb, null).home! - at(-ANCHOR.qbChange)) < 1e-9, "a new home quarterback lowers the home chance");
  const out = plain();
  out.away.startersOut = ["A (RB)", "B (WR)", "C (WR)"];
  assert.equal(anchoredFor(out, null).points, ANCHOR.skillCap, "starters out are capped per side");
  const short = plain();
  short.home.rest = 4;
  assert.equal(anchoredFor(short, null).points, -ANCHOR.shortWeek);
  const bye = plain();
  bye.away.rest = 14;
  assert.equal(anchoredFor(bye, null).points, -ANCHOR.bye);
  // Seattle (Pacific) at Philadelphia, 1 p.m. Eastern: 3 zones east, early kickoff.
  const east = plain({ away: { ...plain().away, team: "SEA" } });
  const a = anchoredFor(east, null);
  assert.equal(a.points, ANCHOR.eastEarly);
  assert.match(a.chips.find((c) => c.key === "travel")!.value, /3 time zones east, kickoff 10:00 on SEA's body clock/);
  // Same trip at 8:20 p.m. Eastern: no early kickoff, no move.
  assert.equal(anchoredFor({ ...east, kickoff: Date.parse("2026-12-14T01:20:00Z") }, null).points, 0);
});

test("weather shrinks the margin only outdoors, and only past the registered lines", () => {
  const outdoors = plain({ roof: "outdoors" });
  const calm = anchoredFor(outdoors, { tempF: 40, windMph: 8, gustMph: 12, precipChance: 10, precipIn: 0, hour: "x" });
  assert.equal(calm.shrink, 1);
  const windy = anchoredFor(outdoors, { tempF: 40, windMph: 22, gustMph: 30, precipChance: 10, precipIn: 0, hour: "x" });
  assert.equal(windy.shrink, ANCHOR.weatherShrink);
  assert.ok(windy.home! < 0.6 && windy.home! > 0.5, "toward even");
  const roof = anchoredFor(plain({ roof: "retractable" }), { tempF: 40, windMph: 30, gustMph: 30, precipChance: 90, precipIn: 0, hour: "x" });
  assert.equal(roof.shrink, 1, "a retractable roof may be shut: not used");
  assert.equal(anchoredFor(plain({ roof: "outdoors" }), null).chips.find((c) => c.key === "weather")!.value, "–");
});

test("the figure is never more than 5 points from the market", () => {
  const m = plain();
  m.home.qbChange = true;
  m.home.startersOut = ["a", "b", "c", "d"];
  m.home.rest = 4;
  m.away.rest = 14;
  const a = anchoredFor(m, null);
  assert.ok(Math.abs(a.gap! + ANCHOR.cap) < 1e-12);
  assert.equal(a.capped, true);
});

test("context chips are marked unused and never move the figure", () => {
  const a = anchoredFor(plain({ firstSpread: 1 }), null);
  const ctx = a.chips.filter((c) => !c.used).map((c) => c.key).sort();
  assert.deepEqual(ctx, ["elo", "epa", "line"]);
  assert.ok(a.chips.filter((c) => !c.used).every((c) => c.points === 0));
  assert.match(a.chips.find((c) => c.key === "line")!.value, /spread \+2\.0 toward PHI/);
});

test("time zones: the home team's, or the stadium's longitude at a neutral site", () => {
  assert.equal(siteTz(plain()), -5);
  assert.equal(siteTz({ neutral: true, stadiumId: "LON02", home: plain().home }), 0);
  assert.equal(siteTz({ neutral: true, stadiumId: "NOPE", home: plain().home }), null);
  assert.equal(localHour(Date.parse("2026-12-13T18:00:00Z"), -5), 13);
  assert.equal(localHour(null, -5), null);
});

test("on the real fixture week: every game gets chips, the figure stays inside the cap, starters out read from the depth chart", () => {
  const c = core();
  assert.ok(c.matchups.length > 0);
  for (const m of c.matchups) {
    const a = anchoredFor(m, null);
    assert.ok(a.chips.length >= 8);
    if (a.home != null) assert.ok(Math.abs(a.gap!) <= ANCHOR.cap + 1e-12);
    assert.ok(Array.isArray(m.home.startersOut) || m.home.startersOut === null);
  }
});

test("the forward record: written from week 14 only, locked an hour before kickoff, graded against the market", () => {
  const m14 = plain();
  const m13 = plain({ id: "2026_13_X_Y", week: 13 });
  const figs = { [m14.id]: anchoredFor(m14, null), [m13.id]: anchoredFor(m13, null) };
  const rows: Record<string, AnchoredRow> = {};
  const now = m14.kickoff! - 2 * 86400_000;
  assert.equal(anchoredWrite(rows, [m14, m13], figs, now), 1);
  assert.ok(rows[m14.id] && !rows[m13.id]);
  const before = { ...rows[m14.id] };
  assert.equal(anchoredWrite(rows, [m14], figs, m14.kickoff! - ANCHORED_LOCK_MS), 0, "locked within the hour");
  assert.deepEqual(rows[m14.id], before);
  const t = anchoredTally(rows, [{ id: m14.id, week: 14, home: "PHI", away: "NYG", homeScore: 24, awayScore: 17 }]);
  assert.equal(t.graded, 1);
  assert.equal(t.moved, 0);
  assert.ok(Math.abs(t.anchoredLogLoss! - t.marketLogLoss!) < 1e-9);
  assert.equal(t.status, "filling in");
  assert.equal(t.need, 400);
  assert.equal(anchoredTally(rows, [{ id: m14.id, week: 14, home: "PHI", away: "NYG", homeScore: 20, awayScore: 20 }]).ties, 1);
});

test("the placebo: moves shuffled within a week; with no moves nothing can pass", () => {
  const rows: Record<string, AnchoredRow> = {};
  const results = [];
  for (let i = 0; i < 40; i++) {
    const id = `g${i}`;
    rows[id] = { id, season: 2026, week: 14 + (i % 4), kickoff: 0, home: "H", away: "A", writtenAt: 0, market: 0.55, anchored: 0.55, points: 0, shrink: 1, fired: [] };
    results.push({ id, week: 14 + (i % 4), home: "H", away: "A", homeScore: i % 2 ? 20 : 10, awayScore: 14 });
  }
  assert.equal(anchoredPlacebo(rows, results, 20), 0);
});

test("the register entry exists and the ledger maps it as running", async () => {
  const register = JSON.parse(readFileSync(new URL("../../research/register.json", import.meta.url), "utf8")) as { entries: Array<{ id: string; passRule?: string; placebo?: string }> };
  const e = register.entries.find((x) => x.id === ANCHORED_ID);
  assert.ok(e, "registered");
  assert.match(e!.passRule ?? "", /TOO FEW TO TELL/);
  assert.match(e!.placebo ?? "", /200 shuffles/);
  const { verdictFor } = await import("./test-ledger.ts");
  assert.equal((await verdictFor(ANCHORED_ID, register.entries)).verdict, "running");
});

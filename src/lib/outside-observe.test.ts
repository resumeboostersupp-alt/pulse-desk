import "../../scripts/no-real-fetch.mjs"; // audit16: no request leaves the machine (scripts/fetch-guard.test.mjs)
import { test } from "node:test";
import assert from "node:assert/strict";
import { EXTRACTORS, extractorFor, groupedMean, listedShares, logLoss, namedChances, observationsFor, outcomeForSide, type ObservableRead, type ObservedQuestion } from "./outside-observe.ts";
import { buildClubEloRead } from "./outside/clubelo.ts";
import { buildTennisRead } from "./outside/tennis-elo.ts";
import { buildHockeyRead } from "./outside/hockey-model.ts";
import { buildGdpReads } from "./outside/gdpnow.ts";
import type { OutsideQuestion } from "./outside/types.ts";

const NOW = Date.parse("2026-12-01T12:00:00Z");
const live = (id: string, outcome: string, bid: number | null, ask: number | null, extra: Partial<{ fresh: boolean; closed: boolean }> = {}) => ({ id, outcome, bid, ask, price: bid != null && ask != null ? (bid + ask) / 2 : null, fresh: true, closed: false, ...extra });
const base = (over: Partial<ObservableRead>): ObservableRead => ({ id: "x", source: "X", url: "https://example.org", label: "", value: "", detail: "", asOf: "2026-12-01T12:00:00.000Z", ...over });
const asQuestion = (q: ObservedQuestion): OutsideQuestion => ({ venue: q.venue, title: q.title, category: "", closesAt: q.closesAt, rules: "", outcomes: q.outcomes.map((o) => ({ label: o.outcome, price: o.price })) });

test("a chance a reader sets is written against its one outcome with the live quote and its middle", () => {
  const q: ObservedQuestion = { venue: "polymarket", title: "Will it rain?", closesAt: "2026-12-05T00:00:00Z", outcomes: [live("m1", "Yes", 0.4, 0.44)] };
  const rows = observationsFor(q, [base({ id: "manifold", source: "Manifold", chance: 0.5, chanceFor: "yes", method: "m" })], "evt-1");
  assert.equal(rows.length, 1);
  const r = rows[0];
  assert.equal(r.id, "m1");
  assert.equal(r.outcome, "Yes");
  assert.equal(r.kind, "chance");
  assert.equal(r.how, "stated");
  assert.equal(r.chance, 0.5);
  assert.equal(r.bid, 0.4);
  assert.equal(r.ask, 0.44);
  assert.ok(Math.abs(r.mid! - 0.42) < 1e-12);
  assert.equal(r.eventId, "evt-1");
  assert.equal(r.method, "m");
});

test("sources the paper record leaves out are still written down (manifold, the ESPN model, the ensemble, Cboe)", () => {
  const q: ObservedQuestion = { venue: "kalshi", title: "Q", closesAt: null, outcomes: [live("a", "A", 0.3, 0.32)] };
  const ids = ["manifold", "espn-predictor", "open-meteo-ensemble", "open-meteo-corrected", "cboe-vix1d"];
  const rows = observationsFor(q, ids.map((id) => base({ id, chance: 0.4, chanceFor: "A" })), "e");
  assert.deepEqual(rows.map((r) => r.source).sort(), [...ids].sort());
});

test("an outcome the live answer left out, one that stopped trading, or a label matching two outcomes is not written", () => {
  const q: ObservedQuestion = {
    venue: "kalshi",
    title: "Q",
    closesAt: null,
    outcomes: [live("a", "A", 0.3, 0.32, { fresh: false }), live("b", "B", 0.3, 0.32, { closed: true }), live("c1", "C", 0.1, 0.12), live("c2", "c", 0.1, 0.12), live("d", "D", null, 0.2)],
  };
  const rows = observationsFor(q, ["A", "B", "C", "D"].map((l) => base({ id: `s-${l}`, chance: 0.5, chanceFor: l })), "e");
  assert.deepEqual(rows.map((r) => r.id), ["d"]);
  // A one-sided quote is written, but has no middle to compare with.
  assert.equal(rows[0].mid, null);
});

test("a chance outside 0 to 1 or with no outcome named is not written", () => {
  const q: ObservedQuestion = { venue: "kalshi", title: "Q", closesAt: null, outcomes: [live("a", "A", 0.3, 0.32)] };
  assert.equal(observationsFor(q, [base({ chance: 1.2, chanceFor: "A" }), base({ id: "y", chance: 0.4 }), null, undefined], "e").length, 0);
});

test("ClubElo: home, draw and away are all written from the read the reader builds", () => {
  const q: ObservedQuestion = { venue: "polymarket", title: "Arsenal vs Chelsea", closesAt: "2026-12-06T17:00:00Z", outcomes: [live("h", "Arsenal", 0.5, 0.52), live("d", "Draw", 0.25, 0.27), live("a", "Chelsea", 0.22, 0.24)] };
  const fixture = { id: "1", kickoff: "2026-12-06T15:00:00Z", home: { slug: "Arsenal", name: "Arsenal", rank: 1 }, away: { slug: "Chelsea", name: "Chelsea", rank: 5 }, pHome: 0.512, pDraw: 0.254, pAway: 0.234 };
  const read = buildClubEloRead(asQuestion(q), fixture, [], NOW);
  const rows = observationsFor(q, [read], "e");
  const by = Object.fromEntries(rows.map((r) => [r.id, r.chance]));
  assert.deepEqual(by, { h: 0.51, d: 0.25, a: 0.23 });
  assert.ok(rows.every((r) => r.how === "text" && r.kind === "chance"));
});

test("ClubElo on a question that is not the 90-minute result gives nothing", () => {
  const q: ObservedQuestion = { venue: "polymarket", title: "Arsenal vs Chelsea: total goals", closesAt: null, outcomes: [live("h", "Arsenal", 0.5, 0.52), live("d", "Draw", 0.25, 0.27)] };
  const read = base({ id: "clubelo", value: "Arsenal win 51%, draw 25%, Chelsea win 23%" });
  assert.equal(observationsFor(q, [read], "e").length, 0);
});

test("tennis Elo: the named player's chance and the other's complement", () => {
  const q: ObservedQuestion = { venue: "polymarket", title: "Sinner vs Alcaraz", closesAt: null, outcomes: [live("s", "Jannik Sinner", 0.55, 0.57), live("c", "Carlos Alcaraz", 0.43, 0.45)] };
  const table = { tour: "atp" as const, updated: "2026-11-30", players: [] };
  const a = { name: "Jannik Sinner", elo: 2200, hard: null, clay: null, grass: null, rank: 1, tourRank: 1 };
  const b = { name: "Carlos Alcaraz", elo: 2150, hard: null, clay: null, grass: null, rank: 2, tourRank: 2 };
  const read = buildTennisRead({ q: asQuestion(q), table, a, b, surface: null, five: false, now: NOW });
  const rows = observationsFor(q, [read], "e");
  const by = Object.fromEntries(rows.map((r) => [r.id, r.chance]));
  assert.equal(by.s! + by.c!, 1);
  assert.ok(by.s! > 0.5);
});

test("MoneyPuck: both sides from the read the reader builds", () => {
  const q: ObservedQuestion = { venue: "polymarket", title: "Bruins vs. Rangers", closesAt: null, outcomes: [live("b", "Bruins", 0.45, 0.47), live("r", "Rangers", 0.53, 0.55)] };
  const game = { id: "g1", day: "2026-12-02", start: "2026-12-03T00:00:00Z", state: "FUT", home: { abbrev: "NYR", place: "New York", common: "Rangers" }, away: { abbrev: "BOS", place: "Boston", common: "Bruins" } };
  const pred = { gameId: "g1", home: "NYR", away: "BOS", homeReg: 0.45, homeOT: 0.12, homeAll: 0.54, awayReg: 0.4, awayOT: 0.11, awayAll: 0.46, bookHome: null };
  const oq = { ...asQuestion(q), rules: "The winner of the game, including overtime and shootouts." };
  const read = buildHockeyRead(oq, game, pred, "2026-12-01T00:00:00.000Z");
  assert.ok(read);
  const by = Object.fromEntries(observationsFor(q, [read], "e").map((r) => [r.id, r.chance]));
  assert.deepEqual(by, { b: 0.46, r: 0.54 });
});

test("ESPN figures are read only when the reader found a full-game winner question", () => {
  const q: ObservedQuestion = { venue: "kalshi", title: "Chiefs at Bills", closesAt: null, outcomes: [live("k", "Kansas City", 0.4, 0.42), live("b", "Buffalo", 0.57, 0.59)] };
  const value = "Buffalo Bills 58% (-140), Kansas City Chiefs 42% (+120)";
  const context = observationsFor(q, [base({ id: "espn-moneyline", value })], "e");
  assert.equal(context.length, 0);
  const rows = observationsFor(q, [base({ id: "espn-moneyline", value, chance: 0.58, chanceFor: "Buffalo" })], "e");
  const by = Object.fromEntries(rows.map((r) => [r.id, [r.chance, r.how]]));
  assert.deepEqual(by, { b: [0.58, "stated"], k: [0.42, "text"] });
});

test("a spread outcome never stands for a team", () => {
  assert.equal(outcomeForSide("Kansas City Chiefs", ["Chiefs -3.5", "Bills +3.5"]), null);
  assert.equal(outcomeForSide("Kansas City Chiefs", ["Chiefs", "Bills"]), "Chiefs");
  assert.equal(outcomeForSide("tied after 60 minutes", ["Bruins", "Tie", "Rangers"]), "Tie");
  assert.equal(outcomeForSide("City", ["Man City", "Leicester City"]), null);
});

test("named chances that do not add to about 1, or name a side twice, give nothing", () => {
  assert.deepEqual(namedChances("A 60%, B 60%", ["A", "B"]), []);
  assert.deepEqual(namedChances("Chiefs 50%, Kansas City Chiefs 50%", ["Chiefs", "Bills"]), []);
});

test("climatology and the ensemble: every listed range share is written, the stated top one wins its own row", () => {
  const q: ObservedQuestion = { venue: "kalshi", title: "High in NYC on Dec 5", closesAt: null, outcomes: [live("r1", "58-59°", 0.2, 0.22), live("r2", "60-61°", 0.4, 0.42), live("r3", "62-63°", 0.25, 0.27), live("r4", "64° or above", 0.05, 0.07)] };
  const read = base({ id: "open-meteo-ensemble", value: "60-61°: 45%, 62-63°: 30%, 58-59°: 20%", chance: 0.45, chanceFor: "60-61°" });
  const rows = observationsFor(q, [read], "e");
  const by = Object.fromEntries(rows.map((r) => [r.id, [r.chance, r.how]]));
  assert.deepEqual(by, { r2: [0.45, "stated"], r3: [0.3, "text"], r1: [0.2, "text"] });
  // A day already under way: the reader states no chance, so its shares are not written either.
  assert.equal(observationsFor(q, [base({ id: "open-meteo-ensemble", value: read.value })], "e").length, 0);
});

test("listed shares need the label at the start of an item, not inside another label", () => {
  assert.deepEqual(listedShares("160-161°: 10%", ["60-61°"]), []);
  assert.deepEqual(listedShares("70-71°: 5%, 60-61°: 10%", ["60-61°"]).map((f) => f.chance), [0.1]);
});

test("the corrected forecast, the official forecast and the models' average are written as picks with the range they fall in", () => {
  const q: ObservedQuestion = { venue: "kalshi", title: "High in NYC on Dec 5", closesAt: null, outcomes: [live("r1", "58-59°", 0.2, 0.22), live("r2", "60-61°", 0.4, 0.42), live("r3", "62-63°", 0.25, 0.27)] };
  const rows = observationsFor(
    q,
    [
      base({ id: "open-meteo-corrected", value: "about 61°F (the three models' average of 59°F, +2.0°F)" }),
      base({ id: "nws-forecast", value: "62°F" }),
      base({ id: "open-meteo-models", value: "GFS 58°F, ECMWF 59°F, ICON 60°F" }),
    ],
    "e",
  );
  const by = Object.fromEntries(rows.map((r) => [r.source, [r.id, r.kind, r.figure, r.unit]]));
  assert.deepEqual(by, {
    "open-meteo-corrected": ["r2", "pick", 61, "°F"],
    "nws-forecast": ["r3", "pick", 62, "°F"],
    "open-meteo-models": ["r1", "pick", 59, "°F"],
  });
});

test("a corrected forecast with a stated chance keeps the chance on its outcome and the pick elsewhere", () => {
  const q: ObservedQuestion = { venue: "kalshi", title: "High", closesAt: null, outcomes: [live("r1", "58-59°", 0.2, 0.22), live("r2", "60-61°", 0.4, 0.42)] };
  const rows = observationsFor(q, [base({ id: "open-meteo-corrected", value: "about 61°F (x)", chance: 0.38, chanceFor: "58-59°" })], "e");
  const by = Object.fromEntries(rows.map((r) => [r.id, [r.kind, r.chance]]));
  assert.deepEqual(by, { r1: ["chance", 0.38], r2: ["pick", null] });
});

test("GDPNow: a pick on every outcome the estimate falls in, from the read the reader builds", () => {
  const q: ObservedQuestion = { venue: "kalshi", title: "Q3 GDP", closesAt: null, outcomes: [live("o1", "Above 2.0%", 0.6, 0.62), live("o2", "Above 3.0%", 0.3, 0.32), live("o3", "Above 1.0%", 0.8, 0.82)] };
  const [read] = buildGdpReads(asQuestion(q), { quarter: 3, year: 2026 }, { quarter: 3, year: 2026, value: 2.4, onDate: "December 1", previous: null, previousDate: null, pubDate: null }, NOW);
  const rows = observationsFor(q, [read], "e");
  assert.deepEqual(rows.map((r) => r.id).sort(), ["o1", "o3"]);
  assert.ok(rows.every((r) => r.kind === "pick" && r.figure === 2.4));
});

test("a reader's machine-readable implied list is used ahead of its text", () => {
  const q: ObservedQuestion = { venue: "kalshi", title: "Arsenal vs Chelsea", closesAt: null, outcomes: [live("h", "Arsenal", 0.5, 0.52), live("d", "Draw", 0.25, 0.27), live("a", "Chelsea", 0.22, 0.24)] };
  const read = base({ id: "clubelo", value: "Arsenal win 51%, draw 25%, Chelsea win 23%", implied: [{ outcome: "Arsenal", chance: 0.512 }, { outcome: "Draw", chance: 0.254 }] });
  const by = Object.fromEntries(observationsFor(q, [read], "e").map((r) => [r.id, [r.chance, r.how]]));
  assert.deepEqual(by, { h: [0.512, "implied"], d: [0.254, "implied"], a: [0.23, "text"] });
});

test("a field of outcomes is capped per question", () => {
  const outcomes = Array.from({ length: 60 }, (_, i) => live(`o${i}`, `O${i}`, 0.01, 0.02));
  const reads = Array.from({ length: 3 }, (_, s) => outcomes.map((o) => base({ id: `s${s}`, chance: 0.02, chanceFor: o.outcome }))).flat();
  // One source names each outcome once per read; three sources over sixty outcomes would be 180 rows.
  assert.equal(observationsFor({ venue: "kalshi", title: "Q", closesAt: null, outcomes }, reads, "e").length, 80);
});

test("every extractor names what it reads and every reader id it is for is matched by exactly one", () => {
  for (const e of EXTRACTORS) assert.ok(e.what.length > 10);
  for (const id of ["clubelo", "espn-predictor", "espn-moneyline", "moneypuck", "tennis-elo", "acis-climatology", "open-meteo-ensemble", "open-meteo-corrected", "nws-forecast", "open-meteo-models", "gdpnow", "lmarena-text"]) {
    assert.equal(EXTRACTORS.filter((e) => e.ids.test(id)).length, 1, id);
  }
  assert.equal(extractorFor("manifold"), null);
});

test("the grouped standard error treats one question's rows as one block", () => {
  // Two questions, each with two rows: the mean is per row, the spread is between questions.
  const g = groupedMean([{ sum: 2, n: 2 }, { sum: 0, n: 2 }]);
  assert.equal(g.mean, 0.5);
  assert.equal(g.groups, 2);
  assert.ok(Math.abs(g.se! - Math.sqrt(((1 + 1) * 2) / 1) / 4) < 1e-12);
  assert.equal(groupedMean([{ sum: 1, n: 3 }]).se, null);
  assert.ok(Math.abs(logLoss(0.8, true) + Math.log(0.8)) < 1e-12);
  assert.ok(Number.isFinite(logLoss(0, true)));
});

test("the market's middle is kept only for a two-sided quote: no bid (0), no ask (1) or a crossed quote gives none", () => {
  const q: ObservedQuestion = {
    venue: "polymarket",
    title: "Q",
    closesAt: null,
    outcomes: [live("a", "A", 0, 0.04), live("b", "B", 0.96, 1), live("c", "C", 0.5, 0.4), live("d", "D", 0.2, 0.24), live("e", "E", null, 0.3)],
  };
  const rows = observationsFor(q, ["A", "B", "C", "D", "E"].map((o, i) => base({ id: `s${i}`, chance: 0.3, chanceFor: o })), "e");
  const mid = Object.fromEntries(rows.map((r) => [r.outcome, r.mid]));
  assert.equal(mid.A, null);
  assert.equal(mid.B, null);
  assert.equal(mid.C, null);
  assert.ok(Math.abs(mid.D! - 0.22) < 1e-12);
  assert.equal(mid.E, null);
  // The quote itself is still written as the exchange gave it.
  assert.equal(rows.find((r) => r.outcome === "A")!.bid, 0);
});

test("a source's rows are written once per question and the same reads give the same rows (the insert's key makes a repeat a no-op)", () => {
  const q: ObservedQuestion = { venue: "kalshi", title: "Q", closesAt: null, outcomes: [live("a", "A", 0.3, 0.32), live("b", "B", 0.6, 0.62)] };
  const reads = [base({ id: "manifold", chance: 0.4, chanceFor: "A", implied: [{ outcome: "A", chance: 0.41 }, { outcome: "B", chance: 0.59 }] })];
  const one = observationsFor(q, reads, "e");
  assert.deepEqual(observationsFor(q, reads, "e"), one);
  assert.equal(new Set(one.map((r) => `${r.source}|${r.id}`)).size, one.length);
  assert.equal(one.find((r) => r.id === "a")!.how, "stated");
  assert.equal(one.find((r) => r.id === "b")!.how, "implied");
});

test("the cap is shared among sources: one listed first cannot take every row of a large field", () => {
  const outcomes = Array.from({ length: 60 }, (_, i) => live(`o${i}`, `O${i}`, 0.01, 0.02));
  const reads = Array.from({ length: 3 }, (_, s) => outcomes.map((o) => base({ id: `s${s}`, chance: 0.02, chanceFor: o.outcome }))).flat();
  const rows = observationsFor({ venue: "kalshi", title: "Q", closesAt: null, outcomes }, reads, "e");
  const per = Object.fromEntries(["s0", "s1", "s2"].map((s) => [s, rows.filter((r) => r.source === s).length]));
  assert.ok(Object.values(per).every((n) => n >= 26 && n <= 27), JSON.stringify(per));
});

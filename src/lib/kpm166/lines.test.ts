// kpm166: the margin, the join of several books, the time a line stood, and what a bet and a card are told. Made-up odds. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { power, proportional } from "../bet-models/devig.ts";
import type { VerdictMarket } from "../bet-verdict.ts";
import type { ShownVerdict } from "../bets6.ts";
import type { BovEvent } from "../outside/bookmaker-lines.ts";
import { heldEvents, loadSport, NCAAB, resetOddsApiState, setListKeeper, setOddsQuotaGate, type OddsEvent } from "../outside/the-odds-api.ts";
import { FORWARD, RULE } from "./ids.ts";
import { bovadaLine, footballDataLine, joined, oddsApiLine } from "./lines.ts";
import { gameCard, inTen, lineWords, withLine, type KeptLines, type LineOnBet, type ShownLines } from "./show.ts";

const MIN = 60_000, HOUR = 60 * MIN, NOW = Date.parse("2027-01-12T18:00:00Z"), iso = (t: number) => new Date(t).toISOString();
const near = (a: number | null, b: number) => assert.ok(a != null && Math.abs(a - b) < 1e-9, `${a} ${b}`);
const event = (over: Partial<OddsEvent> = {}, ages = [2, 4, 6]): OddsEvent => ({ id: "e", sport: "basketball_nba", commence: iso(NOW + 6 * HOUR), home: "Boston Celtics", away: "Chicago Bulls", books: ages.map((m, i) => ({ key: `b${i}`, title: `B${i}`, lastUpdate: iso(NOW - m * MIN), prices: { "Boston Celtics": 1.5 + i / 100, "Chicago Bulls": 2.7 - i / 50 } })), ...over });

test("two-way lines: plain scaling, each book on its own, then the average; the range holds 3 points and the other method", () => {
  const l = oddsApiLine(event(), NOW)!, each = event().books.map((b) => proportional([b.prices["Boston Celtics"], b.prices["Chicago Bulls"]])!);
  near(l.p[0], each.reduce((s, x) => s + x[0], 0) / 3);
  assert.equal(l.p[1], null);
  near(l.p[0]! + l.p[2]!, 1);
  assert.ok(l.low[0]! <= l.p[0]! - 0.03 + 1e-9 && l.high[0]! >= l.p[0]! + 0.03 - 1e-9);
  assert.deepEqual([l.league, l.sport, l.books, l.said], ["NBA", "basketball", 3, iso(NOW - 6 * MIN)], "the line is as old as its oldest book");
  const far = joined([[1.05, null, 12]], 0.001)!, pow = power([1.05, 12])!;
  assert.ok(far.high[0]! >= pow[0] - 1e-9 && far.low[2]! <= pow[1] + 1e-9, "the other method stays inside the range");
});

test("win-draw-win lines: the power method; more books never narrow the range", () => {
  const one = joined([[2.1, 3.4, 3.6]], RULE.widthMany)!, five = joined(Array.from({ length: 5 }, () => [2.1, 3.4, 3.6] as const), RULE.widthMany)!;
  power([2.1, 3.4, 3.6])!.forEach((p, i) => near(one.p[i], p));
  near(five.high[0]! - five.low[0]!, one.high[0]! - one.low[0]!);
});

test("a book last seen over 30 minutes before the read is left out, and under three books there is no line", () => {
  assert.equal(oddsApiLine(event({}, [2, 4, 31]), NOW), null);
  assert.equal(oddsApiLine(event({}, [2, 4, 6, 31]), NOW)!.books, 3);
  assert.equal(oddsApiLine(event({ sport: "tennis_atp" }), NOW), null);
});

const bov = (over: Partial<BovEvent> = {}, sides = [["H", 1.8], ["A", 2.1]] as Array<["H" | "D" | "A", number]>): BovEvent => {
  const line = { kind: sides.length === 3 ? "3way" as const : "2way" as const, market: "Moneyline", period: "Regulation Time", sides: sides.map(([type, decimal]) => ({ name: type === "H" ? "Home FC" : type === "A" ? "Away FC" : "Draw", type, decimal, american: "" })) };
  return { id: "1", description: "", start: iso(NOW + 5 * HOUR), live: false, link: "/cricket/x", competition: "T20", path: "T20 / Cricket", competitors: ["Home FC", "Away FC"], line2: sides.length === 2 ? line : null, line3: sides.length === 3 ? line : null, threeWay: sides.length === 3, ...over };
};
test("one bookmaker: a range of 5 points; soccer needs the draw, other sports none; computer games and live games are left out", () => {
  const l = bovadaLine(bov(), NOW)!;
  assert.ok(l.high[0]! - l.p[0]! >= 0.05 - 1e-9);
  assert.equal(l.said, iso(NOW));
  assert.equal(bovadaLine(bov({ link: "/soccer/x" }), NOW), null);
  assert.equal(bovadaLine(bov({ link: "/soccer/x" }, [["H", 2.1], ["D", 3.4], ["A", 3.6]]), NOW)!.p.length, 3);
  assert.equal(bovadaLine(bov({ threeWay: true }), NOW), null, "a draw is on offer, so a two-way line says something else");
  assert.equal(bovadaLine(bov({ link: "/esports/x" }), NOW), null);
  assert.equal(bovadaLine(bov({ live: true }), NOW), null);
  assert.equal(bovadaLine(bov({ path: "Women's T20 / Cricket" }), NOW)!.women, true);
});
test("Football-Data: as old as its file, and nothing without the file's time", () => {
  const m = { div: "E0", kickoff: iso(NOW + 9 * HOUR), home: "Leeds", away: "Everton", odds: { Avg: { home: 2.1, draw: 3.4, away: 3.6 } } };
  assert.equal(footballDataLine(m, NOW, iso(NOW - 48 * HOUR))!.said, iso(NOW - 48 * HOUR));
  assert.equal(footballDataLine(m, NOW, null), null);
});

const L = (over: Partial<LineOnBet> = {}): LineOnBet => ({ p: 0.62, low: 0.59, high: 0.65, books: 8, source: "the-odds-api", said: iso(NOW - 12 * MIN), start: iso(NOW + 5 * HOUR), ...over });
test("the sentence on a bet", () => {
  assert.equal(lineWords(L(), NOW), "Bookmakers say about 6 in 10 (read 12 minutes ago).");
  assert.equal(lineWords(L({ books: 1 }), NOW), "One bookmaker says about 6 in 10 (read 12 minutes ago).");
  assert.equal(lineWords(L(), NOW, "no"), "Bookmakers say about 6 in 10 that this happens (read 12 minutes ago).");
  assert.equal(lineWords(L({ start: iso(NOW + 59 * MIN) }), NOW), null, "within the hour of the start");
  assert.equal(lineWords(L({ said: iso(NOW - 25 * HOUR) }), NOW), null, "over a day old");
  assert.deepEqual([0.005, 0.02, 0.06, 0.94, 0.98, 0.999].map(inTen), ["less than 1 in 100", "about 1 in 50", "about 1 in 20", "about 19 in 20", "about 49 in 50", "more than 99 in 100"]);
});

const rows = (l: LineOnBet): KeptLines["rows"] => ({ "kalshi|K": [l.p, l.low, l.high, l.books, l.source, Date.parse(l.said), Date.parse(l.start)] });
const on = (l = L(), over: Partial<ShownLines> = {}): ShownLines => ({ lines: rows(l), show: true, call: true, ...over });
const M = (over: Partial<VerdictMarket> = {}): VerdictMarket => ({ venue: "kalshi", id: "K", event: "x", category: "Sports", price: 0.51, bid: 0.5, ask: 0.52, bidSize: 9000, askSize: 9000, feeRate: null, closesAt: iso(NOW + 50 * HOUR), seenAt: iso(NOW - 5 * MIN), volumeDay: 9000, ...over });
const V = (over: Partial<ShownVerdict> = {}): ShownVerdict => ({ call: "NO BET", kind: null, edge: null, reason: "none", record: "", flags: [], edges: [], ...over }) as ShownVerdict;
test("the outside kind of BUY: the present rule, plus 60 minutes; nothing where the site already has an outside chance", () => {
  const v = withLine(V(), M(), on(), false, NOW);
  assert.deepEqual([v.call, v.kind, v.ruleId, v.proven], ["BUY YES", "fair", FORWARD.id, undefined]);
  assert.match(v.record, /^not tested yet/);
  const still: Array<[string, ShownVerdict]> = [
    ["over 60 minutes apart", withLine(V(), M(), on(L({ said: iso(NOW - 66 * MIN) })), false, NOW)],
    ["another outside chance", withLine(V(), M(), on(), true, NOW)],
    ["calling off", withLine(V(), M(), on(L(), { call: false }), false, NOW)],
    ["the range reaches the price", withLine(V(), M(), on(L({ low: 0.54 })), false, NOW)],
    ["prices 11 cents apart", withLine(V(), M({ bid: 0.41, ask: 0.52 }), on(), false, NOW)],
    ["an old price", withLine(V(), M({ seenAt: iso(NOW - 58 * MIN) }), on(L({ said: iso(NOW - 58 * MIN) })), false, NOW)],
  ];
  for (const [why, x] of still) assert.equal(x.call, "NO BET", why);
  const past = V({ call: "BUY YES" });
  assert.equal(withLine(past, M(), on(L({ start: iso(NOW + 50 * MIN) })), false, NOW), past, "within the hour nothing is said or changed");
  assert.equal(withLine(V(), M({ id: "other" }), on(), false, NOW).line, undefined);
});
test("a BUY that stands keeps its own record; one on the other side makes it no bet", () => {
  const edge = (side: "yes" | "no") => ({ kind: "history", side, edge: 0.05, price: 0.5, fee: 0, cost: 0.5, reason: "" }) as unknown as ShownVerdict["edges"][number];
  const same = withLine(V({ call: "BUY YES", kind: "history", record: "own record", edges: [edge("yes")] }), M(), on(), false, NOW);
  assert.deepEqual([same.call, same.kind, same.record, same.edges.length], ["BUY YES", "history", "own record", 2]);
  assert.equal(withLine(V({ call: "BUY NO", kind: "history", edges: [edge("no")] }), M(), on(), false, NOW).call, "NO BET");
});
test("a card: side, chance, age and the highest price worth paying; or no card with the reason", () => {
  const q = (over: object = {}) => ({ bid: 0.5, ask: 0.52, feeRate: null, seenAt: iso(NOW - 5 * MIN), bidSize: 9000, askSize: 9000, ...over });
  const c = gameCard("kalshi", "K", L(), q(), NOW);
  assert.ok(c.card && c.side === "yes" && c.ageMin === 12 && c.payUpTo >= c.price && c.payUpTo < L().low && c.practiceOnly);
  const no = gameCard("kalshi", "K", L({ p: 0.4, low: 0.37, high: 0.43 }), q(), NOW);
  assert.ok(no.card && no.side === "no" && Math.abs(no.chance - 0.6) < 1e-9 && Math.abs(no.low - 0.57) < 1e-9);
  const why = [gameCard("kalshi", "K", null, q(), NOW), gameCard("kalshi", "K", L({ start: iso(NOW + 30 * MIN) }), q(), NOW), gameCard("kalshi", "K", L(), q({ seenAt: iso(NOW - 40 * MIN) }), NOW), gameCard("kalshi", "K", L({ said: iso(NOW - 80 * MIN) }), q(), NOW), gameCard("kalshi", "K", L(), q({ bid: null }), NOW), gameCard("kalshi", "K", L({ p: 0.51, low: 0.48, high: 0.54 }), q(), NOW), gameCard("kalshi", "K", L(), q({ askSize: 3 }), NOW)];
  assert.equal(new Set(why.map((x) => (x.card ? "" : x.why))).size, 7);
  assert.ok(why.every((x) => !x.card));
});
test("a list just read is handed on once, whoever asked; a keeper that fails costs the reader nothing", async () => {
  const real = globalThis.fetch;
  let kept = 0, asked = 0;
  globalThis.fetch = (async () => (asked++, new Response(JSON.stringify([]), { status: 200 }))) as typeof fetch;
  setOddsQuotaGate({ take: async () => true, note: async () => undefined });
  setListKeeper(async () => { kept += heldEvents().length; throw new Error("no database"); });
  try {
    resetOddsApiState();
    assert.ok(await loadSport(NCAAB, "made-up", NOW));
    assert.ok(await loadSport(NCAAB, "made-up", NOW + HOUR));
    assert.deepEqual([kept, asked], [1, 1], "the second answer came from memory");
  } finally { globalThis.fetch = real; setOddsQuotaGate(null); setListKeeper(null); resetOddsApiState(); }
});

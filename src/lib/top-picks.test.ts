// The rules of "What to buy and bet on" (picks round 2026-12-08): ranking, wording, the forward records, the best-price
// arithmetic and the risk strip. Pure: no database, no network.
//   node --experimental-strip-types --test src/lib/top-picks.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { feePerShare, pairAfterFees } from "./bet-value.ts";
import { LEDGER } from "./test-ledger.ts";
import {
  BETS_BAR,
  BETS_JUDGE_ON,
  LIST_BAR,
  MONTHLY_BAR,
  MONTHLY_COST,
  PER_EVENT,
  RECORD_FROM,
  RELIABILITY,
  SECTIONS,
  SNAPSHOT_HOUR_UTC,
  TEST_ID,
  TOP_N,
  agreement,
  applySectionRule,
  betPicks,
  betRow,
  betsRecord,
  listRecord,
  monthlyRecord,
  providerOf,
  rankBets,
  snapshotDue,
  topOf,
  wording,
  type BetPickRow,
  type ListSession,
  type RefLite,
  type SectionRecord,
} from "./top-picks.ts";
import { compareRules, priceRow, sameSource, sideCost, sortPriceRows, type VenueQuote } from "./best-price.ts";
import { betRisk, riskSummary, stockRisk, windowEnd } from "./risk-strip.ts";

const NOW = Date.UTC(2027, 0, 12, 15, 0, 0);
const iso = (ms: number) => new Date(ms).toISOString();
const ref = (o: Partial<RefLite> = {}): RefLite => ({ venue: "kalshi", id: "A", eventId: "EV", event: "Bitcoin price on Jan 15?", outcome: "$100,000 or above", url: "https://x", closesAt: iso(NOW + 3 * 86400_000), family: "crypto", p: 0.6, low: 0.55, high: 0.65, arms: [{ id: "deribit-haircut", source: "Deribit", chance: 0.6, asOf: iso(NOW) }], inputs: [{ name: "Forward", value: "$101,200" }, { name: "Implied volatility", value: "48%" }], asOf: iso(NOW - 60_000), bid: 0.48, ask: 0.5, feeRate: null, quoteAt: iso(NOW - 60_000), staleQuote: false, bidSize: 300, askSize: 120, ...o });
const near = (a: number | null, b: number, eps = 1e-9) => assert.ok(a != null && Math.abs(a - b) < eps, `${a} vs ${b}`);

test("a bet row: the side with the larger near-end edge after the fee, and the arithmetic of each figure", () => {
  const r = betRow(ref(), "untested", NOW);
  const fee = feePerShare("kalshi", 0.5, null);
  assert.equal(r.side, "yes");
  near(r.price, 0.5);
  near(r.fee, fee);
  near(r.cost, 0.5 + fee);
  near(r.chance, 0.6);
  near(r.near, 0.55);
  near(r.nearEdge, 0.55 - 0.5 - fee);
  near(r.centreEdge, 0.6 - 0.5 - fee);
  near(r.ev, (0.6 - 0.5 - fee) / (0.5 + fee));
  assert.equal(r.band, "A");
  near(r.score, RELIABILITY.untested * (0.55 - 0.5 - fee));
  assert.equal(r.size, 120);
  assert.deepEqual(r.reasons, ["Forward $101,200", "Implied volatility 48%"]);
  // The No side: bought at 1 - bid, the near end is 1 - high.
  const n = betRow(ref({ p: 0.3, low: 0.25, high: 0.35 }), "untested", NOW);
  assert.equal(n.side, "no");
  near(n.price, 0.52);
  near(n.near, 0.65);
  near(n.nearEdge, 0.65 - 0.52 - feePerShare("kalshi", 0.52, null));
  assert.equal(n.size, 300);
});

test("bands: A clears the whole range, B only the centre, and a row that cannot be priced says why", () => {
  assert.equal(betRow(ref({ low: 0.45, high: 0.75 }), "untested", NOW).band, "B");
  const none = betRow(ref({ p: 0.5, low: 0.45, high: 0.55 }), "untested", NOW);
  assert.equal(none.band, "none");
  assert.match(none.unranked, /does not beat the price/);
  assert.match(betRow(ref({ staleQuote: true }), "untested", NOW).unranked, /30 minutes/);
  assert.match(betRow(ref({ bid: 0.3, ask: 0.5 }), "untested", NOW).unranked, /10¢ wide/);
  assert.match(betRow(ref({ bid: null }), "untested", NOW).unranked, /two-sided/);
  assert.match(betRow(ref({ closesAt: iso(NOW + 20 * 60_000) }), "untested", NOW).unranked, /within the hour/);
  const dead = betRow(ref(), "no edge", NOW);
  assert.equal(dead.band, "none");
  assert.match(dead.unranked, /did not pass/);
  assert.equal(dead.score, null);
});

test("ranking: A above B, by shrunk near-end edge; a passed family goes above an untested one at equal score", () => {
  const a1 = betRow(ref({ id: "a1", low: 0.58 }), "untested", NOW);
  const a2 = betRow(ref({ id: "a2", low: 0.56 }), "untested", NOW);
  const b1 = betRow(ref({ id: "b1", p: 0.9, low: 0.45, high: 0.95 }), "untested", NOW);
  const x = betRow(ref({ id: "x", staleQuote: true }), "untested", NOW);
  const ranked = rankBets([x, b1, a2, a1]);
  assert.deepEqual(ranked.map((r) => r.id), ["a1", "a2", "b1", "x"]);
  assert.deepEqual(ranked.map((r) => r.rank), [1, 2, 3, null]);
  // A passed family keeps its whole edge: the same quote ranks above the untested one.
  const passed = betRow(ref({ id: "p", family: "fed", low: 0.56 }), "passed", NOW);
  assert.equal(rankBets([a1, passed])[0].id, "p");
  near(passed.score, RELIABILITY.passed * (passed.nearEdge as number));
  // Equal score: passed first.
  const u = { ...a2, id: "u", key: "kalshi:u", score: 0.01 };
  const p2 = { ...a2, id: "p2", key: "kalshi:p2", score: 0.01, familyState: "passed" as const };
  assert.equal(rankBets([u, p2])[0].id, "p2");
});

test("the day's picks: band A only, the top ten, at most two from one question group", () => {
  const rows = [];
  for (let i = 0; i < 6; i++) rows.push(betRow(ref({ id: `L${i}`, eventId: "LADDER", low: 0.6 - i * 0.005 }), "untested", NOW));
  for (let i = 0; i < 12; i++) rows.push(betRow(ref({ id: `S${i}`, eventId: `E${i}`, low: 0.56 - i * 0.0005 }), "untested", NOW));
  rows.push(betRow(ref({ id: "B", eventId: "EB", low: 0.4, high: 0.9, p: 0.8 }), "untested", NOW));
  const picks = betPicks(rankBets(rows));
  assert.equal(picks.length, TOP_N.bets);
  assert.equal(picks.filter((p) => p.eventId === "LADDER").length, PER_EVENT);
  assert.ok(picks.every((p) => p.band === "A"));
  assert.deepEqual(picks.slice(0, 2).map((p) => p.id), ["L0", "L1"]);
});

test("the snapshot: once a UTC day, at or after 14:00, only from a picture under an hour old, never before the record starts", () => {
  const at = (h: number) => Date.UTC(2027, 0, 12, h, 5, 0);
  assert.equal(SNAPSHOT_HOUR_UTC, 14);
  assert.equal(snapshotDue(at(13), iso(at(13) - 60_000), null), null);
  assert.equal(snapshotDue(at(14), iso(at(14) - 60_000), null), "2027-01-12");
  assert.equal(snapshotDue(at(14), iso(at(14) - 2 * 3600_000), null), null);
  assert.equal(snapshotDue(at(14), null, null), null);
  assert.equal(snapshotDue(at(20), iso(at(20) - 60_000), "2027-01-12"), null);
  assert.equal(snapshotDue(at(20), iso(at(20) - 60_000), "2027-01-11"), "2027-01-12");
  const early = Date.parse(`${RECORD_FROM}T15:00:00Z`) - 86400_000;
  assert.equal(snapshotDue(early, iso(early - 60_000), null), null);
});

test("wording: firm buy or bet words only after the section's test passed (and, for a bet, its family's too)", () => {
  const row = betRow(ref(), "untested", NOW);
  for (const s of SECTIONS) {
    const w = wording(s, "collecting", row);
    assert.equal(w.firm, false, s);
    assert.equal(w.badge, "Untested");
    assert.match(w.text, /^Our lean/);
    // sig1: the stocks list names its model's failed history tests instead of "untested".
    assert.match(w.text, s === "stocks" ? /did not pass its history tests/ : /untested/);
    assert.doesNotMatch(w.text, /^(Bet|Buy)\b/);
    assert.doesNotMatch(wording(s, "no edge", row).text, /^(Bet|Buy|Our lean)/);
    assert.equal(wording(s, "too few to tell", row).firm, false);
  }
  // Section passed, family not: still a lean.
  assert.equal(wording("bets", "passed", row).text, "Our lean: Yes (untested)");
  const firm = wording("bets", "passed", { ...row, familyState: "passed" });
  assert.equal(firm.firm, true);
  assert.match(firm.text, /^Bet Yes at \d+¢ or better$/);
  assert.equal(wording("stocks", "passed").text, "Buy and hold for the month");
  assert.match(wording("movers", "passed").text, /either way/);
  assert.match(wording("movers", "collecting").text, /either way/);
  // No row ever carries a stake or an order.
  for (const s of SECTIONS) for (const st of ["collecting", "passed", "no edge", "too few to tell"] as const) assert.doesNotMatch(wording(s, st, { ...row, familyState: "passed" }).text, /\$|shares|order|stake/i);
});

test("sources agreeing: one provider counts once however many of its figures are read", () => {
  assert.equal(providerOf("deribit-options-btc"), providerOf("deribit-chain"));
  assert.equal(providerOf("football-data-pinnacle"), providerOf("football-data-average"));
  assert.notEqual(providerOf("the-odds-api"), providerOf("bovada-moneyline"));
  const arms = [
    { id: "deribit-haircut", source: "", chance: 0.6, asOf: "" },
    { id: "deribit-plain", source: "", chance: 0.62, asOf: "" },
    { id: "deribit-chain", source: "", chance: 0.58, asOf: "" },
  ];
  const a = agreement(arms, "yes", 0.52, [{ name: "Polymarket's price", chance: 0.5 }, { name: "Manifold", chance: 0.57 }]);
  assert.deepEqual([a.agree, a.of], [2, 3]);
  assert.deepEqual(a.names, ["Deribit options", "Manifold"]);
  assert.deepEqual(a.against, ["Polymarket's price"]);
  // For No the chance is turned round.
  assert.equal(agreement(arms, "no", 0.3, []).agree, 1);
  assert.equal(agreement(arms, "no", 0.45, []).agree, 0);
});

const pick = (o: Partial<BetPickRow>): BetPickRow => ({ key: "bets:kalshi:x", slot: "2027-01-12", first: true, side: "yes", cost: 0.5, chance: 0.6, nearEdge: 0.03, centreEdge: 0.1, closesAt: "2027-01-15T22:00:00Z", yes: null, ...o });

test("the bets record: first picks only, graded from the settled result, description until the judge date", () => {
  const rows = [pick({ key: "a", yes: true }), pick({ key: "b", yes: false, closesAt: "2027-01-16T22:00:00Z" }), pick({ key: "a", first: false, slot: "2027-01-13", yes: true }), pick({ key: "c" }), pick({ key: "old", slot: "2026-12-01", yes: true })];
  const r = betsRecord(rows, Date.UTC(2027, 0, 20));
  assert.equal(r.state, "collecting");
  assert.equal(r.judgedT, null);
  assert.equal(r.written, 4);
  assert.equal(r.units, 3);
  assert.equal(r.graded, 2);
  assert.equal(r.hits, 1);
  near(r.realised, 0, 1e-12);
  near(r.baseRate, 0.5);
  near(r.promisedNear, 0.03);
  near(r.perDollar, 0, 1e-12);
  assert.match(r.line, /3 picks written, 2 settled/);
  // On the judge date with too few picks: too few to tell, never passed.
  assert.equal(betsRecord(rows, Date.parse(`${BETS_JUDGE_ON}T00:00:00Z`)).state, "too few to tell");
  // Enough winning picks over enough close dates in both halves: passed. The same with losses: no edge.
  const many = (win: (i: number) => boolean) => Array.from({ length: 240 }, (_, i) => pick({ key: `k${i}`, slot: "2027-01-12", cost: 0.5, yes: win(i), closesAt: new Date(Date.UTC(2027, 0, 13 + (i % 120))).toISOString() }));
  const good = betsRecord(many((i) => i % 10 !== 0), Date.parse(`${BETS_JUDGE_ON}T00:00:00Z`));
  assert.equal(good.state, "passed");
  assert.ok((good.judgedT ?? 0) > 2);
  assert.ok(240 >= BETS_BAR.minPicks && 120 / 2 >= BETS_BAR.minDates);
  assert.equal(betsRecord(many((i) => i % 2 === 0), Date.parse(`${BETS_JUDGE_ON}T00:00:00Z`)).state, "no edge");
});

function sessions(n: number, topHits: (d: number) => number, restRate: number): ListSession[] {
  return Array.from({ length: n }, (_, d) => {
    const day = new Date(Date.UTC(2027, 0, 4 + d)).toISOString().slice(0, 10);
    const rows = Array.from({ length: 60 }, (_, i) => ({ id: `S${String(i).padStart(2, "0")}`, p: 0.5 - i * 0.005, hit: (i < 10 ? (i < topHits(d) ? 1 : 0) : i - 10 < Math.round(50 * restRate) ? 1 : 0) as 0 | 1 }));
    return { day, rows, graded: true };
  });
}

test("the list records: a session's top ten against the rest; judged only at the count or the date", () => {
  assert.deepEqual(topOf([{ id: "b", p: 0.2 }, { id: "a", p: 0.2 }, { id: "c", p: 0.9 }], 2).map((r) => r.id), ["c", "a"]);
  const early = listRecord("movers", sessions(30, () => 3, 0.1), Date.UTC(2027, 1, 20));
  assert.equal(early.state, "collecting");
  assert.equal(early.graded, 30);
  near(early.hitRate, 0.3);
  near(early.baseRate, 0.1);
  near(early.gap, 0.2);
  assert.equal(early.calibration.reduce((s, b) => s + b.n, 0), 300);
  const good = listRecord("movers", sessions(LIST_BAR.judgeAt, (d) => 3 + (d % 2), 0.1), Date.UTC(2027, 6, 1));
  assert.equal(good.state, "passed");
  const flat = listRecord("movers", sessions(LIST_BAR.judgeAt, (d) => (d % 2 ? 2 : 0), 0.1), Date.UTC(2027, 6, 1));
  assert.equal(flat.state, "no edge");
  // The judge date with too few counted sessions.
  assert.equal(listRecord("movers", sessions(20, () => 5, 0.1), Date.parse(`${LIST_BAR.judgeOn}T00:00:00Z`)).state, "too few to tell");
  // A session with too few priced picks is written but not counted.
  const thin = sessions(3, () => 3, 0.1);
  thin[0].rows = thin[0].rows.map((r, i) => (i < 5 ? { ...r, hit: null } : r));
  assert.equal(listRecord("movers", thin, Date.UTC(2027, 1, 1)).graded, 2);
  // Ungraded sessions are written, not graded; sessions before the record starts are not counted at all.
  const open = listRecord("coins", [{ day: "2027-01-05", graded: false, rows: [{ id: "BTC-USD", p: 0.2, hit: null }] }, { day: "2026-12-01", graded: false, rows: [{ id: "BTC-USD", p: 0.2, hit: null }] }], NOW);
  assert.equal(open.written, 1);
  assert.equal(open.graded, 0);
});

test("the monthly record: the top ten's return less 0.30% against the average stock", () => {
  assert.equal(MONTHLY_COST, 0.003);
  const m = monthlyRecord([{ month: "2027-01", rets: [0.05, 0.03, 0.01, 0.02, 0.04, 0.0, 0.06, -0.01, null, null], yard: 0.02, allBeat: { n: 20, beat: 9 } }, { month: "2027-02", rets: Array(10).fill(null), yard: null }], Date.UTC(2027, 2, 5));
  assert.equal(m.state, "collecting");
  assert.equal(m.written, 2);
  assert.equal(m.graded, 1);
  near(m.gap, 0.2 / 8 - 0.003 - 0.02);
  assert.equal(m.hits, 4);
  near(m.baseRate, 0.45);
  const months = (gap: (i: number) => number) => Array.from({ length: MONTHLY_BAR.months }, (_, i) => ({ month: `${2027 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`, rets: Array(10).fill(0.01 + MONTHLY_COST + gap(i)), yard: 0.01 }));
  assert.equal(monthlyRecord(months((i) => 0.01 + (i % 3) * 0.002), Date.UTC(2029, 1, 1)).state, "passed");
  assert.equal(monthlyRecord(months((i) => (i % 2 ? 0.02 : -0.02)), Date.UTC(2029, 1, 1)).state, "no edge");
  assert.equal(monthlyRecord(months(() => 0.01).slice(0, 5), Date.parse(`${MONTHLY_BAR.judgeOn}T00:00:00Z`)).state, "too few to tell");
});

test("the family step: a lone pass at a weak t does not survive Benjamini-Hochberg across the four sections", () => {
  const rec = (section: SectionRecord["section"], state: SectionRecord["state"], t: number | null): SectionRecord => ({ ...listRecord("movers", [], NOW), section, state, judgedT: t, line: "x" });
  const weak = applySectionRule([rec("bets", "passed", 1.7), rec("movers", "collecting", null), rec("stocks", "no edge", -1), rec("coins", "collecting", null)]);
  assert.equal(weak[0].state, "no edge");
  assert.match(weak[0].line, /did not survive/);
  const strong = applySectionRule([rec("bets", "passed", 3.1), rec("movers", "passed", 2.4), rec("stocks", "no edge", -1), rec("coins", "collecting", null)]);
  assert.deepEqual(strong.map((r) => r.state), ["passed", "passed", "no edge", "collecting"]);
});

// ------------------------------------------------------------------ best price

const vq = (venue: "kalshi" | "polymarket", o: Partial<VenueQuote> = {}): VenueQuote => ({ venue, id: venue, url: "", bid: 0.48, ask: 0.5, bidSize: 100, askSize: 200, feeRate: venue === "polymarket" ? 0.01 : null, settles: "Federal Reserve", closesAt: "2027-01-28T19:00:00Z", seenAt: "2027-01-12T14:55:00Z", ...o });

test("best price: each side's cost with its venue's fee, the cheaper venue, and the pair figure equal to pairAfterFees", () => {
  const k = vq("kalshi", { bid: 0.44, ask: 0.46 });
  const p = vq("polymarket", { bid: 0.5, ask: 0.52, seenAt: "2027-01-12T14:50:00Z" });
  const yes = sideCost(k, "yes")!;
  near(yes.cost, 0.46 + feePerShare("kalshi", 0.46, null));
  assert.equal(yes.size, 200);
  const no = sideCost(p, "no")!;
  near(no.price, 0.5);
  near(no.cost, 0.5 + feePerShare("polymarket", 0.5, 0.01));
  const row = priceRow({ key: "m", title: "Fed cut in January?", kalshi: k, polymarket: p });
  assert.equal(row.yes.best, "kalshi");
  near(row.yes.saving, sideCost(p, "yes")!.cost - yes.cost);
  assert.equal(row.no.best, "polymarket");
  near(row.pairAfterFees, pairAfterFees({ venue: "kalshi", bid: k.bid, ask: k.ask, feeRate: k.feeRate }, { venue: "polymarket", bid: p.bid, ask: p.ask, feeRate: p.feeRate }) as number);
  assert.ok((row.pairAfterFees as number) > 0);
  assert.equal(row.gapLabel, "gap, same source named");
  assert.equal(row.asOf, "2027-01-12T14:50:00Z");
  // One-sided quote: that side has no cost, and nothing is forced.
  assert.equal(sideCost(vq("kalshi", { ask: null }), "yes"), null);
  assert.equal(priceRow({ key: "n", title: "t", kalshi: vq("kalshi", { ask: null, bid: null }), polymarket: p }).pairAfterFees, null);
});

test("settlement rules: the same source under two spellings matches; different or missing sources stop a gap being called a lock-in", () => {
  assert.ok(sameSource("Federal Reserve", "federalreserve.gov"));
  assert.ok(sameSource("Associated Press", "The Associated Press (AP)"));
  assert.ok(!sameSource("Associated Press", "Fox News"));
  assert.ok(!sameSource("", "Fox News"));
  const same = compareRules({ settles: "Federal Reserve", closesAt: "2027-01-28T19:00:00Z" }, { settles: "federalreserve.gov", closesAt: "2027-01-28T23:00:00Z" });
  assert.deepEqual([same.source, same.differs], ["same", false]);
  const diff = compareRules({ settles: "CoinDesk BRTI", closesAt: null }, { settles: "Binance BTC/USDT", closesAt: null });
  assert.deepEqual([diff.source, diff.differs], ["different", true]);
  assert.match(diff.notes[0], /Different sources named/);
  assert.equal(compareRules({ settles: "", closesAt: null }, { settles: "AP", closesAt: null }).source, "unknown");
  const late = compareRules({ settles: "AP", closesAt: "2027-01-01T00:00:00Z" }, { settles: "AP", closesAt: "2027-01-04T00:00:00Z" });
  assert.equal(late.differs, true);
  const gap = { kalshi: vq("kalshi", { bid: 0.44, ask: 0.46 }), polymarket: vq("polymarket", { bid: 0.5, ask: 0.52 }) };
  assert.equal(priceRow({ key: "a", title: "t", kalshi: { ...gap.kalshi, settles: "CoinDesk BRTI" }, polymarket: { ...gap.polymarket, settles: "Binance" } }).gapLabel, "not a lock-in: the rules differ");
  assert.equal(priceRow({ key: "b", title: "t", kalshi: { ...gap.kalshi, settles: "" }, polymarket: gap.polymarket }).gapLabel, "not a lock-in: rules not comparable");
  assert.equal(priceRow({ key: "c", title: "t", kalshi: vq("kalshi"), polymarket: vq("polymarket") }).gapLabel, "none");
  const sorted = sortPriceRows([priceRow({ key: "c", title: "t", kalshi: vq("kalshi"), polymarket: vq("polymarket") }), priceRow({ key: "a", title: "t", ...gap })]);
  assert.equal(sorted[0].key, "a");
});

// ------------------------------------------------------------------ the risk strip

test("the stock strip: earnings inside the window, a halt, the threshold list, short runway and thin trading warn; what is not stored says so", () => {
  const day = "2027-01-12";
  assert.ok(windowEnd(day, 10) > day);
  const items = stockRisk({ symbol: "ABCD", day, windowSessions: 10, runwayQuarters: 2.1, cashAsOf: "2026-09-30", shareGrowth: 0.36, sharesAsOf: "2026-11-01", offerings365: 3, earnings: { date: "2027-01-20", confirmed: false }, haltsToday: [{ at: "2027-01-12T10:31:00", code: "LUDP" }], threshold: { on: true, days: 4, read: 10, newest: "2027-01-11" }, dollarVolume: 400_000, eitherWay: true }, ["2027-01-27", "2027-03-17"]);
  const by = new Map(items.map((i) => [i.id, i]));
  for (const id of ["earnings", "halt", "threshold", "runway", "shares", "offerings", "volume"]) assert.equal(by.get(id)?.level, "warn", id);
  assert.match(by.get("earnings")!.text, /2027-01-20 \(estimated date\)/);
  assert.match(by.get("shares")!.text, /up 36%/);
  assert.equal(by.get("spread")?.level, "unread");
  assert.equal(by.get("either-way")?.level, "note");
  assert.ok(!by.has("fed") || by.get("fed")!.level === "note");
  assert.equal(riskSummary(items).warns, 7);
  // Nothing stored: every line is "not read", never a guessed all-clear.
  const blank = stockRisk({ symbol: "ZZZZ", day, windowSessions: 10 });
  assert.ok(blank.every((i) => i.level === "unread"), JSON.stringify(blank.filter((i) => i.level !== "unread")));
  // Clear readings read as clear, and a report after the window is not a warning.
  const calm = stockRisk({ symbol: "CALM", day, windowSessions: 10, noBurn: true, shareGrowth: 0.01, earnings: { date: "2027-03-01", confirmed: true }, haltsToday: [], threshold: { on: false, days: 0, read: 10, newest: "2027-01-11" }, dollarVolume: 9e7, spread: 0.001 });
  assert.ok(calm.every((i) => i.level === "clear"), JSON.stringify(calm.filter((i) => i.level !== "clear")));
  assert.equal(riskSummary(calm).text, "No warning in what is stored");
  // A calendar last read weeks ago cannot vouch for "no report inside the window"; a dated report inside it still warns.
  const old = stockRisk({ symbol: "OLD", day, windowSessions: 10, earnings: null, earningsAt: "2026-12-08T12:00:00Z" });
  assert.equal(old.find((i) => i.id === "earnings")?.level, "unread");
  assert.match(old.find((i) => i.id === "earnings")!.text, /last read on 2026-12-08/);
  assert.equal(stockRisk({ symbol: "OLD", day, windowSessions: 10, earnings: { date: "2027-01-14", confirmed: true }, earningsAt: "2026-12-08T12:00:00Z" }).find((i) => i.id === "earnings")?.level, "warn");
  // dataaudit M11: a fresh calendar with no date for the stock is "not on file", not "clear" (the calendar covers a minority of stocks).
  assert.equal(stockRisk({ symbol: "NEW", day, windowSessions: 10, earnings: null, earningsAt: "2027-01-11T12:00:00Z" }).find((i) => i.id === "earnings")?.level, "unread");
});

test("the bet strip: a wide or one-sided quote, little size, a Fed day before the close and differing settlement sources", () => {
  const items = betRisk({ venue: "kalshi", bid: 0.4, ask: 0.47, size: 20, quoteAt: iso(NOW), closesAt: "2027-01-28T19:00:00Z", settles: "CoinDesk BRTI", otherSettles: "Binance", otherVenue: "Polymarket", now: NOW }, ["2027-01-27"]);
  const by = new Map(items.map((i) => [i.id, i]));
  assert.equal(by.get("width")?.level, "warn");
  assert.equal(by.get("size")?.level, "warn");
  assert.equal(by.get("fed")?.level, "note");
  assert.equal(by.get("rules")?.level, "warn");
  assert.match(by.get("rules")!.text, /not a lock-in/);
  assert.equal(by.get("settles")?.level, "clear");
  // A Fed question does not warn about the Fed; a listing with no source says so; an unread one is "not read".
  const fed = betRisk({ venue: "kalshi", bid: 0.4, ask: 0.42, size: null, quoteAt: null, closesAt: "2027-01-28T19:00:00Z", settles: "", aboutFed: true, now: NOW }, ["2027-01-27"]);
  assert.ok(!fed.some((i) => i.id === "fed"));
  assert.equal(fed.find((i) => i.id === "settles")?.level, "note");
  assert.equal(fed.find((i) => i.id === "size")?.level, "unread");
  assert.equal(betRisk({ venue: "kalshi", bid: null, ask: 0.42, size: null, quoteAt: null, closesAt: null, now: NOW }).find((i) => i.id === "width")?.level, "warn");
  assert.equal(betRisk({ venue: "kalshi", bid: 0.4, ask: 0.42, size: 500, quoteAt: null, closesAt: null, now: NOW }).find((i) => i.id === "settles")?.level, "unread");
});

// ------------------------------------------------------------------ the register

test("the four section tests are registered with the constants this file uses, and mapped in the ledger", () => {
  const reg = JSON.parse(readFileSync(new URL("../../research/register.json", import.meta.url), "utf8")) as { entries: Array<Record<string, unknown>> };
  const by = new Map(reg.entries.map((e) => [String(e.id), e]));
  for (const s of SECTIONS) {
    const e = by.get(TEST_ID[s]);
    assert.ok(e, TEST_ID[s]);
    assert.equal(e!.family, "picks-2026-12-08");
    assert.match(String(e!.multipleTesting), /Benjamini-Hochberg at q = 0\.10 across the 4 primaries/);
    assert.ok(LEDGER[TEST_ID[s]], `${TEST_ID[s]} in the ledger`);
  }
  const bets = by.get(TEST_ID.bets)!;
  const text = `${bets.test} ${bets.passRule}`;
  assert.ok(text.includes(`on or after ${RECORD_FROM}`));
  assert.ok(text.includes("at or after 14:00 UTC") && text.includes("under 60 minutes old"));
  assert.ok(text.includes(`top ${TOP_N.bets} candidates, at most ${PER_EVENT} per question group`));
  assert.ok(text.includes("reliability 1.0") && text.includes("0.25 otherwise"));
  assert.ok(text.includes(`at least ${BETS_BAR.minDates} close dates in each half and at least ${BETS_BAR.minPicks} graded first picks`));
  assert.ok(text.includes(BETS_JUDGE_ON));
  const movers = `${by.get(TEST_ID.movers)!.test} ${by.get(TEST_ID.movers)!.passRule}`;
  assert.ok(movers.includes("at least 8 of its 10 picks and at least 30 other rows") && movers.includes(`${LIST_BAR.judgeAt} counted sessions`) && movers.includes(`lag ${LIST_BAR.lag}`) && movers.includes(LIST_BAR.judgeOn));
  const coins = `${by.get(TEST_ID.coins)!.test} ${by.get(TEST_ID.coins)!.passRule}`;
  assert.ok(coins.includes("the 5 rows with the highest chance") && coins.includes("at least 4 of the 5 picks and at least 10 other coins"));
  const stocks = `${by.get(TEST_ID.stocks)!.test} ${by.get(TEST_ID.stocks)!.passRule}`;
  assert.ok(stocks.includes("0.0030") && stocks.includes(`${MONTHLY_BAR.months} counted months`) && stocks.includes(MONTHLY_BAR.judgeOn) && stocks.includes("at least 8 of the 10"));
});

// dataaudit M11 (2026-12-12): no earnings date on file is "not stored", never "clear".
test("a stock with no report date on file is not called clear on earnings", () => {
  const none = stockRisk({ symbol: "NODT", day: "2026-12-11", windowSessions: 10, earnings: null, earningsAt: "2026-12-10T00:00:00Z" } as unknown as Parameters<typeof stockRisk>[0]).find((i) => i.id === "earnings")!;
  assert.equal(none.level, "unread");
  assert.match(none.text, /No report date is on file/);
  const later = stockRisk({ symbol: "LATE", day: "2026-12-11", windowSessions: 10, earnings: { date: "2027-03-01", confirmed: true }, earningsAt: "2026-12-10T00:00:00Z" } as unknown as Parameters<typeof stockRisk>[0]).find((i) => i.id === "earnings")!;
  assert.equal(later.level, "clear");
});

// dataaudit M9 (2026-12-12): the movers list said "(untested)" while the model's own page said "passed on history ·
// live check pending". A row whose model passed on history says so, and that this list's own check is pending.
test("a movers row whose model passed on history says so, never plain untested", () => {
  const w = wording("movers", "collecting", { modelPassed: true });
  assert.equal(w.firm, false);
  assert.match(w.text, /passed on history/);
  assert.match(w.text, /live check is pending/);
  assert.doesNotMatch(w.text, /\(untested\)/);
  assert.match(wording("movers", "collecting", { modelPassed: false }).text, /\(untested\)/);
  assert.equal(wording("movers", "passed", { modelPassed: true }).text, "Likely to move 25%+ within 10 sessions, either way");
});

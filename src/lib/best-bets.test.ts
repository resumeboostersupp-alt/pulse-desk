// The rules of "Best bets right now" (best-bets.ts) on made-up rows: what may be listed, why, in what order, and what
// is set aside. No database, no network.
//   node --experimental-strip-types --test src/lib/best-bets.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { BEST_BETS_RULE, SERIES_RULE, glanceCost, priceLine, ageMove, seriesDue, seriesOf, seriesSourceText, withSeriesSource, type SeriesSources, buildBestBets, comparable, emptyBestBets, fieldCoverage, freshness, fullName, groupByEvent, outcomeLabel, payoff, rankingText, ruleSide, setAsideOf, sideName, type BestBetsInput, type Fact, type PairIn } from "./best-bets.ts";
import type { BetRow } from "./top-picks.ts";
import type { OutsideRow } from "./bet-outside/outside-read.ts";

const NOW = Date.UTC(2027, 0, 12, 15, 0, 0);
const iso = (ms: number) => new Date(ms).toISOString();
const MIN = 60_000;
const DAY = 86400_000;

const fact = (venue: "kalshi" | "polymarket", id: string, o: Partial<Fact> = {}): Fact => ({
  venue,
  id,
  eventId: `EV-${venue}`,
  event: "TIME's Person of the Year for 2027",
  outcome: "Sam Altman",
  exclusive: true,
  price: 0.5,
  bid: 0.49,
  ask: 0.51,
  bidSize: 400,
  askSize: 250,
  feeRate: venue === "polymarket" ? 0 : null,
  settles: "TIME",
  rule: "",
  closesAt: iso(NOW + 60 * DAY),
  seenAt: iso(NOW - 5 * MIN),
  url: `https://${venue}.example/${id}`,
  changeDay: 0,
  dollarsDay: 5000,
  ...o,
});
const pair = (key: string, k: Partial<Fact> = {}, p: Partial<Fact> = {}): PairIn => ({ key, kalshi: fact("kalshi", `K-${key}`, k), polymarket: fact("polymarket", `P-${key}`, p) });
const input = (o: Partial<BestBetsInput> = {}): BestBetsInput => {
  const pairs = o.pairs ?? [];
  const facts = new Map<string, Fact>(o.facts ?? []);
  for (const p of pairs) {
    facts.set(`kalshi|${p.kalshi.id}`, p.kalshi);
    facts.set(`polymarket|${p.polymarket.id}`, p.polymarket);
  }
  return { pairs, flags: [], outside: [], moved: [], media: new Map(), locks: [], paths: new Map(), ...o, facts };
};

test("an outcome is named in full: three outcomes of one event are three different names, never the title alone", () => {
  const names = ["Sam Altman", "Jensen Huang", "Pope Leo XIV"].map((o) => fullName("TIME's Person of the Year for 2027", o));
  assert.equal(new Set(names).size, 3);
  assert.equal(names[0], "TIME's Person of the Year for 2027: Sam Altman");
  assert.equal(fullName("Will the Fed cut in March?", "Yes"), "Will the Fed cut in March?");
  assert.equal(outcomeLabel("Q", "Q"), "");
  assert.equal(sideName("no", "TIME's Person of the Year for 2027", "Sam Altman"), "No on Sam Altman");
  assert.equal(sideName("yes", "Will the Fed cut in March?", "Yes"), "Yes");
});

test("comparable: same needs the same named source and closes within a day; every other verdict names the difference", () => {
  const close = iso(NOW + 10 * DAY);
  assert.equal(comparable({ settles: "Federal Reserve", closesAt: close }, { settles: "federalreserve.gov", closesAt: close }).verdict, "same");
  const none = comparable({ settles: "", closesAt: close }, { settles: "", closesAt: close });
  assert.equal(none.verdict, "not comparable");
  assert.match(none.words, /neither listing's stored rule names its settlement source/);
  const one = comparable({ settles: "", closesAt: close }, { settles: "French Constitutional Council", closesAt: iso(NOW + 13 * DAY) });
  assert.equal(one.verdict, "differ");
  assert.match(one.words, /Kalshi's stored rule names no settlement source \(Polymarket names "French Constitutional Council"\); the two close 3 days apart/);
  const src = comparable({ settles: "CoinDesk BRTI", closesAt: close }, { settles: "Binance BTC/USDT", closesAt: close });
  assert.equal(src.verdict, "differ");
  assert.match(src.words, /Kalshi settles on "CoinDesk BRTI", Polymarket on "Binance BTC\/USDT"/);
  assert.equal(comparable({ settles: "TIME", closesAt: null }, { settles: "TIME", closesAt: close }).verdict, "not comparable");
});

test("a rule that is not stored is explained, not shown as a finding", () => {
  const none = ruleSide({ venue: "kalshi", settles: "", rule: "", closesAt: null, url: "" });
  assert.equal(none.stored, "none");
  assert.match(none.words, /^Kalshi: rule not stored\./);
  assert.match(none.words, /does not mean the listing has no rule/);
  assert.equal(ruleSide({ venue: "polymarket", settles: "TIME", rule: "Resolves to the person TIME names.", closesAt: null, url: "" }).stored, "rule and source");
  assert.match(ruleSide({ venue: "polymarket", settles: "", rule: "Resolves Yes if it happens.", closesAt: null, url: "" }).words, /names no outside source/);
  assert.match(ruleSide({ venue: "kalshi", settles: "AP", rule: "", closesAt: null, url: "" }).words, /Kalshi names AP; the rule's own text is not stored yet/);
});

test("the owner's screenshot: pairs whose rules cannot be compared or differ are set aside with the reason, and nothing is listed", () => {
  // Three outcomes of one event, Yes on one venue plus No on the other under $1, neither rule naming a source.
  const pairs = [
    pair("time altman", { outcome: "Sam Altman", settles: "", bid: 0.05, ask: 0.132, seenAt: iso(NOW - 180 * MIN) }, { outcome: "Sam Altman", settles: "", bid: 0.074, ask: 0.081, seenAt: iso(NOW - 240 * MIN) }),
    pair("time huang", { outcome: "Jensen Huang", settles: "", bid: 0.05, ask: 0.061, seenAt: iso(NOW - 180 * MIN) }, { outcome: "Jensen Huang", settles: "", bid: 0.093, ask: 0.14, seenAt: iso(NOW - 240 * MIN) }),
    pair("french", { event: "2027 French Presidential Election: who wins?", outcome: "Bardella", settles: "", bid: 0.84, ask: 0.845 }, { event: "2027 French Presidential Election: who wins?", outcome: "Bardella", settles: "French Constitutional Council", bid: 0.87, ask: 0.88, closesAt: iso(NOW + 63 * DAY) }),
  ];
  const part = buildBestBets(input({ pairs }), NOW);
  assert.equal(part.rows.length, 0);
  assert.equal(part.header.lockIns, 0);
  assert.equal(part.header.setAside, 3);
  assert.match(part.header.line, /^No true lock-in right now; .* 3 of 3 matched questions set aside as not the same bet\.$/);
  assert.deepEqual(part.header.setAsideWhy.map((w) => [w.why, w.n]).sort(), [["rules differ", 1], ["rules not comparable", 2]]);
  assert.ok(part.header.rawUnderDollar >= 2, "the pairs that summed under $1 on paper are counted, not listed");
  const names = part.setAside.map((s) => s.name);
  assert.equal(new Set(names).size, 3);
  assert.ok(names.includes("TIME's Person of the Year for 2027: Jensen Huang"));
  assert.match(part.setAside.find((s) => s.why === "rules differ")!.reason, /the two close 3 days apart/);
  assert.match(part.setAside[0].rules[0].words, /rule not stored/);
});

test("M3: a pair with a dead book, or more than 25 cents apart, is two different bets and is set aside", () => {
  // Victoria third place: Kalshi bid 0, ask 15c; Polymarket 96c.
  const dead = setAsideOf(pair("victoria", { event: "Victoria parliamentary election: 3rd place?", outcome: "Labor", bid: 0, ask: 0.15 }, { event: "Victoria parliamentary election: 3rd place?", outcome: "Labor", bid: 0.96, ask: 0.97 }), NOW);
  assert.equal(dead?.why, "dead book or too wide");
  assert.match(dead!.reason, /Kalshi has no two-sided quote/);
  const wide = setAsideOf(pair("wide", { bid: 0.01, ask: 0.02 }, { bid: 0.96, ask: 0.97 }), NOW);
  assert.equal(wide?.why, "dead book or too wide");
  assert.match(wide!.reason, /different outcomes joined by their wording, or one book has stopped trading/);
  const part = buildBestBets(input({ pairs: [pair("victoria", { bid: 0, ask: 0.15 }, { bid: 0.96, ask: 0.97 }), pair("wide", { bid: 0.01, ask: 0.02 }, { bid: 0.96, ask: 0.97 })] }), NOW);
  assert.equal(part.rows.length, 0);
  assert.equal(part.header.lockIns, 0);
});

test("a true lock-in: same source, same close, live books, and a gap larger than the quotes' age can move", () => {
  // Yes on Kalshi at 40c, No on Polymarket at 1 - 0.50 = 50c: 90c before fees.
  const p = pair("lock", { bid: 0.38, ask: 0.4 }, { bid: 0.5, ask: 0.52 });
  const part = buildBestBets(input({ pairs: [p] }), NOW);
  const lock = part.rows.find((r) => r.reason.type === "lock-in");
  assert.ok(lock);
  assert.equal(lock.rank, 1);
  assert.equal(lock.leg.venue, "kalshi");
  assert.equal(lock.leg.side, "yes");
  assert.equal(lock.second?.venue, "polymarket");
  assert.equal(lock.second?.side, "no");
  assert.ok(lock.cost < 1 && Math.abs(lock.cost - (lock.leg.cost + lock.second!.cost)) < 1e-9);
  assert.match(lock.reason.sentence, /^Yes on Kalshi at 40\.0¢ plus No on Polymarket at 50\.0¢ costs .* and pays \$1 whichever way it settles/);
  assert.match(lock.reason.sentence, /Both listings name TIME/);
  assert.equal(lock.tested.badge, "Untested");
  assert.equal(lock.comparable?.verdict, "same");
  assert.match(lock.wrongIf, /settle differently after all/);
  assert.equal(part.header.lockIns, 1);
  assert.match(part.header.line, /^1 true lock-in;/);
  assert.equal(lock.name, "TIME's Person of the Year for 2027: Sam Altman");
});

test("a gap smaller than what the quotes' age can move is not listed as a gap, and the header says how many", () => {
  // 2 cents on paper from quotes three and four hours old: the allowance is 3c + 4c.
  const p = pair("thin", { bid: 0.47, ask: 0.48, seenAt: iso(NOW - 180 * MIN) }, { bid: 0.5, ask: 0.51, seenAt: iso(NOW - 240 * MIN) });
  const part = buildBestBets(input({ pairs: [p] }), NOW);
  assert.equal(part.rows.filter((r) => r.reason.type === "lock-in").length, 0);
  assert.equal(part.header.lockIns, 0);
  assert.equal(part.header.rawUnderDollar, 1);
  assert.ok(part.header.belowNoise >= 1);
  // The same quotes read a minute ago clear the allowance.
  const fresh = buildBestBets(input({ pairs: [pair("thin", { bid: 0.47, ask: 0.48, seenAt: iso(NOW - MIN) }, { bid: 0.5, ask: 0.51, seenAt: iso(NOW - MIN) })] }), NOW);
  assert.equal(fresh.header.lockIns, 1);
});

test("ageMove: a cent an hour up to six without a path; the path's own largest move over the span with one", () => {
  assert.deepEqual(ageMove(30), { move: 0.005, measured: false });
  assert.deepEqual(ageMove(600), { move: BEST_BETS_RULE.ageCap, measured: false });
  assert.deepEqual(ageMove(null), { move: BEST_BETS_RULE.ageCap, measured: false });
  const path: Array<[number, number]> = [0, 30, 60, 90, 120].map((m, i) => [m * MIN, [0.5, 0.5, 0.58, 0.57, 0.5][i]]);
  assert.deepEqual(ageMove(30, path), { move: 0.08, measured: true });
  assert.deepEqual(ageMove(10, path), { move: 0, measured: true });
  assert.equal(freshness(10), 1);
  assert.equal(freshness(100), 0.75);
  assert.equal(freshness(300), 0.5);
  assert.equal(freshness(1000), 0.25);
  assert.equal(freshness(null), 0.25);
});

test("a price saving on the same contract is listed as a saving, not an edge, at the cheaper venue", () => {
  const p = pair("save", { bid: 0.6, ask: 0.62 }, { bid: 0.5, ask: 0.52 });
  const part = buildBestBets(input({ pairs: [p] }), NOW);
  const yes = part.rows.find((r) => r.reason.type === "price-saving" && r.leg.side === "yes");
  assert.ok(yes);
  assert.equal(yes.leg.venue, "polymarket");
  assert.equal(yes.other?.venue, "kalshi");
  assert.match(yes.reason.sentence, /A saving on a bet you already want, not an edge/);
  assert.match(yes.lead, /^Cheapest Yes: Polymarket$/);
  // The same pair is also a lock-in (Yes on Polymarket 52c + No on Kalshi 40c), which ranks above every saving.
  assert.equal(part.rows[0].reason.type, "lock-in");
  assert.ok(part.rows.findIndex((r) => r.reason.type === "price-saving") > 0);
});

const sameRow = (source: string, kind: OutsideRow["kind"], outcomeId: string, chance: number, at = NOW - 30 * MIN): OutsideRow => ({ source, sourceName: source, kind, relation: "same", why: "the same question", question: "q", url: "", asOf: iso(at), pairs: [{ outcomeId, label: "x", theirs: "x", chance }], chance: null, note: kind === "reference" ? "untested reference" : "real money", traders: 400 });

test("an outside-view gap is listed only beyond its spread, the cost to act and the quote's age; it names the sources and the numbers", () => {
  const f = fact("kalshi", "RATE", { event: "Fed decision in March", outcome: "Cut 25bps", eventId: "FED", bid: 0.29, ask: 0.31, price: 0.3, settles: "Federal Reserve" });
  const outside = [{ venue: "kalshi" as const, eventId: "FED", read: { state: "same" as const, rows: [sameRow("fed", "reference", "RATE", 0.44), sameRow("predictit", "crowd", "RATE", 0.42)] } }];
  const part = buildBestBets(input({ outside, facts: new Map([["kalshi|RATE", f]]) as never }), NOW);
  const row = part.rows.find((r) => r.reason.type === "outside-view");
  assert.ok(row);
  assert.equal(row.leg.side, "yes");
  assert.match(row.reason.sentence, /^2 independent outside sources put Yes at 4\d% \(/);
  assert.match(row.reason.sentence, /more than the cost to act \(.*\), the sources' own spread \(2\.0¢\) and what the quote's age can move/);
  assert.match(row.lead, /^Our lean: Yes \(untested\)$/);
  assert.equal(row.tested.testId, "2026-12-12-bet-outside-view-forward");
  assert.equal(row.name, "Fed decision in March: Cut 25bps");
  assert.equal(part.header.outsideGaps, 1);
  // A gap inside the cost is not listed.
  const near = [{ venue: "kalshi" as const, eventId: "FED", read: { state: "same" as const, rows: [sameRow("fed", "reference", "RATE", 0.32)] } }];
  assert.equal(buildBestBets(input({ outside: near, facts: new Map([["kalshi|RATE", f]]) as never }), NOW).rows.length, 0);
  // Sources that disagree by more than the gap left are not a gap either.
  const split = [{ venue: "kalshi" as const, eventId: "FED", read: { state: "same" as const, rows: [sameRow("fed", "reference", "RATE", 0.48), sameRow("predictit", "crowd", "RATE", 0.36)] } }];
  assert.equal(buildBestBets(input({ outside: split, facts: new Map([["kalshi|RATE", f]]) as never }), NOW).rows.length, 0);
});

test("the other exchange's price is no outside source when the two listings are not the same bet", () => {
  const p = pair("mixed", { id: "K1", eventId: "E1", bid: 0.29, ask: 0.31, price: 0.3, settles: "" }, { id: "P1", bid: 0.44, ask: 0.46, price: 0.45, settles: "TIME" });
  const outside = [{ venue: "kalshi" as const, eventId: "E1", read: { state: "same" as const, rows: [sameRow("polymarket", "exchange", "K1", 0.45)] } }];
  const part = buildBestBets(input({ pairs: [p], outside }), NOW);
  assert.equal(part.rows.length, 0);
  assert.equal(part.header.setAside, 1);
});

const flag = (o: Partial<BetRow> = {}): BetRow => ({ key: "kalshi:BTC", venue: "kalshi", id: "BTC", eventId: "EV-BTC", title: "Bitcoin above $100,000 on January 31?: Above 100000", url: "https://x", closesAt: iso(NOW + 19 * DAY), family: "crypto", familyState: "untested", side: "yes", price: 0.5, fee: 0.02, cost: 0.52, chance: 0.6, near: 0.56, far: 0.64, centreEdge: 0.08, nearEdge: 0.04, ev: 0.15, score: 0.01, band: "A", unranked: "", size: 120, reasons: ["Deribit implied volatility 48%"], sources: { agree: 1, of: 1, names: [], against: [] }, asOf: iso(NOW - 5 * MIN), quoteAt: iso(NOW - 5 * MIN), bid: 0.48, ask: 0.5, rank: 1, ...o });

test("a model flag carries its reference's numbers, its test status and what would make it wrong; a lean sits under it and is not a flag", () => {
  const f = fact("kalshi", "BTC", { event: "Bitcoin above $100,000 on January 31?", outcome: "Above 100000", eventId: "EV-BTC", settles: "CF Benchmarks" });
  const part = buildBestBets(input({ flags: [flag({ nearEdge: 0.01 }), flag({ key: "kalshi:B2", id: "B2", band: "B", centreEdge: 0.2, nearEdge: -0.03 }), flag({ key: "kalshi:B3", id: "B3", band: "B", centreEdge: -0.01 }), flag({ key: "kalshi:N", id: "N", band: "none" })], facts: new Map([["kalshi|BTC", f]]) as never }), NOW);
  // A lean (the range reaches the price) is listed under every flag however large its centre figure, and is not counted as a flag.
  assert.deepEqual(part.rows.map((r) => [r.reason.label, !!r.lean]), [["Model flag", false], ["Model lean", true]]);
  assert.match(part.rows[1].reason.sentence, /its own range reaches the price \(−3\.0¢ at the near end\), so this is a lean, not a flag/);
  assert.equal(part.header.modelLeans, 1);
  assert.match(part.header.line, /1 model flag and 1 weaker model lean;/);
  const r = part.rows[0];
  assert.equal(r.reason.type, "model-flag");
  assert.match(r.reason.sentence, /puts Yes at 60% \(its own range 56% to 64%\) against a cost of 52\.0¢ with the fee: 1\.0¢ a share is left even at the range's near end/);
  assert.match(r.reason.sentence, /That kind of reference is untested\.$/);
  assert.match(r.wrongIf, /off by more than its own range/);
  assert.equal(r.name, "Bitcoin above $100,000 on January 31?: Above 100000");
  assert.equal(r.rules[0].source, "CF Benchmarks");
  assert.equal(part.header.modelFlags, 1);
});

test("ranking: lock-ins, then outside-view gaps, then model flags, then savings, then divergences, whatever their scores", () => {
  const lock = pair("lock", { bid: 0.38, ask: 0.4 }, { bid: 0.5, ask: 0.52 });
  const f = fact("kalshi", "RATE", { event: "Fed decision in March", outcome: "Cut 25bps", eventId: "FED", bid: 0.29, ask: 0.31, price: 0.3 });
  const btc = fact("kalshi", "BTC", { event: "Bitcoin above $100,000?", outcome: "Above 100000", eventId: "EV-BTC" });
  const mover = fact("polymarket", "MOVE", { event: "Will the bill pass?", outcome: "Yes", eventId: "BILL", price: 0.6, bid: 0.59, ask: 0.61, changeDay: 0.12 });
  const part = buildBestBets(
    input({
      pairs: [lock],
      outside: [{ venue: "kalshi", eventId: "FED", read: { state: "same", rows: [sameRow("fed", "reference", "RATE", 0.5)] } }],
      flags: [flag({ nearEdge: 0.3 })],
      moved: [mover],
      media: new Map([["polymarket|BILL", { state: "none", n7: 0, stance: [], at: new Date(NOW - 20 * 60_000).toISOString() }]]),
      facts: new Map([["kalshi|RATE", f], ["kalshi|BTC", btc], ["polymarket|MOVE", mover]]) as never,
    }),
    NOW,
  );
  const types = part.rows.map((r) => r.reason.type);
  const order = BEST_BETS_RULE.order;
  assert.deepEqual([...types].sort((a, b) => order.indexOf(a) - order.indexOf(b)), types);
  assert.deepEqual([...new Set(types)], ["lock-in", "outside-view", "model-flag", "price-saving", "divergence"]);
  assert.deepEqual(part.rows.map((r) => r.rank), part.rows.map((_, i) => i + 1));
  const div = part.rows[part.rows.length - 1];
  assert.match(div.reason.sentence, /moved up 12 points in a day .* no story matched to this question is stored from the last 7 days/);
  assert.equal(div.leg.side, "no");
  assert.match(div.reason.sentence, /Untested\.$/);
  assert.equal(part.header.divergences, 1);
  // Grouping keeps the list's order: each event's rows sit under its heading.
  const groups = groupByEvent(part.rows);
  assert.equal(groups[0].title, "TIME's Person of the Year for 2027");
  assert.equal(groups.reduce((s, g) => s + g.rows.length, 0), part.rows.length);
});

test("a move with no stored media reading is not called a move without news; a stance that moved while the price did not is a divergence", () => {
  const mover = fact("polymarket", "MOVE", { event: "Will the bill pass?", outcome: "Yes", eventId: "BILL", price: 0.6, bid: 0.59, ask: 0.61, changeDay: 0.12 });
  assert.equal(buildBestBets(input({ moved: [mover] }), NOW).rows.length, 0);
  const flat = { ...mover, changeDay: 0.002 };
  const balance = { now: { yes: 6, no: 1, neutral: 2, n: 9 }, prior: { yes: 1, no: 3, neutral: 2, n: 6 }, capped: 0, word: "leans yes" as const, trend: "more toward yes" as const, reliable: true, line: "" };
  const part = buildBestBets(input({ moved: [flat], media: new Map([["polymarket|BILL", { state: "coverage", n7: 9, stance: [{ outcomeId: "MOVE", balance }], at: new Date(NOW - 20 * 60_000).toISOString() }]]) }), NOW);
  assert.equal(part.rows.length, 1);
  assert.equal(part.rows[0].leg.side, "yes");
  assert.match(part.rows[0].reason.sentence, /Matched headlines moved toward yes \(6 for yes, 1 for no, 2 neither in 7 days; 1, 3, 2 the week before\)/);
  // sentiment5: a reading over 2 hours old (or undated) is no reading: neither sub-rule lists from it.
  const old = (at: string | null) => new Map([["polymarket|BILL", { state: "coverage", n7: 9, stance: [{ outcomeId: "MOVE", balance }], at }]]);
  assert.equal(buildBestBets(input({ moved: [flat], media: old(new Date(NOW - 121 * 60_000).toISOString()) }), NOW).rows.length, 0);
  assert.equal(buildBestBets(input({ moved: [flat], media: old(null) }), NOW).rows.length, 0);
  assert.equal(buildBestBets(input({ moved: [mover], media: new Map([["polymarket|BILL", { state: "none", n7: 0, stance: [], at: new Date(NOW - 3 * 3600_000).toISOString() }]]) }), NOW).rows.length, 0);
  assert.equal(buildBestBets(input({ moved: [flat], media: old(new Date(NOW - 119 * 60_000).toISOString()) }), NOW).rows.length, 1);
  // An unreliable stance reading names nothing.
  assert.equal(buildBestBets(input({ moved: [flat], media: new Map([["polymarket|BILL", { state: "coverage", n7: 9, stance: [{ outcomeId: "MOVE", balance: { ...balance, reliable: false } }], at: new Date(NOW - 20 * 60_000).toISOString() }]]) }), NOW).rows.length, 0);
});

test("one outcome and side is one row: the stronger reason stands and the weaker is listed under it", () => {
  const p = pair("both", { id: "K1", eventId: "E1", bid: 0.29, ask: 0.31, price: 0.3 }, { id: "P1", bid: 0.39, ask: 0.41, price: 0.4 });
  // Outside view above the Kalshi price (Yes), and Yes is cheaper on Kalshi: two reasons for Yes.
  const outside = [{ venue: "kalshi" as const, eventId: "E1", read: { state: "same" as const, rows: [sameRow("fed", "reference", "K1", 0.55)] } }];
  const part = buildBestBets(input({ pairs: [p], outside }), NOW);
  const yes = part.rows.filter((r) => r.leg.side === "yes" && r.reason.type !== "lock-in");
  assert.equal(yes.length, 1);
  assert.equal(yes[0].reason.type, "outside-view");
  assert.deepEqual(yes[0].also.map((a) => a.type), ["price-saving"]);
  assert.equal(yes[0].leg.venue, "kalshi");
});

test("a kept set that pays whatever happens is a lock-in row naming its legs; a stale check says so", () => {
  const locks = [{ kind: "threshold", venue: "kalshi", title: "Rate cut by March or by June", legs: [{ event: "Cut by March?", url: "u1" }, { event: "Cut by June?", url: "u2" }], labels: ["Yes", "No"], profit: 0.04, outlay: 0.96, checkedAt: iso(NOW - 90 * MIN), url: "u1" }];
  const part = buildBestBets(input({ locks }), NOW);
  assert.equal(part.rows.length, 1);
  const r = part.rows[0];
  assert.equal(r.reason.type, "lock-in");
  assert.deepEqual(r.setLegs, ["Yes: Cut by March?", "No: Cut by June?"]);
  assert.equal(r.stale, true);
  assert.match(r.staleLine ?? "", /the check ran 2 h ago/);
  assert.match(r.reason.sentence, /cost \$0\.96 and pays \$1\.00 whichever way it settles/);
});

test("a stale quote is marked and ranks under the same gap from a fresh quote", () => {
  const fresh = pair("a", { bid: 0.3, ask: 0.32, seenAt: iso(NOW - 5 * MIN) }, { bid: 0.5, ask: 0.52, seenAt: iso(NOW - 5 * MIN), outcome: "Sam Altman" });
  const old = pair("b", { bid: 0.3, ask: 0.32, seenAt: iso(NOW - 100 * MIN), eventId: "E2", event: "Other question", outcome: "X" }, { bid: 0.5, ask: 0.52, seenAt: iso(NOW - 100 * MIN), event: "Other question", outcome: "X" });
  const locks = buildBestBets(input({ pairs: [old, fresh] }), NOW).rows.filter((r) => r.reason.type === "lock-in");
  assert.deepEqual(locks.map((r) => r.stale), [false, true]);
  assert.match(locks[1].staleLine ?? "", /^Stale: the quote was read 2 h ago/);
  assert.ok(locks[0].score > locks[1].score);
});

test("payoff: per share after the fee, a yearly rate only between a week and a year, and the money is tied up", () => {
  const p = payoff(0.8, iso(NOW + 73 * DAY), NOW);
  assert.ok(Math.abs(p.perShare - 0.2) < 1e-9);
  assert.ok(Math.abs(p.pct - 0.25) < 1e-9);
  assert.ok(Math.abs((p.annual as number) - 1.25) < 1e-9);
  assert.match(p.line, /a share pays \$1 for 80\.0¢: 20\.0¢ a share, 25% on the cost, after the fee\. That is 125% a year at a simple rate\. The money is tied up until it settles \(closes in 73 days/);
  assert.equal(payoff(0.8, iso(NOW + 3 * DAY), NOW).annual, null);
  assert.match(payoff(0.8, iso(NOW + 3 * DAY), NOW).line, /Under a week away: a yearly rate would mislead/);
  assert.equal(payoff(0.8, iso(NOW + 500 * DAY), NOW).annual, null);
  assert.match(payoff(0.8, iso(NOW + 500 * DAY), NOW).line, /Over a year away: no yearly rate is shown/);
  assert.equal(payoff(0.8, null, NOW).days, null);
});

test("M4: stored outcomes of a one-winner question totalling well under 100% are not the whole question", () => {
  const part = fieldCoverage([{ price: 0.03, exclusive: true }, { price: 0.02, exclusive: true }]);
  assert.equal(part?.whole, false);
  assert.match(part!.line, /^Only 2 of this question's outcomes are stored, totalling 5%: not the whole question/);
  assert.equal(fieldCoverage([{ price: 0.25, exclusive: true }])?.whole, false);
  assert.equal(fieldCoverage([{ price: 0.6, exclusive: true }, { price: 0.37, exclusive: true }])?.whole, true);
  assert.equal(fieldCoverage([{ price: 0.25, exclusive: false }]), null);
});

test("at most four rows from one question; the written ranking names every weight; the empty part says why", () => {
  const pairs = Array.from({ length: 6 }, (_, i) => pair(`o${i}`, { outcome: `Person ${i}`, bid: 0.3, ask: 0.32 }, { outcome: `Person ${i}`, bid: 0.5, ask: 0.52 }));
  const part = buildBestBets(input({ pairs }), NOW);
  assert.equal(part.rows.length, BEST_BETS_RULE.perEvent);
  assert.ok(part.total >= part.rows.length);
  const text = rankingText().join(" ");
  for (const w of ["lock-ins, outside-view gaps, model flags, price savings", "0.5 for one source, 0.75 for two, 1 for three or more", "1¢ for each hour of age, at most 6¢", "25¢ a pair apart", "60 minutes"]) assert.ok(text.includes(w), w);
  const empty = emptyBestBets(NOW, "could not be read");
  assert.equal(empty.rows.length, 0);
  assert.equal(empty.note, "could not be read");
  assert.match(empty.header.line, /^No true lock-in right now/);
});

test("M3 (dataaudit patch B's rule): a pair with a listing past its close or with no trade in a day is set aside", () => {
  const over = setAsideOf(pair("held", {}, { closesAt: iso(NOW - DAY) }), NOW);
  assert.equal(over?.why, "dead book or too wide");
  assert.match(over!.reason, /Polymarket lists it as closed already/);
  const idle = setAsideOf(pair("idle", { volumeDay: 0 }, {}), NOW);
  assert.equal(idle?.why, "dead book or too wide");
  assert.match(idle!.reason, /Kalshi stored no trade in it in the last day/);
  // Unknown volume is not taken as idle.
  assert.equal(setAsideOf(pair("known", { volumeDay: null }, {}), NOW)?.why ?? null, setAsideOf(pair("known"), NOW)?.why ?? null);
  const part = buildBestBets(input({ pairs: [pair("held", { bid: 0.38, ask: 0.4 }, { bid: 0.5, ask: 0.52, closesAt: iso(NOW - DAY) })] }), NOW);
  assert.equal(part.header.lockIns, 0);
  assert.equal(part.setAside.length, 1);
});

test("Kalshi's series sources stand in where a Kalshi rule names none, and make a pair comparable only when they match", () => {
  assert.equal(seriesOf("KXTIMEPOY-27", "KXTIMEPOY-27-SAM"), "KXTIMEPOY");
  assert.equal(seriesOf("", "kxfed-26dec-t4"), "KXFED");
  assert.equal(seriesSourceText([{ name: "TIME", url: "https://time.com/person-of-the-year" }]), "TIME (time.com)");
  assert.equal(seriesSourceText([{ name: "", url: "https://www.bls.gov/cpi" }, { name: "Associated Press", url: "" }]), "bls.gov / Associated Press");
  assert.equal(seriesSourceText([]), "");
  const kept: SeriesSources = { KXTIMEPOY: { s: "TIME (time.com)", at: iso(NOW - DAY) }, KXOLD: { s: "", at: iso(NOW - 30 * DAY) } };
  assert.deepEqual(seriesDue(kept, ["KXTIMEPOY", "KXOLD", "KXNEW", "KXNEW"], NOW), ["KXNEW", "KXOLD"]);
  assert.equal(seriesDue({}, Array.from({ length: 20 }, (_, i) => `S${i}`), NOW).length, SERIES_RULE.perRun);
  const k = withSeriesSource(fact("kalshi", "KXTIMEPOY-27-SAM", { eventId: "KXTIMEPOY-27", settles: "" }), kept);
  assert.equal(k.settles, "TIME (time.com)");
  assert.equal(k.settlesFrom, "series");
  assert.match(ruleSide(k).words, /Kalshi names TIME \(time.com\) for this series of questions/);
  assert.match(ruleSide({ ...k, rule: "If TIME names Sam Altman..." }).words, /the source Kalshi lists for this series of questions/);
  // A Kalshi rule that names its own source keeps it; Polymarket is never touched.
  assert.equal(withSeriesSource(fact("kalshi", "KXTIMEPOY-27-SAM", { eventId: "KXTIMEPOY-27", settles: "Time magazine" }), kept).settles, "Time magazine");
  assert.equal(withSeriesSource(fact("polymarket", "P1", { eventId: "KXTIMEPOY-27", settles: "" }), kept).settles, "");
  // With the series source the pair is comparable against Polymarket's "time.com"; with none it is not.
  assert.equal(comparable(k, fact("polymarket", "P1", { settles: "time.com" })).verdict, "same");
  assert.equal(comparable(fact("kalshi", "K", { settles: "" }), fact("polymarket", "P1", { settles: "time.com" })).verdict, "not comparable");
  assert.match(ruleSide(fact("kalshi", "K", { settles: "", rule: "" })).words, /no source is stored yet for its series/);
});

// debug2 (2026-12-13): live, the top of "Best bets right now" read "Kalshi: Yes at 452967.9¢ + 0.0¢ fee = 452967.9¢"
// for a kept cross-exchange set: the set's whole outlay in dollars ($4,529.68 at the sizes the check found) was drawn
// as one contract's price in cents.
test("debug2: a kept set's price line gives the whole set's cost in dollars, never one contract's price in cents", () => {
  const locks = [{ check: { same: true, words: "Same bet." }, kind: "cross", venue: "kalshi", title: "2028 Democratic presidential nominee (In 2028): Raphael Warnock", legs: [{ event: "2028 Democratic presidential nominee (In 2028)", url: "u1" }, { event: "Democratic Presidential Nominee 2028", url: "u2" }], labels: [], profit: 39.32, outlay: 4529.68, checkedAt: iso(NOW - 1 * MIN), url: "u1" }];
  const r = buildBestBets(input({ locks }), NOW).rows[0];
  const line = priceLine(r) ?? "";
  assert.match(line, /\$4,529\.68/);
  assert.match(line, /\$4,569\.00/);
  assert.doesNotMatch(line, /¢/);
  // An ordinary row keeps its per-contract line.
  assert.equal(priceLine({ ...r, setLegs: [] }) , null);
});

// debug2 (2026-12-13): the Today card's top three read "Sarah Huckabee Sanders · Yes on Kalshi 2513788.6¢ after the fee".
test("debug2: the Today card gives a kept set's cost in dollars for the whole set, and a contract's in cents", () => {
  const locks = [{ check: { same: true, words: "Same bet." }, kind: "cross", venue: "kalshi", title: "2028 Republican presidential nominee (In 2028): Sarah Huckabee Sanders", legs: [{ event: "a", url: "u1" }, { event: "b", url: "u2" }], labels: [], profit: 120.5, outlay: 25137.89, checkedAt: iso(NOW - 1 * MIN), url: "u1" }];
  const r = buildBestBets(input({ locks }), NOW).rows[0];
  const name = (v: string) => (v === "kalshi" ? "Kalshi" : "Polymarket");
  assert.equal(glanceCost(r, name), "the whole set $25,137.89 with fees");
  const one = { ...r, setLegs: [], leg: { ...r.leg, side: "no" as const, cost: 0.423 } };
  assert.equal(glanceCost(one, name), "No on Kalshi 42.3¢ after the fee");
});

test("kpm2: the kept picture is served without a set its rule no longer proves or whose check is old", async () => {
  const { heldSets } = await import("./best-bets.ts");
  const now = Date.now();
  const lock = (title: string, min: number, rule?: number) => ({ kind: "field-yes", venue: "kalshi", title, legs: [{ event: title, url: "u" }], labels: ["Other"], profit: 54.36, outlay: 16.64, checkedAt: new Date(now - min * 60_000).toISOString(), url: "u", rule });
  const part = buildBestBets({ pairs: [], flags: [], outside: [], moved: [], media: new Map(), locks: [lock("Old rule?", 5), lock("Old check?", 50, 2), lock("Good?", 5, 2)], facts: new Map(), paths: new Map() }, now);
  assert.equal(part.rows.length, 3);
  const seen = heldSets(part, now);
  assert.deepEqual(seen.rows.map((r) => r.name), ["Good?"]);
  assert.equal(seen.header.lockIns, 1);
  assert.match(seen.header.line, /^1 true lock-in;/);
  assert.equal(part.rows.length, 3, "the stored list is not changed");
});

test("kpm192: a pair with a point left open is no lock-in, and every row about one listing keeps its place, price and amount", () => {
  const k = { id: "K1", eventId: "E1", bid: 0.38, ask: 0.4, price: 0.39 }, p = { id: "P1", bid: 0.5, ask: 0.52, price: 0.51 };
  const outside = [{ venue: "kalshi" as const, eventId: "E1", read: { state: "same" as const, rows: [sameRow("polymarket", "exchange", "K1", 0.51), sameRow("fed", "reference", "K1", 0.7)] } }];
  const open = [{ kind: "open" as const, point: "shared" as const, words: "Neither rule we hold says what happens with a shared or tied win." }];
  const apart = [{ kind: "pays" as const, point: "office" as const, words: "Kalshi pays on winning the vote, Polymarket on taking office." }, ...open];
  const list = (points?: typeof open | typeof apart) => buildBestBets(input({ pairs: [{ ...pair("one", k, p), ...(points ? { points } : {}) }], outside, flags: [flag({ id: "K1", eventId: "E1" })] }), NOW);
  const before = list(), said = list(open), two = list(apart);
  const single = (x: ReturnType<typeof list>) => x.rows.filter((r) => r.reason.type === "outside-view" || r.reason.type === "model-flag").map(({ rank: _r, comparable: _c, also: _a, ...r }) => r);
  assert.ok(single(before).length > 0);
  assert.deepEqual(single(said), single(before));
  assert.deepEqual(single(two), single(before));
  assert.deepEqual([before.header.lockIns, said.header.lockIns, two.header.lockIns], [1, 0, 0]);
  const saving = (x: ReturnType<typeof list>) => x.rows.filter((r) => [r.reason, ...r.also].some((a) => a.type === "price-saving")).length;
  assert.ok(saving(said) > 0 && saving(said) === saving(before), "a saving stays where nothing says the two are different bets");
  assert.equal(saving(two), 0);
  assert.deepEqual([said.setAside[0].why, said.setAside[0].points, two.setAside[0].why, two.setAside[0].points], ["rules not comparable", "open", "rules differ", "pays"]);
  assert.match(said.setAside[0].reason, /^Cannot be shown to be the same bet\. Neither rule we hold says what happens with a shared or tied win\.$/);
  for (const r of said.rows) assert.doesNotMatch(r.comparable?.words ?? "", /^Same bet/);
  assert.equal(two.setAside[0].reason, "Not the same bet. Kalshi pays on winning the vote, Polymarket on taking office.");
});

// kpm195: a set says what to buy on each of its bets; one kept without its sides reads as it did before.
test("the bets of a set name their side", () => {
  const set = (o: object) => buildBestBets(input({ locks: [{ kind: "threshold", venue: "kalshi", title: "Rate above", legs: [{ event: "Rate in June?", url: "u1" }, { event: "Rate in June?", url: "u2" }], labels: ["Above 3%", "Above 4%"], profit: 0.04, outlay: 0.96, checkedAt: iso(NOW - MIN), url: "u1", ...o }] as never }), NOW).rows.find((r) => r.setLegs.length)!.setLegs;
  assert.deepEqual(set({ sides: ["yes", "no"] }), ["Yes on Above 3%: Rate in June?", "No on Above 4%: Rate in June?"]);
  assert.deepEqual(set({}), ["Above 3%: Rate in June?", "Above 4%: Rate in June?"]);
  assert.deepEqual(set({ sides: ["yes"] }), ["Above 3%: Rate in June?", "Above 4%: Rate in June?"], "sides that do not fit the legs are not used");
  assert.deepEqual(set({ labels: ["Yes", "No"], sides: ["yes", "no"] }), ["Yes: Rate in June?", "No: Rate in June?"], "a label that already says it is not said twice");
  assert.deepEqual(set({ kind: "cross", labels: [], sides: ["no", "yes"], check: { same: true, words: "Same bet." } }), ["No on Kalshi: Rate in June?", "Yes on Polymarket: Rate in June?"]);
});

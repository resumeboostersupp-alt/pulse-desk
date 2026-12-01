import assert from "node:assert/strict";
import { test } from "node:test";
import { rungOf, easierOf, matchKey, kalshiFee, fromKalshi, fromPolymarket, impliedText, quoteOf } from "./bets.ts";

test("a price is the middle of a real quote, else the last trade, else nothing", () => {
  assert.ok(Math.abs(quoteOf(0.1, 0.13, 0.1)! - 0.115) < 1e-12);
  assert.equal(quoteOf(0.02, 0.6, 0.3), 0.3); // too wide to be a price
  assert.equal(quoteOf(0, 1, null), null); // nobody is quoting
  assert.equal(quoteOf(null, null, 0), null);
  // A stale last trade is held inside the side of the quote that exists.
  assert.equal(quoteOf(null, 0.4, 0.87), 0.4);
  assert.equal(quoteOf(0.6, null, 0.2), 0.6);
  assert.equal(quoteOf(null, 0.4, 0.3), 0.3);
});

test("a Kalshi event becomes one bet per quoted market", () => {
  const bets = fromKalshi({
    event_ticker: "KXELONMARS-99",
    series_ticker: "KXELONMARS",
    title: "Will Elon Musk visit Mars in his lifetime?",
    sub_title: "Before 2099",
    category: "Science and Technology",
    markets: [
      { ticker: "KXELONMARS-99", status: "active", yes_sub_title: "Mars", yes_bid_dollars: "0.1000", yes_ask_dollars: "0.1300", last_price_dollars: "0.1000", volume_fp: "5321.00", volume_24h_fp: "12.00", close_time: "2099-08-01T04:59:00Z" },
      { ticker: "DEAD", status: "active", yes_bid_dollars: "0.0000", yes_ask_dollars: "1.0000", last_price_dollars: "0.0000", volume_fp: "0.00" },
      { ticker: "SETTLED", status: "finalized", yes_bid_dollars: "0.5", yes_ask_dollars: "0.52", volume_fp: "10" },
    ],
  });
  assert.equal(bets.length, 1);
  assert.equal(bets[0].outcome, "Mars");
  assert.ok(Math.abs(bets[0].price! - 0.115) < 1e-12);
  assert.equal(bets[0].volumeDay, 12);
  // The link ends in the event's own code. The series alone opens whichever event is listed first.
  assert.equal(bets[0].url, "https://kalshi.com/markets/kxelonmars/will-elon-musk-visit-mars-in-his-lifetime/kxelonmars-99");
  assert.equal(bets[0].matchKey, "elon his lifetime mars musk visit | mars");
  assert.equal(bets[0].closesAt, "2099-08-01T04:59:00.000Z");
  assert.equal(bets[0].exclusive, false);
});

test("a Polymarket event reads its text-encoded prices and names each candidate", () => {
  const bets = fromPolymarket({
    id: 77,
    slug: "fed-decision-in-december",
    title: "Fed Decision in December?",
    endDate: "2026-12-10T04:59:00Z",
    tags: [{ label: "Fed" }, { label: "Economy" }],
    markets: [
      { id: "501", question: "Will the Fed decrease interest rates by 50+ bps?", groupItemTitle: "50+ bps decrease", outcomes: '["Yes", "No"]', outcomePrices: '["0.0015", "0.9985"]', bestBid: 0.001, bestAsk: 0.002, lastTradePrice: 0.001, volume24hr: 564574.7, volumeNum: 9000000 },
      { id: "502", question: "Three-way?", outcomes: '["A", "B", "C"]', outcomePrices: '["0.3","0.3","0.4"]' },
      { id: "503", question: "Closed one", closed: true, outcomes: '["Yes","No"]', outcomePrices: '["1","0"]' },
      { id: "504", question: "Bad json", outcomes: "[oops", outcomePrices: "[]" },
    ],
  });
  assert.equal(bets.length, 1);
  assert.equal(bets[0].outcome, "50+ bps decrease");
  assert.equal(bets[0].category, "Economy");
  assert.ok(Math.abs(bets[0].price! - 0.0015) < 1e-12);
  assert.equal(bets[0].url, "https://polymarket.com/event/fed-decision-in-december");
});

test("a price in plain words", () => {
  assert.equal(impliedText(0.115), "12 in 100");
  assert.equal(impliedText(0.001), "Under 1 in 100");
  assert.equal(impliedText(0.999), "Over 99 in 100");
  assert.equal(impliedText(null), "No price");
});

test("the likelier side, what it costs and what it pays", async () => {
  const { sureSide } = await import("./bets.ts");
  const yes = sureSide(0.97, 0.96, 0.98)!;
  assert.equal(yes.side, "Yes");
  assert.ok(Math.abs(yes.cost! - 0.98) < 1e-12 && Math.abs(yes.pays! - 0.02) < 1e-12);
  const no = sureSide(0.03, 0.02, 0.04)!;
  assert.equal(no.side, "No");
  assert.ok(Math.abs(no.chance - 0.97) < 1e-12);
  // A No share is bought at one dollar less the best bid for Yes.
  assert.ok(Math.abs(no.cost! - 0.98) < 1e-12 && Math.abs(no.pays! - 0.02) < 1e-12);
  assert.equal(sureSide(null, null, null), null);
  assert.equal(sureSide(0.6, null, null)!.cost, null);
});

test("the record of backing the likelier side: right as often as priced means a small loss to the gap", async () => {
  const { sureRecord } = await import("./bets.ts");
  // One hundred bets at 80 cents with a two-cent gap; the likelier side wins exactly 80.
  const marks = Array.from({ length: 100 }, (_, i) => ({ price: 0.8, bid: 0.79, ask: 0.81, yes: i < 80 }));
  const band = sureRecord(marks).find((b) => b.from === 0.75)!;
  assert.equal(band.n, 100);
  assert.ok(Math.abs(band.right - 0.8) < 1e-12);
  assert.ok(Math.abs(band.cost - 0.81) < 1e-12);
  // 80 wins of 19 cents and 20 losses of 81 cents: a cent a share lost to the gap.
  assert.ok(Math.abs(band.result - -0.01) < 1e-9);
  // A No-side bet is read the right way round.
  const no = sureRecord([{ price: 0.05, bid: 0.04, ask: 0.06, yes: false }]).find((b) => b.from === 0.9)!;
  assert.equal(no.n, 1);
  assert.equal(no.right, 1);
  assert.ok(Math.abs(no.result - 0.04) < 1e-12);
  assert.equal(sureRecord([]).every((b) => b.n === 0), true);
});

test("a question's leader: the top candidate when one must win, the favored side when it is yes-or-no", async () => {
  const { leaderOf } = await import("./bets.ts");
  const field = [
    { id: "a", outcome: "John Kennedy", price: 0.0015, bid: 0.001, ask: 0.002 },
    { id: "b", outcome: "J.D. Vance", price: 0.315, bid: 0.31, ask: 0.32 },
    { id: "c", outcome: "Marco Rubio", price: 0.205, bid: 0.2, ask: 0.21 },
  ];
  const lead = leaderOf(field, true)!;
  assert.equal(lead.label, "J.D. Vance");
  assert.ok(Math.abs(lead.chance - 0.315) < 1e-12);
  assert.equal(lead.against, false);
  // The same long shot standing alone is a "No", never a pick of the long shot.
  const alone = leaderOf([field[0]], false)!;
  assert.equal(alone.label, "No");
  assert.equal(alone.against, true);
  assert.ok(alone.chance > 0.99);
  assert.equal(leaderOf([{ id: "x", outcome: "?", price: null, bid: null, ask: null }], true), null);
  // A match between two named sides names the likelier team, not a yes or a no.
  const match = leaderOf([{ id: "m", outcome: "Nuggets", other: "Pistons", price: 0.46, bid: 0.45, ask: 0.47 }], false)!;
  assert.equal(match.label, "Pistons");
  assert.equal(match.named, true);
  assert.ok(Math.abs(match.chance - 0.54) < 1e-12);
});

test("a Polymarket match keeps both sides' names", () => {
  const bets = fromPolymarket({ id: 9, slug: "nuggets-pistons", title: "Nuggets vs. Pistons", markets: [{ id: "900", question: "Nuggets vs. Pistons", outcomes: '["Nuggets", "Pistons"]', outcomePrices: '["0.46", "0.54"]', bestBid: 0.45, bestAsk: 0.47, volumeNum: 1000 }] });
  assert.equal(bets[0].outcome, "Nuggets");
  assert.equal(bets[0].other, "Pistons");
  assert.equal(bets[0].event, "Nuggets vs. Pistons");
  // A side-market of the same game says which one it is.
  const side = fromPolymarket({ id: 9, title: "Nuggets vs. Pistons", markets: [{ id: "901", question: "Nuggets vs. Pistons: O/U 219.5", groupItemTitle: "O/U 219.5", outcomes: '["Over", "Under"]', outcomePrices: '["0.5", "0.5"]', bestBid: 0.49, bestAsk: 0.51, volumeNum: 10 }] });
  assert.equal(side[0].event, "Nuggets vs. Pistons: O/U 219.5");
  assert.equal(side[0].outcome, "Over");
  assert.equal(side[0].other, "Under");
});

test("the same bet on both exchanges gets the same key, and near-misses do not", () => {
  assert.equal(matchKey("2028 Democratic presidential nominee", "Ro Khanna"), matchKey("Democratic Presidential Nominee 2028", "Ro Khanna"));
  assert.equal(matchKey("2028 U.S. Presidential Election winner?", "Jon Ossoff"), matchKey("US Presidential Election Winner 2028", "Jon Ossoff"));
  // A question about the United States is not the same bet as the worldwide one.
  assert.notEqual(matchKey("Top Artist on Spotify U.S. 2026", "Drake"), matchKey("Top Spotify Artist 2026", "Drake"));
  assert.equal(matchKey("Time's Person of the Year for 2026", "Mark Carney"), matchKey("TIME Person of the Year 2026", "Mark Carney"));
  assert.equal(matchKey("Who will win the Ballon d'Or in 2027?", "Kylian Mbappe"), matchKey("Ballon d'Or Winner 2027", "Kylian Mbappé"));
  // Different bets that share most of their words.
  assert.notEqual(matchKey("2028 Democratic VP nominee", "Jon Ossoff"), matchKey("Democratic Presidential Nominee 2028", "Jon Ossoff"));
  assert.notEqual(matchKey("Who will run for the Democratic presidential nomination in 2028?", "Ro Khanna"), matchKey("Democratic Presidential Nominee 2028", "Ro Khanna"));
  assert.notEqual(matchKey("Top 5 most searched people on Google in 2026", "Lamine Yamal"), matchKey("Top 5 Most Searched People on Google in the US 2026", "Lamine Yamal"));
  // Games are never compared.
  assert.equal(matchKey("Sweden vs France", "France"), "");
  assert.equal(matchKey("France vs. Sweden", "France"), "");
  assert.ok(Math.abs(kalshiFee(0.5) - 0.0175) < 1e-12);
});

test("a Kalshi day move needs a real quote a day ago", () => {
  const event = (market: Record<string, unknown>) => fromKalshi({ event_ticker: "KXT-1", series_ticker: "KXT", title: "Test", markets: [{ ticker: "KXT-1-A", status: "active", yes_sub_title: "A", yes_bid_dollars: "0.60", yes_ask_dollars: "0.62", volume_fp: "10", ...market }] })[0];
  assert.ok(Math.abs(event({ previous_yes_bid_dollars: "0.50", previous_yes_ask_dollars: "0.52" }).changeDay! - 0.1) < 1e-9);
  // No quote a day ago, only an old trade: no move is claimed.
  assert.equal(event({ previous_yes_bid_dollars: "0.00", previous_yes_ask_dollars: "1.00", previous_price_dollars: "0.05" }).changeDay, null);
});

test("ladder rungs are read with their units, and only like is compared with like", () => {
  assert.equal(rungOf("Above $2.0 trillion")!.at, 2e12);
  assert.equal(rungOf("Above $500 billion")!.at, 5e11);
  assert.deepEqual([rungOf("40+")!.kind, rungOf("At least 42 million")!.kind, rungOf("Below 3%")!.kind, rungOf("\u2193 50,000")!.kind], ["up", "up", "down", "down"]);
  // A range is not a rung, and a name is not a rung.
  assert.equal(rungOf("320-339"), null);
  assert.equal(rungOf("$58,750 to 58,999.99"), null);
  assert.equal(rungOf("Tennessee"), null);
  // Above a lower figure is the easier outcome; below a higher figure is; by a later date is.
  assert.equal(easierOf(rungOf("Above 90")!, rungOf("Above 100")!)!.easy.at, 90);
  assert.equal(easierOf(rungOf("Above $2.0 trillion")!, rungOf("Above $500 billion")!)!.easy.at, 5e11);
  assert.equal(easierOf(rungOf("Below 3%")!, rungOf("Below 4%")!)!.easy.at, 4);
  const by = easierOf(rungOf("By March 31, 2027")!, rungOf("By June 30, 2027")!)!;
  assert.ok(by.easy.at > by.hard.at);
  // Different wording is never compared.
  assert.equal(easierOf(rungOf("Above 90")!, rungOf("Above 100 Ft")!), null);
});

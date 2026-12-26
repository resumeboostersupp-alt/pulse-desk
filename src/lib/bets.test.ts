import assert from "node:assert/strict";
import { test } from "node:test";
import { rungOf, easierOf, matchKey, kalshiFee, kalshiOrderFee, fromKalshi, fromPolymarket, impliedText, quoteOf } from "./bets.ts";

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
  // datacheck1: the key ends with the year the question's window ends in ("Before 2099": its last day is in 2098).
  assert.equal(bets[0].matchKey, "elon his lifetime mars musk visit | mars | y2098");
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

test("M12: a Kalshi order's fee is rounded up to the next cent for the whole order", () => {
  assert.equal(kalshiOrderFee(0.5, 1), 0.02);
  assert.equal(kalshiOrderFee(0.5, 100), 1.75);
  assert.equal(kalshiOrderFee(0.5, 4), 0.07);
  assert.equal(kalshiOrderFee(0.99, 1), 0.01, "even the smallest fee is a whole cent");
  assert.equal(kalshiOrderFee(0, 10), 0);
  assert.equal(kalshiOrderFee(NaN, 1), null);
  assert.equal(kalshiOrderFee(0.5, 0), null);
  // The per-contract rate is unchanged.
  assert.ok(Math.abs(kalshiFee(0.5) - 0.0175) < 1e-12);
});

// ------------------------------------------------------------------ grading against a database (audit C1, C2, M9)
// gradeBets and the field rule run against an in-memory Postgres (PGLite) with every migration applied, and a fake
// exchange that answers from the lists below. No network: every request is answered here.

const daysAgo = (d: number) => new Date(Date.now() - d * 86400000).toISOString();

async function grading() {
  const { aliasImports, migratedDb } = await import("./test-pglite.ts");
  aliasImports();
  const sql = await migratedDb();
  const { gradeBets } = await import("./bets.server.ts");
  const guard = await import("./bets-guard.ts");
  guard.forgetTurns();
  guard.forgetRefusals();
  const mark = (venue: string, id: string, closes: string) =>
    sql.query(`insert into bet_marks (venue, id, day, price, bid, ask, closes_at) values ($1, $2, current_date - 1, 0.6, 0.59, 0.61, $3)`, [venue, id, closes]);
  return { sql, gradeBets, guard, mark };
}

test("C1/C2: gradeBets writes only what a returned market says, voids only at the ceiling, and re-checks ceiling voids", async () => {
  const { sql, gradeBets, mark } = await grading();
  await mark("kalshi", "K-YES", daysAgo(3)); // settles yes
  await mark("kalshi", "K-MISSING", daysAgo(20)); // left out of the reply: the old rule voided it at 14 days
  await mark("kalshi", "K-PENDING-OLD", daysAgo(130)); // returned, closed, no result, past the ceiling
  await mark("kalshi", "K-VOID", daysAgo(5)); // the exchange itself says void
  await mark("kalshi", "K-EXTENDED", daysAgo(130)); // its close was moved: the live list says it closes next month
  await sql.query(`insert into bets (venue, id, event_id, event, outcome, closes_at) values ('kalshi', 'K-EXTENDED', 'E', 'Extended', 'Yes', $1)`, [new Date(Date.now() + 30 * 86400000).toISOString()]);
  await mark("kalshi", "K-RECHECK", daysAgo(150)); // voided at the ceiling 8 days ago; now settled no
  await sql.query(`insert into bet_results (venue, id, yes, reason, checked_at) values ('kalshi', 'K-RECHECK', null, 'ceiling', $1)`, [daysAgo(8)]);
  await mark("kalshi", "K-FRESHVOID", daysAgo(150)); // voided at the ceiling yesterday: not asked again for a week
  await sql.query(`insert into bet_results (venue, id, yes, reason, checked_at) values ('kalshi', 'K-FRESHVOID', null, 'ceiling', $1)`, [daysAgo(1)]);
  await mark("kalshi", "K-ANCIENT", daysAgo(250)); // outside the 200-day window: not asked
  await mark("polymarket", "101", daysAgo(20)); // still trading
  await mark("polymarket", "102", daysAgo(4)); // resolved yes
  const asked: string[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL) => {
    const url = String(input);
    asked.push(url);
    if (url.includes("kalshi.com")) {
      return Response.json({ markets: [
        { ticker: "K-YES", result: "yes", status: "finalized" },
        { ticker: "K-PENDING-OLD", result: "", status: "closed", close_time: daysAgo(130) },
        { ticker: "K-VOID", result: "void", status: "finalized" },
        { ticker: "K-RECHECK", result: "no", status: "finalized" },
      ] });
    }
    if (url.includes("polymarket.com")) {
      return Response.json([
        { id: "101", closed: false, outcomePrices: "[\"0.6\",\"0.4\"]" },
        { id: 102, closed: true, umaResolutionStatus: "resolved", outcomePrices: "[\"1\",\"0\"]" },
      ]);
    }
    throw new Error(`no network in this test (${url})`);
  }) as typeof fetch;
  try {
    const note = await gradeBets(sql, Date.now() + 20000);
    assert.match(note, /^bets graded 3 of 7 closed, 2 recorded as void$/);
  } finally {
    globalThis.fetch = real;
  }
  const poly = asked.find((u) => u.includes("polymarket.com"));
  assert.ok(poly && !poly.includes("closed=true"), "Polymarket is asked without closed=true");
  assert.ok(!asked.some((u) => /K-ANCIENT|K-EXTENDED|K-FRESHVOID/.test(u)), "bets outside the window, not closed by the live list, or re-checked within the week are not asked");
  const got = Object.fromEntries((await sql<{ venue: string; id: string; yes: boolean | null; reason: string | null }>`select venue, id, yes, reason from bet_results`).map((r) => [`${r.venue}|${r.id}`, { yes: r.yes, reason: r.reason }]));
  assert.deepEqual(got["kalshi|K-YES"], { yes: true, reason: null });
  assert.equal(got["kalshi|K-MISSING"], undefined, "a ticker missing from the reply is never voided");
  assert.deepEqual(got["kalshi|K-PENDING-OLD"], { yes: null, reason: "ceiling" });
  assert.deepEqual(got["kalshi|K-VOID"], { yes: null, reason: "exchange-void" });
  assert.equal(got["kalshi|K-EXTENDED"], undefined);
  assert.deepEqual(got["kalshi|K-RECHECK"], { yes: false, reason: null }, "a ceiling void asked again is replaced by the result");
  assert.deepEqual(got["kalshi|K-FRESHVOID"], { yes: null, reason: "ceiling" });
  assert.equal(got["polymarket|101"], undefined, "a market still trading is not written");
  assert.deepEqual(got["polymarket|102"], { yes: true, reason: null });
});

test("graderfix 2026-12-09: a bet with a reference or a flag but no mark is asked about and graded", async () => {
  const { sql, gradeBets, mark } = await grading();
  // A coin ladder: the outside pass marked its leading level only; the model step priced all three from the live list.
  await mark("kalshi", "KXBTC-LEAD", daysAgo(3));
  const ref = (id: string) =>
    sql.query(`insert into bet_refs (venue, id, family, day, p, low, high, bid, ask, closes_at, test_id) values ('kalshi', $1, 'crypto', current_date - 4, 0.4, 0.35, 0.45, 0.2, 0.22, $2, 't')`, [id, daysAgo(3)]);
  for (const id of ["KXBTC-LEAD", "KXBTC-L2", "KXBTC-L3"]) await ref(id);
  await sql.query(`insert into bet_ref_flags (venue, id, family, side, price, fee, cost, p, low, high, edge, edge_near, closes_at, test_id) values ('kalshi', 'KXBTC-L3', 'crypto', 'yes', 0.22, 0.02, 0.24, 0.4, 0.35, 0.45, 0.16, 0.11, $1, 't')`, [daysAgo(3)]);
  // A reference whose bet has not closed, and one with no close on file, are not asked about.
  await sql.query(`insert into bet_refs (venue, id, family, day, p, low, high, closes_at, test_id) values ('kalshi', 'KXBTC-OPEN', 'crypto', current_date, 0.4, 0.35, 0.45, $1, 't'), ('kalshi', 'KXBTC-NOCLOSE', 'crypto', current_date, 0.4, 0.35, 0.45, null, 't')`, [new Date(Date.now() + 86400000).toISOString()]);
  const asked: string[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL) => {
    const url = decodeURIComponent(String(input));
    asked.push(url);
    if (url.includes("kalshi.com")) return Response.json({ markets: ["KXBTC-LEAD", "KXBTC-L2", "KXBTC-L3"].filter((t) => url.includes(t)).map((ticker, i) => ({ ticker, result: i === 2 ? "yes" : "no", status: "finalized" })) });
    throw new Error(`no network in this test (${url})`);
  }) as typeof fetch;
  try {
    // Before the fix: "bets graded 1 of 1 closed": two of the three written levels (and the only flag) had no way to a result.
    assert.match(await gradeBets(sql, Date.now() + 20000), /^bets graded 3 of 3 closed$/);
  } finally {
    globalThis.fetch = real;
  }
  assert.equal(asked.length, 1, "one request, the same batch: nothing more is asked of the exchange");
  assert.ok(!asked.some((u) => /KXBTC-OPEN|KXBTC-NOCLOSE/.test(u)));
  const got = Object.fromEntries((await sql<{ id: string; yes: boolean | null }>`select id, yes from bet_results`).map((r) => [r.id, r.yes]));
  assert.deepEqual(got, { "KXBTC-LEAD": false, "KXBTC-L2": false, "KXBTC-L3": true });
  // The families' record now has the flag's result.
  const { modelRecords } = await import("./bet-models/reference.server.ts");
  assert.ok((await modelRecords(sql)).find((r) => r.family === "crypto"));
});

test("C1: a refused or failed request writes nothing, even for bets past the ceiling", async () => {
  const { sql, gradeBets, guard, mark } = await grading();
  await mark("kalshi", "K-OLD", daysAgo(140));
  await mark("polymarket", "7", daysAgo(140));
  const real = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL) => (String(input).includes("kalshi.com") ? new Response("busy", { status: 503 }) : new Response("slow down", { status: 429 }))) as typeof fetch;
  try {
    const note = await gradeBets(sql, Date.now() + 20000);
    assert.match(note, /Polymarket refused a request/);
    assert.match(note, /1 request went unanswered/);
  } finally {
    globalThis.fetch = real;
    guard.forgetRefusals();
  }
  assert.equal((await sql<{ n: number }>`select count(*)::int as n from bet_results`)[0].n, 0);
});

test("bug sweep 2026-12-07: a short grading share asks both exchanges in turn, and says what time left unasked", async () => {
  const { sql, gradeBets, mark } = await grading();
  for (let i = 0; i < 120; i++) await mark("kalshi", `K-${i}`, daysAgo(3));
  await mark("polymarket", "201", daysAgo(3));
  const asked: string[] = [];
  const real = globalThis.fetch;
  // audit26: a virtual clock. Each request takes 1,500 ms of it and nothing else moves it, so the share holds exactly
  // two requests however slow the machine is (the wall-clock version failed under load: preship's known list).
  const realNow = Date.now;
  const t0 = realNow();
  let spent = 0;
  globalThis.fetch = (async (input: string | URL) => {
    const url = String(input);
    asked.push(url);
    spent += 1500;
    if (url.includes("kalshi.com")) return Response.json({ markets: [] });
    return Response.json([{ id: 201, closed: true, umaResolutionStatus: "resolved", outcomePrices: "[\"0\",\"1\"]" }]);
  }) as typeof fetch;
  let note = "";
  try {
    Date.now = () => t0 + spent;
    // Room for two requests: Kalshi's 120 closed bets used to take both and Polymarket was never asked.
    note = await gradeBets(sql, t0 + 4600);
  } finally {
    Date.now = realNow;
    globalThis.fetch = real;
  }
  assert.ok(asked.some((u) => u.includes("polymarket.com")), "Polymarket is asked even when Kalshi alone could fill the share");
  assert.match(note, /^bets graded 1 of 121 closed; 60 not asked before the time ran out \(Kalshi 60\)$/);
});

test("M9: two or three open rungs of a Kalshi ladder that add up to about one are not a field", async () => {
  const { aliasImports, migratedDb } = await import("./test-pglite.ts");
  aliasImports();
  const sql = await migratedDb();
  const { FIELD_RULE_SQL } = await import("./bets-guard.ts");
  const add = (id: string, event: string, outcome: string, price: number, exclusive = false) =>
    sql.query(`insert into bets (venue, id, event_id, event, outcome, price, exclusive) values ('kalshi', $1, $2, $2, $3, $4, $5)`, [id, event, outcome, price, exclusive]);
  await add("L1", "LADDER", "Above 3.1%", 0.6);
  await add("L2", "LADDER", "Above 3.3%", 0.25);
  await add("N1", "NAMES", "Smith", 0.55);
  await add("N2", "NAMES", "Jones", 0.4);
  await add("R1", "RUNGS", "250 or more", 0.5);
  await add("R2", "RUNGS", "300 or more", 0.45);
  await add("B1", "BUCKETS", "39° or below", 0.3);
  await add("B2", "BUCKETS", "40° to 41°", 0.4);
  await add("B3", "BUCKETS", "42° or above", 0.25);
  await add("F1", "FLAGGED", "Above 1", 0.5, true);
  await add("F2", "FLAGGED", "Above 2", 0.5, true);
  const rows = await sql.query<{ event_id: string; field: boolean }>(`select event_id, ${FIELD_RULE_SQL} as field from bets group by venue, event_id`);
  const field = Object.fromEntries(rows.map((r) => [r.event_id, r.field]));
  assert.deepEqual(field, { LADDER: false, NAMES: true, RUNGS: false, BUCKETS: true, FLAGGED: true });
});

test("the kept question grouping (bet_fields) matches the live grouping, drops closed groups, and the list reads it", async () => {
  const { aliasImports, migratedDb } = await import("./test-pglite.ts");
  aliasImports();
  const sql = await migratedDb();
  const { FIELD_RULE_SQL } = await import("./bets-guard.ts");
  const { refreshBetFields, searchQuestions } = await import("./bets.server.ts");
  const soon = new Date(Date.now() + 5 * 86400000).toISOString();
  const add = (id: string, event: string, outcome: string, price: number, closes: string | null = soon) =>
    sql.query(`insert into bets (venue, id, event_id, event, outcome, price, bid, ask, volume_day, closes_at) values ('kalshi', $1, $2, $2, $3, $4, $4, $4, 10, $5)`, [id, event, outcome, price, closes]);
  await add("N1", "NAMES", "Smith", 0.55);
  await add("N2", "NAMES", "Jones", 0.4);
  await add("L1", "LADDER", "Above 3.1%", 0.6);
  await add("L2", "LADDER", "Above 3.3%", 0.25);
  await add("S1", "SOLO", "Yes", 0.3);
  assert.match(await refreshBetFields(sql), /question groups kept 3/);
  const kept = await sql.query<{ event_id: string; n: number; field: boolean }>(`select event_id, n, field from bet_fields order by event_id`);
  const live = await sql.query<{ event_id: string; n: number; field: boolean }>(`select event_id, count(*)::int as n, ${FIELD_RULE_SQL} as field from bets group by venue, event_id order by event_id`);
  assert.deepEqual(kept, live);
  // Nothing stored since and under an hour old: the grouping is not worked out again (it used to be, every nudge).
  await sql.query(`update bets set closes_at = now() - interval '1 hour' where event_id = 'SOLO'`);
  assert.match(await refreshBetFields(sql), /question groups unchanged \(3\)/);
  // An hour on, it is redone even with nothing stored, so groups whose bets all passed their closing time leave.
  assert.match(await refreshBetFields(sql, Date.now() + 61 * 60_000), /question groups kept 2 \(1 closed\)/);
  // A bet stored since (a newer seen_at) makes it due at once; an unchanged group is not rewritten.
  const before = await sql.query<{ at: string }>(`select at::text as at from bet_fields where event_id = 'NAMES'`);
  await sql.query(`update bets set seen_at = now() + interval '1 second' where id = 'L1'`);
  assert.match(await refreshBetFields(sql), /question groups kept 2 \(0 closed\)/);
  assert.deepEqual(await sql.query<{ at: string }>(`select at::text as at from bet_fields where event_id = 'NAMES'`), before);
  // The standing figures are kept beside it, so a list load does not group the bets table again.
  const [state] = await sql.query<{ value: { n: number; facets?: { questionCounts: unknown[] } } }>(`select value from kv where key = 'bet-fields-state'`);
  assert.equal(state.value.n, 2);
  assert.deepEqual(state.value.facets?.questionCounts, [{ venue: "kalshi", bets: 4, questions: 3 }]);
  // The list reads the kept grouping and still shows NAMES as one question.
  const page = await searchQuestions(sql, { venue: "kalshi" } as Parameters<typeof searchQuestions>[1]);
  const keys = page.rows.map((q) => (q as { key?: string }).key);
  assert.ok(keys.includes("e:NAMES"), JSON.stringify(keys));
  assert.deepEqual(page.counts.find((c) => c.venue === "kalshi"), { venue: "kalshi", bets: 4, questions: 3 });
});

test("one read of many questions gives the same questions, in the same order, as page after page of fifty", async () => {
  const { aliasImports, migratedDb } = await import("./test-pglite.ts");
  aliasImports();
  const sql = await migratedDb();
  const { searchQuestions, refreshBetFields } = await import("./bets.server.ts");
  const soon = new Date(Date.now() + 5 * 86400000).toISOString();
  const rows = Array.from({ length: 130 }, (_, i) => ({ venue: i % 3 ? "kalshi" : "polymarket", id: `B${i}`, event_id: `E${i % 110}`, event: `Event ${i % 110}`, outcome: `Out ${i}`, price: 0.2 + (i % 7) / 20, volume_day: (i * 37) % 101, closes_at: soon }));
  await sql.query(
    `insert into bets (venue, id, event_id, event, outcome, price, bid, ask, volume_day, closes_at)
     select venue, id, event_id, event, outcome, price, price - 0.01, price + 0.01, volume_day, closes_at from jsonb_to_recordset($1::jsonb) as x(venue text, id text, event_id text, event text, outcome text, price float8, volume_day float8, closes_at timestamptz)`,
    [JSON.stringify(rows)],
  );
  await refreshBetFields(sql);
  for (const sort of ["volume", "closing"]) {
    const paged: string[] = [];
    for (let offset = 0; ; offset += 50) {
      const page = await searchQuestions(sql, { offset, decided: true, floor: "any", sort });
      paged.push(...page.rows.map((q) => `${q.venue}|${q.key}`));
      if (page.rows.length < 50) break;
    }
    const whole = await searchQuestions(sql, { offset: 0, decided: true, floor: "any", sort }, { pageSize: 1000, outcomes: false });
    assert.ok(paged.length > 100, String(paged.length));
    assert.deepEqual(whole.rows.map((q) => `${q.venue}|${q.key}`), paged);
    assert.ok(whole.rows.every((q) => q.top.length === 0), "outcomes skipped when not asked for");
  }
  const withTop = await searchQuestions(sql, { offset: 0 }, { pageSize: 200 });
  assert.ok(withTop.rows.length > 50 && withTop.rows.every((q) => q.top.length > 0));
});

test("the health picture counts questions from the kept figures when current, and live otherwise, with the same answer", async () => {
  const { aliasImports, migratedDb } = await import("./test-pglite.ts");
  aliasImports();
  const sql = await migratedDb();
  const { refreshBetFields } = await import("./bets.server.ts");
  const { betsPicture } = await import("./bets-health.server.ts");
  const soon = new Date(Date.now() + 5 * 86400000).toISOString();
  const add = (id: string, event: string, outcome: string, price: number) =>
    sql.query(`insert into bets (venue, id, event_id, event, outcome, price, bid, ask, volume_day, closes_at) values ('kalshi', $1, $2, $2, $3, $4, $4, $4, 10, $5)`, [id, event, outcome, price, soon]);
  await add("N1", "NAMES", "Smith", 0.55);
  await add("N2", "NAMES", "Jones", 0.4);
  await add("S1", "SOLO", "Yes", 0.3);
  const live = await betsPicture(sql);
  assert.equal(live.venues.kalshi.questions, 2);
  await refreshBetFields(sql);
  // A wrong count planted in the kept figures shows the picture really reads them while they are current…
  await sql.query(`update kv set value = jsonb_set(value, '{facets,questionCounts}', '[{"venue":"kalshi","bets":3,"questions":7}]') where key = 'bet-fields-state'`);
  assert.equal((await betsPicture(sql)).venues.kalshi.questions, 7);
  // …and a bet stored since makes it count live again.
  await sql.query(`update bets set seen_at = now() + interval '1 second' where id = 'S1'`);
  assert.equal((await betsPicture(sql)).venues.kalshi.questions, 2);
});

// betsnext stage B (betsread2's list): display fixes on the betting tabs, each written failing first.
//   node --experimental-strip-types --test src/lib/betsnext-b.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { pathTone } from "./bet-value.ts";
import { spellCities } from "./bet-media/teams.ts";

test("a day path whose ends read the same in cents is flat (grey), however the floats differ", () => {
  // The charts review: "6.7¢ to 6.7¢" was drawn green from a sub-cent difference.
  assert.equal(pathTone(0.0669, 0.0671), "flat");
  assert.equal(pathTone(0.42, 0.424), "flat");
  assert.equal(pathTone(0.42, 0.43), "up");
  assert.equal(pathTone(0.067, 0.066), "down");
  assert.equal(pathTone(0.95, 0.9502), "flat");
  assert.equal(pathTone(0.95, 0.951), "up");
});

test("Kalshi's shared-city team labels are spelled out for display, by the event's league", () => {
  assert.equal(spellCities("Los Angeles C vs San Antonio (LAC vs SAS (Dec 13))", "KXNBAGAME-26DEC13LACSAS"), "Los Angeles Clippers vs San Antonio (LAC vs SAS (Dec 13))");
  assert.equal(spellCities("Los Angeles C", "KXNBAGAME-26DEC13LACSAS"), "Los Angeles Clippers");
  assert.equal(spellCities("Los Angeles C", "KXNFLGAME-26DEC14LACKC"), "Los Angeles Chargers");
  assert.equal(spellCities("New York G at Washington", "KXNFLGAME-26DEC14NYGWAS"), "New York Giants at Washington");
  assert.equal(spellCities("Chicago WS vs New York Y", "KXMLBGAME-27APR01CWSNYY"), "Chicago White Sox vs New York Yankees");
  assert.equal(spellCities("New York R vs New York I", "KXNHLGAME-26DEC14NYRNYI"), "New York Rangers vs New York Islanders");
  // A city no other team of the league shares is left as the exchange wrote it; so is any event with no league.
  assert.equal(spellCities("San Antonio", "KXNBAGAME-26DEC13LACSAS"), "San Antonio");
  assert.equal(spellCities("Los Angeles C", "KXCITYTEMP-26DEC14"), "Los Angeles C");
  assert.equal(spellCities("Over 235.5 points", "KXNBATOTAL-26DEC13LACSAS"), "Over 235.5 points");
});

test("the settlement rule in one sentence: the rule's first sentence, whole words, at most 220 characters", async () => {
  const { settleSentence } = await import("./plain/bet-line.ts");
  assert.equal(settleSentence("If the Los Angeles Clippers win the game against San Antonio originally scheduled for Dec 13, 2026, then the market resolves to Yes. If the game is postponed, it resolves later."), "If the Los Angeles Clippers win the game against San Antonio originally scheduled for Dec 13, 2026, then the market resolves to Yes.");
  assert.equal(settleSentence("This market will resolve to \"Yes\" if Bitcoin trades above $100,000 on Binance at any time before Dec 31, 2026 11:59 PM ET. Otherwise, \"No\"."), "This market will resolve to \"Yes\" if Bitcoin trades above $100,000 on Binance at any time before Dec 31, 2026 11:59 PM ET.");
  assert.equal(settleSentence(""), null);
  assert.equal(settleSentence(null), null);
  const long = settleSentence(`If ${"the very long condition ".repeat(20)}holds, Yes.`)!;
  assert.ok(long.length <= 221 && long.endsWith("…"), long);
  // "U.S." and "Dec. 13" are not the end of a sentence.
  assert.equal(settleSentence("If the U.S. Senate confirms the nominee by Dec. 13, the market resolves to Yes. Otherwise No."), "If the U.S. Senate confirms the nominee by Dec. 13, the market resolves to Yes.");
});

test("the board's rows carry their stored settlement rule (bet_rules), read for the rows on the page only", async () => {
  const { aliasImports, migratedDb } = await import("./test-pglite.ts");
  aliasImports();
  const sql = await migratedDb();
  const soon = new Date(Date.now() + 5 * 86400000).toISOString();
  for (const [venue, id] of [["kalshi", "KXA-1"], ["kalshi", "KXB-1"]]) {
    await sql.query(`insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, volume_day, volume, closes_at, url, seen_at) values ($1, $2, $2, 'Question ' || $2, 'Yes', 'Economics', 0.5, 0.49, 0.51, 5000, 0, $3, 'https://x', now())`, [venue, id, soon]);
  }
  await sql.query(`insert into bet_rules (venue, id, rule) values ('kalshi', 'KXA-1', 'If A happens by Friday, then the market resolves to Yes. More words.')`);
  const { marketBoard } = await import("./bets-board.server.ts");
  const board = await marketBoard(sql, { venue: "kalshi" });
  const by = Object.fromEntries(board.rows.map((r) => [r.id, r.rule ?? null]));
  assert.equal(by["KXA-1"], "If A happens by Friday, then the market resolves to Yes.");
  assert.equal(by["KXB-1"], null);
});

test("writeBetRules keeps the rule of a one-exchange bet traded in the last day, and rewrites a rule only when it changed", async () => {
  const { aliasImports, migratedDb } = await import("./test-pglite.ts");
  aliasImports();
  const sql = await migratedDb();
  const soon = new Date(Date.now() + 5 * 86400000).toISOString();
  for (const id of ["K-LONE-TRADED", "K-LONE-QUIET"]) await sql.query(`insert into bets (venue, id, event_id, event, outcome, closes_at) values ('kalshi', $1, $1, 'Q', 'Yes', $2)`, [id, soon]);
  const { writeBetRules } = await import("./bets.server.ts");
  const rows = [
    { venue: "kalshi", id: "K-LONE-TRADED", matchKey: "", rules: "If X happens, then the market resolves to Yes.", volumeDay: 120 },
    { venue: "kalshi", id: "K-LONE-QUIET", matchKey: "", rules: "If Y happens, then the market resolves to Yes.", volumeDay: 0 },
  ];
  assert.equal(await writeBetRules(sql, rows), 1);
  assert.equal(await writeBetRules(sql, rows), 0, "the same rule is not written again");
  assert.equal(await writeBetRules(sql, [{ ...rows[0], rules: "If X happens by Friday, then the market resolves to Yes." }]), 1);
  assert.deepEqual(((await sql.query(`select id from bet_rules`)) as Array<{ id: string }>).map((r) => r.id), ["K-LONE-TRADED"]);
});

test("the parse keeps a rule for a one-exchange bet traded in the last day (Kalshi and Polymarket)", async () => {
  const { fromKalshi, fromPolymarket } = await import("./bets.ts");
  const closes = new Date(Date.now() + 5 * 86400000).toISOString();
  const [k] = fromKalshi({ event_ticker: "KXNBAGAME-26DEC13LACSAS", series_ticker: "KXNBAGAME", title: "Los Angeles C vs San Antonio", mutually_exclusive: true, markets: [{ ticker: "KXNBAGAME-26DEC13LACSAS-LAC", yes_sub_title: "Los Angeles C", yes_bid_dollars: "0.45", yes_ask_dollars: "0.47", last_price_dollars: "0.46", volume_24h_fp: "900", volume_fp: "900", status: "active", close_time: closes, rules_primary: "If Los Angeles C wins the game, then the market resolves to Yes." }] } as never);
  assert.equal(k.rules, "If Los Angeles C wins the game, then the market resolves to Yes.");
  const [p] = fromPolymarket({ id: "9", title: "Lakers vs. Celtics", slug: "lal-bos", endDate: closes, markets: [{ id: "91", question: "Lakers vs. Celtics", outcomes: "[\"Lakers\",\"Celtics\"]", outcomePrices: "[\"0.5\",\"0.5\"]", bestBid: 0.49, bestAsk: 0.51, volume24hr: 5000, volume: 9000, endDate: closes, active: true, closed: false, description: "This market resolves to Lakers if the Lakers win." }] } as never);
  assert.ok(p, "the fixture is read as a bet");
  assert.equal(p.rules, "This market resolves to Lakers if the Lakers win.");
});

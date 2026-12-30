// kpm4: what a visitor needs before trusting a bet, read from the listing's own rules.
//   node --experimental-strip-types --test src/lib/bet-terms.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { asTerms, clashes, kalshiTerms, pairDifferences, polymarketTerms, sentencesOf, startIn, storedTerms, tidySource } from "./bet-terms.ts";
import { closeIsStart, moneyLine, termLines } from "./plain/bet-terms-words.ts";
import { sameSource } from "./best-price.ts";

// 421 rules as the site stored them on 2026-12-30 (both exchanges, one per series and shape of label), each with what the
// reading found and a person checked: [venue, question, outcome, stored rule, clash kinds, source, a deciding sentence found].
type Case = [string, string, string, string, string, string, boolean];
const CORPUS = JSON.parse(readFileSync(new URL("../../data/fixtures/kpm4-rule-corpus.json", import.meta.url), "utf8")) as Case[];

test("corpus: the source, the deciding sentence and the clash of name and rule on 421 real stored rules", () => {
  assert.ok(CORPUS.length >= 300);
  const wrong: string[] = [];
  for (const [venue, event, outcome, rule, kinds, by, must] of CORPUS) {
    const t = storedTerms(venue, rule, null);
    const got = [clashes({ event, outcome }, t).map((c) => c.kind).join("+"), t?.by ?? "", !!t?.must];
    if (got.join("|") !== [kinds, by, must].join("|")) wrong.push(`${outcome} / ${rule.slice(0, 80)}: ${got.join("|")} not ${[kinds, by, must].join("|")}`);
  }
  assert.deepEqual(wrong, []);
});

test("a name that lets the number itself win, over a rule that needs more, is marked; the same edge in other words is not", () => {
  const edge = (outcome: string, rule: string) => clashes({ event: "Q", outcome }, storedTerms("kalshi", rule, null)).length;
  assert.equal(edge("3,500 or above", "If the close price for Gold is above 3500 USD/t.oz, then the market resolves to Yes."), 1);
  assert.equal(edge("Above 5%", "If the rate is at least 5%, then the market resolves to Yes."), 1);
  for (const [o, r] of [
    ["$46,250 or above", "If the average is above 46249.99 at 5 PM EST, then the market resolves to Yes."],
    ["66° or below", "If the maximum temperature is less than 67° fahrenheit, then the market resolves to Yes."],
    ["At least 130", "If the President signs above 129 bills into law, then the market resolves to Yes."],
    ["Above 1.75 million", "If Tesla Inc. reports Above 1750000.0 total deliveries in 2026, then the market resolves to Yes."],
    ["Boston wins by 7+ points", "If Boston wins the game by 7 or more points, then the market resolves to Yes."],
    ["Above $72.50", "If the price is ever above $ 72.50, then the market resolves to Yes."],
  ])
    assert.equal(edge(o, r), 0, o);
});

test("dates: the day before 'before' is the same last day; a year apart is not", () => {
  const n = (event: string, outcome: string, must: string) => clashes({ event, outcome }, { must }).filter((c) => c.kind === "date").length;
  assert.equal(n("Banned from trading? (Before Jan 21, 2029)", "Before Jan 1, 2028", "If a ban becomes law by December 31, 2027, then the market resolves to Yes."), 0);
  assert.equal(n("Trump out? (Before January 20, 2029)", "Before 2028", "If Donald Trump leaves office before January 1, 2028 (ET), then the market resolves to Yes."), 0);
  assert.equal(n("Out by...?", "by March 31, 2027", "This market will resolve to Yes if it happens by December 31, 2027, 11:59 PM ET."), 1);
});

// Wording in the shape of a Kalshi game listing; the second rule text is not among the rows stored before this change.
const GAME = {
  rules_primary: "If Baltimore wins the Baltimore vs Cincinnati Pro Football game originally scheduled for Dec 31, 2026, then the market resolves to Yes.",
  rules_secondary: "If this game is postponed, the market will remain open and close after the rescheduled game has finished (within two weeks). If the game is cancelled, the market will resolve to a fair market price. If the game ends in a tie, the market resolves to 50-50.",
  can_close_early: true, early_close_condition: "This market will close and expire early if the event occurs.",
  expected_expiration_time: "2027-01-01T04:00:00Z", latest_expiration_time: "2027-01-14T04:00:00Z", settlement_timer_seconds: 300,
};

test("a listing's tie, called-off, early-close and part-payout sentences are copied, and its times kept", () => {
  const t = kalshiTerms(GAME)!;
  assert.equal(t.must, GAME.rules_primary);
  assert.equal(t.tie, "If the game ends in a tie, the market resolves to 50-50.");
  assert.match(t.off!, /^If this game is postponed/);
  assert.match(t.part!, /fair market price/);
  assert.equal(t.early, GAME.early_close_condition);
  assert.deepEqual([t.can, t.due, t.last, t.wait], [true, "2027-01-01T04:00:00.000Z", "2027-01-14T04:00:00.000Z", 300]);
  assert.equal(kalshiTerms({ rules_primary: GAME.rules_primary, rules_secondary: "If this game is postponed, the market will remain open and close after the rescheduled game." })!.early, undefined, "staying open is not closing early");
  assert.equal(kalshiTerms({}), null);
  assert.deepEqual(asTerms(JSON.stringify(t)), t);
  assert.equal(asTerms({ ...t, v: 0 }), null, "terms of another reading are read again");
});

test("the lines name every point the rules do not cover, and say the money waits after the close", () => {
  const t = kalshiTerms(GAME)!;
  const { lines, unsaid } = termLines(t);
  assert.ok(lines.some((l) => l.name === "A tie" && l.quoted));
  assert.deepEqual(unsaid, ["who decides, or from which source", "a figure that is missing, late or changed later"]);
  const money = moneyLine("kalshi", t, "2027-01-01T02:00:00Z");
  assert.match(money, /Trading stops by Dec 31, 2026, 9:00 PM ET\. Kalshi expects the result by Dec 31, 2026, 11:00 PM ET\. It allows itself until Jan 13, 2027, 11:00 PM ET\. Then 5 minutes pass/);
  assert.match(moneyLine("polymarket", null, null), /do not say/);
  assert.equal(termLines({ v: 1 }).lines.length, 0);
});

test("Polymarket: background is not the rule, and a stated end that is the game's start is called that", () => {
  const t = polymarketTerms({ description: "This market refers to the cricket match between Perth Scorchers and Sydney Thunder, originally scheduled for Wednesday, December 30, 2026 at 3:15 AM ET (as of creation of the first market related to the event). This market will resolve to \"Perth Scorchers\" if Perth Scorchers is the official winner of the match. Otherwise, No. The primary resolution source for this market is official information from the BBL.", resolutionSource: "" })!;
  assert.match(t.must!, /^This market will resolve to "Perth Scorchers"/);
  assert.equal(t.by, "BBL");
  assert.equal(t.starts, "2026-12-30T08:15:00.000Z");
  assert.equal(closeIsStart("polymarket", t, "2026-12-30T08:15:00Z"), true);
  assert.equal(closeIsStart("polymarket", t, "2027-01-06T08:15:00Z"), false);
  assert.match(moneyLine("polymarket", t, "2026-12-30T08:15:00Z"), /when the event starts, not when trading/);
  assert.equal(startIn("originally scheduled for July 4, 2026 at 12:30 PM ET"), "2026-07-04T16:30:00.000Z");
  assert.deepEqual(sentencesOf("The U.S. Senate votes on Dec. 13 in St. Louis. Otherwise No."), ["The U.S. Senate votes on Dec. 13 in St. Louis.", "Otherwise No."]);
});

test("a source's name loses the words that follow it; rules and link stores are no source", () => {
  for (const [raw, want] of [["IMF PortWatch is above 190 from Dec 28", "IMF PortWatch"], ["Flashscore may be used", "Flashscore"], ["Bureau of Labor Statistics)", "Bureau of Labor Statistics"], ["NFL rules", ""], ["polymarket-upload.s3.us-east-2.amazonaws.com", ""], ["the Associated Press", "Associated Press"]]) assert.equal(tidySource(raw), want, raw);
});

test("two matched rules: a different source, last day, deciding fact and close are each named; nothing seen is an empty list", () => {
  const side = (venue: string, rule: string, closesAt: string) => ({ terms: storedTerms(venue, rule, null), closesAt });
  const same = side("kalshi", "If X wins and accepts the nomination, then the market resolves to Yes.", "2028-11-07T15:00:00Z");
  assert.deepEqual(pairDifferences(same, side("polymarket", "This market will resolve to Yes if X wins and accepts the nomination.", "2028-11-07T12:00:00Z"), sameSource), []);
  const d = pairDifferences(
    side("kalshi", "If X is the next person inaugurated as President by January 20, 2029, according to the White House, then the market resolves to Yes.", "2029-11-07T15:00:00Z"),
    side("polymarket", "This market will resolve to Yes if X is elected President by November 7, 2028, according to the Associated Press.", "2028-11-07T12:00:00Z"), sameSource);
  assert.equal(d.length, 4, d.join(" "));
  assert.match(d.join(" "), /White House.*Associated Press.*Jan 20, 2029.*Nov 7, 2028.*taking office.*winning the election.*Kalshi's stated close is 365 days later/);
});

test("stored: the terms are written beside the rule, only when changed, and the board marks both kinds of difference", async () => {
  const { aliasImports, migratedDb } = await import("./test-pglite.ts");
  aliasImports();
  const sql = await migratedDb();
  const day = (n: number) => new Date(Date.now() + n * 86400000).toISOString();
  const add = (venue: string, id: string, outcome: string, key: string, closes: string) => sql.query(`insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, volume_day, volume, closes_at, url, match_key, seen_at) values ($1, $2, $2, 'Gold at year end', $3, 'Economics', 0.5, 0.49, 0.51, 5000, 0, $5, 'https://x', $4, now())`, [venue, id, outcome, key, closes]);
  await add("kalshi", "KXG-1", "3,500 or above", "gold|3500", day(20));
  await add("polymarket", "77", "3,500 or above", "gold|3500", day(5));
  const { writeBetRules } = await import("./bets.server.ts");
  const kalshi = { rules_primary: "If the close price of Gold is above 3500 USD, then the market resolves to Yes.", settlement_timer_seconds: 60 };
  const rows = [
    { venue: "kalshi", id: "KXG-1", matchKey: "gold|3500", rules: kalshi.rules_primary, terms: kalshiTerms(kalshi)!, volumeDay: 5000 },
    { venue: "polymarket", id: "77", matchKey: "gold|3500", rules: "Gold is a metal.", terms: polymarketTerms({ description: "Gold is a metal. This market will resolve to Yes if gold is 3,500 or higher." })!, volumeDay: 5000 },
  ];
  assert.equal(await writeBetRules(sql, rows), 2);
  assert.equal(await writeBetRules(sql, rows), 0, "the same terms are not written again");
  const { marketBoard } = await import("./bets-board.server.ts");
  const row = (await marketBoard(sql, { venue: "kalshi" })).rows.find((r) => r.id === "KXG-1")!;
  assert.equal(row.clash?.length, 1);
  assert.match(row.pairDiff!.join(" "), /Kalshi's stated close is 15 days later/);
  const { ruleTermsCount } = await import("./bet-terms.server.ts");
  const c = await ruleTermsCount(sql);
  assert.deepEqual([c.venues.kalshi.kept, c.venues.kalshi.says.wait, c.venues.kalshi.clash.edge, c.pairs, c.pairsDiffering], [1, 1, 1, 1, 1]);
  // Before migration 0372 is applied the rule is still written and still read.
  await sql.query(`alter table bet_rules drop column terms`);
  assert.equal(await writeBetRules(sql, [{ ...rows[0], rules: kalshi.rules_primary + " More." }]), 1);
  assert.equal((await ruleTermsCount(sql)).venues.kalshi.kept, 0);
});

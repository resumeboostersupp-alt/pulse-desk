// kpm177: what is found, what is kept, and what may be called silent. The first sentences below are real stored ones of late December
// 2026; the second texts (a move, a call-off, a player) are written for the test, since no copy we hold has them.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fromKalshi, fromPolymarket } from "../bets.ts";
import { clashes, kalshiTerms, pairParts, polymarketTerms, sentencesOf } from "../bet-terms.ts";
import { ruleLine, type HeldRule } from "../card20/rules.ts";
import { hardWords } from "../kpm157/words.ts";
import { termLines, type Terms } from "../plain/bet-terms-words.ts";
import { namesOf } from "../plain/rule-points.ts";
import { pairLine } from "./pair.ts";
import { cardGame, KEEP, near, withoutPoints, withPoints } from "./points.ts";

const MUST = "If the Bears win the Foxes vs Bears hockey game originally scheduled for Jan 10, 2030, then the market resolves to Yes.";
const MOVED = "If this game is postponed, the market will remain open and close after the rescheduled game has finished (within two weeks).";
const OFF = "If the game is cancelled, the market will resolve to a fair market price.";
const START = "If the game is canceled, does not start by Friday, January 1, 2027, 11:59 PM ET, or is abandoned with no official result by that time, this market will resolve 50-50.";
const raw = { rules_primary: MUST, rules_secondary: `${MOVED} If the game is cancelled after it began, the leader is paid. Overtime and shootouts count.` };
const terms = kalshiTerms(raw)!;

test("the point a real sentence is about; a main draw is no tie, a game that does not start is no missing player", () => {
  const is = (s: string) => namesOf(s).join("+");
  assert.equal(is("This market refers to the tennis match between Anya Arora and Alyssa Reguer in the W35 Pune, Main Draw, originally scheduled for December 30, 2026 at 1:30AM ET."), "");
  assert.equal(is("This market will resolve based on the final score of the SS Lazio vs. FC Internazionale Milano match, considering only the result at the end of 90 minutes plus stoppage time."), "over");
  assert.equal(is("If the match ends in a draw, this market will resolve to \"Yes\"."), "tie");
  assert.equal(is(START), "moved+off");
  assert.equal(is("If marijuana is rescheduled from Schedule I to a lower drug schedule under the Controlled Substances Act after Issuance and before Jan 20, 2029 (ET), then the market resolves to Yes."), "");
  assert.equal(is("If the Collatz conjecture is resolved in or before Dec 31, 2027 and that resolution has not been retracted, withdrawn, repudiated, or rescinded prior to the Expiration time, then the market resolves to Yes."), "");
  assert.equal(is("If Ashley Moody wins the nomination for the Republican Party to contest the 2028 Class III Florida Senate seat, then the market resolves to Yes."), "");
  assert.equal(is("If the player does not play in the game, the market resolves to a fair market price."), "out");
  assert.equal(is("If Ann Example does not play in the game, the market resolves to No."), "out");
  assert.equal(is("If the match will not be played or does not occur, it settles at the last price."), "moved");
  assert.equal(is(MUST), "");
});

test("over the real corpus: kpm4's terms stay word for word, and what is added is a sentence of the rule", () => {
  const corpus = JSON.parse(readFileSync(new URL("../../../data/fixtures/kpm4-rule-corpus.json", import.meta.url), "utf8")) as string[][];
  let seen = 0;
  for (const row of corpus) for (const rule of row.filter((x) => typeof x === "string" && x.length > 60)) for (const t of [kalshiTerms({ rules_primary: rule }), polymarketTerms({ description: rule })]) {
    assert.ok(t);
    const w = withPoints(t, rule);
    assert.deepEqual(withoutPoints(w), t);
    assert.equal(w.all, true);
    for (const s of w.more ?? []) assert.ok(rule.replace(/\s+/g, " ").includes(s) && namesOf(s).length > 0);
    const side = (x: Terms) => ({ terms: x, closesAt: null, event: "", outcome: "Above 3" });
    assert.deepEqual(pairParts(side(w), side(w), () => true), pairParts(side(t), side(t), () => true));
    assert.deepEqual(clashes({ event: "", outcome: "Above 3" }, w), clashes({ event: "", outcome: "Above 3" }, t));
    seen += 1;
  }
  assert.ok(seen >= 600, String(seen));
});

test("every sentence on the five points is held, or the rule is not called whole", () => {
  assert.equal(terms.off, MOVED);
  const w = withPoints(terms, `${raw.rules_primary} ${raw.rules_secondary}`);
  assert.deepEqual(w.more, ["If the game is cancelled after it began, the leader is paid.", "Overtime and shootouts count."]);
  assert.equal(w.all, true);
  const long = `If the game is cancelled ${"or so ".repeat(100)}the market stays open.`;
  assert.ok(long.length > KEEP.sentence);
  assert.equal(withPoints(terms, `${MUST} ${long}`).all, undefined);
  const many = Array.from({ length: 9 }, (_, i) => `If the game is cancelled on day ${i + 1}, it stays open.`).join(" "), m = withPoints(terms, many);
  assert.deepEqual([m.more?.length, m.all], [KEEP.sentences, undefined]);
  assert.deepEqual(withPoints(terms, ""), terms);
});

test("a rule is called silent only where all of it was read; a rule we cut says so", () => {
  const line = (h: HeldRule | undefined, venue = "kalshi", kind: "game" | "coin" | "weather" = "game") => ruleLine(kind, venue, h, true);
  const whole = withPoints(kalshiTerms({ rules_primary: MUST, rules_secondary: `${MOVED} ${OFF}` })!, `${MUST} ${MOVED} ${OFF}`);
  assert.equal(line({ rule: MUST, terms: whole }), "Moved to another day: the bet stays open until the game has been played, within two weeks. Called off for good: a share pays what the exchange calls a fair price. That can be less than you paid. We read all of the rule shown with this bet on Kalshi. We found nothing in it on overtime or a tie. The full terms on Kalshi may say more.");
  assert.equal(line({ rule: MUST, terms: null }), "We have only the start of this rule. That part says nothing on overtime, a tie, a move to another day or a game called off. Read the full rule on the bet's own page on Kalshi first.");
  assert.match(line({ rule: MUST, terms: withoutPoints(whole) }), /We have only a part of this rule\. That part says nothing on overtime or a tie\./);
  // The second sentence on a point is told too, not the first alone.
  const two = line({ rule: MUST, terms: withPoints(terms, `${raw.rules_primary} ${raw.rules_secondary}`) });
  for (const part of [/within two weeks\./, /“If the game is cancelled after it began, the leader is paid\.”/, /“Overtime and shootouts count\.”/, /nothing in it on a tie\./]) assert.match(two, part);
  const soccer = "If Arsenal wins the Fulham vs Arsenal professional EPL soccer game originally scheduled for Dec 30, 2026 after 90 minutes plus stoppage time (does not include extra time or penalties), then the market resolves to Yes.";
  assert.match(line({ rule: soccer, terms: null }), /^Extra time: it does not count\. Only the 90 minutes and the time added to them do\. We have only the start/);
  assert.match(line({ rule: MUST, terms: withPoints(polymarketTerms({ description: START })!, START) }, "polymarket"), /^Moved to another day, called off for good: the rule says “If the game is canceled/);
  assert.match(line({ rule: MUST, terms: whole }, "kalshi", "coin"), /^We read all of the rule .* nothing in it on a missing price\. The full terms on Kalshi may say more\.$/);
  assert.match(line({ rule: MUST, terms: null }, "kalshi", "weather"), /^We have only the start of this rule\. .* a report that is late or changed\./);
  assert.match(line(undefined), /^We hold no rule from Kalshi/);
  for (const h of [{ rule: MUST, terms: whole }, { rule: MUST, terms: null }]) assert.deepEqual(hardWords(line(h)), []);
  // A sentence cut short by us gives way to the same one held whole.
  assert.doesNotMatch(line({ rule: `${MUST} If the game is cancelled, the market…`, terms: whole }), /market…/);
});

test("an opened bet: added lines and silences only with this round's fields; without them, as before", () => {
  const must = "If Ann Example records 20+ points in the Foxes vs Bears Pro Basketball game originally scheduled for Dec 30, 2026, then the market resolves to Yes.";
  const t = kalshiTerms({ rules_primary: must, rules_secondary: MOVED })!, was = termLines(t), now = termLines(withPoints(t, `${must} ${MOVED}`));
  assert.deepEqual(now.lines, was.lines);
  assert.deepEqual(now.unsaid, [...was.unsaid, "overtime", "a game called off for good", "a player who does not play"]);
  const said = termLines(withPoints(t, `${must} ${MOVED} If the player does not play, the market resolves to No.`));
  assert.deepEqual(said.lines.at(-1), { name: "Someone who does not play", text: "If the player does not play, the market resolves to No.", quoted: true });
  assert.ok(!said.unsaid.includes("a player who does not play"));
  const vote = kalshiTerms({ rules_primary: "If Alice wins the election, then the market resolves to Yes." })!;
  assert.deepEqual(termLines(withPoints(vote, vote.must!)), termLines(vote), "an election is not asked about overtime");
});

test("two bets on two sites: what each rule holds on a call-off, and that nothing is known where nothing is held", () => {
  const k = { venue: "kalshi", held: { rule: MUST, terms: kalshiTerms({ rules_primary: MUST, rules_secondary: `${MOVED} ${OFF}` }) } }, p = { venue: "polymarket", held: { rule: START, terms: polymarketTerms({ description: START }) } };
  const line = pairLine([k, p]);
  assert.match(line, /^These are two bets\. Each site pays by its own rule\. Kalshi's rule: Moved to another day: .* Called off for good: a share pays what the exchange calls a fair price\./);
  assert.match(line, /Polymarket's rule: “If the game is canceled.*50-50\.” \(50-50: a share pays 50¢, on both sides\.\)/);
  assert.match(pairLine([{ venue: "kalshi", held: undefined }, { venue: "polymarket", held: { rule: "It resolves to Yes if A wins.", terms: null } }]), /We hold no rule from Kalshi for this bet\. Polymarket's rule: we have only the start, and that part does not say\./);
  assert.match(pairLine([{ venue: "kalshi", held: { rule: MUST, terms: kalshiTerms({ rules_primary: MUST }) } }, p]), /Kalshi's rule: we read all that is shown with this bet and found nothing on it\./);
  assert.deepEqual(hardWords(pairLine([k, k])), []);
});

test("only games a card can be about, from eight days before; the parse is the same without the switch", () => {
  const g = (id: string, url = "") => cardGame({ venue: url ? "polymarket" : "kalshi", id, url });
  assert.deepEqual([g("KXNHLGAME-X-A"), g("KXNBASPREAD-X-A"), g("KXNCAAFTEAMTOTAL-X-A"), g("KXNBAPTS-X-A"), g("KXEPLGAME-X-A"), g("1", "https://polymarket.com/event/nba-a-b-2030-01-10"), g("2", "https://polymarket.com/event/who-wins")], [true, true, false, false, false, true, false]);
  const now = Date.parse("2030-01-09T00:00:00Z"), at = (days: number) => new Date(now + days * 86_400_000).toISOString();
  assert.deepEqual([near({ v: 1, due: at(2) }, at(20), now), near({ v: 1 }, at(20), now), near({ v: 1 }, null, now)], [true, false, false]);
  const event = { event_ticker: "KXNHLGAME-30JAN10BEAFOX", series_ticker: "KXNHLGAME", title: "Bears vs Foxes", markets: [{ ...raw, ticker: "KXNHLGAME-30JAN10BEAFOX-BEA", status: "active", yes_sub_title: "Bears", yes_bid_dollars: "0.40", yes_ask_dollars: "0.42", volume_24h_fp: "10", close_time: at(2) }] };
  const off = fromKalshi(event), on = fromKalshi(event, now);
  assert.deepEqual(on.map((b) => ({ ...b, terms: withoutPoints(b.terms ?? null) })), off);
  assert.equal(on[0]?.terms?.all, true);
  assert.equal(on[0]?.rules, off[0]?.rules);
  const poly = { id: 7, slug: "nhl-bea-fox-2030-01-10", title: "Bears vs. Foxes", markets: [{ id: 8, question: "Bears vs. Foxes", outcomes: ["Bears", "Foxes"], outcomePrices: ["0.4", "0.6"], bestBid: 0.4, bestAsk: 0.42, volume24hr: 5, endDate: at(1), description: `This market refers to the NHL game. ${START}` }] };
  assert.equal(fromPolymarket(poly, now)[0]?.terms?.all, true);
  assert.equal(fromPolymarket(poly)[0]?.terms?.all, undefined);
  assert.ok(sentencesOf(START).length === 1);
});

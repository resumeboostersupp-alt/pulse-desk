// Matcher version 6 (betsnext 2026-12-14, betsread2 items 4-6): written from the wrong stories version 5 still showed on
// the fresh popular set (data/fixtures/betsread-popular-b.json, so that set is now IN SAMPLE for version 6) and from the
// two kinds of question that read nothing (country leaders called "not news"; a rate decision more than 35 days out).
//   node --experimental-strip-types --test src/lib/bet-media/popular-v6.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { matchHeadline, profileOf, MATCH_VERSION } from "./relevance.ts";
import { scorePopular, type PopularFile } from "./popular-eval.ts";

const read = (f: string) => JSON.parse(readFileSync(new URL(`../../../data/fixtures/${f}`, import.meta.url), "utf8")) as PopularFile;
const NOW = Date.parse("2026-12-14T01:38:51Z");
const ev = (title: string, subject: string, outcomes: string[], closesAt: string, eventId = "") => ({ title, subject, closesAt, eventId, outcomes: outcomes.map((label, i) => ({ id: String(i), label })) });
const at = (iso: string) => Date.parse(iso);

test("version 6 on both popular sets: no relevant story dropped, fewer wrong ones kept (in sample for both)", () => {
  assert.equal(MATCH_VERSION, 6);
  const a = scorePopular(read("betsread-popular-a.json"));
  const b = scorePopular(read("betsread-popular-b.json"));
  assert.equal(a.dropped.relevant, 0, "set a: a relevant story dropped");
  assert.equal(b.dropped.relevant, 0, "set b: a relevant story dropped");
  // Version 5 on set b: kept 247, 226 relevant (0.915). The 12 wrong ones left: 11 date-window pairs (see the next test)
  // and one football story that names no sport ("Vanderbilt Can End A 28-Year SEC National Championship Drought").
  assert.deepEqual([b.kept, b.keptRelevant], [238, 226]);
  assert.ok(b.precisionAfter >= 0.95, `set b precision ${b.precisionAfter}`);
  assert.ok(a.precisionAfter >= 0.99, `set a precision ${a.precisionAfter}`);
});

test("the one-day and one-week price windows are version 5's: the two labelled sets disagree, so neither rule moves", () => {
  const close = "2026-12-14T22:00:00Z";
  const btc = profileOf(ev("BTC price on Dec 14, 2026 at 5pm EST? (On Dec 14, 2026 at 5pm EST)", "Crypto", ["$45,000 or above"], close));
  // Set b calls this wrong (four days before Dec 14); betsmedia-eval.json calls the same kind of story relevant.
  assert.ok(matchHeadline(btc, "Bitcoin falls back to $49,000 ahead of U.S. CPI inflation report", at("2026-12-10T12:00:00Z"), NOW, close));
});

test("season questions: another sport named outright, an award push, a feud, a cup final, students", () => {
  const cbb = profileOf(ev("Men's 2027 College Basketball Champion (2026-27 Season)", "Sports", ["Kentucky", "Wisconsin", "Nebraska", "Duke"], "2027-04-27T03:00:00Z"));
  assert.equal(matchHeadline(cbb, "Kentucky Volleyball sweeps Purdue and now faces Wisconsin in a Final Four rematch", at("2026-12-12T12:00:00Z"), NOW, "2027-04-27T03:00:00Z", 30), null);
  assert.equal(matchHeadline(cbb, "No. 2 Wisconsin volleyball vs. Kentucky: Live NCAA Tournament updates", at("2026-12-13T12:00:00Z"), NOW, "2027-04-27T03:00:00Z", 30), null);
  assert.ok(matchHeadline(cbb, "Duke basketball climbs to No. 1 seed in latest NCAA Tournament bracket projection", at("2026-12-13T12:00:00Z"), NOW, "2027-04-27T03:00:00Z", 30), "its own sport named still reads");
  const nfl = profileOf(ev("Pro Football Champion (2026-27)", "Sports", ["Chicago", "Pittsburgh", "Buffalo"], "2027-02-13T23:30:00Z", "KXSB-27"));
  assert.equal(matchHeadline(nfl, "Bears DT Jeffery Simmons Focused on Super Bowl Amid DPOY Push", at("2026-12-11T12:00:00Z"), NOW, "2027-02-13T23:30:00Z", 30), null);
  assert.equal(matchHeadline(nfl, "Ex-Steelers CB Joey Porter Jr. Called Out by 2-Time Super Bowl Champion", at("2026-12-10T12:00:00Z"), NOW, "2027-02-13T23:30:00Z", 30), null);
  const nba = profileOf(ev("2027 Pro Basketball Champion (2026-27)", "Sports", ["San Antonio", "Boston"], "2027-07-30T03:59:00Z", "KXNBA-27"));
  assert.equal(matchHeadline(nba, "Wemby seeks first NBA title as Spurs face Boston in Cup final", at("2026-12-09T12:00:00Z"), NOW, "2027-07-30T03:59:00Z", 30), null);
  const cfb = profileOf(ev("College Football National Championship Winner (2026-27)", "Sports", ["BYU", "Indiana"], "2027-02-23T03:00:00Z"));
  assert.equal(matchHeadline(cfb, "BYU apologizes to students after CFP ticket glitch led to honor code threat", at("2026-12-10T12:00:00Z"), NOW, "2027-02-23T03:00:00Z", 30), null);
});

test("a country's leader is a news question: the headline names an outcome and the leadership", () => {
  const ven = profileOf(ev("Venezuela leader end of 2026?", "Politics", ["Nicolás Maduro", "María Corina Machado", "Edmundo González"], "2026-12-31T23:59:00Z"));
  assert.equal(ven.none, null, String(ven.none));
  assert.ok(matchHeadline(ven, "Maduro tightens grip on power as US pressure mounts", at("2026-12-12T12:00:00Z"), NOW, "2026-12-31T23:59:00Z", 30));
  assert.ok(matchHeadline(ven, "Machado says Venezuela's transition will come within weeks", at("2026-12-12T12:00:00Z"), NOW, "2026-12-31T23:59:00Z", 30));
  assert.equal(matchHeadline(ven, "Maduro's son appears at baseball game in Caracas", at("2026-12-12T12:00:00Z"), NOW, "2026-12-31T23:59:00Z", 30), null, "an outcome named with no word of the leadership");
  const iran = profileOf(ev("Iran leader end of 2026?", "Politics", ["Ali Khamenei", "Mojtaba Khamenei"], "2026-12-31T23:59:00Z"));
  assert.equal(iran.none, null);
  assert.ok(matchHeadline(iran, "Iran's Khamenei faces succession talk in Tehran", at("2026-12-12T12:00:00Z"), NOW, "2026-12-31T23:59:00Z", 30));
});

test("a rate decision more than 35 days out reads stories that name its month (up to 60 days before)", () => {
  const close = "2027-01-27T19:00:00Z";
  const jan = profileOf(ev("Fed Decision in January?", "Economy", ["25 bps increase", "No change", "25 bps decrease"], close));
  assert.ok(matchHeadline(jan, "Fed signals it could hold rates steady in January after December hike", at("2026-12-12T12:00:00Z"), NOW, close, 60));
  assert.equal(matchHeadline(jan, "Fed raises interest rates by a quarter point", at("2026-12-10T19:00:00Z"), NOW, close, 60), null, "December's own decision is not January's");
  const dec = profileOf(ev("Fed Decision in December?", "Economy", ["25 bps increase"], "2026-12-10T19:00:00Z"));
  assert.ok(matchHeadline(dec, "Fed raises interest rates by a quarter point", at("2026-12-10T19:30:00Z"), Date.parse("2026-12-10T20:00:00Z"), "2026-12-10T19:00:00Z", 30), "unchanged inside 35 days");
});

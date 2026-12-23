// Matcher version 4 (betsmedia4): what it adds is checked on a labelled set of the pairs it newly shows, and what it
// keeps is checked on the 300 live pairs of 2026-12-12. node --experimental-strip-types --test src/lib/bet-media/recall-v4.test.ts
import "../../../scripts/no-real-fetch.mjs"; // audit16: no request leaves the machine (scripts/fetch-guard.test.mjs)
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { matchHeadline, profileOf, MATCH_VERSION } from "./relevance.ts";
import { leagueOf, gameSides } from "./teams.ts";
import { searchQueryFor } from "./search.server.ts";

type Pair = { card: string; title: string; outlet: string; at: string; kind: string; relevant: 0 | 1 };
type Card = { key: string; eventId: string; title: string; subject: string; closesAt: string | null; outcomes: Array<{ id: string; label: string }> };
const f = JSON.parse(readFileSync(new URL("../../../data/fixtures/betsmedia4-recall.json", import.meta.url), "utf8")) as { readAt: string; cards: Card[]; pairs: Pair[] };

test("version 4's new pairs: at least 0.8 relevant among what it still shows (79 labelled, in sample)", () => {
  // Version 5 (betsread) keeps every one of these as version 4 did.
  assert.ok(MATCH_VERSION >= 4);
  assert.equal(f.pairs.length, 79);
  const cards = new Map(f.cards.map((c) => [c.key, c]));
  const now = Date.parse(f.readAt);
  let kept = 0;
  let right = 0;
  for (const p of f.pairs) {
    const c = cards.get(p.card)!;
    if (!matchHeadline(profileOf(c), p.title, Date.parse(p.at), now, c.closesAt, 30)) continue;
    kept++;
    right += p.relevant;
  }
  // Version 6 (betsnext) drops two more wrong ones (46 kept under version 5).
  assert.deepEqual([kept, right], [44, 42]);
  assert.ok(right / kept >= 0.8, `precision ${right / kept}`);
});

test("games: the exchange's own city spelling and the event id's league name both teams", () => {
  assert.equal(leagueOf("KXNFLGAME-26DEC13HOUCHI", "Houston vs Chicago"), "NFL");
  assert.equal(leagueOf("", "Pro Basketball Eastern Conference Champion"), "NBA");
  assert.equal(gameSides("Houston", "Chicago"), null, "two leagues fit");
  assert.equal(gameSides("Houston", "Chicago", "NFL")?.a.team.nick, "Texans");
  const e = { title: "Los Angeles C vs Las Vegas (LAC vs LV (Dec 13))", subject: "Sports", closesAt: "2026-12-14T04:00:00Z", eventId: "KXNFLGAME-26DEC13LACLV", outcomes: [{ id: "a", label: "Los Angeles C" }] };
  const p = profileOf(e);
  assert.deepEqual(p.entities.map((x) => x.alts[0]), ["chargers", "las vegas"]);
  assert.ok(!p.entities[0].alts.includes("los angeles"), "a shared city alone names no team");
  assert.equal(searchQueryFor(e), `"los angeles chargers" AND "raiders"`);
  assert.ok(matchHeadline(p, "The Raiders should beat the Chargers. That's exactly why this game matters", Date.parse("2026-12-12T12:00:00Z"), Date.parse("2026-12-13T12:00:00Z"), e.closesAt));
});

test("new kinds: season races, conflicts, topics, macro data; each needs its subject and its own question words", () => {
  const now = Date.parse("2026-12-14T00:00:00Z");
  const at = now - 86400_000;
  const ev = (title: string, subject: string, outcomes: string[], eventId = "") => ({ title, subject, closesAt: "2027-06-30T00:00:00Z", eventId, outcomes: outcomes.map((label, i) => ({ id: String(i), label })) });
  const div = profileOf(ev("NFC North Division Winner (2026-27)", "Sports", ["Chicago", "Green Bay"], "KXNFLNFCNORTH-27"));
  assert.equal(div.kind, "season");
  assert.ok(matchHeadline(div, "Bears 29, Dolphins 23: Bears hold onto division lead after ugly win", at, now, null));
  assert.equal(matchHeadline(div, "Bears HC breaks silence on surprising release during playoff push", at, now, null), null);
  const cbb = profileOf(ev("Men's Round of 16 Qualifiers (2027 Round of 16)", "Sports", ["Indiana", "Kentucky"]));
  assert.equal(matchHeadline(cbb, "Indiana's CFP opener at BYU comes with a painful reminder", at, now, null), null, "a football story on a basketball question");
  const war = profileOf(ev("Russia x Ukraine Ceasefire by...?", "Politics", ["December 31"]));
  assert.equal(war.kind, "conflict");
  assert.ok(matchHeadline(war, "Ukraine and Russia agree to talks on a ceasefire in Geneva", at, now, null));
  assert.equal(matchHeadline(war, "Russia's central bank holds rates", at, now, null), null);
  assert.equal(matchHeadline(war, "Ukraine trade war with Poland over grain deepens", at, now, null), null);
  const cpi = profileOf(ev("Core CPI in December (In Dec 2026)", "Economy", ["Above 0.1%"]));
  assert.equal(cpi.kind, "macro-data");
  assert.ok(matchHeadline(cpi, "Inflation holds firm at 3.7% in November", at, now, null));
  assert.equal(matchHeadline(cpi, "Bitcoin falls back to $49,000 ahead of U.S. CPI inflation report", at, now, null), null);
  const ai = profileOf(ev("AI bubble burst by...?", "Economy", ["December 31, 2026"]));
  assert.equal(ai.kind, "topic");
  assert.ok(matchHeadline(ai, "Is the AI bubble about to burst? Investors grow nervous", at, now, null));
});

test("company news: the listed company a question names, never a place, a person or a game", async () => {
  const { companiesOf } = await import("./company-news.ts");
  const of = (title: string, subject = "Economy") => companiesOf(profileOf({ title, subject, closesAt: null, outcomes: [{ id: "a", label: "Yes" }] }), subject);
  assert.deepEqual(of("Broadcom revenue in Q1 2027 (Total revenue in Q1 2027)"), ["AVGO"]);
  assert.deepEqual(of("Cisco diluted EPS in Q2 2027 (Diluted EPS in Q2 2027)"), ["CSCO"]);
  assert.deepEqual(of("Will Starbucks acquire Chipotle this year? (Starbucks - Chipotle)"), ["SBUX", "CMG"]);
  assert.deepEqual(of("Illinois nuclear electricity generation in 2026 (2026)"), []);
  assert.deepEqual(of("Will Trump bring back manufacturing? (In Q4 2028)"), []);
  assert.deepEqual(of("State of the economy at the end of 2026 (In Dec 2026)"), []);
  assert.deepEqual(of("Seattle vs Denver", "Sports"), []);
});

test("the card's coverage line and the board's column: count, newest day, and the plain few-sources line below three", async () => {
  const { coverageWords, coverageBucket, FEW_SOURCES_LINE } = await import("../plain/say-b.ts");
  const now = Date.parse("2026-12-14T15:00:00Z");
  assert.equal(coverageWords({ n: 5, days: 14, newest: "2026-12-11T14:00:00Z", nowMs: now }), "5 articles about this question in the last 14 days; newest Fri Dec 11.");
  assert.equal(coverageWords({ n: 1, days: 30, newest: "2026-12-11T14:00:00Z", nowMs: now }), `1 article about this question in the last 30 days; newest Fri Dec 11. ${FEW_SOURCES_LINE}`);
  assert.equal(coverageWords({ n: 0, days: 14, newest: null, nowMs: now }), "No articles about this question in the last 14 days. Few outside sources cover this question.");
  assert.deepEqual([0, 1, 2, 3, 5, 6, 40].map(coverageBucket), ["0", "1-2", "1-2", "3-5", "3-5", "6+", "6+"]);
});

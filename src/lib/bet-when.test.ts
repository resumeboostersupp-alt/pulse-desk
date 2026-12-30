// kpm5: what a bet tab says about when, and the rule marks on the lists that lacked them.
//   node --experimental-strip-types --test src/lib/bet-when.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createElement as h, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Sql } from "./db.ts";
import { migratedDb } from "./test-pglite.ts";
import { tsxImports } from "./test-tsx.ts";
import { stampET } from "../components/ui/bet-format.ts";
import { gameDayOf, gameStartOf, playedSql } from "./game-day.ts";
import { whenText } from "./plain/say-b.ts";
import { polymarketTerms } from "./bet-terms.ts";
import { ruleMarks } from "./rule-marks.server.ts";
import { ruleTermsCount } from "./bet-terms.server.ts";

tsxImports();
const { BetFacts } = await import("../components/ui/bet-card-line.tsx");
const { valueBoard } = await import("./bet-value.server.ts");
const { buildBest } = await import("./best-bets.server.ts");

const NOW = Date.parse("2026-12-30T14:00:00Z"); // 9:00 AM in New York
const at = (hours: number) => new Date(NOW + hours * 3600_000).toISOString();

test("a game's start is not its end, a passed close says so, and a date in a ticker is not always a game", () => {
  const poly = (closesAt: string, starts = false) => whenText({ venue: "polymarket", key: "p1", closesAt, now: NOW, starts });
  assert.equal(poly(at(5), true), "Starts in 5 hours");
  assert.equal(poly(at(-1), true), "Was due to start Dec 30, 8:00 AM ET; settles after the result");
  assert.equal(poly(at(5)), "Closes in 5 hours");
  assert.match(poly(at(-1)), /^Past its end date/);
  const game = (closesAt: string) => whenText({ venue: "polymarket", key: "p1", closesAt, now: NOW, title: "Rangers FC vs. Dundee FC - More Markets" });
  assert.equal(game(at(5)), "Stated end in 5 hours (may be the game's start)", "no start in the stored rules: the site says it cannot tell");
  assert.equal(game(at(-1)), "Past its stated end; the game may still be on");
  const kal = (key: string, closesAt: string, title?: string) => whenText({ venue: "kalshi", key, closesAt, now: NOW, title });
  assert.equal(kal("KXITF-26DEC301505ANHNAG", at(170), "Anh vs Nag"), "Game today (Dec 30, 3:05 PM ET); settles after the result");
  assert.equal(kal("KXITF-26DEC300505ANHNAG", at(170), "Anh vs Nag"), "Game was due to start at 5:05 AM ET; settles after the result");
  assert.equal(kal("KXJOINCLUB-26DEC29ANUSA", at(50), "Antonio Nusa: Next Club"), "Closes in 2 days", "a title without two sides is not called a game");
  assert.equal(kal("KXNBAGAME-26DEC29LACSAS", at(50), "LA at San Antonio"), "Game was on Dec 29; no result stored yet");
  assert.equal(kal("KXNBAGAME-26DEC29LACSAS", at(50)), "Game was on Dec 29; no result stored yet");
  // Real tickers that were read as games: weekly canal traffic, a monthly figure dated day first, a state election.
  for (const [key, closes] of [["KXHORMUZWEEKLY-27JAN03", "2027-01-05T15:00:00Z"], ["KXCOCACOLAPOS-03JAN27B", "2027-01-31T15:00:00Z"], ["KXSTATELEGNY-28NOV07NYS042", "2029-11-07T15:00:00Z"], ["KXBYDM-26DEC31NEVSALES", "2027-04-30T15:00:00Z"]]) {
    assert.equal(gameDayOf("kalshi", key, closes), null, key);
    assert.match(kal(key, closes), /^Closes /, key);
  }
  assert.match(kal("KXHORMUZWEEKLY-27JAN03", at(-1)), /^Past its closing time/);
  assert.equal(gameStartOf("KXITF-26DEC300505ANHNAG"), "2026-12-30T10:05:00.000Z");
  assert.equal(gameStartOf("KXNBAGAME-26DEC29LACSAS"), null);
});

test("Postgres reads a game's day by the same rule as the page", async () => {
  const sql = await migratedDb();
  const rows: Array<[string, string]> = [["KXCOCACOLAPOS-03JAN27B", "2027-01-31T15:00:00Z"], ["KXHORMUZWEEKLY-26JAN03", "2026-01-05T15:00:00Z"], ["KXSTATELEGNY-25NOV07NYS042", "2026-11-07T15:00:00Z"], ["KXNBAGAME-26JAN09LACSAS", "2026-01-12T00:00:00Z"], ["KXITF-26JAN090505ANHNAG", "2026-01-16T00:00:00Z"]];
  const got = (await sql.query(`select key, ${playedSql("venue", "key", "closes_at")} as played from (values ${rows.map(([k, c]) => `('kalshi', '${k}', '${c}'::timestamptz)`).join(", ")}) as t(venue, key, closes_at)`)) as Array<{ key: string; played: boolean }>;
  for (const r of got) assert.equal(r.played, gameDayOf("kalshi", r.key, new Map(rows).get(r.key)) != null, r.key);
  assert.deepEqual(got.map((r) => r.played), [false, false, false, true, true]);
});

test("every time on the bet tabs is New York time and says so", () => {
  assert.equal(stampET("2026-12-30T14:00:00Z", "–", NOW), "Dec 30, 9:00 AM ET");
  assert.equal(stampET("2026-12-30 14:00", "–", NOW), "Dec 30, 9:00 AM ET", "a stored stamp without a zone is UTC");
  assert.equal(stampET("2028-11-07T04:59:00Z", "–", NOW), "Nov 6, 2028, 11:59 PM ET");
  assert.equal(stampET("2026-12-13", "–", NOW), "Dec 13", "a bare date gets no clock time");
  assert.deepEqual([stampET(null), stampET("", ""), stampET("soon")], ["–", "", "soon"]);
  const dir = new URL("../components/", import.meta.url);
  for (const f of readdirSync(dir).filter((x) => /^(?:bets?|best-bets|outside-ledger)[-.].*tsx$|^(?:bets|best-bets|outside-ledger)\.tsx$/.test(x)))
    assert.doesNotMatch(readFileSync(new URL(f, dir), "utf8"), /toLocale(?:Date|Time)?String\(\[\]/, `${f}: a time on the visitor's own clock, with no zone`);
});

const RULE_START = "This market will resolve to Lions if the Lions win the game originally scheduled for December 30, 2026 at 3:00PM ET. If the game is postponed, this market will remain open.";
const RULE_OFFICE = "If Ann Lee is sworn in as mayor of Testville on or before Dec 31, 2027, then the market resolves to Yes.";

async function seeded(): Promise<Sql> {
  const sql = await migratedDb();
  const put = (venue: string, id: string, event: string, outcome: string, closes: string, rule: string, terms: unknown) =>
    sql.query(`insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, volume_day, volume, closes_at, url, match_key, fee_rate, settles, bid_size, ask_size, change_day, exclusive, seen_at)
               values ($1, $2, $2, $3, $4, 'Politics', 0.4, 0.38, 0.42, 500000, 0, $5, 'https://x.example', '', null, 'AP', 300, 120, 0, false, now())`, [venue, id, event, outcome, closes])
      .then(() => sql.query(`insert into bet_rules (venue, id, rule, terms) values ($1, $2, $3, $4::jsonb)`, [venue, id, rule, JSON.stringify(terms)]));
  await put("polymarket", "P-GAME", "Lions vs. Tigers", "Lions", "2026-12-30T20:00:00Z", RULE_START, polymarketTerms({ description: RULE_START }));
  await put("kalshi", "K-MAYOR", "Testville mayoral election winner?", "Ann Lee", new Date(Date.now() + 40 * 86400_000).toISOString(), RULE_OFFICE, null);
  return sql;
}

test("the marks: a rule on another fact than the name, and a stated end that is a start, for any listing asked about", async () => {
  const sql = await seeded();
  const marks = await ruleMarks(sql, [{ venue: "polymarket", id: "P-GAME" }, { venue: "kalshi", id: "K-MAYOR" }, { venue: "kalshi", id: "K-NONE" }]);
  assert.deepEqual([...marks.keys()].sort(), ["kalshi|K-MAYOR", "polymarket|P-GAME"]);
  assert.equal(marks.get("polymarket|P-GAME")?.starts, true);
  assert.ok(marks.get("kalshi|K-MAYOR")?.clash?.length);
  const board = await valueBoard(sql, { venue: "kalshi" });
  const card = board.cards.find((c) => c.title.includes("Testville"));
  assert.ok(card, "the card is listed");
  assert.deepEqual(board.clash?.[card.key], marks.get("kalshi|K-MAYOR")?.clash, "the event card carries the mark");
  // A failed read marks nothing and never breaks a list.
  assert.equal((await ruleMarks({ query: async () => { throw new Error("no table"); } } as unknown as Sql, [{ venue: "kalshi", id: "x" }])).size, 0);
  assert.equal(typeof (await buildBest(sql, [], Date.now())).rows.length, "number");
});

test("a list line draws the start as a start", () => {
  const html = renderToStaticMarkup(h(BetFacts as unknown as ComponentType<Record<string, unknown>>, { venue: "polymarket", eventKey: "P-GAME", closesAt: new Date(Date.now() + 5 * 3600_000).toISOString(), dollarsDay: 100, starts: true }));
  assert.match(html, /Starts in 5 hours/);
  assert.doesNotMatch(html, /Closes in/);
});

test("the stored list of matched pairs says for each what differs, by kind", async () => {
  const sql = await migratedDb();
  const add = async (venue: string, id: string, key: string, rule: string, closes: string) => {
    await sql.query(`insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, volume_day, volume, closes_at, url, match_key, exclusive, seen_at) values ($1, $2, $2, 'Will Ann Lee leave office?', '', 'Politics', 0.4, 0.38, 0.42, 1, 0, $3, 'https://x.example', $4, false, now())`, [venue, id, closes, key]);
    await sql.query(`insert into bet_rules (venue, id, rule) values ($1, $2, $3)`, [venue, id, rule]);
  };
  const by = (d: string) => `If Ann Lee leaves office by ${d}, then the market resolves to Yes.`;
  await add("kalshi", "K1", "one", by("December 31, 2027"), "2028-01-01T04:59:00Z");
  await add("polymarket", "P1", "one", by("June 30, 2027"), "2027-07-01T04:00:00Z");
  await add("kalshi", "K2", "two", by("December 31, 2027"), "2028-01-01T04:59:00Z");
  await add("polymarket", "P2", "two", by("December 31, 2027"), "2028-01-01T04:59:00Z");
  await sql.query(`insert into gap_log (key, kind, label, profit, outlay, best_profit) values ('cross|K1|P1', 'cross', 'a', 1, 1, 1), ('cross|K2|P2', 'cross', 'b', 1, 1, 1), ('cross|K9|P9', 'cross', 'c', 1, 1, 1), ('ladder|K1|K2', 'ladder', 'd', 1, 1, 1)`);
  await sql.query(`insert into bet_verdicts (venue, id, kind, side, closes_at, price, fee, cost, edge, other_venue, other_id, other_side, other_cost) values ('kalshi', 'K1', 'cross', 'yes', now(), 0.4, 0.01, 0.41, 0.03, 'polymarket', 'P1', 'no', 0.5)`);
  const c = await ruleTermsCount(sql, { pairs: true });
  assert.deepEqual([c.records?.gap_log?.pays, c.records?.gap_log?.notMatchedNow, c.records?.bet_verdicts?.pays, c.records?.arb_sightings?.pays], [1, 1, 1, 0], "the records of pairs, by kind, from their ids alone");
  assert.equal(c.pairList?.length, 2);
  assert.equal(c.pairList?.find((p) => p.kalshi === "K1")?.kind, "pays");
  assert.notEqual(c.pairList?.find((p) => p.kalshi === "K2")?.kind, "pays");
  assert.equal((await ruleTermsCount(sql)).pairList, undefined, "the list is given only when asked for");
});

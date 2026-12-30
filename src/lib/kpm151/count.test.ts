// kpm151: the counts over BUYs, the part "How good are these BUYs so far", and the age of an outside figure in Best bets.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ageGroup, countBuys, outsideAges, type CountRow } from "./count.ts";
import { HISTORY_REPLAY, ownLine, soFar } from "./so-far.ts";
import { newerLine, sourceLine } from "../best-bets.ts";
import { hitSummary } from "../bet-verdict.ts";

const NOW = Date.parse("2030-03-01T12:00:00Z");
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();
const say = (call: string, kind: string | null, extra: object = {}) => ({ call, kind, edge: 0.03, reason: "", record: "", flags: [], edges: [], ...extra }) as never;

test("kpm151: counts what a visitor sees apart from what the rule makes, with why they differ", () => {
  const row = (id: string, o: Partial<CountRow> = {}): CountRow => ({ venue: "kalshi", id, eventId: "E", subject: "Crypto", exclusive: true, seenAt: ago(5), ...o });
  const rows = [row("a"), row("b"), row("c", { eventId: "F" }), row("d", { eventId: "G", seenAt: ago(90) }), row("p", { venue: "polymarket", eventId: "P", seenAt: ago(35) }), row("KXNHLGAME-30MAR011900BOSNYR-BOS", { eventId: "N", subject: "Sports" })];
  const rule = new Map([["kalshi|a", say("BUY YES", "fair")], ["kalshi|b", say("BUY YES", "history")], ["kalshi|c", say("BUY YES", "history")], ["kalshi|d", say("NO BET", null)], ["polymarket|p", say("BUY NO", "fair")], ["kalshi|KXNHLGAME-30MAR011900BOSNYR-BOS", say("BUY NO", "cross")]]);
  const shown = new Map([["kalshi|a", say("BUY YES", "fair")], ["kalshi|b", say("BUY YES", "fair")], ["kalshi|c", say("NO BET", null)], ["kalshi|d", say("NO BET", null)], ["polymarket|p", say("BUY NO", "fair")], ["kalshi|KXNHLGAME-30MAR011900BOSNYR-BOS", say("NO BET", null, { wasCall: "BUY NO" })]]);
  const ref = (asOf: string | null) => ({ family: "crypto", p: 0.5, low: 0.4, high: 0.6, at: ago(1), asOf, sources: ["Deribit"] });
  const f = countBuys(rows, shown, rule, new Map([["kalshi|a", ref(ago(600))], ["kalshi|b", ref(null)], ["polymarket|p", ref(ago(2))], ["kalshi|d", ref(ago(2))]]), (r) => (r.id === "a" ? "polymarket|p" : r.id === "p" ? "kalshi|a" : null), NOW);
  assert.deepEqual(f.markets, { kalshi: 5, polymarket: 1 });
  assert.deepEqual(f.freshPrice, { kalshi: 4, polymarket: 1 });
  assert.deepEqual(f.shown, { "kalshi fair": 2, "polymarket fair": 1 });
  assert.deepEqual(f.rule, { "kalshi fair": 1, "kalshi history": 2, "polymarket fair": 1, "kalshi cross": 1 });
  assert.deepEqual(f.notShown, { "history: its study of past days did not pass": 1, "cross: $25 would not fill": 1 });
  assert.deepEqual(f.notWritten, { "kalshi fair": 1 }, "b is shown for its outside chance and written down as history");
  assert.deepEqual(f.chanceAge, { "3 to 12 hours": 1, "not known": 1, "under 10 minutes": 1 });
  assert.deepEqual([f.opposite, f.yesTwice, f.questions, f.severalOnOne, f.mostOnOne], [1, 1, 2, 1, 2]);
  assert.deepEqual([f.chances, f.chancesFresh], [{ "kalshi crypto": 3, "polymarket crypto": 1 }, { "kalshi crypto": 2, "polymarket crypto": 1 }]);
  assert.equal(ageGroup(2000), "over a day");
});

test("kpm151: outside figures are counted by source and age, same question only", () => {
  const rows = [{ relation: "same", sourceName: "PredictIt", asOf: ago(20) }, { relation: "proxy", sourceName: "PredictIt", asOf: ago(20) }, { relation: "same", sourceName: "The options market", asOf: ago(1600) }];
  assert.deepEqual(outsideAges([{ rows }, null], NOW), { PredictIt: { "10 to 30 minutes": 1 }, "The options market": { "over a day": 1 } });
});

test("kpm151: while a test is open the part gives counts and the day, never a result", () => {
  const graded = Array.from({ length: 40 }, (_, i) => ({ kind: "fair", result: i % 4 ? -0.5 : 0.5, placebo: null, edge: 0.03, closesAt: "2030-01-01T00:00:00Z", closeDay: "2030-01-01", venue: "kalshi", cost: 0.5, won: i % 4 === 0 }));
  const hits = { fair: hitSummary(graded as never, "fair") };
  const p = { venue: "kalshi", name: "Kalshi", now: { fair: 3 }, written: { kalshi: { fair: 60, history: 1200 } }, hits, states: {}, ladderWords: "32 graded so far", own: ownLine("2027-01-05"), today: "2027-01-05" };
  const open = soFar(p);
  assert.match(open.line, /^BUYs on Kalshi now: 3\. No kind has a finished test yet/);
  assert.match(open.line, /player props on February 17, 2027, weather on March 31, 2027\.$/);
  const fair = open.rows.find((r) => r.kind === "fair")!;
  assert.deepEqual([fair.now, fair.written, fair.settled, fair.answer], [3, 60, 40, "Too early to say: the answer comes on June 30, 2027"]);
  assert.deepEqual([open.rows[2].settled, open.rows[2].both], [32, true]);
  assert.doesNotMatch(JSON.stringify(open.rows.filter((r) => r.kind !== "history")), /right,|won|lost|¢|%/);
  assert.equal(open.rows.at(-1)!.past, HISTORY_REPLAY);
  assert.match(readFileSync("research/bets9/audit.md", "utf8"), /23,521 BUYs, -2\.10¢/);
  // Judged: right, wrong and the result; due and unread says so.
  const done = soFar({ ...p, states: { fair: "did not pass" }, ladderWords: "32 graded so far, +0.4¢ a pair after fees", own: null, today: "2027-07-01" });
  assert.match(done.rows[0].answer, /^10 right, 30 wrong: 25%/);
  assert.match(done.rows[2].answer, /^Tested: 32 graded so far, \+0\.4¢/);
  assert.equal(done.rows[1].answer, "Its test is due and has not been read yet");
  assert.match(soFar({ ...p, written: null, now: {} }).line, /^BUYs on Kalshi now: 0\./);
  assert.equal(ownLine("2027-04-01"), null);
});

test("kpm151: Best bets says when an outside figure is older than the price it is set against", () => {
  assert.equal(sourceLine([{ name: "PredictIt", asOf: ago(20) }], ago(1)), null);
  assert.equal(sourceLine([{ name: "The options market", asOf: ago(14 * 60) }], ago(0)), "The options market: 14 h older than the price here. What happened in between is in the price and not in that figure.");
  assert.match(sourceLine([{ name: "Manifold", asOf: null }], ago(0))!, /^When it was read is not stored: Manifold\.$/);
});

test("kpm151: the counting code never touches how a bet ended", () => {
  for (const file of ["count.ts", "count.server.ts", "so-far.server.ts"]) {
    const code = readFileSync(`src/lib/kpm151/${file}`, "utf8").replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, "");
    assert.doesNotMatch(code, /bet_results|graded|result|placebo|voided/i, file);
    assert.doesNotMatch(code, /insert |update |delete from|fetch\(/i, file);
  }
});

test("kpm151: Best bets works a row's gap out again on newer readings it already held, and only then", () => {
  const row = { implied: 0.13, cost: 0.05, quoteAt: ago(1) };
  assert.equal(newerLine(row, {}, NOW), null);
  assert.equal(newerLine(row, { chance: { p: 0.064, at: ago(1) } }, NOW), "Newer readings say less: the source's newest chance is 6%, not 13%. That leaves 1.4¢ after the fee, not 8.0¢.");
  assert.match(newerLine(row, { chance: { p: 0.04, at: ago(1) } }, NOW)!, /That leaves nothing after the fee \(this row counted 8\.0¢\)\.$/);
  const old = { implied: 0.2, cost: 0.1, quoteAt: ago(150) };
  assert.match(newerLine(old, { price: { cost: 0.15, at: ago(7) } }, NOW)!, /the price is 15\.0¢ with the fee, read 7 min before the list was made\. That leaves 5\.0¢ after the fee, not 10\.0¢\./);
  assert.equal(newerLine(old, { price: { cost: 0.105, at: ago(7) } }, NOW), null, "less than a cent");
  assert.equal(newerLine(old, { price: { cost: 0.15, at: ago(200) } }, NOW), null, "not newer");
});

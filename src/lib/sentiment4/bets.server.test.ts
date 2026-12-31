// sentiment4 stage a: the pending read, the store and the moods against a migrated database (pglite).
import { test } from "node:test";
import assert from "node:assert/strict";
import { migratedDb } from "../test-pglite.ts";
import { cleanStore, moodsFor, pendingPairs, scoringStatus, storeScores, type EventMood } from "./bets.server.ts";
import { MODEL_CONFIG } from "./model-config.ts";

const NOW = Date.parse("2026-12-14T13:02:00Z");
const H = 3600_000;
const art = (title: string, outlet: string, hoursAgo: number, stance: "yes" | "no" | "neutral", extra: Record<string, unknown> = {}) => ({ title, outlet, url: `https://news.example/${encodeURIComponent(title)}`, at: new Date(NOW - hoursAgo * H).toISOString(), tier: 1, official: false, label: null, reason: "names Le Pen", clause: null, fact: null, outcomeIds: [], also: [], tone: 0, stance: [{ o: "LEPEN", s: stance, cue: null, why: "" }], ...extra });

async function seed() {
  const sql = await migratedDb();
  // Far ahead: the "stage b" test reads by the real clock, and a close 120 days after NOW expired on 2027-04-13 (ops1).
  const closes = new Date(NOW + 3650 * 24 * H).toISOString();
  for (const [id, outcome, vol] of [["LEPEN", "Marine Le Pen", 5000], ["BARDELLA", "Jordan Bardella", 3000]] as const) await sql.query(`insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, volume_day, closes_at) values ('polymarket', $1, 'FR27', 'Next French presidential election winner? (In 2027)', $2, 'Politics', 0.3, 0.29, 0.31, $3, $4)`, [id, outcome, vol, closes]);
  const read = {
    v: 1, at: new Date(NOW).toISOString(), state: "coverage", why: null, kind: "election", n1: 2, n7: 4, n14: 4, outlets: 4, usual: 1, spike: false, trend: "steady", tone: [],
    shown: [art("Le Pen still ahead in new poll", "Reuters", 2, "yes"), art("Le Pen widens lead among young voters", "Le Monde", 5, "yes"), art("Le Pen tops first-round survey", "AFP", 50, "yes")],
    more: [art("Le Pen trails in runoff scenario", "Bloomberg", 80, "no"), art("Ministry statement on the election date", "Gov", 3, "neutral", { official: true })],
    tiers: { official: 1, tier1: 4, tier2: 0, tier3: 0 }, summary: "", lastDay: [],
    stance: [{ outcomeId: "LEPEN", label: "Marine Le Pen", balance: {} }],
  };
  await sql.query(`insert into bet_media (venue, event_id, read) values ('polymarket', 'FR27', $1::jsonb)`, [JSON.stringify(read)]);
  return sql;
}

test("pending: stamps each media story's first sighting once, leaves the official voice out, returns claim pairs, writes the mood and the day's mark", async () => {
  const sql = await seed();
  const p = await pendingPairs(sql, NOW);
  assert.equal(p.events, 1);
  assert.equal(p.stamped, 4, "four media stories; the ministry's own statement is not media");
  assert.equal(p.pairs.length, 4);
  assert.match(p.pairs[0].pro, /^Marine Le Pen will win/);
  assert.equal(p.byCategory.Politics, 4);
  assert.equal(p.marks, 1, "13:02 UTC: the day's forward mark is written");
  // audit35: the mark keeps the bet's own quote with its time; the card's mood does not. The seed's bet was "seen" by the
  // real clock, which is after this test's NOW, so it is set to twenty minutes before first and the mark written again.
  await sql.query(`delete from bet_mood_marks`);
  await sql.query(`update bets set seen_at = $1::timestamptz where event_id = 'FR27'`, [new Date(NOW - H / 3).toISOString()]);
  await pendingPairs(sql, NOW);
  const [{ entry }] = (await sql.query(`select mood->'entry' as entry from bet_mood_marks where outcome_id = 'LEPEN'`)) as Array<{ entry: { bid: number; ask: number; at: string } }>;
  const [bet] = (await sql.query(`select bid, ask from bets where id = 'LEPEN'`)) as Array<{ bid: number; ask: number }>;
  assert.deepEqual([entry.bid, entry.ask, Date.parse(entry.at)], [bet!.bid, bet!.ask, NOW - H / 3]);
  assert.equal(JSON.stringify((await sql.query(`select mood from bet_mood`))).includes('"entry"'), false);
  const again = await pendingPairs(sql, NOW + 2 * H);
  assert.equal(again.stamped, 0, "first_seen is never moved");
  assert.equal(again.marks, 0, "one mark a day");
  const [{ first }] = (await sql.query(`select min(first_seen)::text as first from sent_links`)) as Array<{ first: string }>;
  assert.equal(Date.parse(first), NOW);
  const moods = await moodsFor(sql, [{ venue: "polymarket", eventId: "FR27" }]);
  const m = (moods["polymarket|FR27"] as EventMood).moods[0];
  assert.equal(m.source, "rules-v1");
  assert.equal(m.tested, false);
  // All four were first seen at NOW; their age runs from their own (earlier) dates, so 2 are new today.
  assert.equal(m.n, 4);
  assert.equal(m.line, 'Recent coverage leans toward "Marine Le Pen": 3 of 4 articles, 2 new today.');
  // Point in time: an hour before the first sighting, nothing was known.
  const { moodOf } = await import("./mood.ts");
  assert.equal(moodOf({ outcomeId: "LEPEN", label: "Marine Le Pen", stories: [{ newsId: "x", title: "t", outlet: "o", tier: 1, firstSeen: NOW, published: NOW - 5 * H, stance: "yes" }], closesAt: null, now: NOW - H, source: "rules-v1" }).n, 0);
});

test("store: appends the model's stances (shadow while unapproved), refuses foreign shapes, records the run and its latency", async () => {
  const sql = await seed();
  const p = await pendingPairs(sql, NOW);
  assert.equal(cleanStore({ run: "r1", model: "other/model", revision: "abcdef1", ms: 1, rows: {} }), null);
  assert.equal(cleanStore({ run: "r1", model: MODEL_CONFIG.model, revision: "abcdef1", ms: 1, rows: { "a|b": [0.5, 0.5, null] } }), null);
  assert.equal(cleanStore({ run: "r1", model: MODEL_CONFIG.model, revision: "abcdef1", ms: 1, rows: { "a|b|c|d": [1.5, 0.5, null] } }), null);
  const rows = Object.fromEntries(p.pairs.map((x, i) => [x.k, [i === 3 ? 0.05 : 0.95, i === 3 ? 0.9 : 0.02, null] as [number, number, null]]));
  const body = cleanStore({ run: "r1", model: MODEL_CONFIG.model, revision: "0123456789abcdef", ms: 1200, rows })!;
  const s = await storeScores(sql, body, NOW + 60_000);
  assert.equal(s.written, 4);
  assert.equal((await storeScores(sql, body, NOW + 120_000)).written, 0, "append-only: a repeat writes nothing");
  const st = await scoringStatus(sql, NOW + 180_000);
  assert.equal(st.runsDay, 1);
  assert.equal(st.scoredDay, 4);
  assert.equal(st.approved, false);
  assert.ok(st.latencyP50H != null && st.latencyP50H > 0);
  const after = await pendingPairs(sql, NOW + 2 * H);
  assert.equal(after.pairs.length, 0, "scored pairs are not asked again");
  // ops1: a run with nothing waiting is recorded (pairs 0, one row an hour), so the health check's age stays honest.
  await pendingPairs(sql, NOW + 2 * H + 60_000);
  const idle = (await sql.query(`select run_id, pairs, scored, at::text as at from sent_runs where run_id like 'idle-%'`)) as Array<{ run_id: string; pairs: number; scored: number; at: string }>;
  assert.equal(idle.length, 1, "two reads in one hour: one row");
  assert.deepEqual([idle[0].pairs, idle[0].scored], [0, 0]);
  assert.equal(Date.parse(idle[0].at), NOW + 2 * H + 60_000);
  assert.equal((await scoringStatus(sql, NOW + 2 * H + 120_000)).scoredDay, 4, "an idle run adds no scores");
});

test("stage b: the Bets view lists a lean the price has not followed, the lineage counts moods with 3+ articles, and the coverage alarm needs 3 earlier days", async () => {
  const { moodBoard, moodBoardOf, scoringLineage, coverageCheck } = await import("./bets.server.ts");
  const sql = await seed();
  await sql.query(`update bets set change_day = -0.02 where id = 'LEPEN'`);
  // One clock for the write and the read (ops1): the stories are dated from NOW, so the real clock aged them out.
  await pendingPairs(sql, NOW);
  const b = await moodBoard(sql, NOW);
  assert.equal(b.covered, 1);
  assert.equal(b.leaning, 1);
  assert.equal(b.gaps.length, 1, "leans toward Le Pen while her price fell today");
  assert.equal(b.gaps[0].outcome, "Marine Le Pen");
  assert.equal(b.buzz.length, 0, "no usual day yet");
  const row = { venue: "k", eventId: "e", event: "E", category: "C", outcome: "Yes", word: "leans yes", line: "", n: 5, newToday: 1, buzz: null, price: 0.4, changeDay: 0.05, url: "" };
  assert.equal(moodBoardOf([row]).gaps.length, 0, "the price followed the lean: not a gap");
  const l = await scoringLineage(sql, NOW);
  assert.equal(l.moodsWith3, 1);
  assert.equal(coverageCheck(l).ok, true);
  assert.equal(coverageCheck({ moodsWith3: 40, usualWith3: 100, marksDays: 7 }).level, "amber");
  assert.equal(coverageCheck({ moodsWith3: 60, usualWith3: 100, marksDays: 7 }).level, "green");
});

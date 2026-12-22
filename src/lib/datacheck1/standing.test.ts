// datacheck1 part b: the standing data check. The rotation, the fold of a run into the kept tallies, the health verdict
// (a rise is red, a standing count amber, a stopped check amber then red), and one run on the real schema (PGLite): the
// page answers' ages and the pairs read, with the Trump-pardon pair of the 19:30Z hand check stored under an old key.
import assert from "node:assert/strict";
import { test } from "node:test";
import { answerAges, checksFor, foldRuns, judgeStanding, PER_SLOT, SLOT_MS, STANDING_CHECKS, STANDING_KEY, STALE_AMBER_MS, type CheckRun } from "./standing.ts";

const now = Date.parse("2026-12-22T20:04:00Z");

test("every check runs at least once every two hours, two a half hour beside the answers' ages", () => {
  const seen = new Map<string, number>();
  for (let i = 0; i < 4; i++) for (const id of checksFor(now + i * SLOT_MS)) seen.set(id, (seen.get(id) ?? 0) + 1);
  for (const id of [...STANDING_CHECKS, "answers"]) assert.ok(seen.get(id), `${id} runs within four half hours`);
  assert.equal(checksFor(now).length, PER_SLOT + 1);
  assert.equal(checksFor(now)[0], "answers");
});

const run = (id: CheckRun["id"], bad: number, at: number): CheckRun => ({ id, at: new Date(at).toISOString(), ms: 5, parts: [{ id: "closes-vs-screen", text: "closes_daily against screen_days", checked: 49452, bad, examples: [{ symbol: "MGRT" }] }] });

test("a standing disagreement is amber, a rise is red, a fall is amber, none is green", () => {
  const first = foldRuns(null, [run("prices", 4, now)], now);
  assert.equal(judgeStanding(first, now).level, "amber", "first reading: already in the audits");
  const same = foldRuns(first, [run("prices", 4, now + SLOT_MS)], now + SLOT_MS);
  assert.equal(judgeStanding(same, now + SLOT_MS).level, "amber");
  assert.match(judgeStanding(same, now + SLOT_MS).items[0].text, /4 of 49,452 disagree.*unchanged since the last reading/);
  const rose = foldRuns(same, [run("prices", 9, now + 2 * SLOT_MS)], now + 2 * SLOT_MS);
  const v = judgeStanding(rose, now + 2 * SLOT_MS);
  assert.equal(v.level, "red");
  assert.match(v.items[0].text, /was 4 at 20:34 UTC: new/);
  const clean = foldRuns(rose, [run("prices", 0, now + 3 * SLOT_MS)], now + 3 * SLOT_MS);
  assert.equal(judgeStanding(clean, now + 3 * SLOT_MS).level, "green");
  // A check not run this half hour keeps its last tally.
  const other = foldRuns(rose, [{ id: "bets", at: new Date(now).toISOString(), ms: 1, parts: [] }], now + 3 * SLOT_MS);
  assert.equal(other.tallies["prices:closes-vs-screen"].bad, 9);
});

test("a check that stops is amber past two hours and red past six; never run is amber", () => {
  const s = foldRuns(null, [run("prices", 0, now)], now);
  assert.equal(judgeStanding(s, now + STALE_AMBER_MS + 60_000).level, "amber");
  assert.equal(judgeStanding(s, now + 7 * 3600_000).level, "red");
  assert.equal(judgeStanding(null, now).level, "amber");
});

test("a page answer is late past twice its refresh, at least an hour", () => {
  const r = answerAges([
    { key: "page:weather", at: now - 25 * 60_000, refreshMs: 10 * 60_000 },
    { key: "page:economy", at: now - 70 * 60_000, refreshMs: 15 * 60_000 },
    { key: "page:congress-page", at: now - 50 * 60_000, refreshMs: 30 * 60_000 },
    { key: "page:odd", at: null, refreshMs: null },
  ], now);
  assert.equal(r.checked, 4);
  assert.equal(r.bad, 1);
  assert.deepEqual(r.examples, [{ key: "page:economy", ageMin: 70, refreshMin: 15 }]);
});

test("one run on the real schema: the answers' ages and the pairs, dry run writes nothing, apply writes one row", async () => {
  const { aliasImports, migratedDb } = await import("../test-pglite.ts");
  aliasImports();
  const sql = await migratedDb();
  const { runStanding } = await import("./standing.server.ts");
  const put = (key: string, v: unknown) => sql.query("insert into kv (key, value, at) values ($1, $2::jsonb, now())", [key, JSON.stringify(v)]);
  await put("page:weather", { v: 1, at: now - 15 * 60_000, refreshMs: 10 * 60_000, data: [] });
  await put("page:props", { v: 1, at: now - 3 * 3600_000, refreshMs: 10 * 60_000, data: {} });
  // The Trump-pardon pair as stored before this round's key: one key on both sides, different years.
  const key = "2027 pardon trump | huang jensen";
  const closes = new Date(Date.now() + 400 * 86400_000).toISOString(); // open by the database's clock, whatever it is
  await sql.query(`insert into bets (venue, id, event_id, event, outcome, category, price, match_key, closes_at, seen_at) values ('kalshi', 'KXPARDON-27-JH', 'e1', 'Who will Trump pardon in 2027? (Grants before Jan 1, 2028)', 'Jensen Huang', '', 0.095, $1, $2::timestamptz, now()), ('polymarket', '7001', 'e2', 'Who will Trump pardon before 2027?', 'Jensen Huang', '', 0.008, $1, $2::timestamptz, now())`, [key, closes]);
  const dry = await runStanding(sql, { now: () => now, only: ["answers", "pairs"] });
  assert.equal(dry.wrote, false);
  assert.equal(dry.standing.tallies["answers:page-answer-age"].bad, 1);
  assert.equal(dry.standing.tallies["pairs:periods-differ"].bad, 1);
  assert.equal(((await sql.query("select count(*)::int as n from kv where key = $1", [STANDING_KEY])) as unknown as Array<{ n: number }>)[0].n, 0);
  const wet = await runStanding(sql, { now: () => now, only: ["answers", "pairs"], apply: true });
  assert.equal(wet.wrote, true);
  assert.equal(wet.verdict.level, "amber");
  const [row] = (await sql.query("select value from kv where key = $1", [STANDING_KEY])) as unknown as Array<{ value: { tallies: Record<string, { bad: number }> } }>;
  assert.equal(row.value.tallies["pairs:periods-differ"].bad, 1);
});

// audit34: the one call, on a made-up store: it waits for the history's judge, prints no figure before go=1, keeps the weight
// first, keeps one answer, and keeps nothing when the two programs differ.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { judgeViewTests } from "../bet-outside/view.server.ts";
import { RIGHT, scoreB } from "./combination-b.ts";
import { ANSWER_KEY, familyOf, outsideHistoryRest, WEIGHT_KEY } from "./view-rest.server.ts";

aliasImports();
const NOON = Date.parse("2026-12-31T18:00:00Z");

test("the whole family can be built from the real register and stored results", async () => {
  const entries = (JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")) as { entries: Array<{ family?: unknown }> }).entries;
  const f = await familyOf(entries);
  assert.equal(f.entries, entries.length);
  assert.ok(f.others.length > entries.length && f.others.every((p) => p >= 0 && p <= 1));
});

test("before its day, before the judge, the look, the one score, and never again", async () => {
  const sql = await migratedDb(), others = { others: [1, 1, 1], entries: 3 };
  const call = (o: Parameters<typeof outsideHistoryRest>[1] = {}) => outsideHistoryRest(sql, { now: NOON, others, ...o });
  const has = async (key: string) => ((await sql.query(`select 1 from kv where key = $1`, [key])) as unknown[]).length;
  assert.match(String((await call({ now: Date.parse("2026-12-30T23:59:00Z") })).refused), /Not before 2026-12-31/);
  assert.match(String((await call({ go: true })).refused), /has not judged itself yet/);

  // Forty settled bets of one series long before, and one event on each of four days.
  for (let i = 0; i < 40; i++) {
    await sql.query(`insert into bet_marks (venue, id, day, price, bid, ask, category, closes_at) values ('kalshi', $1, '2026-11-20', 0.45, 0.44, 0.46, 'Economics', '2026-11-28T00:00:00Z')`, [`KXA-Q${i}-A`]);
    await sql.query(`insert into bet_results (venue, id, yes, checked_at) values ('kalshi', $1, $2, '2026-11-29T00:00:00Z')`, [`KXA-Q${i}-A`, i % 2 === 0]);
  }
  for (const [i, day] of ["2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"].entries()) {
    await sql.query(`insert into bet_refs (venue, id, family, day, at, event_id, p, low, high, source_as_of, bid, ask) values ('kalshi', $1, 'econ', $2::date, $3, $4, 0.6, 0.5, 0.7, $5, 0.44, 0.46)`, [`KXA-E${i}-A`, day, `${day}T13:00:00Z`, `KXA-E${i}`, `${day}T0${i * 3}:00:00Z`]);
    await sql.query(`insert into bet_results (venue, id, yes, checked_at) values ('kalshi', $1, $2, '2026-12-20T00:00:00Z')`, [`KXA-E${i}-A`, i % 2 === 0]);
  }
  await judgeViewTests(sql, NOON);

  const look = await call();
  assert.equal(look.ok, true);
  const seen = look.seen as { sameEvents: boolean; counts: Record<string, unknown>; settledBetsForBaseRates: number };
  assert.deepEqual([seen.sameEvents, seen.settledBetsForBaseRates], [true, 40]);
  assert.deepEqual(seen.counts, { events: 4, splitDay: "2026-12-09", earlier: 2, later: 2, earlierWithBoth: 2, laterWithBoth: 2, byAge: { "at most 6 hours": 1, "over 6 to 72 hours": 3, "over 72 hours": 0, "age not stored": 0 } });
  assert.doesNotMatch(JSON.stringify(look), /"(mean|se|p|w|brier\w*|verdict)"/, "a look prints no figure");
  assert.deepEqual([await has(ANSWER_KEY), await has(WEIGHT_KEY)], [0, 0], "a look keeps nothing");

  // A second program with a mistake: the names of what differs, no figure, no answer.
  const bad = await call({ go: true, second: (x, o) => scoreB(x, o, { ...RIGHT, weightFrom: "later", firstAge: 12 }) });
  assert.match(String(bad.refused), /do not agree/);
  assert.ok((bad.differ as string[]).length > 0);
  assert.doesNotMatch(JSON.stringify(bad), /"(mean|se|p|w|brier\w*)"/);
  assert.deepEqual([await has(ANSWER_KEY), await has(WEIGHT_KEY)], [0, 1], "only the weight, which comes first");

  const done = await call({ go: true });
  assert.deepEqual([done.ok, done.already], [true, false]);
  const stored = done.stored as { weight: { units: number }; cells: Array<{ n: number; verdict: string }>; ages: unknown[] };
  assert.deepEqual(stored.cells.map((c) => c.verdict), ["too few to tell", "too few to tell", "too few to tell"]);
  assert.deepEqual([stored.weight.units, stored.cells[0]?.n, stored.ages.length], [2, 2, 4]);

  // Asked again after a result changed: the first answer stands.
  await sql.query(`update bet_results set yes = not yes`);
  const again = await call({ go: true });
  assert.equal(again.already, true);
  assert.deepEqual(again.stored, done.stored);
});

test("other events than the judge counted: nothing is scored", async () => {
  const sql = await migratedDb();
  await sql.query(`insert into kv (key, value, at) values ('bet-view-grade-history', '{"cells":[{"id":"V1","n":7}]}'::jsonb, now())`);
  const out = await outsideHistoryRest(sql, { now: NOON, go: true, others: { others: [], entries: 0 } });
  assert.match(String(out.refused), /not the events/);
});

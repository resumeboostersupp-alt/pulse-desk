// kpm182: the age of a stored price against the half hours that were lost, on the readings of 2026-12-31 and against an in-memory Postgres.
import "../../../scripts/no-real-fetch.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import type { HalfHour } from "../kpm174/half-hours.ts";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { ageSays } from "./ages.ts";

aliasImports();
const { claimJob, finishJob } = await import("../jobs/job-runs.ts"), { LIST_JOB } = await import("../kpm174/late.server.ts"), { priceAges } = await import("./ages.server.ts");
const MIN = 60_000, iso = (t: number) => new Date(t).toISOString(), T = (hhmm: string) => Date.parse(`2026-12-31T${hhmm}:00.000Z`);
/** The half hours of that day from 15:00 to the one before `end`, four of them lost. */
const LOST: Record<string, HalfHour["cause"]> = { "17:30": "refusal during the run", "18:00": "refusal before the run", "18:30": "refusal during the run", "19:30": "not started" };
const day = (end: string): HalfHour[] => {
  const out: HalfHour[] = [];
  for (let t = T("15:00"); t < T(end); t += 30 * MIN) { const cause = LOST[iso(t).slice(11, 16)] ?? null; out.push({ slot: iso(t), how: cause ? "without a read" : "read", cause }); }
  return out;
};

test("the rise of 2026-12-31 is the four lost half hours and nothing else", () => {
  const now = T("21:01"), half = ageSays(262, day("21:00"), now), nine = ageSays(292, day("21:00"), now);
  assert.deepEqual([half.lostSince, half.addedMin, half.withoutLossesMin], [4, 120, 142]);
  assert.deepEqual([nine.lostSince, nine.withoutLossesMin], [4, 172]);
  assert.deepEqual(half.byCause, { "refusal before the run": 1, "refusal during the run": 2, "not started": 1 });
  // Three hours before, half of the prices were within 141 minutes: the same level.
  assert.ok(Math.abs(half.withoutLossesMin - 141) <= 1);
});

test("nothing lost adds nothing, and a half hour read by name alone counts as lost for the list", () => {
  assert.deepEqual(ageSays(100, day("17:30"), T("17:20")), { minutes: 100, readsSince: 3, lostSince: 0, byCause: {}, addedMin: 0, withoutLossesMin: 100 });
  assert.equal(ageSays(50, [{ slot: iso(T("17:00")), how: "read by name", cause: null }], T("17:40")).lostSince, 1);
  assert.equal(ageSays(5, [{ slot: iso(T("17:00")), how: "without a read", cause: "other" }], T("17:04")).withoutLossesMin, 0);
});

test("the counts come from stored rows, only traded Kalshi questions count, and nothing is written", async () => {
  const sql = await migratedDb(), now = T("21:01");
  await sql.query(`insert into bets (venue, id, event_id, event, outcome, category, price, volume_day, closes_at, seen_at) select v, 'Q' || i, 'E', 'Q', 'Yes', 'Politics', 0.5, d, $1::timestamptz, $2::timestamptz - make_interval(mins => m)
    from (values ('kalshi', 1, 10, 20), ('kalshi', 2, 10, 60), ('kalshi', 3, 10, 262), ('kalshi', 4, 0, 900), ('polymarket', 5, 10, 900)) x(v, i, d, m)`, [iso(now + 900 * 60 * MIN), iso(now)]);
  for (const [at, note] of [["20:38", "bets stored 3000 Kalshi (15 pages, partial) and 9 Polymarket (1 most traded events) in 13s · gaps checked"], ["20:08", "bets stored 0 Kalshi (0 pages, partial) and 9 Polymarket (1 most traded events); an exchange refused a request in 13s · gaps not checked: Kalshi refused a request a short while ago"]] as const) {
    const slot = iso(Math.floor(T(at) / (30 * MIN)) * 30 * MIN);
    await claimJob(sql, { job: LIST_JOB, slot, lane: "bets", holder: "t", leaseMs: MIN });
    await finishJob(sql, { job: LIST_JOB, slot, holder: "t", status: "ok", ms: 0, note });
    await sql.query("update job_runs set started_at = $1 where slot = $2", [iso(T(at)), slot]);
  }
  await sql.query("insert into kv (key, value, at) values ('exchange-refusal-log', $1::jsonb, now())", [JSON.stringify([{ at: iso(T("20:07")), host: "api.elections.kalshi.com", status: 429, challenge: false, path: "/events", route: "lane:bets", before: { a: 2, b: 3 } }])]);
  const before = JSON.stringify(await sql.query("select key, value from kv order by key")), got = await priceAges(sql, now);
  assert.equal(got.traded, 3);
  assert.equal(got.half?.minutes, 60);
  assert.deepEqual(got.lastReadIn.map((x) => x.prices), [1, 1, 1]);
  assert.deepEqual([got.pagesARun.median, got.pagesARun.runs], [15, 1]);
  assert.deepEqual(got.refusals, [{ at: iso(T("20:07")), status: 429, by: "lane:bets", path: "/events", sentIn10s: 5 }]);
  assert.equal(got.lostToday.find((h) => h.slot === iso(T("20:00")))?.how, "without a read");
  assert.equal(JSON.stringify(await sql.query("select key, value from kv order by key")), before);
});

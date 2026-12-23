// audit13 (round 2 of 5 of the owner's "Audit everything. Data formulas and edges and upgrade any weakenesses"): the
// data items. Pure or in-memory; no network. Dates are relative to the clock, so the suite runs the same 120 days on.
//   node --experimental-strip-types --test src/lib/audit13/data.test.ts
import "../../../scripts/no-real-fetch.mjs"; // audit16: no request leaves the machine (scripts/fetch-guard.test.mjs)
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports } from "../test-pglite.ts";

const DAY = 86_400_000;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
/** The first weekday on or after a day. */
const weekday = (ms: number) => {
  let t = ms;
  while ([0, 6].includes(new Date(t).getUTCDay())) t += DAY;
  return isoDay(t);
};

test("item 3: a company that has just reported keeps its next date ~95 days ahead (the store held 92 days of a 3-month answer)", async () => {
  aliasImports();
  const { calendarFromAlphaVantage, calendarHits, applyCalendarHit, EARNINGS_STORE_DAYS } = await import("../catalysts.server.ts");
  const { emptyRecord } = await import("../catalysts.ts");
  const { nextEarningsOf, earningsLine } = await import("../next-earnings.ts");
  const now = Date.now();
  const today = isoDay(now);
  const next = weekday(now + 95 * DAY);
  const store = calendarFromAlphaVantage([{ symbol: "CCL", reportDate: next, fiscalDateEnding: null, estimate: 0.25, currency: "USD", timing: "b" }], today, new Date(now).toISOString());
  assert.ok(EARNINGS_STORE_DAYS >= 100);
  assert.ok(store.days[next], `the store keeps ${next}`);
  const hit = calendarHits(store, today).get("CCL");
  assert.equal(hit?.date, next);
  const rec = applyCalendarHit(emptyRecord("CCL"), hit!, now, today, "Alpha Vantage earnings calendar");
  const line = earningsLine(nextEarningsOf(rec, today), today, now).text;
  assert.match(line, /^Earnings \w{3} \w{3} \d+ before open, in 9\d days \(expected\)$/, line);
  // Past the store's days the row is still left out (a date beyond the kept window is not shown as known).
  const far = calendarFromAlphaVantage([{ symbol: "FAR", reportDate: weekday(now + 150 * DAY), fiscalDateEnding: null, estimate: null, currency: "USD", timing: "-" }], today, new Date(now).toISOString());
  assert.equal(calendarHits(far, today).get("FAR"), undefined);
});

test("item 5: five records with no cadence read amber at 14 to 19 days without a row, with the refusal named where it holds them", async () => {
  const { judgeDaily } = await import("../health-daily.ts");
  const facts = (forward: unknown[]) =>
    ({ now: Date.now(), collector: { lastFinishedAgeMin: 12, runs: [], started: 0, tickMs: 300_000 }, stores: {}, forward, sources: { watch: null, watchAgeHours: null, pauses: [], keysSet: [], keysSetBefore: [] }, results: { files: [], registerIds: [], ledgerIds: [], macroTakenAt: null }, tabs: [] }) as unknown as Parameters<typeof judgeDaily>[0];
  // The ages the daily check stored at 2026-12-23 05:00Z.
  const seen: Record<string, number> = { "options-card-day": 14, "unusual-cluster-day": 15, "revgrowth-est": 14, "cheap-growth-e": 18, "cheap-growth-g": 8, exam: 19 };
  const h = judgeDaily(facts(Object.entries(seen).map(([kind, d]) => ({ kind, newestAgeHours: d * 24, overdue: 0, voided7: 0, graded7: 0 }))));
  const item = (k: string) => h.items.find((i) => i.id === `kind-${k}`)!;
  for (const k of ["options-card-day", "unusual-cluster-day", "cheap-growth-e"]) {
    assert.equal(item(k).level, "amber", item(k).text);
    assert.match(item(k).text, /api\.nasdaq\.com refused this site/);
  }
  assert.equal(item("cheap-growth-g").level, "green", "8 days is inside the arm's two weeks");
  assert.equal(item("revgrowth-est").level, "green", "14 days is inside a quarter's three weeks");
  assert.equal(item("exam").level, "amber", item("exam").text);
  assert.doesNotMatch(item("exam").text, /refused/, "the exam record has no gated source: its age is its own");
  // A fresh row is green.
  assert.equal(judgeDaily(facts([{ kind: "options-card-day", newestAgeHours: 20, overdue: 0, voided7: 0, graded7: 0 }])).items.find((i) => i.id === "kind-options-card-day")!.level, "green");
});

test("item 6: the day records graded whole (drivers, Explosive board day, options base) are gradings, not voids; their real voids still count", async () => {
  aliasImports();
  const { migratedDb } = await import("../test-pglite.ts");
  const { FORWARD_GRADED_WITHOUT_HIT } = await import("../health-daily.server.ts");
  const sql = await migratedDb();
  const add = (kind: string, slot: string, outcome: unknown) =>
    sql.query(`insert into estimates (kind, subject, slot, due_at, made_at, graded_at, hit, outcome, detail) values ($1, 'x', $2, now() - interval '1 day', now() - interval '6 days', now() - interval '1 day', null, $3::jsonb, '{}'::jsonb)`, [kind, slot, JSON.stringify(outcome)]);
  // The outcomes each grader writes (drivers.server.ts, explosive-board.server.ts, options-activity.server.ts).
  await add("drivers-day", "d1", { n: 40, gainBase: 0.01, gainMom: -0.002, ys: [1, 0], ps: [0.6, 0.4] });
  await add("drivers-day", "d2", { gaveUp: true });
  await add("explosive-board-day", "e1", { gradedAt: new Date().toISOString(), arm: [["AAA", "b", 1, 0]], panel: [["BBB", "b", 0, 0]], missingArm: 0, missingPanel: 0, assets: [] });
  await add("explosive-board-day", "e2", { noPrice: true });
  await add("opt-base", "o1", { n: 120, mean: 0.004, missing: 3, rets: [0.01] });
  await add("opt-base", "o2", { n: 0, mean: null, missing: 50, noPrice: true });
  await add("btc15", "b1", { n: 5 }); // another kind with no hit: still a void
  const rows = (await sql.query(`select kind, count(*) filter (where hit is null and not coalesce(${FORWARD_GRADED_WITHOUT_HIT}, false))::int as voided from estimates group by kind order by kind`)) as Array<{ kind: string; voided: number }>;
  assert.deepEqual(Object.fromEntries(rows.map((r) => [r.kind, r.voided])), { btc15: 1, "drivers-day": 1, "explosive-board-day": 1, "opt-base": 1 });
});

test("item 6: a class share's catalyst event is graded from the close stored under Yahoo's dash (BRK.B -> BRK-B), not closed as no close", async () => {
  aliasImports();
  const { migratedDb } = await import("../test-pglite.ts");
  const { FORWARD_KIND, gradeCalendarForward, closesSymbol } = await import("../catalysts5/calendar.server.ts");
  assert.equal(closesSymbol("BRK.B"), "BRK-B");
  const sql = await migratedDb();
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${FORWARD_KIND}, 'BRK.B', '2026-12-14:2026-12-15:earnings', '2026-12-16T21:30:00Z', 0.2, '{}'::jsonb)`;
  await sql`insert into closes_daily (symbol, day, close) values ('BRK-B', '2026-12-14', 100), ('BRK-B', '2026-12-16', 103)`;
  assert.match(await gradeCalendarForward(sql, Date.parse("2026-12-18T22:00:00Z")), /1 events graded, 0 not gradable/);
  const [row] = await sql<{ hit: boolean | null; outcome: { move?: number } }>`select hit, outcome from estimates where subject = 'BRK.B'`;
  assert.equal(row.hit, false, "a 3% move is not a 25% move");
  assert.ok(Math.abs((row.outcome.move ?? 0) - Math.log(1.03)) < 1e-9);
});

test("item 8: a coin page's kept copy that nobody opened is counted apart; a named feed past its max age still reads amber", async () => {
  const { judgeDaily, isItemCopy } = await import("../health-daily.ts");
  const now = Date.now();
  const base = { now, collector: { lastFinishedAgeMin: 12, runs: [], started: 0, tickMs: 300_000 }, stores: {}, forward: [], sources: { watch: null, watchAgeHours: null, pauses: [], keysSet: [], keysSetBefore: [] }, results: { files: [], registerIds: [], ledgerIds: [], macroTakenAt: null }, tabs: [] };
  const feedsItem = (stores: unknown[]) => judgeDaily({ ...base, feeds: { board: null, optionsAt: now, stores } } as unknown as Parameters<typeof judgeDaily>[0]).items.find((i) => i.id === "feed-stores")!;
  const old = now - 20 * DAY;
  const coins = [{ key: "feed:coin-daily:FIDA", at: old, paused: false }, { key: "feed:coin-daily:ALLO", at: old, paused: false }, { key: "feed:coin-network:AUCTION", at: old, paused: false }];
  const named = { key: "feed:model-worldbank", at: now - DAY, paused: false, limitHours: 960 };
  const onlyCoins = feedsItem([...coins, named]);
  assert.equal(onlyCoins.level, "green", onlyCoins.text);
  assert.match(onlyCoins.text, /4 kept-copy feeds: every named feed read inside its max age; 3 single-item copies not refreshed for 7 days/);
  const stopped = feedsItem([...coins, { ...named, at: now - 50 * DAY }]);
  assert.equal(stopped.level, "amber");
  assert.match(stopped.text, /1 with no figures read inside their own max age \(source-watch\.ts\) \(model-worldbank\)/);
  assert.equal(isItemCopy({ key: "feed:coin-daily:FIDA" }), true);
  assert.equal(isItemCopy({ key: "feed:okx-positioning" }), false);
  assert.equal(isItemCopy({ key: "feed:coin-daily:BTC", limitHours: 48 }), false, "an item with its own rule is judged by it");
});

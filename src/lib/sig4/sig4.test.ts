// sig4 (2026-12-24, signals audit round 4 of 20): tests of this round's fixes. No network: every fetch throws.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { nextSession, previousSession, sessionCloseMs } from "../nyse-calendar.ts";

globalThis.fetch = (async (u: unknown) => {
  throw new Error(`sig4 test: no real request (${String(u).slice(0, 80)})`);
}) as typeof fetch;
aliasImports();

const read = (p: string) => readFileSync(new URL(`../../../${p}`, import.meta.url), "utf8");

// Sessions relative to the clock, so the clock-ahead run reads the same shapes.
const today = new Date().toISOString().slice(0, 10);
const D = previousSession(previousSession(today));
const P = previousSession(D);
const iso = (ms: number) => new Date(ms).toISOString();

test("value list in force: a session reads the list of an earlier session built by its close, never its own or a later one", async () => {
  const { valueListInForce, keepAllowed } = await import("./value-in-force.ts");
  const close = sessionCloseMs(D)!;
  const lists = [
    { day: D, builtAt: iso(close + 3 * 3600_000), buys: ["SAME"] },
    { day: nextSession(D), builtAt: iso(sessionCloseMs(nextSession(D))! + 3600_000), buys: ["LATER"] },
    { day: P, builtAt: iso(sessionCloseMs(P)! + 4 * 3600_000), buys: ["PRIOR"] },
  ];
  assert.deepEqual(valueListInForce(lists, D)?.buys, ["PRIOR"], "before: the newest build (on D's or later closes) was read");
  assert.equal(valueListInForce([{ day: P, builtAt: iso(close + 60_000), buys: ["LATE"] }], D), null, "a build after D's close cannot count for D");
  assert.equal(valueListInForce(lists, "not a day"), null);
  let old = P;
  for (let i = 0; i < 5; i++) old = previousSession(old);
  assert.equal(valueListInForce([{ day: old, builtAt: iso(sessionCloseMs(old)! + 3600_000), buys: ["STALE"] }], D), null, "a list six sessions old is stale");
  assert.deepEqual(valueListInForce([{ day: nextSession(old), builtAt: iso(sessionCloseMs(old)! + 3600_000), buys: ["FIVE"] }], D)?.buys, ["FIVE"]);
  assert.equal(keepAllowed(P, close - 60_000), true, "a rebuild of P's list before D's close may replace it");
  assert.equal(keepAllowed(P, close + 60_000), false, "after D's close it may not");
});

test("value list in force: Opportunities reads the kept list, names its session, and stores it in the record", async () => {
  const sql = await migratedDb();
  const { keepValueBuys, readValueInForce } = await import("./value-in-force.server.ts");
  const { readOppInputs } = await import("../screener-opps.server.ts");
  const close = sessionCloseMs(D)!;
  // value_rows only, of D itself (built after D's close): not in force for D.
  await sql`insert into value_rows (symbol, day, built_at, rank, not_buy, tier, score, valuation, close, market_value, row) values ('OWN', ${D}::date, ${iso(close + 3600_000)}::timestamptz, 1, 0, 'q', 1, 1, 10, 1000, '{}'::jsonb)`;
  assert.equal((await readValueInForce(sql, D)).asOf, null, "before: value_rows of D (built after D's close) counted for D");
  assert.equal((await readValueInForce(sql, nextSession(D))).asOf, D, "the same build is in force for the next session");
  assert.equal(await keepValueBuys(sql, P, iso(sessionCloseMs(P)! + 3600_000), ["BRK.B", "AAA"], sessionCloseMs(P)! + 3600_000), true);
  assert.equal(await keepValueBuys(sql, P, iso(close + 60_000), ["LATE"], close + 60_000), false, "no rewrite after the next close");
  const v = await readValueInForce(sql, D);
  assert.deepEqual([v.asOf, [...v.buys]], [P, ["AAA", "BRK.B"]]);
  const [k] = await sql<{ graded: boolean; outcome: { notGraded?: string } }>`select graded_at is not null as graded, outcome from estimates where kind = 'sig4-value-buys'`;
  assert.ok(k.graded && k.outcome.notGraded, "the kept row is closed by design (no overdue count)");
  await sql`insert into screener_rows (symbol, name, venue, exchange, kind, band, close, day, verdict, liquidity, dollar_vol, insider_buys, in_scan) values
    ('BRK-B', 'B', 'listed', 'nyse', 'stock', 'mid', 10, ${D}::date, 1, 'liquid', 5000000, null, false), ('OWN', 'O', 'listed', 'nyse', 'stock', 'mid', 10, ${D}::date, 1, 'liquid', 5000000, null, false)`;
  const got = await readOppInputs(sql, D);
  assert.equal(got.valueAsOf, P);
  assert.deepEqual(got.inputs.filter((x) => x.value).map((x) => x.symbol), ["BRK-B"], "the kept list, in the page's spelling; OWN (D's own build) is not counted");
  // Wiring: the build keeps the list, the records store the list sessions they read.
  assert.match(read("src/lib/value/view.server.ts"), /keepValueBuys\(sql, day, builtAt, rows\.filter\(\(r\) => r\.verdict\.buy\)\.map\(\(r\) => r\.s\), now\)/);
  assert.match(read("src/lib/screener-opps.server.ts"), /rows: list, valueAsOf: read\.valueAsOf, laggardAsOf: read\.laggardAsOf \}/);
  assert.match(read("src/lib/screener-best.server.ts"), /JSON\.stringify\(\{ \.\.\.d, valueAsOf: got\.valueAsOf, laggardAsOf: got\.laggardAsOf \}\)/);
});

test("month flags: a list dated by its month counts for that month's last session, not the session before the month", async () => {
  const { firingSession } = await import("../screener-best.ts");
  const { lastClosedSession } = await import("../nyse-calendar.ts");
  const lc = (ms: number) => lastClosedSession(ms, 15);
  assert.equal(firingSession("2026-11", lc), "2026-11-30", "before: 2026-10-30, a session before the flags existed");
  assert.equal(firingSession("2026-12", lc), "2026-12-31");
  assert.equal(firingSession("2027-04", lc), "2027-04-30");
  assert.equal(firingSession("2026-12-22", lc), "2026-12-22", "sig2's day rule unchanged");
  const { boardFiringSession } = await import("../sig3/asof.ts");
  assert.equal(boardFiringSession("rule-sweep-buy", "2026-11", lc), "2026-11-30");
  // The rule sweep's flags are dated by month (the stored slot), as the board names them.
  assert.match(read("src/lib/board.server.ts"), /asOf: rows\[0\]\?\.slot \?\? null/);
});

test("own costs on the Best buys card: kept per horizon, shown only from RECORD_SHOW_MIN graded sessions", async () => {
  const { ownCostCell, ownCostLine } = await import("./own-cost-card.ts");
  const { RECORD_SHOW_MIN } = await import("../screener-best.ts");
  const rows = Array.from({ length: RECORD_SHOW_MIN }, () => ({ names: [["CHEAP", 0.05], ["BIG", 0.05]] as Array<[string, number]>, closes: new Map([["CHEAP", 3], ["BIG", 40]]) }));
  const c = ownCostCell(rows);
  assert.equal(c.sessions, RECORD_SHOW_MIN);
  assert.equal(c.recorded, 0.05);
  assert.equal(c.ownCost, 0.045, "a $3 name pays 1% more at the site's line; a $40 name the same");
  assert.equal(c.under10, RECORD_SHOW_MIN);
  assert.equal(ownCostLine({ 5: { ...c, sessions: RECORD_SHOW_MIN - 1 } }, RECORD_SHOW_MIN), null, "hidden while the registered figure is hidden");
  const line = ownCostLine({ 5: c, 20: { ...c, sessions: 2 } }, RECORD_SHOW_MIN)!;
  assert.match(line, /5 sessions \+4\.50% a name/);
  assert.doesNotMatch(line, /20 sessions/);
  assert.doesNotMatch(line, /NaN|undefined|Infinity/);
  assert.equal(ownCostCell([{ names: [], closes: new Map() }]).sessions, 0);
  assert.match(read("src/lib/screener-best.server.ts"), /cells, ownCost, verdict \}/);
  assert.match(read("src/components/screener-best.tsx"), /ownCostLine\(c\.ownCost, RECORD_SHOW_MIN\)/);
});

test("short-interest change record: arms, split rows left out, entry after the write, graded against same-volatility names", async () => {
  const S = await import("./si-change.ts");
  const rows: Record<string, [number, number | null, number | null, number | null, number, string]> = {};
  for (let i = 0; i < 20; i++) rows[`S${String(i).padStart(2, "0")}`] = [100 + i * 10, 100, 1000, 1, 0, ""];
  rows.SPLIT = [500, 100, 1000, 1, 0, "S"];
  rows.ZERO = [100, 0, 1000, 1, 0, ""];
  const close = sessionCloseMs(D)!;
  const r = S.siChangeRecord("X", "W", rows, close + 3600_000);
  assert.equal(r.names.length, 20, "split-flagged and zero-prior rows are left out");
  assert.deepEqual(r.rise, ["S19", "S18", "S17", "S16"]);
  assert.deepEqual(r.fall, ["S03", "S02", "S01", "S00"]);
  assert.equal(r.entry, nextSession(D), "written after D's close: enters at the next session's close");
  assert.equal(S.siChangeRecord("X", null, rows, close - 3600_000).entry, D, "written before D's close: D");
  // Grade: risers return 0, controls 2%, fallers 4%; volatility tenths pair Sx with S1x, so every tenth has a control.
  const ret = (s: string) => (r.rise.includes(s) ? 0 : r.fall.includes(s) ? 0.04 : 0.02);
  const vol = (s: string) => 0.01 + (Number(s.slice(1)) % 10) / 1000;
  const g = S.gradeSiChange(r, ret, vol, () => 3);
  assert.equal(g.graded, true);
  assert.ok(g.rise != null && g.rise < 0 && g.fall != null && g.fall > 0, JSON.stringify(g));
  assert.equal(g.riseCost, 0.02, "the site's own line under $5");
  const half = S.gradeSiChange(r, (s) => (s === "S19" || s === "S18" ? null : ret(s)), vol, () => 3);
  assert.equal(half.graded, false, "under 90% of the risers labelled: not graded");
  assert.equal(half.riseUnlabelled, 2);
  // volatility needs 40 returns
  assert.equal(S.volOf([1, 1.01, 1.02]), null);
  assert.ok((S.volOf(Array.from({ length: 61 }, (_, i) => 10 * (1 + 0.01 * (i % 2)))) ?? 0) > 0);
  // judged: fewer than 20 reports decide nothing
  assert.equal(S.judgeSiChange([g, g], []).verdict, "too few reports, decided nothing");
  const place = S.placeboArm(r, 0);
  assert.equal(r.names.filter((x) => place(x[0]) === "rise").length, r.rise.length);
  assert.equal(S.SI_CHANGE_FROM_SEEN, (JSON.parse(read("research/register.json")) as { entries: Array<{ id: string; registeredAt?: string }> }).entries.find((e) => e.id === S.SI_CHANGE_ID)?.registeredAt?.replace(/Z$/, ":00Z"), "counts from the entry's own time");
});

test("short-interest change record: written once per report first seen after the entry, from the squeeze step", async () => {
  const sql = await migratedDb();
  const { SI_INDEX_KEY, siDateKey } = await import("../short-interest.ts");
  const { writeSiChange, siChangeDryRun } = await import("./si-change.server.ts");
  const { SI_CHANGE_FROM_SEEN, entrySessionAfter } = await import("./si-change.ts");
  const from = Date.parse(SI_CHANGE_FROM_SEEN);
  const seen = iso(from + 60_000);
  const meta = (date: string, firstSeen: string, complete = true) => ({ date, firstSeen, lastRead: firstSeen, total: 1, nextOffset: 1, complete, kept: 1, backfilled: false });
  const rows: Record<string, unknown> = {};
  for (let i = 0; i < 10; i++) rows[`T${i}`] = [100 + i, 100, 10, 1, 0, ""];
  await sql`insert into kv (key, value, at) values (${SI_INDEX_KEY}, ${JSON.stringify({ dates: [meta("2026-11-28", "2026-12-01T00:00:00Z"), meta(P, seen), meta(D, seen, false)], probes: {} })}::jsonb, now())`;
  for (const d of ["2026-11-28", P, D]) await sql`insert into kv (key, value, at) values (${siDateKey(d)}, ${JSON.stringify(rows)}::jsonb, now())`;
  const now = new Date(Math.max(Date.now(), from + 120_000));
  assert.match(await writeSiChange(sql, now), new RegExp(`record for ${P} written \\(10 names, entry ${entrySessionAfter(now.getTime())}\\)`));
  assert.equal(await writeSiChange(sql, now), "", "once");
  const rec = await sql<{ slot: string }>`select slot from estimates where kind = 'sig4-si-change'`;
  assert.deepEqual(rec.map((x) => x.slot), [P], "the report seen before the entry and the incomplete one are not recorded");
  const dry = await siChangeDryRun(sql, now);
  assert.equal(dry.records.length, 1);
  assert.equal(dry.waiting.length, 1, "its 20th session is not stored");
  assert.equal(dry.judgement, null);
  assert.match(read("src/lib/squeeze.server.ts"), /writeSiChange\(sql, now\)\.catch\(/);
});

test("Best buys first grade check: tiers, basis, own cost and the wait, read only", async () => {
  const { firstGradeRow } = await import("./best-first-grade.server.ts");
  const top = [["CHEAP", "b", 1, 3, 2e6, "usual"], ["ONE", "b", 0, 40, 1.5e6, "session"], ["OLD", "c", 0, 20]] as Array<[string, string, number, number, number?, string?]>;
  const row = firstGradeRow(D, { top, pool: [1, 2, 3], valueAsOf: P }, { top: { n: 2, mean: 0.01 }, unlabelled: 1, names: [["CHEAP", 0.02], ["ONE", 0]], splitUnlabelled: ["OLD"] }, today, null);
  assert.deepEqual(row.tiers, { b: 2, c: 1 });
  assert.deepEqual([row.pool, row.under10], [3, 1]);
  assert.deepEqual(row.basis, { usual: 1, session: 1, "not kept (written before sig3)": 1 });
  assert.deepEqual(row.notUsual, ["ONE"]);
  assert.equal(row.valueAsOf, P);
  assert.equal(row.graded?.ownCost.ownCost, 0.005, "CHEAP's +2% less the site's 1% extra under $5, ONE's 0 at $40: mean +0.5%");
  const w = firstGradeRow(D, { top }, null, null, null);
  assert.equal(w.closeStored, false);
  assert.equal(w.graded, null);
});

test("routes: the three sig4 checks are read-only and inside the database window", () => {
  const src = read("src/routes/api/jobs.ts");
  const at = src.indexOf('modeArg === "sig4-best-first-grade" || modeArg === "sig4-value-lists" || modeArg === "sig4-si-change"');
  assert.ok(at > 0);
  const block = src.slice(at, at + 1400);
  assert.match(block, /tickWindowOpen\(new Date\(\)\)/);
  assert.doesNotMatch(block, /insert into|update |delete from/i);
  for (const f of ["best-first-grade.server.ts", "si-change.server.ts"]) assert.doesNotMatch(read(`src/lib/sig4/${f}`).split("export async function siChangeDryRun")[f === "si-change.server.ts" ? 1 : 0] ?? "", /insert into|update estimates|delete from/i, `${f}: the read-only part writes nothing`);
});

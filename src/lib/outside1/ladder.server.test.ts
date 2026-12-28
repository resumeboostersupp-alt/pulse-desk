// outside1: the ladder's server half against an in-memory Postgres with every migration applied: the base-rate table
// kept from the record's rows, the forward record (once a day from 12:00 UTC, never rewritten), the forward grader's
// units and the before reasons. Nothing here asks an outside host.
//   node --experimental-strip-types --test src/lib/outside1/ladder.server.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "../test-pglite.ts";

aliasImports();
const L = await import("./ladder.server.ts");

const DAY = 86400_000;
const recordRows = (n: number, won: number) =>
  Array.from({ length: n }, (_, i) => ({ venue: "kalshi", id: `KXHIGHNY-${i}-B${i}`, question: `KXHIGHNY-${i}`, category: "Climate and Weather", day: "2026-12-01", closes_at: "2026-12-02T12:00:00Z", price: 0.25, yes: i < won }));

test("the base-rate table is kept from the record's own rows, and the forward record is written once a day from noon", async () => {
  const sql = await migratedDb();
  const t = await L.keepRatesFrom(sql, recordRows(40, 11), Date.parse("2026-12-22T10:00:00Z"));
  assert.equal(t.settled, 40);
  const kept = await L.keptRates(sql);
  assert.ok(kept);
  assert.deepEqual(kept!.cells["kalshi|s|KXHIGHNY|2"], { n: 40, won: 11, q: 40 });
  const events: Parameters<typeof L.forwardRows>[0] = [
    { venue: "kalshi", eventId: "KXHIGHNY-26DEC23", title: "Highest temperature in NYC", category: "Climate and Weather", closesAt: "2026-12-23T23:00:00Z", exclusive: true, outcomes: [{ id: "KXHIGHNY-26DEC23-B45", label: "45-46", price: 0.22, bid: 0.21, ask: 0.23, feeRate: null, category: "Climate and Weather" }, { id: "KXHIGHNY-26DEC23-B47", label: "47-48", price: 0.2, bid: 0.19, ask: 0.21, feeRate: null, category: "Climate and Weather" }] },
    // No history in its series or family, not a field: no figure, so no row.
    { venue: "polymarket", eventId: "P1", title: "Will it happen?", category: "Politics", closesAt: null, exclusive: false, outcomes: [{ id: "P1-yes", label: "Yes", price: 0.4, bid: 0.39, ask: 0.41, feeRate: 0.02, category: "Politics" }] },
  ];
  const morning = Date.parse("2026-12-22T11:00:00Z");
  assert.equal(await L.writeLadderMarks(sql, morning, { events, views: new Map(), rates: kept }), "ladder marks wait for 12:00 UTC");
  const noon = Date.parse("2026-12-22T12:05:00Z");
  assert.equal(await L.writeLadderMarks(sql, noon, { events, views: new Map(), rates: kept }), "1 ladder marks for 2026-12-22");
  assert.equal(await L.writeLadderMarks(sql, noon + 3600_000, { events, views: new Map(), rates: kept }), "ladder marks written today (1)");
  const [row] = (await sql.query(`select * from bet_ladder_marks`)) as Array<Record<string, unknown>>;
  assert.equal(row.best, "c");
  assert.equal(row.outcome_id, "KXHIGHNY-26DEC23-B45");
  assert.equal(row.family, "weather");
  assert.equal(Number(row.base_chance), 11 / 40);
  assert.equal(Number(row.base_n), 40);
  assert.equal(row.view_chance, null);
  // A table nobody may read from outside.
  assert.equal(await L.writeLadderMarks(sql, noon + DAY, { events: [], views: new Map(), rates: kept }), "no ladder marks to write");
});

test("the forward grader's units: each event once, at its first mark with the rung's figure, settled by the date", () => {
  const marks = [
    { venue: "kalshi", event_id: "E1", day: "2027-01-02", family: "weather", outcome_id: "O1", price: 0.3, base_chance: 0.25, view_chance: null, settled_at: "2027-01-05" },
    { venue: "kalshi", event_id: "E1", day: "2027-01-01", family: "weather", outcome_id: "O1", price: 0.4, base_chance: 0.3, view_chance: 0.5, settled_at: "2027-01-05" },
    { venue: "kalshi", event_id: "E2", day: "2027-01-01", family: "nonsense", outcome_id: "O2", price: 0.99, base_chance: 0.9, view_chance: null, settled_at: "2027-01-05" },
    { venue: "kalshi", event_id: "E3", day: "2027-01-01", family: "sports", outcome_id: "O3", price: 0.5, base_chance: 0.5, view_chance: null, settled_at: "2027-04-01" },
  ];
  const results = new Map([["kalshi|O1", true], ["kalshi|O2", true], ["kalshi|O3", false]]);
  const c = L.forwardUnits(marks, results, "c", "2027-03-22");
  assert.equal(c.length, 1);
  assert.deepEqual(c[0], { family: "weather", question: "kalshi|E1", day: "2027-01-01", market: 0.4, rung: 0.3, y: 1 });
  assert.equal(L.forwardUnits(marks, results, "a", "2027-03-22")[0].rung, 0.5);
  // algo12: an event's first mark is its one unit. A later mark never stands in when the first has no answer, settled after
  // the date, or was priced near 0 or 1; a later mark is the first for the rung that had no figure before.
  const later = [
    { ...marks[2], day: "2027-01-03", price: 0.6 }, { ...marks[3], day: "2027-01-03", settled_at: "2027-01-06" },
    { venue: "kalshi", event_id: "E4", day: "2027-01-01", family: "sports", outcome_id: "OPEN", price: 0.5, base_chance: 0.5, view_chance: null, settled_at: null },
    { venue: "kalshi", event_id: "E4", day: "2027-01-02", family: "sports", outcome_id: "O1", price: 0.5, base_chance: 0.5, view_chance: 0.6, settled_at: "2027-01-05" },
  ];
  assert.deepEqual(L.forwardUnits([...marks, ...later], results, "c", "2027-03-22").map((u) => u.question), ["kalshi|E1"]);
  assert.deepEqual(L.forwardUnits([...marks, ...later], results, "a", "2027-03-22").map((u) => u.question), ["kalshi|E1", "kalshi|E4"]);
});

test("why the stored outside view alone leaves an event empty", () => {
  const v = { outcomeId: "O", chance: null, sources: 0, at: "2026-12-22T00:00:00Z", cost: null, beyond: false, proxies: 0, coverage7: 0, stale: 0, weight: 0 };
  assert.equal(L.beforeReason(undefined), "no same-question source found");
  assert.equal(L.beforeReason({ ...v, proxies: 1 }), "related only");
  assert.equal(L.beforeReason({ ...v, coverage7: 3 }), "media only");
  assert.equal(L.beforeReason({ ...v, chance: 0.4, sources: 1, weight: 0.2 }), "source stale or too thin");
  assert.equal(L.beforeReason({ ...v, chance: 0.4, sources: 1, weight: 0.8 }), null);
});

test("outside2: a forward row whose base figure is a registered addition is written as version 2", async () => {
  const { buildBaseRates } = await import("./ladder.ts");
  const marks = Array.from({ length: 80 }, (_, i) => ({ venue: "kalshi", id: `KXHIGHNY-${i}-B${i}`, question: `KXHIGHNY-${i}`, category: "Climate and Weather", day: "2026-12-01", closesAt: "2026-12-02T12:00:00.000Z", price: i % 2 ? 0.25 : 0.01, yes: i < 3 }));
  const t = buildBaseRates(marks, "2026-12-22T10:00:00.000Z");
  const ev = (id: string, price: number): Parameters<typeof L.forwardRows>[0][number] => ({ venue: "kalshi", eventId: id, title: "Highest temperature in NYC", category: "Climate and Weather", closesAt: "2026-12-23T23:00:00Z", exclusive: false, outcomes: [{ id: `${id}-B1`, label: "Yes", price, bid: price, ask: price, feeRate: null, category: "Climate and Weather" }] });
  const rows = L.forwardRows([ev("KXHIGHNY-A", 0.005), ev("KXHIGHNY-B", 0.25)], new Map(), t, Date.parse("2026-12-22T12:00:00Z"));
  assert.deepEqual(rows.map((r) => [r.event_id, r.version]), [["KXHIGHNY-A", 2], ["KXHIGHNY-B", 1]]);
});

test("algo12: the forward grade corrects both rungs' cells together, against the register as it stands", async () => {
  const unit = (rung: number) => Array.from({ length: 400 }, (_, i) => ({ family: "weather" as const, question: `q${i}`, day: `2027-01-${String(1 + (i % 28)).padStart(2, "0")}`, market: 0.5, rung: i % 2 ? rung : 1 - rung, y: (i % 5 ? i % 2 : 1 - (i % 2)) as 0 | 1 }));
  const [better, same] = [unit(0.7), unit(0.5)];
  const alone = L.scoreForward(better, [], []).a[0], beside = L.scoreForward(better, same, []);
  assert.equal(alone.verdict, "beats the market");
  assert.ok(beside.a[0].bhBeat! <= alone.bhBeat! && beside.c[0].bhMatch != null, "a sister with small p values moves the step, one without does not");
  assert.equal(L.scoreForward(better, same, Array.from({ length: 5000 }, () => 1)).a[0].pBeat, alone.pBeat);
});

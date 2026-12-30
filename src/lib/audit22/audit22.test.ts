// audit22 (audit track round 11 of 40, 2026-12-25): the owner's items C and D (the gap record at 100 a side; fields
// logged at their sets) and audit21's ranked list (refusals and callers in the pacer's shape counts, counts no longer
// lost between flushes). Run through scripts/audit22-suite.test.mjs (no-real-fetch preloaded). No test reads a live
// state or assumes another round's merge: each builds its own books, rows and counts, or reads a file this round wrote.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { walkPair, type Leg } from "../gap-math.ts";
import { fieldAtSets, fieldFee, ladderFee, LIST_CONTRACTS, sideContracts } from "../bets-strategy.ts";
import { ladderLocked } from "../audit19/ladder-lock.ts";
import { ladderLogRow } from "../audit20/gap-rows.ts";
import { crossLogRow, fieldLogRow, recordLadder, type FieldLive } from "./record-rows.ts";
import { BUCKET_MS, CALLERS, sumCounts, type KeptCounts } from "../exchange-pacer.ts";

const read = (p: string) => readFileSync(new URL(`../../../${p}`, import.meta.url), "utf8");
const near = (a: number, b: number, what = "") => assert.ok(Math.abs(a - b) < 1e-9, `${what} ${a} is not ${b}`);

// ------------------------------------------------------------------ Formulas, owner item C: the record at 100 a side

const kalshiYes = (levels: Array<[number, number]>): Leg => ({ levels: levels.map(([price, size]) => ({ price, size })), rate: 0.07, roundUp: true });
const polyNo = (levels: Array<[number, number]>): Leg => ({ levels: levels.map(([price, size]) => ({ price, size })), rate: 0.02, roundUp: false });

test("the record's walk stops at 100 pairs, the crossing stretch taken in part; a walk of 100 or fewer is unchanged", () => {
  // 260 pairs on offer: 60 at 40c and 200 at 41c on Kalshi, against 300 Polymarket Noes at 55c.
  const yes = kalshiYes([[0.4, 60], [0.41, 200]]);
  const no = polyNo([[0.55, 300]]);
  const whole = walkPair(yes, no);
  const capped = walkPair(yes, no, LIST_CONTRACTS);
  assert.equal(whole.pairs, 260);
  assert.equal(capped.pairs, 100);
  // The capped walk is the whole walk over books cut to the first 100 pairs (the 41c stretch taken 40 deep).
  const cut = walkPair(kalshiYes([[0.4, 60], [0.41, 40]]), polyNo([[0.55, 100]]));
  near(capped.profit, cut.profit, "profit");
  near(capped.outlay, cut.outlay, "outlay");
  assert.ok(capped.outlay < 100, "100 pairs at under a dollar each cost under 100");
  assert.ok(capped.profit < whole.profit && capped.profit > 0);
  // At 100 or fewer pairs the cap changes nothing.
  const small = [kalshiYes([[0.4, 30], [0.41, 50]]), polyNo([[0.55, 90]])] as const;
  assert.deepEqual(walkPair(small[0], small[1], LIST_CONTRACTS), walkPair(small[0], small[1]));
  // The page's walk (no cap) is what it was.
  assert.deepEqual(walkPair(yes, no, Infinity), whole);
});

test("a cross pair is logged by the record's walk, with cash on that walk's outlay; a check kept before audit22 logs its whole walk", () => {
  const live = { walk: { pairs: 260, outlay: 250, profit: 9 }, cash: 3, record: { pairs: 100, outlay: 96, profit: 3.4, cash: 1.1 } };
  assert.deepEqual(crossLogRow(live), { profit: 3.4, outlay: 96, beats: true });
  // Beats cash is judged on the same outlay: 3.4 is under cash of 4 on 96 dollars.
  assert.equal(crossLogRow({ ...live, record: { ...live.record, cash: 4 } })!.beats, false);
  // Kept before audit22 (no `record`): the whole walk and its cash, as logged then.
  assert.deepEqual(crossLogRow({ walk: { pairs: 260, outlay: 250, profit: 9 }, cash: 3 }), { profit: 9, outlay: 250, beats: true });
  // A record walk that pays nothing is not logged; nor is a check without a walk.
  assert.equal(crossLogRow({ ...live, record: { pairs: 0, outlay: 0, profit: 0, cash: null } }), null);
  assert.equal(crossLogRow({ walk: null, cash: null, record: null }), null);
  assert.equal(crossLogRow(null), null);
});

test("a ladder is logged by what at most 100 of its pairs lock in; one of 100 or fewer, and one without a size, log as before", () => {
  // Kalshi index ladder at 0.035 (audit21's example): easier ask 40c, harder bid 42c.
  const lock = (n: number) => ladderLocked("kalshi", 0.4, 0.035, 0.42, 0.035, n)!;
  const shares = 250;
  const contracts = sideContracts(shares);
  const net = 0.02 - ladderFee("kalshi", 0.4, 0.035, 0.42, 0.035, contracts);
  const live = { gap: 0.02, net, net1: 0.02 - ladderFee("kalshi", 0.4, 0.035, 0.42, 0.035), shares, contracts, locked: lock(100), lockedAll: lock(250) };
  assert.deepEqual(ladderLogRow(recordLadder(live)), { profit: lock(100), outlay: 100 - lock(100) });
  assert.ok(lock(100) < lock(250), "before, the record logged all 250");
  assert.ok(100 - lock(100) < 100);
  // 80 on offer: locked and lockedAll are the same 80, so the row is what it was.
  const eighty = { ...live, shares: 80, contracts: 80, locked: lock(80), lockedAll: lock(80) };
  assert.deepEqual(ladderLogRow(recordLadder(eighty)), ladderLogRow(eighty));
  // Without a size (Polymarket): the one-contract figure, as before.
  const nosize = { gap: 0.03, net: 0.012, net1: 0.01, shares: null, locked: null, lockedAll: null };
  assert.deepEqual(ladderLogRow(recordLadder(nosize)), ladderLogRow(nosize));
  // Kept before audit21 (no locked): unchanged.
  const old = { gap: 0.02, net: 0.01, shares: 50 };
  assert.deepEqual(recordLadder(old), old);
});

// ------------------------------------------------------------------ Formulas, owner item D: fields at their sets

/** The field's live figures as checkFields (bets.server.ts) builds them. */
function fieldLive(venue: string, bids: number[], rate: number, sets: number | null): FieldLive {
  const held = bids.map((bid) => ({ bid, rate }));
  const sum = bids.reduce((a, b) => a + b, 0);
  const contracts = sideContracts(sets);
  const fees = fieldFee(venue, held, contracts);
  const fees1 = fieldFee(venue, held);
  return { legs: bids.length, bids: sum, net: sum - 1 - fees, outlay: bids.length - sum + fees, net1: sum - 1 - fees1, outlay1: bids.length - sum + fees1, sets, atSets: fieldAtSets(venue, held, sets == null ? null : Math.min(sets, contracts)) };
}

test("a Kalshi field eaten on one set but paying at its sets is logged at its sets; never below the old one-set figure times its sets", () => {
  // Three Kalshi outcomes bid 35c each: 5c over a dollar before fees. One set pays 2c a leg after the round-up (6c, eaten);
  // 50 sets a leg as one order each pay 1.6c a set a leg (4.8c, so 0.2c a set is left).
  const bids = [0.35, 0.35, 0.35];
  const live = fieldLive("kalshi", bids, 0.07, 50);
  assert.ok(!(live.net1! > 0), `one set is eaten (${live.net1})`);
  assert.ok(live.atSets!.net > 0, `50 sets pay (${live.atSets!.net})`);
  const row = fieldLogRow(live)!;
  near(row.profit, live.atSets!.net * 50, "dollars");
  near(row.outlay, 50 * (3 - 1.05 + live.atSets!.fees), "outlay");
  // Before audit22 this field was not logged at all.
  const before = (l: FieldLive) => (l.net1 != null && l.net1 > 0 ? Math.max(1, l.sets ?? 1) * l.net1 : null);
  assert.equal(before(live), null);
  // A richer field that paid on one set too: logged at least the old dollars (one round-up an order, not one a set).
  for (const sets of [2, 7, 50, 100]) {
    const rich = fieldLive("kalshi", [0.4, 0.37, 0.3], 0.07, sets);
    assert.ok(fieldLogRow(rich)!.profit >= before(rich)! - 1e-12, `${sets} sets`);
  }
});

test("a field over 100 sets is logged at 100 (item C); one set, no size, or nothing left logs as before or not at all", () => {
  const big = fieldLive("kalshi", [0.4, 0.37, 0.3], 0.07, 400);
  assert.equal(big.atSets!.sets, 100, "checkFields costs at most 100 sets");
  near(fieldLogRow(big)!.profit, big.atSets!.net * 100);
  // One set: the one-set figure, as before.
  const one = fieldLive("kalshi", [0.4, 0.37, 0.3], 0.07, 1);
  assert.equal(one.atSets, null);
  assert.deepEqual(fieldLogRow(one), { profit: one.net1, outlay: one.outlay1 });
  // Polymarket gives no size: the one-set figure, as before.
  const poly = fieldLive("polymarket", [0.4, 0.37, 0.3], 0.02, null);
  assert.deepEqual(fieldLogRow(poly), { profit: poly.net1, outlay: poly.outlay1 });
  // Nothing left after fees at the sets: not logged.
  assert.equal(fieldLogRow(fieldLive("kalshi", [0.335, 0.335, 0.33], 0.07, 50)), null);
  assert.equal(fieldLogRow(null), null);
});

test("recordGaps logs every kind through the audit22 rows; the check keeps the record's walk beside the page's", () => {
  const src = read("src/lib/bets.server.ts");
  assert.match(src, /const capped = gap > 0 && !pair\.differs \? walkPair\(yes, no, LIST_CONTRACTS\) : null;/);
  assert.match(src, /record: capped \? \{ pairs: capped\.pairs, outlay: capped\.outlay, profit: capped\.profit, cash: /);
  assert.match(src, /const row = gap\.differs \? null : crossLogRow\(gap\.live\);/);
  assert.match(src, /const row = ladderLogRow\(recordLadder\(gap\.live\)\);/);
  assert.match(src, /const row = fieldLogRow\(field\.live\);/);
  // The page's walk is still the whole walk.
  assert.match(src, /const walk = gap > 0 && !pair\.differs \? walkPair\(yes, no\) : null;/);
  // The gap check reads the record's open rows by kind, and counts cross and ladder rows at 100 dollars or more.
  const check = read("src/lib/audit16/gap-recompute.server.ts");
  assert.match(check, /count\(\*\) filter \(where outlay >= 100\)::int as over_cap/);
  assert.match(check, /record: await readGapRecord\(sql\)\.catch\(\(\) => null\)/);
});

test("the gap check's record read: rows open at the last check by kind, overCap for cross pairs and ladders only", async () => {
  const { readGapRecord } = await import("../audit16/gap-recompute.server.ts");
  const asked: string[] = [];
  const sql = {
    query: async (text: string) => {
      asked.push(text);
      if (/max\(at\)/.test(text) && !/group by/.test(text)) return [{ at: "2026-12-25T07:09:00Z" }];
      return [
        { kind: "cross", rows: 20, dollars: 31.5, max_outlay: 99.2, over_cap: 0 },
        { kind: "field", rows: 1, dollars: 0.4, max_outlay: 180, over_cap: 1 },
        { kind: "ladder", rows: 3, dollars: 1.2, max_outlay: 140, over_cap: 1 },
      ];
    },
  };
  const r = await readGapRecord(sql as never);
  assert.equal(r.lastCheckAt, "2026-12-25T07:09:00Z");
  assert.deepEqual(r.kinds, [
    { kind: "cross", rows: 20, dollars: 31.5, maxOutlay: 99.2, overCap: 0 },
    { kind: "field", rows: 1, dollars: 0.4, maxOutlay: 180, overCap: null },
    { kind: "ladder", rows: 3, dollars: 1.2, maxOutlay: 140, overCap: 1 },
  ]);
  assert.ok(asked.every((q) => /^\s*select/i.test(q)), "reads only");
});

// ------------------------------------------------------------------ Data and grading: what the pacer's counts can say

test("a refusal is counted by its shape, and a request from a named caller by caller, beside its share count", async () => {
  const pacer = await import("../exchange-pacer.ts");
  const guard = await import("../bets-guard.ts");
  pacer.forgetPacer();
  guard.forgetRefusals();
  const real = globalThis.fetch;
  let answer = 200;
  globalThis.fetch = (async () => new Response(JSON.stringify({ markets: [] }), { status: answer, headers: { "content-type": "application/json" } })) as typeof fetch;
  try {
    const K = "https://api.elections.kalshi.com/trade-api/v2";
    await guard.getJson(`${K}/markets?limit=100&status=open&event_ticker=KXHIGHNY-26DEC25`, { timeoutMs: 5000, caller: "weather board" });
    await guard.getJson(`${K}/markets?limit=200&status=open&event_ticker=KXCPI-26DEC`, { timeoutMs: 5000 });
    answer = 429;
    await guard.getJson(`${K}/events?limit=200&status=open&cursor=abc`, { timeoutMs: 5000, share: "lists" });
    const k = pacer.sumCounts([pacer.keptCounts()], Date.now()).kalshi;
    assert.deepEqual(k.dayByPath.find((p) => p.path === "/markets?event_ticker&status"), { share: "other", path: "/markets?event_ticker&status", n: 2 }, "the shape keeps both requests");
    assert.deepEqual(k.dayByCaller, [{ caller: "weather board", path: "/markets?event_ticker&status", n: 1 }], "the untagged one is the rest of the shape");
    assert.deepEqual(k.hourByCaller, k.dayByCaller);
    assert.deepEqual(k.refusedByPath, [{ share: "lists", path: "/events?cursor&status", n: 1 }]);
    assert.equal(k.refusedDay, 1);
    // The share and shape totals are unchanged by the caller and refusal keys.
    assert.equal(k.day, 3);
    assert.equal(k.dayPathed, 3);
  } finally {
    globalThis.fetch = real;
    pacer.forgetPacer();
    guard.forgetRefusals();
  }
});

test("only the listed callers are counted by caller, and the day and hour lists keep their windows", () => {
  const now = Date.parse("2026-12-25T07:00:00Z");
  const b = (ms: number) => String(Math.floor(ms / BUCKET_MS) * BUCKET_MS);
  const rows: KeptCounts[] = [{ buckets: {
    [b(now - 20 * 60_000)]: { kalshi: { other: 6, "@other /markets?event_ticker&status": 6, "#weather board /markets?event_ticker&status": 4, "#props book /markets?event_ticker&status": 1 } },
    [b(now - 5 * 3600_000)]: { kalshi: { other: 9, "@other /markets?event_ticker&status": 9, "#weather board /markets?event_ticker&status": 7, "!other /markets/*/orderbook": 2, refused: 2 } },
  }, retry: {} }];
  const k = sumCounts(rows, now).kalshi;
  assert.deepEqual(k.dayByCaller, [{ caller: "weather board", path: "/markets?event_ticker&status", n: 11 }, { caller: "props book", path: "/markets?event_ticker&status", n: 1 }]);
  assert.deepEqual(k.hourByCaller, [{ caller: "weather board", path: "/markets?event_ticker&status", n: 4 }, { caller: "props book", path: "/markets?event_ticker&status", n: 1 }]);
  assert.deepEqual(k.refusedByPath, [{ share: "other", path: "/markets/*/orderbook", n: 2 }]);
  assert.equal(k.day, 15, "caller and refusal keys add nothing to the day");
  assert.equal(k.dayPathed, 15);
  // count() takes only a listed caller.
  assert.deepEqual([...CALLERS], ["weather board", "props book", "props gate", "grade crowd", "btc quote", "matched pairs"]); // audit28: the collector's grader and btc quote
  const pacer = read("src/lib/exchange-pacer.ts");
  assert.match(pacer, /if \(caller && \(CALLERS as readonly string\[\]\)\.includes\(caller\)\)/);
});

test("the Weather board, the props book line and the props gate name themselves; every exchange step's end flushes its counts", () => {
  assert.match(read("src/lib/weather.functions.ts"), /kalshi\(path, "other", "weather board"\)/);
  assert.match(read("src/lib/props-book-line.server.ts"), /return kalshi\(path, share, "props book"\);/);
  assert.match(read("src/lib/props-gate.server.ts"), /return kalshi\(path, "other", "props gate"\);/);
  assert.match(read("src/lib/odds.functions.ts"), /hostTurn\(url, 8000, share, caller\)/);
  // saveRefusals (the end of each step that reads an exchange, betGaps' included) flushes whatever the minute's throttle says.
  const bets = read("src/lib/bets.server.ts");
  assert.match(bets, /export async function saveRefusals\(sql: Sql\): Promise<void> \{[\s\S]{0,600}?await flushCounts\(sql, Date\.now\(\), true\);/);
});

test("a forced flush writes even within the minute; an unforced one still waits", async () => {
  const pacer = await import("../exchange-pacer.ts");
  pacer.forgetPacer();
  const writes: string[] = [];
  const sql = { query: async (text: string) => { if (/^insert/.test(text)) writes.push(text); return []; } };
  const t = Date.parse("2026-12-25T07:00:00Z");
  pacer.count("api.elections.kalshi.com", "other", "sent", t, "/markets/*/orderbook");
  await pacer.flushCounts(sql, t, true);
  pacer.count("api.elections.kalshi.com", "other", "sent", t + 20_000, "/markets/*/orderbook");
  await pacer.flushCounts(sql, t + 20_000);
  assert.equal(writes.length, 1, "unforced within the minute: skipped (the counts that were being lost)");
  await pacer.flushCounts(sql, t + 30_000, true);
  assert.equal(writes.length, 2, "forced: written");
  pacer.forgetPacer();
});

test("clerk.house.gov is declared on the warm feeds step, in the feeds lane that already owns it", async () => {
  const { STEP_PLAN } = await import("../jobs/lanes.ts");
  assert.ok(STEP_PLAN["warm feeds"].hosts.includes("clerk.house.gov"));
  assert.equal(STEP_PLAN["warm feeds"].lane, STEP_PLAN["more keyless feeds"].lane);
  const hosts = [...STEP_PLAN["warm feeds"].hosts];
  assert.deepEqual(hosts, [...hosts].sort(), "kept in order");
});

// kpm2-c: the Kalshi reading plan (reading-plan.ts, .server.ts; register 2026-12-30-kpm2-reading-plan). In-memory
// Postgres (PGLite) with every migration and a fake exchange. No network.
//   node --experimental-strip-types --test src/lib/reading-plan.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { PLAN, planReads, planWeight, type PlanRow } from "./reading-plan.ts";

const NOW = Date.now();
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();
const row = (id: string, x: Partial<PlanRow> = {}): PlanRow => ({ id, seenAt: ago(100), closesAt: ago(-60 * 24 * 30), place: 500, change: 0, matched: false, ...x });

test("a fresh price is worth most near the close, high on the board, on a mover and on a matched question", () => {
  const w = (x: Partial<PlanRow>) => planWeight(row("A", x), NOW);
  assert.equal(w({}), 100, "a hundred minutes old, nothing else");
  assert.equal(w({ closesAt: ago(-120) }), 400);
  assert.equal(w({ closesAt: ago(-60 * 10) }), 300);
  assert.equal(w({ place: 10 }), 400);
  assert.equal(w({ change: -0.06 }), 200);
  assert.equal(w({ matched: true }), 200);
  assert.equal(w({ place: 10, closesAt: ago(-120), matched: true, change: 0.02 }), 4800);
  assert.equal(w({ seenAt: ago(PLAN.freshMin - 1) }), 0, "read a moment ago: not asked");
  assert.equal(w({ closesAt: ago(1) }), 0, "past its close");
  assert.equal(w({ seenAt: ago(2000) }), PLAN.ageCapMin);
});

test("only a market said to be over gives up its place, for six hours; the hundreds asked never grow", () => {
  const picks = Array.from({ length: 130 }, (_, i) => ({ id: `P${i}`, seenAt: ago(200) }));
  const others = Array.from({ length: 300 }, (_, i) => row(`O${i}`, { place: i + 1 }));
  const store = {
    "kalshi|P0": { at: ago(30), why: "settled" as const },
    "kalshi|P1": { at: ago(30), why: "waiting" as const },
    "kalshi|P2": { at: ago(30), why: "paused" as const },
    "kalshi|P3": { at: ago(PLAN.recheckHours * 60 + 1), why: "settled" as const },
    "kalshi|P4": { at: ago(300), why: "settled" as const },
    "kalshi|O0": { at: ago(30), why: "paused" as const },
  };
  const p = planReads(picks.map((x) => (x.id === "P4" ? { ...x, seenAt: ago(5) } : x)), others, store, NOW);
  assert.equal(p.skipped, 2);
  assert.ok(!p.keep.includes("P0") && !p.keep.includes("P1"));
  for (const id of ["P2", "P3", "P4"]) assert.ok(p.keep.includes(id), id);
  assert.equal(p.keep.length + p.fill.length, 200, "130 picks took two requests of 100; so does this");
  assert.ok(!p.fill.includes("O0"), "a market not trading does not take a freed place");
  assert.equal(p.fill[0], "O1");
  assert.equal(planReads(picks.slice(0, 90), others, {}, NOW).keep.length + planReads(picks.slice(0, 90), others, {}, NOW).fill.length, 100);
  assert.deepEqual(planReads([], others, {}, NOW), { keep: [], fill: [], skipped: 0 });
});

test("the job: off asks as before; on spends a finished game's place on another market, seen by visitors and not by the registered tests", async () => {
  const { aliasImports, migratedDb } = await import("./test-pglite.ts");
  aliasImports();
  const sql = await migratedDb();
  const server = await import("./bets.server.ts");
  const guard = await import("./bets-guard.ts");
  const plan = await import("./reading-plan.server.ts");
  const { displayBoard, visitorBoard } = await import("./bets-board.server.ts");
  // 160 markets: the re-read takes the 150 most traded. The first is a game that is over; K150 is the first left out.
  await sql.query(`insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, volume_day, closes_at, url, exclusive, seen_at)
    select 'kalshi', 'K' || lpad(i::text, 3, '0') || 'Z', 'E' || i, 'Event ' || i, 'Yes', 'Sports', 0.5, 0.49, 0.51, 10000 - i, now() + interval '5 days', '', false, now() - interval '3 hours' from generate_series(0, 159) i`);
  const asked: string[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL) => {
    const url = decodeURIComponent(String(input));
    asked.push(url);
    const ids = (new URL(String(input)).searchParams.get("tickers") ?? "").split(",").filter(Boolean);
    return Response.json({ markets: ids.map((ticker) => (ticker === "K000Z" ? { ticker, status: "finalized" } : { ticker, status: "active", yes_bid_dollars: "0.60", yes_ask_dollars: "0.62", last_price_dollars: "0.61" })) });
  }) as typeof fetch;
  const run = async () => {
    asked.length = 0;
    guard.forgetTurns();
    guard.forgetRefusals();
    server.forgetLiveQuotes();
    const r = await server.runBetsHotJob(sql, Date.UTC(2026, 11, 14, 5, 2, 0));
    assert.equal(r.ran, true, r.note);
    return { note: r.note, tickers: asked.flatMap((u) => (new URL(u).searchParams.get("tickers") ?? "").split(",")), requests: asked.length };
  };
  const snaps = async () => ((await sql.query(`select distinct id from bet_snaps where src = 'hot'`)) as Array<{ id: string }>).map((r) => r.id);
  try {
    const off = await run();
    assert.equal(off.requests, 2);
    assert.equal(off.tickers.length, 150);
    assert.doesNotMatch(off.note, /reading plan/);
    await plan.setPlanSwitch(sql, true);
    const on = await run();
    assert.equal(on.requests, 2, "no request added");
    assert.ok(!on.tickers.includes("K000Z"));
    assert.ok(on.tickers.includes("K150Z") && on.tickers.includes("K159Z"));
    assert.match(on.note, /reading plan: 1 known to be over not asked, 10 others asked in their place/);
    assert.ok(!(await snaps()).includes("K150Z"), "an added quote never enters the table registered tests read");
    const later = Date.now() + 10 * 60_000;
    const price = async (board: typeof displayBoard) => (await board(sql, later)).rows.find((r) => r.id === "K150Z")?.price;
    assert.equal(await price(displayBoard), 0.5, "the registered tests' board keeps the stored price");
    assert.ok(Math.abs(((await price(visitorBoard)) as number) - 0.61) < 1e-9);
    await plan.setPlanSwitch(sql, false);
    assert.deepEqual(await plan.readPlanQuotes(sql), {}, "off takes them away");
    assert.equal((await run()).tickers.length, 150);
  } finally {
    globalThis.fetch = real;
  }
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { bandOf, brier, bucketChance, fairHomeChance, moneylineChance, phi, rangeQuote, standardDay, strikeHolds } from "./events.ts";

test("a bucket settles on the whole-degree reading", () => {
  assert.equal(strikeHolds({ type: "greater", floor: 55, cap: null }, 56), true);
  assert.equal(strikeHolds({ type: "greater", floor: 55, cap: null }, 55), false);
  assert.equal(strikeHolds({ type: "less", floor: null, cap: 44 }, 43), true);
  assert.equal(strikeHolds({ type: "between", floor: 46, cap: 47 }, 47), true);
  assert.equal(strikeHolds({ type: "between", floor: 46, cap: 47 }, 48), false);
  assert.equal(strikeHolds({ type: "odd", floor: 1, cap: 2 }, 1), null);
});

test("the normal curve is symmetric and bounded", () => {
  assert.ok(Math.abs(phi(0) - 0.5) < 1e-6);
  assert.ok(Math.abs(phi(1.96) - 0.975) < 1e-3);
  assert.ok(Math.abs(phi(-1) + phi(1) - 1) < 1e-6);
});

test("the chances of a full set of buckets add up to one", () => {
  const members = [44.2, 45.8, 46.1, 47.3, 46.6, 48.9, 45.1];
  const buckets = [
    { type: "less", floor: null, cap: 44 },
    { type: "between", floor: 44, cap: 45 },
    { type: "between", floor: 46, cap: 47 },
    { type: "between", floor: 48, cap: 49 },
    { type: "greater", floor: 49, cap: null },
  ];
  const total = buckets.reduce((sum, b) => sum + bucketChance(b, members, 1.5)!, 0);
  assert.ok(Math.abs(total - 1) < 1e-6, String(total));
  // Most members sit at 46 to 47, so that bucket must be the favorite.
  const chances = buckets.map((b) => bucketChance(b, members, 1.5)!);
  assert.equal(chances.indexOf(Math.max(...chances)), 2);
});

test("no forecast means no odds", () => {
  assert.equal(bucketChance({ type: "between", floor: 1, cap: 2 }, [], 1.5), null);
  assert.equal(bucketChance({ type: "odd", floor: 1, cap: 2 }, [1], 1.5), null);
});

test("a moneyline becomes a chance, and the two sides lose the bookmaker's margin", () => {
  assert.ok(Math.abs(moneylineChance("+150")! - 0.4) < 1e-9);
  assert.ok(Math.abs(moneylineChance("-180")! - 180 / 280) < 1e-9);
  // L12: even money is +100, a 50% chance.
  assert.equal(moneylineChance("EVEN"), 0.5);
  assert.equal(moneylineChance("even"), 0.5);
  assert.ok(Math.abs(fairHomeChance("EVEN", "-120")! - 0.5 / (0.5 + 120 / 220)) < 1e-9);
  const home = fairHomeChance("-180", "+150")!;
  assert.ok(home > 0.6 && home < 180 / 280, String(home));
  assert.ok(Math.abs(home + fairHomeChance("+150", "-180")! - 1) < 1e-9);
});

test("the miss score and the price bands behave at the edges", () => {
  assert.equal(brier(1, true), 0);
  assert.equal(brier(0.5, false), 0.25);
  assert.equal(bandOf(0), 0);
  assert.equal(bandOf(0.1), 1);
  assert.equal(bandOf(1), 5);
});

test("H5: a wide weather quote is priced by its last trade held inside the quote, never the middle of nothing", () => {
  assert.deepEqual(rangeQuote(0.4, 0.5, 0.9), { p: 0.45, mid: 0.45, loose: false });
  // bid 0 / ask 0.99 with a last trade of 3 cents reads as 3%, not 50%.
  const wide = rangeQuote(0, 0.99, 0.03)!;
  assert.equal(wide.loose, true);
  assert.equal(wide.p, 0.03);
  assert.ok(Math.abs(wide.mid - 0.495) < 1e-9);
  // A last trade outside the quote is held at its edge.
  assert.equal(rangeQuote(0.2, 0.6, 0.9)!.p, 0.6);
  assert.equal(rangeQuote(0.2, 0.6, 0.05)!.p, 0.2);
  // No last trade: the middle, still marked loose.
  assert.deepEqual(rangeQuote(0, 0.6, NaN), { p: 0.3, mid: 0.3, loose: true });
  assert.equal(rangeQuote(0, 1, 0.5), null);
  assert.equal(rangeQuote(NaN, 0.5, 0.5), null);
});

test("M1/M3: the station's day is its standard-time day, all year", () => {
  // 04:30 UTC on 1 July is 22:30 on 30 June in Chicago standard time (UTC-6).
  assert.equal(standardDay(6, Date.parse("2026-07-01T04:30:00Z")), "2026-06-30");
  // 04:59 UTC on 1 July is 00:59 on 1 July by New York daylight time, but 23:59 on 30 June in standard time (UTC-5).
  assert.equal(standardDay(5, Date.parse("2026-07-01T04:59:00Z")), "2026-06-30");
  assert.equal(standardDay(5, Date.parse("2026-07-01T05:00:00Z")), "2026-07-01");
});

// ------------------------------------------------------------------ the events ledger's graders (audit C3, M4, M5, C6, L9)
// The collector's graders run against an in-memory Postgres (PGLite) with every migration applied, and a fake Kalshi
// and ESPN that answer from the lists below. No network: every request is answered here or refused.

const hoursFromNow = (h: number) => new Date(Date.now() + h * 3600000).toISOString();

async function ledger() {
  const { aliasImports, migratedDb, DB_STUB } = await import("./test-pglite.ts");
  aliasImports({ "@/lib/db": DB_STUB });
  const sql = await migratedDb();
  (globalThis as { __testSql__?: unknown }).__testSql__ = sql;
  const guard = await import("./bets-guard.ts");
  guard.forgetTurns();
  guard.forgetRefusals();
  const mod = await import("./ledger.server.ts");
  const add = (kind: string, subject: string, slot: string, due: string, detail: Record<string, unknown> = {}) =>
    sql.query(`insert into estimates (kind, subject, slot, due_at, quoted, detail) values ($1, $2, $3, $4, 0.6, $5::jsonb)`, [kind, subject, slot, due, JSON.stringify(detail)]);
  const graded = async (subject: string) => (await sql<{ graded_at: string | null; hit: boolean | null; outcome: Record<string, unknown> | null }>`select graded_at, hit, outcome from estimates where subject = ${subject}`)[0];
  return { sql, guard, mod, add, graded };
}

async function withFetch<T>(answer: (url: string) => Response, work: () => Promise<T>): Promise<{ result: T; asked: string[] }> {
  const asked: string[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL) => {
    asked.push(String(input));
    return answer(String(input));
  }) as typeof fetch;
  try {
    return { result: await work(), asked };
  } finally {
    globalThis.fetch = real;
  }
}

test("C3/M5: gradeCrowd settles only from Kalshi's own answer, voids only at the ceiling, and does not re-ask within the hour", async () => {
  const { sql, mod, add, graded } = await ledger();
  await add("crowd", "C-YES", "d1", hoursFromNow(-48));
  await add("crowd", "C-RECENT", "d1", hoursFromNow(-20 * 24)); // closed with no result 20 days on: the old rule voided it
  await add("crowd", "C-CEILING", "d1", hoursFromNow(-130 * 24)); // closed with no result past the ceiling
  await add("crowd", "C-TRADING", "d1", hoursFromNow(-130 * 24)); // past the ceiling but Kalshi says it is still trading
  await add("crowd", "C-VOID", "d1", hoursFromNow(-24)); // Kalshi says void
  const markets: Record<string, unknown> = {
    "C-YES": { result: "yes", status: "finalized" },
    "C-RECENT": { result: "", status: "closed" },
    "C-CEILING": { result: "", status: "closed" },
    "C-TRADING": { result: "", status: "active" },
    "C-VOID": { result: "void", status: "finalized" },
  };
  // audit13: asked in one list (GET /markets?tickers=...), not one request per ticker.
  const answer = (url: string) => {
    const tickers = decodeURIComponent(new URL(url).searchParams.get("tickers") ?? "").split(",").filter(Boolean);
    return Response.json({ markets: tickers.filter((t) => markets[t]).map((t) => ({ ticker: t, ...(markets[t] as object) })) });
  };
  const first = await withFetch(answer, () => mod.gradeCrowd(sql));
  assert.equal(first.asked.length, 1, "five tickers, one request");
  assert.equal(first.result, "crowd graded 1, 2 void");
  assert.equal((await graded("C-YES")).hit, true);
  assert.equal((await graded("C-RECENT")).graded_at, null, "no yes or no 20 days on is not a void");
  assert.equal((await graded("C-CEILING")).outcome?.reason, "ceiling");
  assert.equal((await graded("C-TRADING")).graded_at, null);
  assert.equal((await graded("C-VOID")).outcome?.reason, "exchange-void");
  // The two still open were asked a moment ago: the next run within the hour leaves them for newer rows.
  const second = await withFetch(answer, () => mod.gradeCrowd(sql));
  assert.deepEqual(second.asked, []);
  assert.equal(second.result, "crowd graded 0");
});

test("C3: a refused request settles nothing and stops the run, even for rows past the ceiling", async () => {
  const { sql, mod, add, graded, guard } = await ledger();
  await add("crowd", "R-ONE", "d1", hoursFromNow(-200 * 24));
  await add("crowd", "R-TWO", "d1", hoursFromNow(-200 * 24));
  try {
    const run = await withFetch(() => new Response("slow down", { status: 429 }), () => mod.gradeCrowd(sql));
    assert.equal(run.asked.length, 1, "the run stops at the first refusal");
    // weak4 W5: a 429 is Kalshi asking us to wait: a step cut short, not a failure (src/lib/weak4/crowd-wait.ts).
    assert.match(run.result, /partial: Kalshi asked us to wait \(429\), the rest wait for the next run/);
    // While Kalshi is cooling off, the next run asks nothing and still settles nothing.
    const cooling = await withFetch(() => Response.json({ markets: [] }), () => mod.gradeCrowd(sql));
    assert.deepEqual(cooling.asked, []);
  } finally {
    guard.forgetRefusals();
  }
  assert.equal((await graded("R-ONE")).graded_at, null);
  assert.equal((await graded("R-TWO")).graded_at, null);
});

test("M4: an NFL game that never completed is closed without a score 7 days past due, only when nflverse's schedule still lists it unplayed", async () => {
  const { sql, mod, add, graded } = await ledger();
  await add("game", "G-POSTPONED", "line", hoursFromNow(-8 * 24), { side: "home" });
  await add("game", "G-UNREAD", "line", hoursFromNow(-8 * 24), { side: "home" });
  await add("game", "G-LATE", "line", hoursFromNow(-3 * 24), { side: "home" });
  await add("game", "G-PLAYED", "line", hoursFromNow(-3 * 24), { side: "home" });
  // The NFL desk's kept nflverse copy (feeds round 2: ESPN refuses this site; no request is made here).
  const core = { data: { results: [{ id: "G-PLAYED", week: 14, home: "KC", away: "LV", homeScore: 27, awayScore: 20 }], matchups: [{ id: "G-POSTPONED", played: false }, { id: "G-LATE", played: false }] } };
  await sql`insert into kv (key, value, at) values ('nfl-desk-core', ${JSON.stringify(core)}::jsonb, now()) on conflict (key) do update set value = excluded.value`;
  let asked = 0;
  await withFetch(() => { asked++; return new Response("no", { status: 403 }); }, () => mod.gradeNfl(sql));
  assert.equal(asked, 0, "grading asks no outside host");
  const postponed = await graded("G-POSTPONED");
  assert.equal(postponed.hit, null);
  assert.equal(postponed.outcome?.reason, "not completed 7 days after due");
  assert.equal((await graded("G-UNREAD")).graded_at, null, "a game the schedule does not list is no answer");
  assert.equal((await graded("G-LATE")).graded_at, null, "under 7 days past due it waits");
  assert.equal((await graded("G-PLAYED")).hit, true, "the home favourite won 27-20");
});

test("C6: NFL pre-game rows are re-written until an hour before kickoff, then frozen", async () => {
  const { sql, mod } = await ledger();
  const write = (subject: string, due: string, name: string) =>
    sql.query(`insert into estimates (kind, subject, slot, due_at, quoted, detail) values ('nfl-top', $1, 'RB', $2, null, $3::jsonb) ${mod.NFL_FREEZE_SQL}`, [subject, due, JSON.stringify({ name })]);
  const name = async (subject: string) => (await sql<{ name: string }>`select detail->>'name' as name from estimates where subject = ${subject}`)[0]?.name;
  // Kickoff in 3 hours (due 7.5 hours from now): still open to change.
  await write("FAR", hoursFromNow(7.5), "First sighting");
  await write("FAR", hoursFromNow(7.5), "Friday's starter");
  assert.equal(await name("FAR"), "Friday's starter");
  // Kickoff in 30 minutes (due 5 hours from now): frozen as it stood.
  await write("NEAR", hoursFromNow(5), "An hour before");
  await write("NEAR", hoursFromNow(5), "Too late");
  assert.equal(await name("NEAR"), "An hour before");
  // A graded row is never touched.
  await write("DONE", hoursFromNow(7.5), "Graded pick");
  await sql`update estimates set graded_at = now(), hit = true where subject = 'DONE'`;
  await write("DONE", hoursFromNow(7.5), "Rewritten");
  assert.equal(await name("DONE"), "Graded pick");
});

test("L9: a pick tied with the top scorer is a hit, whatever order the tie was sorted in", async () => {
  const { mod } = await ledger();
  assert.equal(mod.topPick([{ pid: "a", points: 20 }, { pid: "b", points: 20 }, { pid: "c", points: 3 }], "b"), true);
  assert.equal(mod.topPick([{ pid: "a", points: 20 }, { pid: "b", points: 19.9 }], "b"), false);
  assert.equal(mod.topPick([{ pid: "a", points: 20 }], "z"), false, "a pick who never touched the ball is a miss");
  assert.equal(mod.topPick([], "a"), false);
});

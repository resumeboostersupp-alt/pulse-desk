// betsnext stage A: the grading queue's memory (bet_grade_checks, migration 0109), its own job (runBetsGradeJob,
// /api/jobs?mode=bets-grade, bets-grade.yml) and the health split between "waiting on us" and "waiting on the exchange".
// Against an in-memory Postgres (PGLite) with every migration applied and a fake exchange. No network.
//   node --experimental-strip-types --test src/lib/bets-grade.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { gradeChecks, overdueSql, recheckSql, RECHECK_HOURS, emptyRead } from "./bets-guard.ts";

const hoursAgo = (h: number) => new Date(Date.now() - h * 3600000).toISOString();

async function grading() {
  const { aliasImports, migratedDb } = await import("./test-pglite.ts");
  aliasImports();
  const sql = await migratedDb();
  const server = await import("./bets.server.ts");
  const guard = await import("./bets-guard.ts");
  guard.forgetTurns();
  guard.forgetRefusals();
  const mark = (venue: string, id: string, closes: string) =>
    sql.query(`insert into bet_marks (venue, id, day, price, bid, ask, closes_at) values ($1, $2, current_date - 1, 0.6, 0.59, 0.61, $3)`, [venue, id, closes]);
  const check = (venue: string, id: string, asked: string, verdict: string) =>
    sql.query(`insert into bet_grade_checks (venue, id, asked_at, verdict) values ($1, $2, $3, $4)`, [venue, id, asked, verdict]);
  return { sql, server, mark, check };
}

/** A fake fetch: Kalshi answers from `kalshi` (ticker -> market), Polymarket from `poly`; every URL is kept in `asked`. */
function fakeExchange(asked: string[], kalshi: Record<string, Record<string, unknown>>, poly: Record<string, Record<string, unknown>> = {}) {
  return (async (input: string | URL) => {
    const url = decodeURIComponent(String(input));
    asked.push(url);
    if (url.includes("kalshi.com")) return Response.json({ markets: Object.entries(kalshi).filter(([t]) => url.includes(t)).map(([ticker, m]) => ({ ticker, ...m })) });
    if (url.includes("polymarket.com")) return Response.json(Object.entries(poly).filter(([id]) => url.includes(`id=${id}`)).map(([id, m]) => ({ id, ...m })));
    throw new Error(`no network in this test (${url})`);
  }) as typeof fetch;
}

test("gradeChecks: answered batches keep what was said (or missing), failed batches keep failed, unasked keep nothing", () => {
  const read = emptyRead();
  read.said.set("kalshi|A", "pending");
  read.closes.set("kalshi|A", "2026-12-10T00:00:00.000Z");
  read.said.set("kalshi|B", "yes");
  const rows = gradeChecks([
    { venue: "kalshi", ids: ["A", "B", "C"], outcome: "answered" },
    { venue: "polymarket", ids: ["7"], outcome: "failed" },
    { venue: "polymarket", ids: ["8"], outcome: "unasked" },
  ], read);
  assert.deepEqual(rows, [
    { venue: "kalshi", id: "A", verdict: "pending", closes: "2026-12-10T00:00:00.000Z" },
    { venue: "kalshi", id: "B", verdict: "yes", closes: null },
    { venue: "kalshi", id: "C", verdict: "missing", closes: null },
    { venue: "polymarket", id: "7", verdict: "failed", closes: null },
  ]);
  assert.match(recheckSql("c.verdict"), /when 'pending' then interval '1 hours'/);
  assert.match(recheckSql("c.verdict"), /when 'open' then interval '6 hours'/);
  assert.equal(RECHECK_HOURS.missing, 0);
  assert.match(overdueSql("c", "x.closes"), /x\.closes < now\(\) - interval '3 hours'/);
});

test("gradeBets keeps a check row for every market it asked, with what the exchange said", async () => {
  const { sql, server, mark } = await grading();
  await mark("kalshi", "K-YES", hoursAgo(30));
  await mark("kalshi", "K-PEND", hoursAgo(30));
  await mark("kalshi", "K-GONE", hoursAgo(30));
  await mark("polymarket", "51", hoursAgo(30));
  const asked: string[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = fakeExchange(asked, { "K-YES": { result: "yes", status: "finalized" }, "K-PEND": { result: "", status: "closed", close_time: hoursAgo(30) } }, { "51": { closed: false, outcomePrices: "[\"0.5\",\"0.5\"]" } });
  try {
    assert.match(await server.gradeBets(sql, Date.now() + 20000), /^bets graded 1 of 4 closed/);
  } finally {
    globalThis.fetch = real;
  }
  const got = Object.fromEntries((await sql<{ venue: string; id: string; verdict: string; asks: number }>`select venue, id, verdict, asks from bet_grade_checks`).map((r) => [`${r.venue}|${r.id}`, `${r.verdict}/${r.asks}`]));
  assert.deepEqual(got, { "kalshi|K-YES": "yes/1", "kalshi|K-PEND": "pending/1", "kalshi|K-GONE": "missing/1", "polymarket|51": "open/1" });
});

test("the grading queue: never asked first, then the longest ago; pending waits an hour, open six hours", async () => {
  const { sql, server, mark, check } = await grading();
  await mark("kalshi", "K-NEVER", hoursAgo(5));
  // audit27 2026-12-26: K-OLDASK's close is the oldest by hours, not by the milliseconds between two hoursAgo(50)
  // calls. K-PEND-DUE is late too, and with both at hoursAgo(50) the two closes fell in the same millisecond in about
  // one run in seven (fast inserts), the tie went to K-PEND-DUE and the first assertion failed (preship 12-26).
  await mark("kalshi", "K-OLDASK", hoursAgo(60));
  await check("kalshi", "K-OLDASK", hoursAgo(4), "missing");
  await mark("kalshi", "K-PEND-RECENT", hoursAgo(50));
  await check("kalshi", "K-PEND-RECENT", hoursAgo(0.5), "pending");
  await mark("kalshi", "K-PEND-DUE", hoursAgo(50));
  await check("kalshi", "K-PEND-DUE", hoursAgo(2), "pending");
  await mark("polymarket", "61", hoursAgo(50));
  await check("polymarket", "61", hoursAgo(3), "open");
  await mark("polymarket", "62", hoursAgo(50));
  await check("polymarket", "62", hoursAgo(7), "open");
  const asked: string[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = fakeExchange(asked, {});
  try {
    // One a venue. audit13: both wait on this site (never asked for 2 h past due; "missing" asked 4 h ago), so the
    // older close goes first; before, the never-asked one always went first, however new.
    await server.gradeBets(sql, Date.now() + 20000, { perVenue: 1 });
    const k1 = asked.filter((u) => u.includes("kalshi.com"));
    assert.equal(k1.length, 1);
    assert.ok(k1[0].includes("K-OLDASK") && !k1[0].includes("K-NEVER"), k1[0]);
    asked.length = 0;
    await server.gradeBets(sql, Date.now() + 20000);
  } finally {
    globalThis.fetch = real;
  }
  const all = asked.join(" ");
  assert.ok(all.includes("K-OLDASK") && all.includes("K-PEND-DUE"), all);
  assert.ok(!all.includes("K-PEND-RECENT"), "pending asked half an hour ago waits");
  assert.ok(!all.includes("id=61") && all.includes("id=62"), "open asked 3 h ago waits; 7 h ago is asked");
});

test("runBetsGradeJob: nothing outside the write window; inside it grades, stamps kv and holds the grade-run claim", async () => {
  const { sql, server, mark } = await grading();
  await mark("kalshi", "K-JOB", hoursAgo(6));
  const asked: string[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = fakeExchange(asked, { "K-JOB": { result: "no", status: "finalized" } });
  const at = (min: number) => Date.UTC(2026, 11, 14, 5, min, 0);
  try {
    const off = await server.runBetsGradeJob(sql, at(15));
    assert.equal(off.ran, false);
    assert.equal(asked.length, 0);
    const on = await server.runBetsGradeJob(sql, at(2));
    assert.equal(on.ran, true, on.note);
    assert.match(on.note, /bets graded 1 of 1 closed/);
    assert.equal(asked.length, 1);
  } finally {
    globalThis.fetch = real;
  }
  const [r] = await sql<{ yes: boolean }>`select yes from bet_results where id = 'K-JOB'`;
  assert.equal(r?.yes, false);
  const [stamp] = await sql<{ value: { note?: string } }>`select value from kv where key = 'bets-grade-job'`;
  assert.match(String(stamp?.value?.note), /graded 1 of 1/);
  // The collector's own grading sees the job's claim and does not grade again within five minutes.
  assert.equal(await server.claim(sql, "grade-run", 5), false);
  assert.equal(await server.gradingJobRecent(sql), true);
});

test("runBetsGradeJob steps aside while the collector is grading (its grade-run claim is under 3 minutes old)", async () => {
  const { sql, server } = await grading();
  await server.claim(sql, "grade-run", 5); // the collector took it just now
  const r = await server.runBetsGradeJob(sql, Date.UTC(2026, 11, 14, 5, 3, 0));
  assert.equal(r.ran, false);
  assert.match(r.note, /collector/);
});

test("health: the wait is split into waiting on us (alert after an hour) and waiting on the exchange", async () => {
  const { sql, mark, check } = await grading();
  await mark("kalshi", "K-US-NEVER", hoursAgo(30)); // never asked, due for 28 h: on us
  await mark("kalshi", "K-US-STALE", hoursAgo(30));
  await check("kalshi", "K-US-STALE", hoursAgo(3), "pending"); // pending, asked 3 h ago (recheck 1 h + 1 h grace): on us
  await mark("kalshi", "K-EX", hoursAgo(30));
  await check("kalshi", "K-EX", hoursAgo(0.5), "pending"); // the exchange has not settled it
  await mark("polymarket", "71", hoursAgo(30));
  await check("polymarket", "71", hoursAgo(5), "open"); // still trading, asked 5 h ago: on the exchange
  await mark("kalshi", "K-FRESH", hoursAgo(2.5)); // due half an hour ago: not yet on us
  const { betsPicture } = await import("./bets-health.server.ts");
  const p = await betsPicture(sql);
  assert.equal(p.venues.kalshi.waiting, 4);
  assert.equal(p.venues.kalshi.waitingOnUs, 2);
  assert.equal(p.venues.kalshi.waitingOnExchange, 1);
  assert.equal(p.venues.polymarket.waitingOnUs, 0);
  assert.equal(p.venues.polymarket.waitingOnExchange, 1);
});

test("judgeBets: only the wait on us is a fault; the exchange's own wait is said apart", async () => {
  const { judgeBets } = await import("./bets-health.ts");
  const { betsPicture } = await import("./bets-health.server.ts");
  const { aliasImports, migratedDb } = await import("./test-pglite.ts");
  aliasImports();
  const p = await betsPicture(await migratedDb());
  Object.assign(p.venues.kalshi, { waiting: 600, waitingOverDay: 493, oldestWaitHours: 70, gradedDay: 3117, waitingOnUs: 0, waitingOnExchange: 600, oldestOnUsHours: null });
  const ok = judgeBets(p).find((f) => f.id === "kalshi-grading")!;
  assert.equal(ok.level, "ok");
  assert.equal(ok.text, "No Kalshi bet waits on this site's grading; 3,117 bets graded in the last day; 600 closed bets wait on Kalshi to settle (in review, disputed or still trading past their date).");
  Object.assign(p.venues.kalshi, { waitingOnUs: 12, waitingOnExchange: 588, oldestOnUsHours: 5 });
  const watch = judgeBets(p).find((f) => f.id === "kalshi-grading")!;
  assert.equal(watch.level, "watch");
  assert.equal(watch.figure, 12);
  assert.match(watch.text, /^12 closed bets on Kalshi have waited over an hour for this site to ask about their result; 3,117 bets graded/);
  Object.assign(p.venues.kalshi, { oldestOnUsHours: 16 * 24 });
  assert.equal(judgeBets(p).find((f) => f.id === "kalshi-grading")!.level, "broken");
});

// audit16 item 1: why the stocks lane "failed" on 2026-12-23 and the bets lane "skipped bets", fixed; the lanes check
// replays stored windows; a lane step's hosts are its own requests. No network, no database.
//
//   node --experimental-strip-types --test src/lib/audit16/lanes.test.ts
import "../../../scripts/no-real-fetch.mjs"; // no request leaves the machine (scripts/fetch-guard.test.mjs)
import { test } from "node:test";
import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { laneVerdict, outOfTimePart, reEnableAnswer, replayLaneRows, verdictWords, type StoredLaneRow } from "../jobs/lane-verdict.ts";
import { skippedFrom } from "../jobs/jobs-health.ts";
import { meteredFetch, NetMeter, setScopeSource, type ScopeTally } from "../net-meter.ts";

// The stocks lane's failing notes as the collector stored them on 2026-12-23 (db-audit collectorStats.failedBy, 12:30Z).
const HELD = {
  "cheap growth": "cheap growth: sec check: 0 read, 0 with nothing usable; figures stopped: api.nasdaq.com refused this server; accel 2026-12-22 already written",
  "growth any": "growth any stopped: api.nasdaq.com refused the Under $10 reader (403) on 2026-12-08",
  "analyst insider": "analyst-insider: api.nasdaq.com refused (403) on 2026-12-08, not asked again until a person clears it",
  "options flow": "options flow paused: api.nasdaq.com refused the Under $10 reader (403) on 2026-12-08; options big: all 23 ranked underlyings up to date (23 read for 2026-12-22)",
};
const STOCKS_OK = [
  { name: "scan", note: "scan done today", ran: true },
  { name: "listings", note: "listings up to date", ran: true },
  { name: "halts", note: "halts: 16 listed, 0 new, 0 restart times filled in, 0 older than 60 days removed", ran: true },
  { name: "sec history facts", note: "sec history facts: 0 companies read, 0 without facts", ran: true },
];
const stocks = () => [...STOCKS_OK, ...Object.entries(HELD).map(([name, note]) => ({ name, note, ran: true }))];

test("the 12-23 stocks lane: four steps held by api.nasdaq.com's standing refusal make it degraded, not failed", () => {
  const v = laneVerdict(stocks());
  assert.equal(v.status, "degraded");
  assert.deepEqual(v.fresh, []);
  assert.deepEqual(v.held.map((h) => h.step), ["cheap growth", "growth any", "analyst insider", "options flow"]);
  assert.ok(v.held.every((h) => h.host === "api.nasdaq.com"));
  assert.deepEqual(v.skipped, []);
});

test("a new failure beside the held steps still fails the lane; so does a thrown step; so does a refusal mixed with a new fault in one note", () => {
  assert.equal(laneVerdict([...stocks(), { name: "squeeze evidence", note: "squeeze evidence failed: cdn.finra.org answered 500", ran: true }]).status, "failed");
  const thrown = laneVerdict([...stocks(), { name: "dividends", note: "dividends failed: boom", ran: true, threw: true }], true);
  assert.equal(thrown.status, "failed");
  assert.deepEqual(thrown.fresh.map((f) => f.step), ["dividends"]);
  const mixed = laneVerdict([{ name: "cheap growth", note: "cheap growth: figures stopped: api.nasdaq.com refused this server; sec check failed: data.sec.gov 503", ran: true }]);
  assert.equal(mixed.status, "failed");
  // A note that only says "failed" with no host is new.
  assert.equal(laneVerdict([{ name: "plays", note: "plays failed: no rows", ran: true }]).status, "failed");
});

test("the 12-23 bets lane: a part of the exchanges' run cut short by its own share is 'cut short', not a skipped step", () => {
  const bets = "bets fresh · question groups unchanged (17189) · graded by the grading job · bet media: matched recently; bet outside skipped: out of time; bet news: nothing due · strategy: 3 quotes";
  const v = laneVerdict([{ name: "crowd", note: "crowd 308", ran: true }, { name: "bets", note: bets, ran: true }]);
  assert.deepEqual(v.skipped, []);
  assert.deepEqual(v.cutShort, [{ step: "bets", part: "bet outside" }]);
  assert.equal(v.status, "degraded");
  // A step whose plan gave it no time is skipped, by its own words.
  const s = laneVerdict([{ name: "plays", note: "plays skipped: out of time (3.1 s left)", ran: false }]);
  assert.deepEqual(s.skipped, ["plays"]);
  assert.equal(outOfTimePart("strategy skipped: out of time"), "strategy");
});

test("the lane summary: 'skipped:' only when a step did not run (jobs-health reads it, withSkips counts it)", () => {
  const held = verdictWords(laneVerdict(stocks()));
  assert.equal(held, "none skipped; held by a standing refusal: cheap growth, growth any, analyst insider, options flow (api.nasdaq.com)");
  assert.ok(!/skipped:/.test(held), "withSkips (note like '%skipped:%') does not count a lane with nothing skipped");
  assert.deepEqual(skippedFrom(`52 steps; ${held}`), []);
  const words = verdictWords({ ...laneVerdict([{ name: "plays", note: "plays skipped: out of time (2 s left)", ran: false }]), skipped: ["plays"] });
  assert.deepEqual(skippedFrom(`52 steps; ${words}`), ["plays"]);
});

const row = (job: string, lane: string, slot: string, status: string, note: string, attempt = 0, ms: number | null = 1000): StoredLaneRow => ({ job, lane, slot, status, ms, note, attempt });

test("the lanes check replays stored windows: 12-23's stocks windows would not back off under today's rule; a planted new failure would", () => {
  const rows: StoredLaneRow[] = [];
  for (const slot of ["2026-12-23T07:30:00Z", "2026-12-23T08:00:00Z"]) {
    rows.push(row("lane:stocks", "stocks", slot, "failed", "52 steps; none skipped", 0, 59_659));
    for (const s of stocks()) rows.push(row(s.name, "stocks", slot, s.name in HELD ? "failed" : "ok", s.note));
    rows.push(row("lane:bets", "bets", slot, "degraded", "30 steps; skipped: bets", 0, 36_021));
    rows.push(row("bets", "bets", slot, "degraded", "bets fresh · bet media: x; bet outside skipped: out of time"));
    rows.push(row("collector-tail", "house", slot, "ok", "ran 2 skipped steps: a, b"));
  }
  const checks = replayLaneRows(rows);
  assert.equal(checks.length, 4);
  assert.deepEqual(checks.map((c) => `${c.slot} ${c.lane}`), ["2026-12-23T08:00:00Z bets", "2026-12-23T08:00:00Z stocks", "2026-12-23T07:30:00Z bets", "2026-12-23T07:30:00Z stocks"]);
  for (const c of checks) assert.equal(c.wouldBackOff, false, `${c.lane} ${c.slot}`);
  const st = checks.find((c) => c.lane === "stocks")!;
  assert.equal(st.stored.status, "failed");
  assert.equal(st.now.status, "degraded");
  assert.equal(st.stored.seconds, 59.7);
  assert.deepEqual(checks.find((c) => c.lane === "bets")!.now.skipped, []);
  const answer = reEnableAnswer(checks);
  assert.equal(answer.ok, true);
  assert.match(answer.text, /held by a standing refusal \(degraded, not failed\): cheap growth, growth any, analyst insider, options flow/);
  // A thrown step (attempt > 0) and a new fault each make it say no, by name.
  const planted = replayLaneRows([...rows, row("dividends", "stocks", "2026-12-23T08:00:00Z", "failed", "dividends failed: boom", 1)]);
  const no = reEnableAnswer(planted);
  assert.equal(no.ok, false);
  assert.match(no.text, /stocks 2026-12-23T08:00:00Z \(dividends\)/);
  assert.equal(reEnableAnswer([]).ok, false);
});

test("a lane step's hosts are its own requests: two steps at once on one instance each count only theirs", async () => {
  const meter = new NetMeter();
  const store = new AsyncLocalStorage<ScopeTally>();
  setScopeSource(() => store.getStore() ?? null);
  try {
    const inner = (async (input: RequestInfo | URL) => {
      await new Promise((r) => setTimeout(r, 2));
      const url = String(input instanceof URL ? input.href : input);
      return new Response("", { status: url.includes("refuse") ? 429 : 200 });
    }) as typeof fetch;
    const f = meteredFetch(inner, meter);
    const a: ScopeTally = new Map();
    const b: ScopeTally = new Map();
    const stepA = store.run(a, async () => {
      for (let i = 0; i < 3; i++) await f("https://stocks.example/x");
    });
    const stepB = store.run(b, async () => {
      await f("https://bets.example/y");
      await f("https://bets.example/refuse");
    });
    // A page's request on the same instance, outside any step.
    const page = f("https://page.example/z");
    await Promise.all([stepA, stepB, page]);
    assert.deepEqual([...a], [["stocks.example", { requests: 3, refusals: 0 }]]);
    assert.deepEqual([...b], [["bets.example", { requests: 2, refusals: 1 }]]);
    // The instance view still counts every request (the old before/after difference would have mixed them).
    assert.equal(meter.instance.get("page.example")?.requests, 1);
    assert.equal(meter.instance.get("stocks.example")?.requests, 3);
  } finally {
    setScopeSource(null);
  }
});

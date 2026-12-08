// The shared per-exchange pacer, refusal pauses (Retry-After, per endpoint for Polymarket), the request counts for
// the health page, and the Polymarket grading and closed-listing fixes (betsconn 2026-12-08). No network: fetch is
// replaced by recorded answers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { BUCKET_MS, count, forgetPacer, keptCounts, newPacerState, pauseKey, PLANS, reserve, retryAfterSec, SHARES, sumCounts, takeTurn } from "./exchange-pacer.ts";
import { COOL_MS, forgetRefusals, forgetTurns, getJson, keptPause, MIN_PAUSE_MS, noteRefusal, pausedFor, pauseFor, polymarketGradeUrl, readPolymarketMarkets, refusedSince, staleListedIds, emptyRead, gradeRows, exchangeRefusals } from "./bets-guard.ts";

const K = "api.elections.kalshi.com";

test("pacer: Kalshi as a whole is spaced at its plan's rate, whatever the shares", () => {
  const s = newPacerState();
  const gap = 1000 / PLANS[K].ratePerSec;
  assert.equal(gap, 400, "the 400 ms spacing Kalshi has accepted since 2026-12-02");
  const a = reserve(K, "lists", 0, s);
  const b = reserve(K, "grading", 0, s);
  const c = reserve(K, "live", 0, s);
  assert.deepEqual([a.at, b.at, c.at], [0, 400, 800]);
});

test("pacer: a share cannot go faster than its own ceiling, after its burst, even when the host is idle", () => {
  const s = newPacerState();
  // live on Kalshi: a burst of six (one market opening), host-spaced, then one a second on average.
  const ats = Array.from({ length: 40 }, () => reserve(K, "live", 0, s).at);
  assert.deepEqual(ats.slice(0, 6), [0, 400, 800, 1200, 1600, 2000]);
  assert.ok(ats.filter((t) => t < 20_000).length <= 6 + 20, `at most the burst plus one a second: ${ats}`);
  assert.ok(ats[39] >= 33_000, `${ats[39]}`);
  // Another share still gets a free host slot between the live ones.
  const t = newPacerState();
  for (let i = 0; i < 20; i++) reserve(K, "live", 0, t);
  assert.ok(reserve(K, "lists", 0, t).at < 10_000, "lists is not stuck behind live's queue");
});

test("pacer: over a minute of constant demand no share and no host exceeds its plan", () => {
  for (const [host, plan] of Object.entries(PLANS)) {
    const s = newPacerState();
    const sent: Record<string, number> = {};
    let total = 0;
    for (let t = 0; t < 60_000; t += 10) {
      for (const share of SHARES) {
        // Each share asks constantly; only turns that fall inside the minute count.
        const peekAt = reserve(host, share, t, s).at;
        if (peekAt < 60_000) {
          sent[share] = (sent[share] ?? 0) + 1;
          total += 1;
        }
        if (peekAt > t + 120_000) break;
      }
      if (total > 100_000) break;
    }
    assert.ok(total <= plan.ratePerSec * 60 + 1, `${host}: ${total} in a minute, plan ${plan.ratePerSec}/s`);
    for (const share of SHARES) assert.ok((sent[share] ?? 0) <= plan.shares[share] * 60 + Math.max(1, Math.floor(plan.shares[share])), `${host} ${share}: ${sent[share]}`);
    if (plan.publishedPerSec) assert.ok(plan.ratePerSec <= plan.publishedPerSec / 4, `${host} stays at a quarter or less of the published limit`);
  }
});

test("pacer: a turn too far off is not taken and is counted as skipped", async () => {
  forgetPacer();
  const now = 1_000_000;
  assert.equal(await takeTurn(`https://${K}/trade-api/v2/markets`, "live", 0, now), true);
  assert.equal(await takeTurn(`https://${K}/trade-api/v2/markets`, "live", 100, now), false, "the next live turn is 2 s away");
  const kept = keptCounts();
  const b = String(Math.floor(now / BUCKET_MS) * BUCKET_MS);
  assert.equal(kept.buckets[b].kalshi?.live, 1);
  assert.equal(kept.buckets[b].kalshi?.skipped, 1);
  forgetPacer();
});

test("pacer: hosts with no plan go at once and are not counted", async () => {
  forgetPacer();
  assert.equal(await takeTurn("https://api.example.com/x", "other", 0), true);
  assert.deepEqual(keptCounts().buckets, {});
});

test("pause keys: Kalshi by host, Polymarket by endpoint", () => {
  assert.equal(pauseKey("https://api.elections.kalshi.com/trade-api/v2/markets?x=1"), K);
  assert.equal(pauseKey("https://gamma-api.polymarket.com/markets?id=1"), "gamma-api.polymarket.com/markets");
  assert.equal(pauseKey("https://data-api.polymarket.com/v2/trades?limit=1"), "data-api.polymarket.com/v2/trades");
  assert.equal(pauseKey("https://xtracker.polymarket.com/api/users"), "xtracker.polymarket.com/api/users");
  assert.equal(pauseKey("not a url"), "");
});

test("Retry-After: seconds or a date, kept between 1 s and an hour", () => {
  const now = Date.parse("2026-12-08T16:00:00Z");
  assert.equal(retryAfterSec("12", now), 12);
  assert.equal(retryAfterSec("0", now), 1);
  assert.equal(retryAfterSec("999999", now), 3600);
  assert.equal(retryAfterSec("Tue, 08 Dec 2026 16:01:30 GMT", now), 90);
  assert.equal(retryAfterSec("soon", now), null);
  assert.equal(retryAfterSec(null, now), null);
  assert.equal(pauseFor(12), MIN_PAUSE_MS, "never under thirty seconds");
  assert.equal(pauseFor(90), 90_000, "what the exchange asked");
  assert.equal(pauseFor(null), COOL_MS, "no Retry-After: the cooling-off time");
});

test("a refusal pauses only the Polymarket endpoint that refused, for as long as it asked", () => {
  forgetRefusals();
  const at = 5_000_000;
  noteRefusal("gamma-api.polymarket.com/markets", at, 60);
  assert.equal(pausedFor("https://gamma-api.polymarket.com/markets?id=1", at + 1000), true);
  assert.equal(pausedFor("https://gamma-api.polymarket.com/events?limit=1", at + 1000), false, "another endpoint keeps going");
  assert.equal(pausedFor("https://gamma-api.polymarket.com/markets?id=1", at + 60_001), false, "the pause ends when Polymarket said");
  noteRefusal(K, at);
  assert.equal(refusedSince(K, at + COOL_MS - 1), at);
  assert.equal(refusedSince(K, at + COOL_MS), null);
  assert.deepEqual(Object.keys(exchangeRefusals({ "gamma-api.polymarket.com/markets": 1, "aaa.com": 2 })), ["gamma-api.polymarket.com/markets"]);
  forgetRefusals();
});

test("kept refusals: the old number form and the { at, until } form are both read", () => {
  assert.deepEqual(keptPause(1000), { at: 1000, until: 1000 + COOL_MS });
  assert.deepEqual(keptPause({ at: 1000, until: 61_000 }), { at: 1000, until: 61_000 });
  assert.equal(keptPause({ at: 1000, until: 10 }), null);
  assert.equal(keptPause("x"), null);
  // A strange kept pause cannot hold a host for days.
  assert.deepEqual(keptPause({ at: 0, until: 9e12 }), { at: 0, until: 6 * 3600_000 });
});

test("getJson: a 429 with Retry-After pauses that endpoint, is counted, and is not retried", async () => {
  forgetTurns();
  forgetRefusals();
  const real = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => {
    calls += 1;
    return new Response("slow down", { status: 429, headers: { "Retry-After": "45" } });
  }) as typeof fetch;
  try {
    const url = "https://gamma-api.polymarket.com/markets?closed=any&id=1";
    const first = await getJson(url);
    assert.equal(first.status, 429);
    const second = await getJson("https://gamma-api.polymarket.com/markets?closed=any&id=2");
    assert.equal(second.skipped, true, "paused: not sent");
    assert.equal(calls, 1);
    const kept = keptCounts();
    const tallies = Object.values(kept.buckets).map((b) => b.polymarket ?? {});
    assert.equal(tallies.reduce((s, t) => s + (t.refused ?? 0), 0), 1);
    assert.equal(kept.retry.polymarket?.sec, 45);
    assert.equal(kept.retry.polymarket?.key, "gamma-api.polymarket.com/markets");
  } finally {
    globalThis.fetch = real;
    forgetTurns();
    forgetRefusals();
  }
});

test("sumCounts: last hour and day by share, refusals, peak and the published limits", () => {
  const now = 100 * 24 * 3600_000;
  const b = (ago: number) => String(Math.floor((now - ago) / BUCKET_MS) * BUCKET_MS);
  const one = { buckets: { [b(5 * 60_000)]: { kalshi: { lists: 30, grading: 6, refused: 1 } }, [b(5 * 3600_000)]: { kalshi: { live: 4 }, polymarket: { lists: 12 } } }, retry: { kalshi: { at: now - 60_000, sec: 20, key: K } } };
  const two = { buckets: { [b(5 * 60_000)]: { kalshi: { trades: 10 } }, [b(30 * 3600_000)]: { kalshi: { lists: 999 } } }, retry: {} };
  const out = sumCounts([one, two], now);
  assert.equal(out.kalshi.hour, 46);
  assert.equal(out.kalshi.day, 50, "the 30-hour-old bucket is left out");
  assert.deepEqual(out.kalshi.dayByShare, { lists: 30, grading: 6, live: 4, trades: 10, other: 0 });
  assert.equal(out.kalshi.refusedHour, 1);
  assert.equal(out.kalshi.lastRetryAfterSec, 20);
  assert.equal(out.kalshi.peakPerSec, Math.round((46 / 600) * 1000) / 1000);
  assert.equal(out.kalshi.allowedPerSec, 2.5);
  assert.equal(out.kalshi.publishedPerSec, 20);
  assert.equal(out.polymarket.day, 12);
  assert.equal(out.polymarket.publishedPerSec, 30);
});

test("count: only the exchanges' hosts are counted", () => {
  forgetPacer();
  count("api.example.com", "other", "sent");
  count(K, "trades", "sent");
  const t = Object.values(keptCounts().buckets);
  assert.equal(t.length, 1);
  assert.equal(t[0].kalshi?.trades, 1);
  forgetPacer();
});

// ---------------------------------------------------------------- Polymarket grading (0 graded a day before)

// A recorded shape of Gamma's /markets answer (the fields read), for one closed market paid "yes", one closed 50/50,
// and one still open.
const GAMMA_REPLY = [
  { id: "501", closed: true, umaResolutionStatus: "resolved", outcomePrices: '["1", "0"]', endDate: "2026-12-01T00:00:00Z" },
  { id: "502", closed: true, umaResolutionStatus: "resolved", outcomePrices: '["0.5", "0.5"]', endDate: "2026-12-01T00:00:00Z" },
  { id: "503", closed: false, active: true, outcomePrices: '["0.4", "0.6"]', endDate: "2026-12-01T00:00:00Z" },
];

test("grading asks Gamma with closed=any, so closed markets come back", () => {
  const url = polymarketGradeUrl(["501", "502", "503"]);
  assert.match(url, /^https:\/\/gamma-api\.polymarket\.com\/markets\?closed=any&limit=100&id=501&id=502&id=503$/);
  assert.ok(!url.includes("closed=true"), "never closed=true: open markets must come back as open (audit C1)");
  assert.equal(new URL(polymarketGradeUrl(Array.from({ length: 150 }, (_, i) => String(i)))).searchParams.getAll("id").length, 100, "at most 100 ids, as Gamma allows");
});

test("grading: with the closed markets in the reply they are graded; a market left out says nothing", () => {
  const read = readPolymarketMarkets(["501", "502", "503", "504"], GAMMA_REPLY, emptyRead());
  const due = ["501", "502", "503", "504"].map((id) => ({ venue: "polymarket", id, old: false, ceiling: read.said.has(`polymarket|${id}`) }));
  const rows = gradeRows(due, read.found, read.said);
  assert.deepEqual(rows, [
    { venue: "polymarket", id: "501", yes: true },
    { venue: "polymarket", id: "502", yes: null, reason: "exchange-void" },
  ]);
});

test("closed-but-listed sweep: closed or inactive markets go, open ones and missing ones stay", () => {
  const body = [...GAMMA_REPLY, { id: "505", closed: false, active: false }, { id: "999", closed: true }];
  assert.deepEqual(staleListedIds(["501", "502", "503", "505", "506"], body), { gone: ["501", "502", "505"], open: ["503"] });
  assert.deepEqual(staleListedIds(["1"], null), { gone: [], open: [] });
});

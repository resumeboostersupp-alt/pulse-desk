import { test } from "node:test";
import assert from "node:assert/strict";
import { NetMeter, callerOf, flushNetMeter, hourOf, meteredFetch, installNetMeter, netMeter, setCallerSource } from "./net-meter.ts";
import { topCallers } from "./net-tally.server.ts";
import { politeFetch, resetHosts } from "./polite-fetch.ts";
import { judgeQuotas, KEYED_SOURCES, WATCH_SHARE, type WindowCounts } from "./api-quotas.ts";

const answer = (status: number, headers: Record<string, string> = {}, body = "x") => new Response(status === 204 || status === 304 ? null : body, { status, headers });

test("the meter counts requests, refusals (incl. a challenge) and failures per UTC hour and host", async () => {
  let t = Date.UTC(2026, 11, 8, 14, 59, 0);
  const meter = new NetMeter(() => t);
  const queue = [answer(200), answer(429), answer(200, { "cf-mitigated": "challenge" }), answer(503), answer(404)];
  const f = meteredFetch((async () => queue.shift()!) as typeof fetch, meter);
  for (let i = 0; i < 5; i++) await f("https://a.example/x");
  await assert.rejects(meteredFetch((async () => Promise.reject(new TypeError("down"))) as typeof fetch, meter)("https://a.example/y"));
  t += 120_000; // the next hour
  await meteredFetch((async () => answer(200)) as typeof fetch, meter)("https://b.example/");
  await meteredFetch((async () => answer(200)) as typeof fetch, meter)("/relative-is-not-counted");
  const rows = meter.drain();
  const a = rows.find((r) => r.host === "a.example")!;
  assert.equal(a.hour, "2026-12-08T14:00:00.000Z");
  assert.deepEqual([a.requests, a.refusals, a.failures], [6, 2, 2], "429 + challenge refused; 503 + network error failed; 404 neither");
  assert.equal(rows.find((r) => r.host === "b.example")!.hour, "2026-12-08T15:00:00.000Z");
  assert.equal(meter.pending.size, 0, "drained");
  meter.restore(rows);
  meter.restore([{ ...a }]);
  assert.equal(meter.pending.get(`${a.hour}|a.example`)!.requests, 12, "a failed write is added back, never lost");
  assert.equal(meter.instance.get("a.example")!.requests, 6, "the instance view is not touched by drain/restore");
});

test("cache notes give the hit rate; the Odds API's own usage headers are kept", async () => {
  const meter = new NetMeter(() => 0);
  meter.noteCache("h", true);
  meter.noteCache("h", true);
  meter.noteCache("h", false);
  assert.deepEqual([meter.instance.get("h")!.cacheHits, meter.instance.get("h")!.cacheMisses, meter.instance.get("h")!.requests], [2, 1, 0]);
  await meteredFetch((async () => answer(200, { "x-requests-remaining": "120", "x-requests-used": "380" })) as typeof fetch, meter)("https://api.the-odds-api.com/v4/sports/x/odds");
  assert.deepEqual(meter.quotas.get("api.the-odds-api.com"), { remaining: 120, used: 380, at: 0 });
  assert.equal(hourOf(Date.UTC(2026, 0, 1, 0, 30)), "2026-01-01T00:00:00.000Z");
});

test("installNetMeter wraps the global fetch once and never over the fetch memo's wrapper", async () => {
  const original = globalThis.fetch;
  try {
    const memoLike = Object.assign((async () => answer(200)) as typeof fetch, { [Symbol.for("pulse-desk.fetch-memo.wrapper")]: true });
    globalThis.fetch = memoLike;
    installNetMeter();
    assert.equal(globalThis.fetch, memoLike, "not installed over a memo run");
    globalThis.fetch = (async () => answer(200)) as typeof fetch;
    installNetMeter();
    const once = globalThis.fetch;
    installNetMeter();
    assert.equal(globalThis.fetch, once, "idempotent");
    const before = netMeter().instance.get("c.example")?.requests ?? 0;
    await fetch("https://c.example/");
    assert.equal(netMeter().instance.get("c.example")!.requests, before + 1);
  } finally {
    globalThis.fetch = original;
  }
});

test("graderfix 2026-12-09: after the daily check's wrapper goes on top, the meter is not installed a second time", async () => {
  const original = globalThis.fetch;
  const g = globalThis as typeof globalThis & { __noOutsideInstalled__?: boolean };
  const was = g.__noOutsideInstalled__;
  try {
    globalThis.fetch = (async () => answer(200)) as typeof fetch;
    installNetMeter();
    g.__noOutsideInstalled__ = false;
    const { install } = await import("./no-outside.ts");
    install();
    const top = globalThis.fetch;
    installNetMeter();
    assert.equal(globalThis.fetch, top, "before the fix the meter wrapped the fetch again here");
    const before = netMeter().instance.get("d.example")?.requests ?? 0;
    await fetch("https://d.example/");
    assert.equal(netMeter().instance.get("d.example")!.requests, before + 1, "one request is counted once");
  } finally {
    globalThis.fetch = original;
    g.__noOutsideInstalled__ = was;
  }
});

test("politeFetch: a 200 comes back whole; other statuses keep their status; a challenge is a 403", async () => {
  const replies: Response[] = [answer(200, { "content-type": "application/json", etag: "e1" }, '{"a":1}'), answer(404), answer(200, { "cf-mitigated": "challenge" }, "<html>")];
  const fetchFn = async () => replies.shift()!;
  const ok = await politeFetch("https://d.example/1", { headers: { Accept: "application/json" } }, { fetchFn, shareHolds: false });
  assert.equal(ok.status, 200);
  assert.equal(ok.ok, true);
  assert.deepEqual(await ok.json(), { a: 1 });
  assert.equal(ok.headers.get("etag"), "e1");
  const nf = await politeFetch("https://d.example/2", {}, { fetchFn, shareHolds: false });
  assert.equal(nf.status, 404);
  const ch = await politeFetch("https://d.example/3", {}, { fetchFn, shareHolds: false });
  assert.equal(ch.status, 403);
  assert.equal(ch.headers.get("cf-mitigated"), "challenge");
});

test("politeFetch: no retry, a refusing host is held for the other readers, and one request at a time per host", async () => {
  const calls: string[] = [];
  const fetchFn = async (url: string) => {
    calls.push(url);
    return url.endsWith("/no") ? answer(429) : answer(503);
  };
  const r1 = await politeFetch("https://e.example/a", {}, { fetchFn, shareHolds: true });
  assert.equal(r1.status, 503);
  assert.equal(calls.length, 1, "a 5xx is not retried by the drop-in (the readers keep their own behaviour)");
  const r2 = await politeFetch("https://e.example/no", {}, { fetchFn, shareHolds: true });
  assert.equal(r2.status, 429);
  const r3 = await politeFetch("https://e.example/a", {}, { fetchFn, shareHolds: true });
  assert.equal(r3.status, 429, "held: the same refusal comes back");
  assert.equal(calls.length, 2, "and no request was made");
  resetHosts(fetchFn);

  let busy = 0;
  let most = 0;
  const slow = async () => {
    busy++;
    most = Math.max(most, busy);
    await new Promise((r) => setTimeout(r, 20));
    busy--;
    return answer(200);
  };
  await Promise.all([1, 2, 3].map((i) => politeFetch(`https://f.example/${i}`, {}, { fetchFn: slow, shareHolds: false })));
  assert.equal(most, 1, "one request at a time to one host");
});

test("politeFetch: a timeout throws a TimeoutError, a network failure a TypeError, as fetch does", async () => {
  const hang = (_u: string, init?: RequestInit) =>
    new Promise<Response>((_r, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal!.reason)));
  await assert.rejects(politeFetch("https://g.example/", { timeoutMs: 300 }, { fetchFn: hang, shareHolds: false }), (e: Error) => e.name === "TimeoutError");
  await assert.rejects(politeFetch("https://h.example/", {}, { fetchFn: async () => Promise.reject(new TypeError("down")), shareHolds: false }), TypeError);
  const caller = AbortSignal.timeout(250);
  await assert.rejects(politeFetch("https://i.example/", { signal: caller, timeoutMs: 10_000 }, { fetchFn: hang, shareHolds: false }), (e: Error) => e.name === "TimeoutError", "the caller's own signal is honoured");
});

test("quota lines: watch past 80%, no key = no requests, no published limit = no share, provider report wins", () => {
  const counts: WindowCounts = { hour: { "api.govinfo.gov": 500, "api.congress.gov": 350 }, day: { "www.alphavantage.co": 21, "api.bls.gov": 10 }, month: { "api.the-odds-api.com": 3, "quickstats.nass.usda.gov": 40 } };
  const keys = new Set(["ALPHA_VANTAGE_API_KEY", "DATA_GOV_API_KEY", "NASS_API_KEY", "THE_ODDS_API_KEY"]);
  const now = 1_000_000_000;
  const reports = new Map([["api.the-odds-api.com", { remaining: 50, used: 450, at: now - 60_000 }]]);
  const lines = judgeQuotas(counts, (env) => env.some((e) => keys.has(e)), reports, now);
  const by = (id: string) => lines.find((l) => l.id === id)!;
  assert.equal(lines.length, KEYED_SOURCES.length);
  assert.equal(by("alpha-vantage").used, 21);
  assert.equal(by("alpha-vantage").level, "amber", `21/25 is past ${WATCH_SHARE * 100}%`);
  assert.match(by("alpha-vantage").text, /watch/);
  assert.equal(by("data-gov").used, 850, "one key, every host it opens");
  assert.equal(by("data-gov").level, "amber");
  assert.equal(by("bls").keySet, false);
  assert.match(by("bls").text, /no key set/);
  assert.equal(by("nass").share, null);
  assert.equal(by("nass").level, "green");
  assert.equal(by("the-odds-api").used, 450, "the provider's own count, not our 3");
  assert.equal(by("the-odds-api").limit, 500);
  assert.equal(by("the-odds-api").level, "amber");
  const stale = judgeQuotas(counts, () => true, new Map([["api.the-odds-api.com", { remaining: 50, used: 450, at: now - 2 * 86400_000 }]]), now);
  assert.equal(stale.find((l) => l.id === "the-odds-api")!.used, 3, "a report older than a day is not used");
});

// infra-b (2026-12-14): 167,678 Yahoo requests in 24 hours and nobody could say who made them. Each request now also
// carries the caller (the route that was running when it left: a page's server function, the tick, a job), kept per
// hour, host and caller in api_tally_callers (migration 0124).
test("callers: the incoming route names the caller, in a short fixed form", () => {
  assert.equal(callerOf("https://x.app/api/tick?then=lanes"), "tick");
  assert.equal(callerOf("https://x.app/api/collect?only=db-audit"), "collect");
  assert.equal(callerOf("https://x.app/api/jobs?marketstack=run"), "jobs:marketstack=run");
  assert.equal(callerOf("https://x.app/api/jobs?lane=stocks&force=1"), "jobs:lane=stocks");
  assert.equal(callerOf("https://x.app/api/jobs?universe=run"), "jobs:universe=run");
  assert.equal(callerOf("https://x.app/api/jobs"), "jobs");
  assert.equal(callerOf("https://x.app/_serverFn/405d0d602e95d832dc92e1e001196b172a1f08ac9a61cef45b487758d22c8c6e?createServerFn"), "page fn 405d0d602e95");
  assert.equal(callerOf("https://x.app/api/quotes?s=AAPL"), "api:quotes");
  assert.equal(callerOf("https://x.app/?tab=markets"), "page");
  assert.equal(callerOf("/api/jobs?mode=<script>"), "jobs:mode=script", "nothing odd gets through");
  assert.equal(callerOf("not a url"), "page");
});

test("callers: each request is counted under the caller running when it left, drained and restored with the host rows", async () => {
  const t = Date.UTC(2026, 11, 14, 8, 10, 0);
  const meter = new NetMeter(() => t);
  let caller: string | null = "tick";
  setCallerSource(() => caller);
  try {
    const f = meteredFetch((async () => answer(200)) as typeof fetch, meter);
    await f("https://query1.finance.yahoo.com/v7/finance/spark");
    await f("https://query1.finance.yahoo.com/v7/finance/spark");
    caller = "page fn 405d0d602e95";
    await f("https://query1.finance.yahoo.com/v8/finance/chart/AAPL");
    await meteredFetch((async () => answer(429)) as typeof fetch, meter)("https://query1.finance.yahoo.com/v8/finance/chart/MSFT");
    caller = null;
    await f("https://api.kraken.com/0/public/Ticker");
  } finally {
    setCallerSource(null);
  }
  const rows = meter.drainCallers();
  const of = (c: string) => rows.find((r) => r.host === "query1.finance.yahoo.com" && r.caller === c);
  assert.deepEqual([of("tick")?.requests, of("tick")?.refusals], [2, 0]);
  assert.deepEqual([of("page fn 405d0d602e95")?.requests, of("page fn 405d0d602e95")?.refusals], [2, 1]);
  assert.equal(rows.find((r) => r.host === "api.kraken.com")?.caller, "unknown", "no route running: 'unknown', still counted");
  assert.equal(meter.drain().find((r) => r.host === "query1.finance.yahoo.com")?.requests, 4, "the host tally is unchanged");
  meter.restoreCallers(rows);
  meter.restoreCallers(rows);
  assert.equal(meter.drainCallers().find((r) => r.caller === "tick")?.requests, 4, "a failed write is added back, never lost");
});

test("callers: the flush writes both tables; health lists each host's biggest callers for the last day", async () => {
  const { migratedDb } = await import("./test-pglite.ts");
  const sql = await migratedDb();
  const t = Date.now();
  const meter = new NetMeter(() => t);
  setCallerSource(() => "jobs:universe=run");
  try {
    const f = meteredFetch((async () => answer(200)) as typeof fetch, meter);
    for (let i = 0; i < 3; i++) await f("https://query1.finance.yahoo.com/v7/finance/spark");
  } finally {
    setCallerSource(null);
  }
  await flushNetMeter(sql as never, meter);
  const [row] = (await sql.query("select requests from api_tally_callers where caller = 'jobs:universe=run'")) as unknown as Array<{ requests: number }>;
  assert.equal(Number(row.requests), 3);
  const top = await topCallers(sql as never);
  assert.deepEqual(top["query1.finance.yahoo.com"], [{ caller: "jobs:universe=run", requests: 3, refusals: 0 }]);
});

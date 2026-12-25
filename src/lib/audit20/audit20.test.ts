// audit20 (audit track round 9 of 20): data, grading, formulas and edges. No real network: scripts/no-real-fetch.mjs is
// imported first, and every test that reaches a reader installs its own fake. Times are relative to the clock.
//   node --experimental-strip-types --test src/lib/audit20/audit20.test.ts
import "../../../scripts/no-real-fetch.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { closeAfter } from "../test-pglite.ts";
import type { Sql } from "../db.ts";
import { NetMeter, meteredFetch } from "../net-meter.ts";
import { leaseNote, withHostLeases } from "../jobs/host-lease.server.ts";
import { atStake, walkPair } from "../gap-math.ts";
import { ladderLogRow } from "./gap-rows.ts";
import { ladderLocked } from "../audit19/ladder-lock.ts";
import { batchPaths, eventsKeepMs, keepFrom, marketsFromBatch, pruneKept, relistDue, reviveKept, EVENTS_KEEP_BASE_MS, EVENTS_KEEP_MS, KEEP_MAX, RELIST_MS } from "./weather-kept.ts";

const now = Date.now();
const read = (p: string) => readFileSync(new URL(`../../../${p}`, import.meta.url), "utf8");

// ------------------------------------------------------------------ Data: the host lock's wait, across lanes vs own queue

async function leaseDb(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec(read("migrations/0352_ownerdec1_host_lease.sql"));
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return sql;
}

/** A fake Yahoo answering after `ms`; never the real one. */
const fakeYahoo = (ms: number) =>
  ((_input: RequestInfo | URL, init?: RequestInit) =>
    new Promise<Response>((resolve, reject) => {
      const timer = setTimeout(() => resolve(new Response("{}", { status: 200 })), ms);
      init?.signal?.addEventListener("abort", () => {
        clearTimeout(timer);
        reject(init.signal!.reason);
      });
    })) as typeof fetch;
const YAHOO = "https://query1.finance.yahoo.com/v8/finance/chart/SPY";
const fast = { pollMs: () => 5 };

test("host lock: a lane alone with parallel requests waits behind its own requests, not across the lanes", async () => {
  const sql = await leaseDb();
  const f = meteredFetch(fakeYahoo(40), new NetMeter());
  const r = await withHostLeases(sql, "lane grade@audit20", Date.now() + 60_000, () => Promise.all(Array.from({ length: 8 }, () => f(YAHOO).then((x) => x.status))), fast);
  assert.deepEqual(r.value, Array(8).fill(200));
  const queued = r.stats.queuedMs ?? 0;
  // Eight requests of 40 ms one at a time: the n-th waits for the n-1 before it, 28 turns of about 40 ms in all.
  assert.ok(queued >= 28 * 30, `own-queue wait ${queued} ms`);
  // No other lane holds Yahoo, so the wait across the lanes is only the lease statements (a few ms each).
  assert.ok(r.stats.waitedMs < queued / 3, `across lanes ${r.stats.waitedMs} ms vs own queue ${queued} ms`);
  assert.match(leaseNote(r.stats), /, \d+\.\d s more behind the run's own requests to the same host/);
  // The lease row's waited_ms adds the wait across the lanes only.
  const [row] = await sql<{ waited: number }>`select waited_ms::float8 as waited from host_lease where host = 'query1.finance.yahoo.com'`;
  assert.ok(row.waited < queued / 3, `host_lease.waited_ms ${row.waited}`);
});

test("host lock: with a second lane on the host, the wait across the lanes is counted as before", async () => {
  const sql = await leaseDb();
  const f = meteredFetch(fakeYahoo(30), new NetMeter());
  const lane = (name: string, n: number) => withHostLeases(sql, `lane ${name}@audit20`, Date.now() + 60_000, () => Promise.all(Array.from({ length: n }, () => f(YAHOO))), fast);
  const [grade, stocks] = await Promise.all([lane("grade", 3), lane("stocks", 6)]);
  // The grade lane's three requests one at a time, each after a stocks request or two: it waits across the lanes.
  assert.ok(grade.stats.waitedMs >= 20, `grade across lanes ${grade.stats.waitedMs} ms`);
  assert.equal(grade.stats.requests + stocks.stats.requests, 9);
  assert.ok((stocks.stats.queuedMs ?? 0) > 0, "the stocks lane's six queue behind each other too");
});

test("host lock: the per-step counts carry the own-queue wait beside the wait across lanes", () => {
  const note = leaseNote({ requests: 13, waitedMs: 1_200, maxWaitMs: 400, timeouts: 0, errors: 0, queuedMs: 8_500, bySteps: { "prices|query1.finance.yahoo.com": { step: "prices", host: "query1.finance.yahoo.com", requests: 13, heldMs: 600, waitedMs: 1_200, queuedMs: 8_500 } } });
  assert.match(note, /^host lock: 13 shared-host requests one at a time across lanes, waited 1\.2 s in all \(longest 0\.4 s\), 8\.5 s more behind the run's own requests to the same host, held longest: prices on query1\.finance\.yahoo\.com 0\.6 s \(13 requests, waited 1\.2 s, 8\.5 s behind its own\)$/);
  // A run whose requests never queued behind each other reads exactly as before.
  assert.equal(leaseNote({ requests: 2, waitedMs: 300, maxWaitMs: 200, timeouts: 0, errors: 0, queuedMs: 0 }), "host lock: 2 shared-host requests one at a time across lanes, waited 0.3 s in all (longest 0.2 s)");
});

// ------------------------------------------------------------------ Grading: the weather board's prices in one batch

test("weather-kept: an event is listed again with nothing kept, after RELIST_MS, or once its contracts closed", () => {
  const close = new Date(now + 86400_000).toISOString();
  const k = keepFrom([{ ticker: "KXHIGHNY-27JAN02-B50.5", close_time: close }, { ticker: "KXHIGHNY-27JAN02-T52", close_time: close }, { ticker: "KXHIGHNY-27JAN02-T52" }], now)!;
  assert.deepEqual(k.tickers, ["KXHIGHNY-27JAN02-B50.5", "KXHIGHNY-27JAN02-T52"], "each contract once");
  assert.equal(k.firstClose, close);
  assert.equal(relistDue(undefined, now), true);
  assert.equal(relistDue(k, now + 60_000), false);
  assert.equal(relistDue(k, now + RELIST_MS), true);
  assert.equal(relistDue(k, now - 60_000), true, "a copy from the future is not trusted");
  assert.equal(relistDue({ ...k, firstClose: new Date(now - 1).toISOString() }, now), true);
  assert.equal(keepFrom([], now), null);
  const by = new Map([["KXHIGHNY-27JAN02-B50.5", { ticker: "KXHIGHNY-27JAN02-B50.5", status: "active" }]]);
  assert.equal(marketsFromBatch(k, by), null, "a contract missing from the batch: the event is listed again");
  by.set("KXHIGHNY-27JAN02-T52", { ticker: "KXHIGHNY-27JAN02-T52", status: "closed" });
  assert.equal(marketsFromBatch(k, by), null, "a contract no longer open: listed again (the list asks status=open)");
  by.set("KXHIGHNY-27JAN02-T52", { ticker: "KXHIGHNY-27JAN02-T52", status: "active" });
  assert.deepEqual(marketsFromBatch(k, by)?.map((m) => m.ticker), k.tickers);
  assert.deepEqual(reviveKept({ A: k, B: { at: "x", tickers: ["T"] }, C: { ...k, tickers: [] }, D: null }), { A: k });
  assert.deepEqual(reviveKept([k]), {});
  const paths = batchPaths(Array.from({ length: 130 }, (_, i) => `T${i}`));
  assert.equal(paths.length, 2);
  assert.match(paths[0], /^\/markets\?limit=100&tickers=T0,T1,/);
  const many = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`E${i}`, { ...k, at: now + i }]));
  assert.equal(Object.keys(pruneKept(many, null)).length, KEEP_MAX);
  assert.deepEqual(Object.keys(pruneKept(many, new Set(["E1", "E39", "X"]))).sort(), ["E1", "E39"]);
});

test("weather-kept: a series' event list is kept two hours only while both shown events are kept and still open", () => {
  const order = (id: string) => Number(id.slice(-2));
  const close = new Map([["E-01", now + 3600_000], ["E-02", now + 25 * 3600_000], ["E-03", now + 49 * 3600_000]]);
  const at = (id: string) => close.get(id) ?? null;
  assert.equal(eventsKeepMs(["E-03", "E-02", "E-01"], now, at, order), EVENTS_KEEP_MS, "E-01 and E-02 shown, both open");
  assert.equal(eventsKeepMs(["E-01", "E-02"], now + 2 * 3600_000, at, order), EVENTS_KEEP_BASE_MS, "the soonest has closed: an hour, as before");
  assert.equal(eventsKeepMs(["E-01", "E-09"], now, at, order), EVENTS_KEEP_BASE_MS, "a shown event with nothing kept");
  assert.equal(eventsKeepMs(["E-01"], now, at, order), EVENTS_KEEP_BASE_MS, "one event listed");
  assert.equal(eventsKeepMs(null, now, at, order), EVENTS_KEEP_BASE_MS);
  assert.ok(EVENTS_KEEP_MS === 2 * 3600_000 && EVENTS_KEEP_BASE_MS === 3600_000);
});

const day = (d: number) => new Date(now + d * 86400_000).toISOString().slice(0, 10);
const MON = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const eventOf = (series: string, d: string) => `${series}-${d.slice(2, 4)}${MON[Number(d.slice(5, 7)) - 1]}${d.slice(8, 10)}`;

/** A fake network for the weather board: Kalshi's lists and markets (three ranges an event), the forecasts and the Weather Service. */
function weatherNetwork(opts: { drop?: (ticker: string) => boolean; bid?: number } = {}) {
  const asked: string[] = [];
  const bid = opts.bid ?? 0.3;
  const market = (ticker: string, i: number) => ({ ticker, yes_sub_title: `${50 + 2 * i}° to ${51 + 2 * i}°`, yes_bid_dollars: (bid).toFixed(2), yes_ask_dollars: (bid + 0.04).toFixed(2), last_price_dollars: (bid + 0.02).toFixed(2), close_time: new Date(now + 3 * 86400_000).toISOString(), strike_type: "between", floor_strike: 50 + 2 * i, cap_strike: 51 + 2 * i, status: "active" });
  const fake = (async (input: string | URL) => {
    const url = new URL(String(input));
    if (url.host === "api.elections.kalshi.com") {
      asked.push(`${url.pathname}?${[...url.searchParams.keys()].join("&")}`);
      const series = url.searchParams.get("series_ticker");
      if (url.pathname.endsWith("/events")) return Response.json({ events: [1, 2].map((d) => ({ event_ticker: eventOf(series ?? "X", day(d)) })) });
      const tickers = url.searchParams.get("tickers");
      if (tickers) return Response.json({ markets: tickers.split(",").filter((t) => !opts.drop?.(t)).map((t) => market(t, Number(t.slice(-1)))) });
      const ev = url.searchParams.get("event_ticker") ?? "";
      return Response.json({ markets: [2, 0, 1].map((i) => market(`${ev}-B${i}`, i)) });
    }
    if (url.host === "api.open-meteo.com") {
      const days = [day(0), day(1), day(2), day(3)];
      const daily: Record<string, unknown> = { time: days };
      for (const m of ["gfs_seamless", "ecmwf_ifs025", "icon_seamless"]) for (const f of ["temperature_2m_max", "temperature_2m_min"]) daily[`${f}_${m}`] = days.map(() => 52);
      return Response.json({ daily });
    }
    if (url.host === "previous-runs-api.open-meteo.com") return Response.json({ hourly: { time: [] } });
    if (url.host === "api.weather.gov" && url.pathname.startsWith("/points/")) return Response.json({ properties: { forecastGridData: `https://api.weather.gov/gridpoints/T${url.pathname.slice(8)}` } });
    if (url.host === "api.weather.gov") {
      const values = [0, 1, 2, 3].map((d) => ({ validTime: `${day(d)}T12:00:00+00:00/PT12H`, value: 11 }));
      return Response.json({ properties: { maxTemperature: { values }, minTemperature: { values } } });
    }
    return new Response("not here", { status: 404 });
  }) as typeof fetch;
  return { asked, fake };
}

test("the weather board: the second refresh reads every price in one request instead of fourteen, with the same rows", async () => {
  const { aliasImports, migratedDb, DB_STUB } = await import("../test-pglite.ts");
  aliasImports({ "@/lib/db": DB_STUB });
  const sql = await migratedDb();
  (globalThis as { __testSql__?: unknown }).__testSql__ = sql;
  const w = await import("../weather.functions.ts");
  const guard = await import("../bets-guard.ts");
  const real = globalThis.fetch;
  const markets = (asked: string[]) => asked.filter((a) => a.startsWith("/trade-api/v2/markets"));
  const strip = (rows: Awaited<ReturnType<typeof w.weatherAnswer.compute>>) => rows.map((c) => c.days.map((d) => [d.eventId, d.rows.map((r) => [r.ticker, r.label, r.crowd, r.ours])]));
  const net = weatherNetwork();
  globalThis.fetch = net.fake;
  let first: Awaited<ReturnType<typeof w.weatherAnswer.compute>>;
  try {
    guard.forgetTurns();
    first = await w.weatherAnswer.compute();
    assert.equal(markets(net.asked).length, 14, "seven cities, two days: one list read an event, as before");
    assert.ok(first.every((c) => c.days.length === 2 && c.days.every((d) => d.rows.length === 3)));
    assert.ok(first.every((c) => c.days.every((d) => d.rows.map((r) => r.ticker).join() === [0, 1, 2].map((i) => `${d.eventId}-B${i}`).join())), "ranges in strike order");
    const [row] = await sql<{ value: Record<string, { tickers: string[] }> }>`select value from kv where key = 'weather-markets-kept'`;
    assert.equal(Object.keys(row.value).length, 14);
    net.asked.length = 0;
    guard.forgetTurns();
    const second = await w.weatherAnswer.compute();
    assert.deepEqual(markets(net.asked), ["/trade-api/v2/markets?limit&tickers"], "one batched price read for 42 contracts");
    assert.deepEqual(strip(second), strip(first), "the same rows from the same prices");
  } finally {
    globalThis.fetch = real;
  }
  // New prices are read (the batch is not a kept copy of prices), and a contract the batch does not answer sends only
  // its own event back to the list.
  const moved = weatherNetwork({ bid: 0.6, drop: (t) => t.startsWith(eventOf("KXHIGHCHI", day(1))) && t.endsWith("-B1") });
  globalThis.fetch = moved.fake;
  try {
    guard.forgetTurns();
    const third = await w.weatherAnswer.compute();
    assert.deepEqual(markets(moved.asked), ["/trade-api/v2/markets?limit&tickers", "/trade-api/v2/markets?limit&status&event_ticker"]);
    const before = new Map(first!.flatMap((c) => c.days.flatMap((d) => d.rows.map((r) => [r.ticker, r.crowd] as const))));
    const after = third.flatMap((c) => c.days.flatMap((d) => d.rows));
    assert.equal(after.length, 42);
    assert.ok(after.every((r) => before.has(r.ticker) && before.get(r.ticker) !== r.crowd), "every row shows the new quote");
    assert.equal(third.flatMap((c) => c.days).length, 14);
  } finally {
    globalThis.fetch = real;
  }
  // The event lists, kept an hour before audit20: at 90 minutes still kept (both shown events open), at 130 read again.
  const ageEvents = (ms: number) => sql.query(`update kv set value = jsonb_set(value, '{cities}', (select jsonb_object_agg(k, jsonb_set(v, '{events,at}', to_jsonb(($1)::float8))) from jsonb_each(value->'cities') as e(k, v))) where key = 'weather-board-inputs'`, [Date.now() - ms]);
  for (const [ms, lists] of [[90 * 60_000, 0], [130 * 60_000, 7]] as const) {
    await ageEvents(ms);
    const net2 = weatherNetwork();
    globalThis.fetch = net2.fake;
    try {
      guard.forgetTurns();
      const got = await w.weatherAnswer.compute();
      assert.equal(net2.asked.filter((a) => a.startsWith("/trade-api/v2/events")).length, lists, `event lists asked with the list ${ms / 60_000} min old`);
      assert.equal(got.flatMap((c) => c.days).length, 14);
    } finally {
      globalThis.fetch = real;
    }
  }
});

test("the weather board's batch: wired in readWeather, and the list read kept as the fallback", () => {
  const src = read("src/lib/weather.functions.ts");
  assert.match(src, /batchPaths\(due\.flatMap\(\(id\) => kept\[id\]\.tickers\)\)/);
  assert.match(src, /const listed = batched \?\? \(\(\(await ask\(`\/markets\?limit=100&status=open&event_ticker=\$\{eventId\}`\)\)/);
  assert.match(src, /if \(!batched\) prices\?\.keep\(eventId, listed\);/);
});

// ------------------------------------------------------------------ Edges: the Nasdaq Trader pause, read as stored

test("lanes-check shows the stored Nasdaq Trader pause (status, time, words) and nothing when there is none", async () => {
  const { migratedDb } = await import("../test-pglite.ts");
  const sql = await migratedDb();
  const { lanesCheck } = await import("../jobs/lanes-check.server.ts");
  assert.deepEqual((await lanesCheck(sql, { windows: 2 })).holds, { "halts-state": null });
  const paused = { status: 503, at: new Date(now - 7 * 3600_000).toISOString(), why: "answered with a web page instead of the feed" };
  await sql.query(`insert into kv (key, value, at) values ('halts-state', $1::jsonb, now())`, [JSON.stringify({ lastTry: paused.at, paused })]);
  assert.deepEqual((await lanesCheck(sql, { windows: 2 })).holds, { "halts-state": paused });
  // Read only: the pause is still there, untouched.
  const [row] = await sql<{ value: { paused: unknown } }>`select value from kv where key = 'halts-state'`;
  assert.deepEqual(row.value.paused, paused);
});

// ------------------------------------------------------------------ Formulas: the walk past a first stretch eaten by the round-up

test("walkPair: a first pair eaten by Kalshi's round-up no longer ends a walk the pairs behind it pay for", () => {
  // Kalshi index rate 0.035, "yes" 48c x1 then 48.1c x99; "no" on a free book at 51c x200. One pair: 1c gap less a 1c
  // fee (0.035 x 0.48 x 0.52 = 0.87c, rounded up) = 0. A hundred as one order: 0.874 + 86.5c = 87.4c, rounded to 88c.
  const yes = { levels: [{ price: 0.48, size: 1 }, { price: 0.481, size: 99 }], rate: 0.035, roundUp: true };
  const no = { levels: [{ price: 0.51, size: 200 }], rate: 0, roundUp: false };
  const w = walkPair(yes, no);
  assert.equal(w.pairs, 100);
  const fee = Math.ceil((0.035 * 0.48 * 0.52 + 99 * 0.035 * 0.481 * 0.519) * 100 - 1e-9) / 100;
  assert.ok(Math.abs(fee - 0.88) < 1e-9, `fee ${fee}`);
  assert.ok(Math.abs(w.profit - (100 - (0.48 + 0.51) - 99 * (0.481 + 0.51) - fee)) < 1e-9, `profit ${w.profit}`);
  assert.ok(w.profit > 0.02 - 1e-9);
  // The first step locks in nothing on its own, and a stake that stops there is read as such.
  assert.ok(w.steps[0].profit <= 1e-9);
  assert.ok(atStake(w.steps, 0.99).profit <= 1e-9);
  // Past a pair that costs a dollar before fees nothing is added; a walk that never pays stays empty.
  const dear = walkPair({ ...yes, levels: [...yes.levels, { price: 0.49, size: 500 }] }, no);
  assert.equal(dear.pairs, 100, "49c + 51c is a dollar: not taken");
  assert.deepEqual(walkPair({ levels: [{ price: 0.48, size: 1 }], rate: 0.035, roundUp: true }, no), { pairs: 0, outlay: 0, fees: 0, profit: 0, steps: [] });
  // The best run is kept: a stretch that would lose more than the round-up it shares is left off.
  const lossy = walkPair({ levels: [{ price: 0.4, size: 10 }, { price: 0.489, size: 1000 }], rate: 0.07, roundUp: true }, { levels: [{ price: 0.5, size: 2000 }], rate: 0, roundUp: false });
  assert.equal(lossy.pairs, 10);
  const page = read("src/components/bet-gaps.tsx");
  assert.match(page, /if \(!\(at\.pairs > 0\) \|\| !\(at\.profit > 0\)\) return null;/);
});

// ------------------------------------------------------------------ Edges: the outside marks keep to their own share

test("runBets gives the outside marks their own share, not the run's whole end", async () => {
  const L = await import("../function-limits.ts");
  assert.equal(L.BETS_SHARES.outside, 45_000);
  assert.ok(L.BETS_SHARES.outside < L.OUTSIDE_RUN_MS);
  const ledger = read("src/lib/ledger.server.ts");
  assert.match(ledger, /part\(trail, "outside marks", \(\) => import\("@\/lib\/outside-ledger\.server"\)\.then\(\(m\) => m\.markOutside\(sql, share\(LIMITS\.BETS_SHARES\.outside\)\)\)/);
  assert.doesNotMatch(ledger, /markOutside\(sql, end\)/);
});

test("the gap record logs a ladder by what its pairs on offer lock in as one order a leg", () => {
  // Kalshi index ladder (rate 0.035), easier ask 40c, harder bid 42c, 50 on offer: one contract is eaten by the round-up
  // (net 0), fifty lock in 15c (audit19's own example).
  const locked = ladderLocked("kalshi", 0.4, 0.035, 0.42, 0.035, 50)!;
  const live = { gap: 0.02, net: 0, shares: 50, locked };
  const row = ladderLogRow(live)!;
  assert.ok(Math.abs(row.profit - 0.15) < 1e-6, `profit ${row.profit}`);
  assert.ok(Math.abs(row.outlay - (50 - 0.15)) < 1e-6, "price and both fees: 50 x 98c + 85c of fees");
  // Before: not logged (one contract left nothing).
  assert.equal(ladderLogRow({ ...live, locked: undefined }), null);
  // Polymarket (no size on offer): as before, one pair at the one-contract figure, the price as the outlay.
  assert.deepEqual(ladderLogRow({ gap: 0.03, net: 0.01, shares: null, locked: null }), { profit: 0.01, outlay: 0.97 });
  assert.equal(ladderLogRow({ gap: 0.01, net: -0.01, shares: 10, locked: -0.1 }), null);
  assert.equal(ladderLogRow(null), null);
  // audit22 (register 2026-12-25-audit22-gap-record-at-100): the record's ladder is capped at 100 pairs first.
  assert.match(read("src/lib/bets.server.ts"), /const row = ladderLogRow\(recordLadder\(gap\.live\)\);/);
});

// ------------------------------------------------------------------ Edges: the 11:30Z bets window replays as cut short

test("the 11:30Z bets note of 2026-12-24 (as kept) reads as degraded, not failed; another failure word still fails it", async () => {
  const { laneVerdict } = await import("../jobs/lane-verdict.ts");
  const { noteState } = await import("../collector-budget.ts");
  // The kept note (kv bets-notes, 600 characters), read at 13:33Z on 2026-12-24.
  const kept = "bets stored 0 Kalshi (0 pages, partial) and 12080 Polymarket (600 most traded events); an exchange refused a request; 57 closed bets taken off in 9s; 34 prices written down · question groups kept 14803 (9 closed) · list counts kept (100075 bets) · value: 1601 price points, 8 late entries, 0 late exits · graded by the grading job · gaps not checked: no pairs · outside: asked about 5 questions of 15 due in 7s, wrote 0 marks, 9 left for later (exchange refused); Kalshi 10 questions in 0 batched requests · bet models: 17 references (crypto 12, sports 5), 0 new today, 1 flagged (0 new) · picks: 1 b";
  assert.equal(noteState(kept), "degraded");
  const v = laneVerdict([{ name: "bets", note: kept, ran: true }]);
  assert.equal(v.status, "degraded");
  assert.deepEqual(v.fresh, []);
  // The outside clause alone, and with a real failure beside it.
  assert.equal(noteState("outside: asked about 5 questions of 15 due in 7s, wrote 0 marks, 9 left for later (exchange refused)"), "degraded");
  assert.equal(noteState(`${kept} · strategy failed: Upstream 500`), "failed");
  assert.equal(noteState("outside: Kalshi refused the request"), "failed", "only the outside marks' own clause is read as the pause");
});

// ------------------------------------------------------------------ Formulas: the gaps list shows the board's one figure

test("the gaps list and the board give the same figure on every pair (one order a side of 100)", async () => {
  const { crossAtSize, crossLegs, pairBest, pairContracts, LIST_CONTRACTS } = await import("../bets-strategy.ts");
  const { crossGap } = await import("../bets-board.ts");
  const { compareGaps } = await import("../audit16/gap-recompute.ts");
  assert.equal(LIST_CONTRACTS, 100);
  // A fixed spread of stored quotes: every cent from 2c to 97c on the Kalshi ask, gaps of 0.5c to 4c, three fee rates.
  let gapped = 0;
  let eatenOnOne = 0;
  const rows = [];
  for (let k = 0.02; k < 0.97; k += 0.01) for (const g of [0.005, 0.01, 0.015, 0.02, 0.04]) for (const rate of [0.07, 0.035, null]) {
    const kAsk = Math.round(k * 100) / 100, kBid = kAsk - 0.01, pBid = Math.min(0.99, kAsk + g), pAsk = Math.min(0.995, pBid + 0.01);
    const one = crossLegs(kBid, kAsk, rate, pBid, pAsk, 0.02);
    if (!(one.gap > 0)) continue;
    gapped++;
    const list = crossAtSize(kBid, kAsk, rate, pBid, pAsk, 0.02)!;
    const board = crossGap({ venue: "kalshi", price: kAsk, bid: kBid, ask: kAsk, feeRate: rate }, { venue: "polymarket", price: pBid, bid: pBid, ask: pAsk, feeRate: 0.02 } as never);
    assert.ok(Math.abs(list.net - (board.afterFees as number)) < 1e-12, `${kAsk} ${g} ${rate}: list ${list.net} board ${board.afterFees}`);
    assert.ok(Math.abs(list.net - pairBest({ venue: "kalshi", bid: kBid, ask: kAsk, feeRate: rate }, { venue: "polymarket", bid: pBid, ask: pAsk, feeRate: 0.02 }, 100)!.pays) < 1e-12);
    if (!(one.net > 1e-9) && list.net > 1e-9) eatenOnOne++;
    rows.push({ kId: "K", pId: "P", kBid, kAsk, kRate: rate, pBid, pAsk, pRate: 0.02, sqlNet1: one.net, sqlPays100: list.net });
  }
  assert.ok(gapped > 500, `gapped ${gapped}`);
  assert.ok(eatenOnOne > 0, "some pairs are eaten on one contract and pay on the list's figure");
  // The gap check names any pair where the two figures part.
  const c = compareGaps(rows, []);
  assert.equal(c.oneFigure.checked, gapped);
  assert.equal(c.oneFigure.differ, 0);
  assert.deepEqual(c.mismatches, []);
  // Live: up to 100 a side, limited by the walk's paying depth, else the size at the best prices.
  assert.equal(pairContracts(40, 500), 40);
  assert.equal(pairContracts(0, 7), 7);
  assert.equal(pairContracts(null, null), 100);
  assert.equal(pairContracts(2000, 3000), 100);
  assert.equal(pairContracts(0, 0), 100);
  const server = read("src/lib/bets.server.ts");
  assert.match(server, /const net = crossAtSize\(kBid, kAsk, kRate, pBid, pAsk, pRate\)\?\.net \?\? net1;/);
  assert.match(server, /const contracts = pairContracts\(walk\?\.pairs \?\? null, shares\);/);
  assert.match(server, /net: gap - feesAt,/);
  // "Eaten on one contract" is only a hover note on the page.
  const page = read("src/components/bet-gaps.tsx");
  assert.match(page, /title=\{live && live\.net > 0 && live\.net1 != null && !\(live\.net1 > 0\) && !gap\.differs \? "Eaten by fees on one contract a side/);
  assert.doesNotMatch(page, /one contract alone is eaten by fees/);
  assert.doesNotMatch(page, /\(one set alone: eaten by fees\)/);
});

// ------------------------------------------------------------------ Data: the Nasdaq Trader pause cleared by hand, once

test("halts-clear: dry prints the pause, a write must name it, clears only it, and a second clear is refused", async () => {
  const { aliasImports, migratedDb, DB_STUB } = await import("../test-pglite.ts");
  aliasImports({ "@/lib/db": DB_STUB });
  const sql = await migratedDb();
  const { haltsClear } = await import("./halts-clear.server.ts");
  const { HALTS_CLEARED_KEY } = await import("./halts-clear.ts");
  // Nothing held.
  const none = await haltsClear(sql, { dry: true, since: null });
  assert.equal(none.paused, null);
  assert.equal(none.mayClear, false);
  const paused = { status: 503, at: "2026-12-24T06:07:12.345Z", why: "answered with a web page instead of the feed" };
  const state = { lastTry: "2026-12-24T06:07:10.000Z", lastOk: "2026-12-24T05:37:00.000Z", lastNote: "refused: the feed answered with a web page instead of the feed", paused };
  await sql.query(`insert into kv (key, value, at) values ('halts-state', $1::jsonb, now())`, [JSON.stringify(state)]);
  const value = async () => ((await sql<{ value: Record<string, unknown> }>`select value from kv where key = 'halts-state'`)[0]?.value ?? null);
  // Dry (the default): prints the plan, writes nothing.
  const dry = await haltsClear(sql, { dry: true, since: null });
  assert.equal(dry.ok, true);
  assert.equal(dry.wrote, false);
  assert.equal(dry.mayClear, true);
  assert.deepEqual(dry.paused, paused);
  assert.match(dry.text, /^clears www\.nasdaqtrader\.com paused since 2026-12-24 06:07 UTC \(answered with a web page instead of the feed, status 503\)/);
  assert.deepEqual((await value())!.paused, paused);
  // A write without the pause's time, or with another time, clears nothing.
  const bare = await haltsClear(sql, { dry: false, since: null });
  assert.equal(bare.ok, false);
  assert.equal(bare.wrote, false);
  const wrong = await haltsClear(sql, { dry: false, since: "2026-12-24T07:00" });
  assert.equal(wrong.ok, false);
  assert.match(String(wrong.error), /not 2026-12-24T07:00/);
  assert.deepEqual((await value())!.paused, paused);
  // The write: only `paused` goes; lastTry and lastOk stay; the clear is logged.
  const w = await haltsClear(sql, { dry: false, since: "2026-12-24T06:07", now: Date.parse("2026-12-24T15:31:00Z") });
  assert.equal(w.ok, true);
  assert.equal(w.wrote, true);
  const after = (await value())!;
  assert.equal("paused" in after, false);
  assert.equal(after.lastTry, state.lastTry);
  assert.equal(after.lastOk, state.lastOk);
  assert.match(String(after.lastNote), /cleared by hand at 2026-12-24T15:31/);
  const [log] = await sql<{ value: Array<{ at: string; host: string; paused: unknown }> }>`select value from kv where key = ${HALTS_CLEARED_KEY}`;
  assert.equal(log.value.length, 1);
  assert.equal(log.value[0].host, "www.nasdaqtrader.com");
  assert.deepEqual(log.value[0].paused, paused);
  // A new refusal pauses again (the readers' rule, unchanged); the second clear is refused: the owner's yes was once.
  const again = { status: 403, at: "2026-12-24T16:00:00.000Z", why: "refused (403)" };
  await sql.query(`update kv set value = value || $1::jsonb where key = 'halts-state'`, [JSON.stringify({ paused: again })]);
  const second = await haltsClear(sql, { dry: false, since: "2026-12-24T16:00" });
  assert.equal(second.ok, false);
  assert.equal(second.wrote, false);
  assert.match(String(second.error), /already cleared once, at 2026-12-24 15:31 UTC/);
  assert.deepEqual((await value())!.paused, again);
});

test("halts-clear's route is window-only and dry by default, and both readers still pause on a refusal", () => {
  const route = read("src/routes/api/collect.ts");
  const at = route.indexOf('"halts-clear"');
  assert.ok(at > 0);
  const block = route.slice(at, at + 700);
  assert.match(block, /tickWindowOpen\(new Date\(\)\)/);
  assert.match(block, /dry: params\.get\("dry"\) !== "0", since: params\.get\("since"\)/);
  const halts = read("src/lib/halts.server.ts");
  assert.match(halts, /if \(state\.paused\) return/);
  // (loose enough for audit20-halts.patch, which adds the answer's type and a sample to the same pause)
  assert.match(halts, /await mergeState\(sql, \{ paused: \{ status, at: new Date\(\)\.toISOString\(\), why\b/);
  const symbols = read("src/lib/symbol-master.server.ts");
  assert.match(symbols, /if \(halts\?\.value\?\.paused\) return/);
  assert.match(symbols, /const patch = \{ paused: \{ status: got\.refused/);
});

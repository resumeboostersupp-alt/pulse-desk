// audit19 (audit track round 8 of 20, 2026-12-24): audit18's ranked list and the 10:00Z lanes-on window, pinned on pure
// code, stored wordings, an in-memory Postgres and a fake network. No request leaves the machine
// (scripts/no-real-fetch.mjs, also loaded by scripts/audit19-suite.test.mjs).
//
//   node --experimental-strip-types --test src/lib/audit19/audit19.test.ts
import "../../../scripts/no-real-fetch.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { closeAfter } from "../test-pglite.ts";
import type { Sql } from "../db.ts";
import { STEP_PLAN } from "../jobs/lanes.ts";
import { NEWS_SOURCES } from "../news-pipeline.ts";
import { judgeJobs, type JobsInput } from "../jobs/jobs-health.ts";
import { latestTrail, part, partSeconds, startTrail, trailWords } from "../jobs/bets-parts.ts";
import { judgeSources, gatedConnection, FLAP_MIN_CHECKS, type SourceHistory } from "../source-watch.ts";
import { batchPaths, eventFromBatch, keepFrom, relistDue, reviveKept, RELIST_MS } from "./econ-kept.ts";
import { ladderLocked } from "./ladder-lock.ts";
import { legFee } from "../bets-strategy.ts";

const read = (p: string) => readFileSync(new URL(`../../../${p}`, import.meta.url), "utf8");
const now = Date.now();

// ------------------------------------------------------------------ Data: the lane map lists every news feed's host

test("every news pipeline feed's host is listed for the 'news sources' step (www.newswire.ca was reached undeclared at 10:00Z)", () => {
  const listed = new Set(STEP_PLAN["news sources"].hosts);
  const feeds = NEWS_SOURCES.map((s) => s.host).filter((h) => /^[a-z0-9.-]+$/.test(h));
  assert.ok(feeds.length >= 20, `the feed list is read (${feeds.length})`);
  const missing = [...new Set(feeds)].filter((h) => !listed.has(h));
  assert.deepEqual(missing, [], `news pipeline hosts not in the lane map: ${missing.join(", ")}`);
  assert.equal(STEP_PLAN["news sources"].lane, "feeds");
});

// ------------------------------------------------------------------ Data: health counts real takeovers since lanes-on

const jobsInput = (sinceOn: JobsInput["sinceOn"]): JobsInput => ({
  mode: { lanes: true, grading: "collector", at: "2026-12-24T10:02:45.896Z" },
  last: [],
  week: [],
  grading: [],
  shadow: { windows: 6, wouldSkip: 0, firstSlot: null },
  undeclared: [],
  paused: [],
  // host_lease at 10:36Z on 12-24: the running count, 7 (six of them the stopped 05:00Z run's stale leases).
  locks: [{ host: "query1.finance.yahoo.com", holder: "lane stocks watch@1", held: false, requests: 521, waitedMs: 106142, maxWaitMs: 1414, timeouts: 3, takeovers: 7, since: "2026-12-23T07:37:18Z", lastStart: "2026-12-24T10:09:04Z" }],
  sinceOn,
});

test("health: with the takeover log, only real takeovers since the lanes went on are a problem; without it, the running count as before", () => {
  const base = { at: "2026-12-24T10:02:45.896Z", week: [], undeclared: [] };
  // The 10:36Z read: one stale lease let go (data.cdc.gov from the 05:00Z run), no real takeover.
  const quiet = judgeJobs(jobsInput({ ...base, takeovers: { real: 0, stale: 1 } }), now);
  assert.doesNotMatch(quiet.text, /ran out under a request/, quiet.text);
  assert.equal(quiet.hostLocks?.takeovers, 7, "the running count is still shown");
  assert.deepEqual(quiet.sinceOn?.takeovers, { real: 0, stale: 1 });
  const real = judgeJobs(jobsInput({ ...base, takeovers: { real: 2, stale: 0 } }), now);
  assert.match(real.text, /a shared host's lease ran out under a request 2 times since the lanes went on \(two lanes may have overlapped\)/);
  assert.equal(real.level, "amber");
  // Before migration 0353 (log unreadable): the old sentence, word for word.
  const old = judgeJobs(jobsInput({ ...base, takeovers: null }), now);
  assert.match(old.text, /a shared host's lease ran out under a request 7 times \(two lanes may have overlapped\)/);
  assert.match(read("src/lib/jobs/jobs-health.ts"), /from host_lease_takeover where at >= \$1::timestamptz/);
  const server = read("src/lib/jobs/jobs-health.server.ts");
  assert.match(server, /SINCE_ON_TAKEOVERS_SQL, \[onAt\]\)[\s\S]{0,200}\.catch\(\(\) => null\)/);
});

test("health's takeover query reads real and stale rows since a time (PGlite, migration 0353)", async () => {
  const { SINCE_ON_TAKEOVERS_SQL } = await import("../jobs/jobs-health.ts");
  const sql = await memoryDb(["migrations/0353_audit18_host_lease_takeover.sql"]);
  await sql.query(`insert into host_lease_takeover (at, host, taker, taken_from, stale) values (now() - interval '2 hours', 'a', 't', 'f', false), (now() - interval '10 minutes', 'data.cdc.gov', 't', 'f', true), (now() - interval '5 minutes', 'b', 't', 'f', false)`);
  const [r] = await sql.query<{ real: number; stale: number }>(SINCE_ON_TAKEOVERS_SQL, [new Date(Date.now() - 3600_000).toISOString()]);
  assert.deepEqual({ real: Number(r.real), stale: Number(r.stale) }, { real: 1, stale: 1 });
});

// ------------------------------------------------------------------ Edges: the exchanges' run leaves a breadcrumb

test("the exchanges' run's trail names the part running and the parts done, with their seconds", async () => {
  let t = 1_000_000;
  const clock = () => t;
  const trail = startTrail(t);
  assert.equal(latestTrail(), trail);
  await part(trail, "refresh", async () => (t += 21_000), clock);
  await part(trail, "gap check", async () => (t += 12_000), clock);
  // A part that throws still gets its seconds.
  await assert.rejects(part(trail, "picks", async () => { t += 500; throw new Error("x"); }, clock));
  let release!: () => void;
  const hang = part(trail, "outside marks", () => new Promise<void>((r) => (release = r)), clock);
  t += 170_000;
  assert.equal(trailWords(trail, t), "running: outside marks for 170.0 s (from 33.5 s into the run); before it: refresh 21.0 s, gap check 12.0 s, picks 0.5 s");
  release();
  await hang;
  assert.equal(trailWords(trail, t), "between parts after outside marks; done: refresh 21.0 s, gap check 12.0 s, picks 0.5 s, outside marks 170.0 s");
  assert.equal(trailWords(null), null);
  // Every run's kept note carries the parts' seconds, slowest first.
  assert.deepEqual(partSeconds(trail), [["outside marks", 170], ["refresh", 21], ["gap check", 12], ["picks", 0.5]]);
});

test("every exchanges' run keeps its parts' seconds with its note, and health passes them on (kv 'bets-notes')", () => {
  const ledger = read("src/lib/ledger.server.ts");
  assert.match(ledger, /\{ at: new Date\(\)\.toISOString\(\), ok: true, note, parts: partSeconds\(trail\) \}/);
  const health = read("src/lib/bets-health.server.ts");
  assert.match(health, /const parts = keptParts\(n\.parts\);\s+return \{ at: String\(n\.at \?\? ""\), ok: n\.ok === true, note: n\.note\.slice\(0, 600\), \.\.\.\(parts \? \{ parts \} : \{\}\) \};/);
});

test("runBets marks each of its eleven parts, and the lane's note for a run it leaves at the deadline carries the trail", () => {
  const ledger = read("src/lib/ledger.server.ts");
  const run = ledger.slice(ledger.indexOf("export async function runBets("), ledger.indexOf("/** Totals of the price store"));
  for (const name of ["refresh", "question groups", "list counts", "value snaps", "grading", "gap check", "outside marks", "bet models", "picks", "bet media", "strategy"]) assert.match(run, new RegExp(`part\\(trail, "${name}", `), name);
  assert.match(run, /const trail = startTrail\(\);/);
  const lane = read("src/lib/jobs/run-lane.server.ts");
  assert.match(lane, /const trail = name === BETS_STEP \? trailWords\(latestTrail\(\)\) : null;/);
  assert.match(lane, /release its leases\$\{trail \? ` \(\$\{trail\}\)` : ""\}`;/);
});

// ------------------------------------------------------------------ Edges: no flapping alarm for a gated host

test("the source watch raises no flapping alarm for a gated host's connection; an ungated one still flaps", () => {
  assert.equal(gatedConnection("eia"), true, "api.eia.gov is under the owner's pause");
  assert.equal(gatedConnection("kalshi"), false);
  // A day of checks, half of them in trouble, ending in "not probed" (the connection check stops at the gate).
  const recent: Array<[string, 0 | 1]> = Array.from({ length: FLAP_MIN_CHECKS + 2 }, (_, i) => [new Date(now - (23 - i * 2) * 3600_000).toISOString(), (i % 2) as 0 | 1]);
  recent[recent.length - 1][1] = 1;
  const entry = (name: string) => ({ name, state: "not probed" as const, since: new Date(now - 30 * 3600_000).toISOString(), lastOk: null, probed: "refusing" as const, recent: recent.map((r) => [...r] as [string, 0 | 1]) });
  const history: SourceHistory = { eia: entry("US Energy Information Administration"), "open-meteo": entry("Open-Meteo") };
  const w = judgeSources(history, [], now);
  assert.ok(!w.alarms.some((a) => a.id === "eia"), JSON.stringify(w.alarms));
  assert.ok(w.alarms.some((a) => a.id === "open-meteo" && /was in trouble on \d+ of its \d+ checks/.test(a.text)), "an ungated source with the same day still flaps");
});

// ------------------------------------------------------------------ Grading: sig4's first-grade check reads the newest sessions

async function memoryDb(migrations: string[] = []): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  for (const m of migrations) await pg.exec(read(m));
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return sql;
}

test("sig4's first-grade check reads the NEWEST ten recorded sessions, oldest first (it read the first ten ever written)", async () => {
  const sql = await memoryDb();
  await sql.query(`create table estimates (id bigserial primary key, kind text, subject text, slot timestamptz, detail jsonb, outcome jsonb)`);
  await sql.query(`create table closes_daily (symbol text, day date)`);
  await sql.query(`create table kv (key text primary key, value jsonb, at timestamptz)`);
  // Twelve sessions, written in a shuffled order, the newest 20 days back: nothing is graded and no close is stored.
  const days = Array.from({ length: 12 }, (_, i) => new Date(now - (20 + 11 - i) * 86400_000).toISOString().slice(0, 10));
  for (const d of [...days].sort(() => 0.5 - Math.random())) await sql.query(`insert into estimates (kind, subject, slot, detail) values ('screener4-best-day', 'stocks', $1::date, '{"top":[]}'::jsonb)`, [d]);
  const { bestFirstGrade } = await import("../sig4/best-first-grade.server.ts");
  const got = await bestFirstGrade(sql);
  assert.deepEqual(got.rows.map((r) => r.day), days.slice(2), "the newest ten, oldest first");
  assert.match(got.note, /^10 recorded sessions read/);
});

// ------------------------------------------------------------------ Grading: the Economy board's prices in one batch

test("econ-kept: a series' list is read again when nothing is kept, after RELIST_MS, or once its first contract closed", () => {
  const ev = { event_ticker: "KXCPI-27JAN", title: "CPI", markets: [{ ticker: "KXCPI-27JAN-T0.2", close_time: new Date(now + 86400_000).toISOString() }, { ticker: "KXCPI-27JAN-T0.3", close_time: new Date(now + 2 * 86400_000).toISOString() }] };
  const k = keepFrom(ev, now)!;
  assert.deepEqual(k.tickers, ["KXCPI-27JAN-T0.2", "KXCPI-27JAN-T0.3"]);
  assert.equal(k.firstClose, ev.markets[0].close_time);
  assert.equal(relistDue(undefined, now), true);
  assert.equal(relistDue(k, now + 60_000), false);
  assert.equal(relistDue(k, now + RELIST_MS), true);
  assert.equal(relistDue({ ...k, firstClose: new Date(now - 1).toISOString() }, now), true);
  assert.equal(keepFrom({ event_ticker: "X", markets: [] }, now), null);
  const by = new Map([["KXCPI-27JAN-T0.2", { ticker: "KXCPI-27JAN-T0.2" }]]);
  assert.equal(eventFromBatch(k, by), null, "a contract missing from the batch: the list is read again");
  by.set("KXCPI-27JAN-T0.3", { ticker: "KXCPI-27JAN-T0.3" });
  assert.deepEqual(eventFromBatch(k, by)?.markets.map((m) => m.ticker), k.tickers);
  assert.deepEqual(reviveKept({ A: k, B: { at: "x" }, C: { ...k, tickers: [] } }), { A: k });
  const paths = batchPaths(Array.from({ length: 150 }, (_, i) => `T${i}`));
  assert.equal(paths.length, 2);
  assert.match(paths[0], /^\/markets\?limit=100&tickers=T0,T1,/);
});

const ECON = ["KXFEDDECISION", "KXCPIYOY", "KXCPI", "KXCPICOREYOY", "KXU3", "KXPAYROLLS", "KXGDP", "KXPCECORE", "KXFRM", "KXAAAGASW"];
/** A fake network: Kalshi's events and markets for the ten series; every other host 404 (the outside readers). */
function econNetwork(opts: { drop?: string } = {}) {
  const asked: string[] = [];
  const market = (series: string, i: number) => ({ ticker: `${series}-27JAN-T${i}`, event_ticker: `${series}-27JAN`, yes_sub_title: `Above ${i}`, yes_bid_dollars: (0.8 - i * 0.2).toFixed(2), yes_ask_dollars: (0.84 - i * 0.2).toFixed(2), close_time: new Date(now + 5 * 86400_000).toISOString(), strike_type: "greater", floor_strike: i, volume_fp: "10" });
  const fake = (async (input: string | URL) => {
    const url = new URL(String(input));
    if (url.host !== "api.elections.kalshi.com") return new Response("not here", { status: 404 });
    asked.push(`${url.pathname}?${[...url.searchParams.keys()].join("&")}`);
    const series = url.searchParams.get("series_ticker");
    if (url.pathname.endsWith("/events") && series) return Response.json({ events: [{ event_ticker: `${series}-27JAN`, title: `${series} in January`, markets: [0, 1, 2].map((i) => market(series, i)) }] });
    const tickers = url.searchParams.get("tickers");
    if (url.pathname.endsWith("/markets") && tickers) return Response.json({ markets: tickers.split(",").filter((t) => t !== opts.drop).map((t) => market(t.split("-")[0], Number(t.slice(-1)))) });
    return new Response("not here", { status: 404 });
  }) as typeof fetch;
  return { asked, fake };
}

test("the Economy board: the second refresh asks for no series' list, reads every price in one request, and shows the same cards", async () => {
  const { aliasImports, migratedDb, DB_STUB } = await import("../test-pglite.ts");
  aliasImports({ "@/lib/db": DB_STUB });
  const sql = await migratedDb();
  (globalThis as { __testSql__?: unknown }).__testSql__ = sql;
  const o = await import("../odds.functions.ts");
  const guard = await import("../bets-guard.ts");
  const real = globalThis.fetch;
  const net = econNetwork();
  globalThis.fetch = net.fake;
  try {
    guard.forgetTurns();
    const first = await o.economyAnswer.compute();
    assert.equal(net.asked.filter((a) => a.startsWith("/trade-api/v2/events")).length, 10, "one list per series, as before");
    assert.equal(first.length, 10);
    net.asked.length = 0;
    guard.forgetTurns();
    const second = await o.economyAnswer.compute();
    assert.deepEqual(net.asked, ["/trade-api/v2/markets?limit&tickers"], "one batched price read");
    const strip = (rows: typeof first) => rows.map((e) => ({ id: e.id, title: e.title, middle: e.middle, rows: e.rows.map((r) => [r.ticker, r.crowd]) }));
    assert.deepEqual(strip(second), strip(first), "the same cards from the same prices");
    const [row] = await sql<{ value: Record<string, { tickers: string[] }> }>`select value from kv where key = 'econ-events-kept'`;
    assert.equal(Object.keys(row.value).length, 10);
  } finally {
    globalThis.fetch = real;
  }
  // A kept contract the batch does not return: that one series is listed again; the rest stay batched.
  const short = econNetwork({ drop: "KXCPI-27JAN-T1" });
  globalThis.fetch = short.fake;
  try {
    guard.forgetTurns();
    const third = await o.economyAnswer.compute();
    assert.deepEqual(short.asked.filter((a) => a.startsWith("/trade-api/v2/events")).length, 1);
    assert.equal(third.length, 10);
  } finally {
    globalThis.fetch = real;
  }
});

// ------------------------------------------------------------------ Formulas: what a ladder pair on offer locks in

test("a ladder's pairs on offer lock in their one-order-a-leg figure, not shares x the one-contract net", () => {
  // Kalshi index ladder (series rate 0.035): easier "yes" ask 40c, harder bid 42c, 50 pairs on offer. One contract a leg
  // pays 1c of fee a leg after the round-up, so the 2c gap leaves nothing; fifty a leg pay 42c + 43c on 100c.
  const one = 0.42 - 0.4 - (legFee("kalshi", 0.4, 0.035) + legFee("kalshi", 0.58, 0.035));
  assert.ok(one <= 1e-9, `one contract leaves nothing (${one})`);
  const locked = ladderLocked("kalshi", 0.4, 0.035, 0.42, 0.035, 50)!;
  const fees = Math.ceil(0.035 * 0.4 * 0.6 * 50 * 100 - 1e-9) / 100 + Math.ceil(0.035 * 0.58 * 0.42 * 50 * 100 - 1e-9) / 100;
  assert.ok(Math.abs(fees - 0.85) < 1e-9, `fees ${fees}`);
  assert.ok(Math.abs(locked - 0.15) < 1e-6, `locked ${locked}`);
  // A wider gap that pays on one contract locks in more on fifty than fifty one-contract orders do.
  const one5 = 0.45 - 0.4 - (legFee("kalshi", 0.4, 0.07) + legFee("kalshi", 0.55, 0.07));
  const locked5 = ladderLocked("kalshi", 0.4, 0.07, 0.45, 0.07, 50)!;
  assert.ok(one5 > 0 && locked5 > 50 * one5, `${locked5} > ${50 * one5}`);
  assert.equal(ladderLocked("kalshi", 0.4, 0.07, 0.45, 0.07, null), null);
  assert.equal(ladderLocked("kalshi", 0.4, 0.07, 0.45, 0.07, 0), null);
  const page = read("src/components/bet-gaps.tsx");
  // audit21 (owner yes 2026-12-24, item 2): the page shows one figure, at most 100 a side; "locks in" is on that many,
  // and "eaten on one contract" is only the hover note. The record keeps the whole size on offer (lockedAll).
  assert.match(page, /\$\{live\.shares > costed \? `\$\{costed\.toLocaleString\("en-US"\)\} lock in` : "locks in"\} \$\{money\(live\.locked \?\? Math\.min\(live\.shares, costed\) \* live\.net\)\}/);
  assert.match(page, /const eaten1 = net != null && net > 0 && net1 != null && !\(net1 > 0\) \? "Eaten by fees on one contract a side: Kalshi rounds each order's fee up to the cent\." : undefined;/);
  assert.doesNotMatch(page, /atSize/);
  assert.match(read("src/lib/bets.server.ts"), /const lockedAll = live != null \? ladderLocked\(gap\.venue, easy\.ask as number, easy\.rate, hard\.bid as number, hard\.rate, shares\) : null;/);
});

test("the gaps list's yearly rate is on the money tied up with both fees, and the page no longer says it leaves out Polymarket's fee", () => {
  assert.match(read("src/lib/bets.server.ts"), /yearly: years != null && net > 0 \? net \/ \(1 - net\) \/ years : null,/);
  const page = read("src/components/bet-gaps.tsx");
  assert.doesNotMatch(page, /leaves out Polymarket's fee/);
  assert.doesNotMatch(page, /after Kalshi's fee/);
  assert.match(page, /the gap after both fees as a yearly rate on the money tied up \(price and fees\)/);
});

// ------------------------------------------------------------------ Edges: a refusal inside the exchanges' run is a pause

test("the exchanges' run's 'an exchange refused a request' reads as stopped short, not failed (the 11:30Z bets lane of 12-24)", async () => {
  const { noteState } = await import("../collector-budget.ts");
  const { laneVerdict } = await import("../jobs/lane-verdict.ts");
  // The stored step note's head, word for word (lanes check at 12:00Z): the only failure word is the refusal clause.
  const stored = "bets stored 0 Kalshi (0 pages, partial) and 12080 Polymarket (600 most traded events); an exchange refused a request; 57 closed bets taken off in 9s; 34 prices written down · question groups kept 1480 · list counts kept (97842 bets) · graded by the grading job · gaps: 2 open";
  assert.equal(noteState(stored), "degraded");
  const v = laneVerdict([{ name: "bets", note: stored, ran: true }]);
  assert.equal(v.status, "degraded");
  // Any other failure in the same run still fails it.
  assert.equal(noteState(`${stored} · gap check failed: Upstream 500`), "failed");
  assert.equal(noteState("hot quotes: Kalshi 0 of 40, Polymarket 12 of 12; an exchange refused a request"), "degraded");
  assert.equal(noteState("bets stored 7354 Kalshi (5 pages, partial) and 12015 Polymarket"), "degraded", "unchanged: partial");
});

test("every bet media feed and reader not switched off is listed for the exchanges' run (www.whitehouse.gov and data.alpaca.markets were reached undeclared)", async () => {
  const { BET_NEWS_SOURCES, BET_NEWS_READERS } = await import("../bet-media/sources.ts");
  const { hostsOf, SHARED_HOSTS } = await import("../jobs/lanes.ts");
  const listed = new Set(hostsOf("bets"));
  const hosts = [...BET_NEWS_SOURCES.filter((s) => s.state !== "off").map((s) => s.host), ...BET_NEWS_READERS.map((r) => r.host)];
  assert.ok(hosts.length >= 15, `${hosts.length} hosts`);
  const missing = [...new Set(hosts)].filter((h) => !listed.has(h));
  assert.deepEqual(missing, [], `bet media hosts not in the lane map: ${missing.join(", ")}`);
  assert.ok(SHARED_HOSTS["data.alpaca.markets"].lanes.includes("bets"), "shared with the stocks and house lanes, under the lease");
  assert.deepEqual([...SHARED_HOSTS["www.bing.com"].lanes].sort(), ["bets", "feeds"]);
});

// The Explosive board's collector, record, grader and loader, and the any-price figures reader, against an in-memory
// Postgres (PGLite, every migration applied) and fake hosts. No network.
//
//   node --experimental-strip-types --test src/lib/explosive-board.server.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Sql } from "./db.ts";
import { migratedDb } from "./test-pglite.ts";
import { BOARD_KEY, DAY_KIND, NASDAQ_REFUSAL_KEY, STAGE_KEY, TALLY_KEY, YAHOO_REFUSAL_KEY, collectExplosiveBoard, gradeExplosiveBoard, readExplosiveBoard, sessionWindow, type BoardDeps, type ExplosiveBoard, type Fetcher } from "./explosive-board.server.ts";
import { collectGrowthAny, figuresFor, OWN_PREFIX, REFUSAL_KEY as GROWTH_REFUSAL } from "./growth-any.server.ts";
import { inPanel, type BoardDay } from "./explosive-board.ts";

const fixture = (name: string): unknown => JSON.parse(readFileSync(new URL(`./cheap-growth-fixtures/${name}`, import.meta.url), "utf8"));

/** Stocks of the test universe: some cheap, some dear; P* are chosen so that a few land in the base panel. */
const SYMS = ["AAA", "BBB", "CCC", "DDD", "EEE", ...Array.from({ length: 40 }, (_, i) => `P${"ABCDEFGHIJKLMNOPQRSTUVWXYZ"[Math.floor(i / 26)]}${"ABCDEFGHIJKLMNOPQRSTUVWXYZ"[i % 26]}`)];
const PRICE: Record<string, number> = { AAA: 5, BBB: 25, CCC: 80, DDD: 3, EEE: 0.5 };
const priceOf = (s: string) => PRICE[s] ?? 5 + (s.charCodeAt(1) % 3) * 30;
const MARKETS = SYMS.map((s) => ({ s, n: `${s} Corp`, sec: s === "CCC" ? "Technology" : "Health Care", ind: "x", cap: 500 }));

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** A made-up daily chart through `last`: AAA jumps on its last bar with a gap and heavy volume. */
function chart(symbol: string, last: string, spike = false) {
  const ts: number[] = [];
  const o: number[] = [];
  const h: number[] = [];
  const l: number[] = [];
  const c: number[] = [];
  const v: number[] = [];
  const base = priceOf(symbol);
  let i = 0;
  for (let d = Date.parse("2025-01-02T00:00:00Z"); d <= Date.parse(`${last}T00:00:00Z`); d += 86400_000) {
    const wd = new Date(d).getUTCDay();
    if (wd === 0 || wd === 6) continue;
    const isLast = d === Date.parse(`${last}T00:00:00Z`);
    const close = base * (1 + 0.01 * Math.sin(i / 5)) * (spike && isLast ? 1.3 : 1);
    ts.push(d / 1000 + 14.5 * 3600);
    o.push(spike && isLast ? base * 1.15 : close * 0.999);
    h.push(close * 1.01);
    l.push(close * 0.99);
    c.push(close);
    v.push(spike && isLast ? 5_000_000 : 1_000_000);
    i++;
  }
  return { chart: { result: [{ timestamp: ts, indicators: { quote: [{ open: o, high: h, low: l, close: c, volume: v }] } }] } };
}

type Calls = { urls: string[] };
function fakeHosts(calls: Calls, opts: { nasdaqStatus?: number; yahooStatus?: number; sparkJump?: string[] } = {}): Fetcher {
  return async (url) => {
    calls.urls.push(url);
    const u = new URL(url);
    if (u.host === "api.nasdaq.com") {
      if (opts.nasdaqStatus) return new Response("no", { status: opts.nasdaqStatus });
      if (u.pathname.endsWith("/screener/stocks")) return json({ data: { rows: SYMS.map((s) => ({ symbol: s, name: `${s} Corp Common Stock`, lastsale: `$${priceOf(s)}`, pctchange: s === "AAA" ? "30%" : "0.5%", volume: "2000000", marketCap: "500000000", sector: "Health Care", industry: "x" })) } });
      if (u.pathname.endsWith("/calendar/earnings")) return json({ data: { rows: u.searchParams.get("date") === "2026-12-09" ? [{ symbol: "AAA" }] : [] } });
      const m = u.pathname.match(/\/api\/company\/([^/]+)\/(financials|revenue)/);
      if (m) return json(fixture(m[2] === "financials" ? "nasdaq-statements-SOUN.json" : "nasdaq-revenue-SOUN.json"));
      return new Response("", { status: 404 });
    }
    if (u.host === "query1.finance.yahoo.com") {
      if (opts.yahooStatus) return new Response("", { status: opts.yahooStatus });
      if (u.pathname.startsWith("/v8/finance/chart/")) {
        const s = decodeURIComponent(u.pathname.split("/").pop()!);
        return json(chart(s, "2026-12-07", s === "AAA"));
      }
      if (u.pathname === "/v7/finance/spark") {
        const syms = (u.searchParams.get("symbols") ?? "").split(",");
        return json({
          spark: {
            result: syms.map((s) => {
              const ch = chart(s, "2026-12-16").chart.result[0];
              const closes = ch.indicators.quote[0].close.map((c, k) => (opts.sparkJump?.includes(s) && ch.timestamp[k] * 1000 > Date.parse("2026-12-09T00:00:00Z") ? c * 1.6 : c));
              return { symbol: s, response: [{ timestamp: ch.timestamp, indicators: { quote: [{ close: closes }] } }] };
            }),
          },
        });
      }
    }
    if (u.host === "feeds.finance.yahoo.com") {
      const s = u.searchParams.get("s");
      const item = (t: string, d: string) => `<item><title>${t}</title><link>https://x/${s}</link><pubDate>${new Date(d).toUTCString()}</pubDate></item>`;
      return new Response(`<?xml version="1.0"?><rss><channel>${item(`${s} beats record growth surge`, "2026-12-07T15:00:00Z")}${item(`${s} wins contract approval`, "2026-12-06T15:00:00Z")}${item(`${s} upgrade strong`, "2026-12-05T15:00:00Z")}</channel></rss>`, { status: 200, headers: { "content-type": "application/rss+xml" } });
    }
    return new Response("", { status: 404 });
  };
}

const deps = (fetch: Fetcher): BoardDeps => ({ fetch, pauseMs: 0, markets: MARKETS, ranked: SYMS, perBand: 5, minListingRows: 2, shortReadings: async (symbols) => new Map(symbols.filter((s) => s === "AAA" || s === "BBB").map((s) => [s, { daysToCover: s === "AAA" ? 7.5 : 1, date: "2026-11-28", change: 0.1 }])) });

async function seed(sql: Sql): Promise<void> {
  // An OCC day: AAA trades mostly calls (top fifth among the ranked symbols).
  const v: Record<string, [number, number]> = {};
  for (const s of SYMS) v[s] = s === "AAA" ? [900, 100] : [400, 600];
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values ('options-day', 'occ', '2026-12-07', now(), 0, ${JSON.stringify({ fetchedAt: "2026-12-07T23:00:00Z", v })}::jsonb)`;
  await sql`insert into kv (key, value) values ('feed:sweep-regsho', ${JSON.stringify({ at: Date.parse("2026-12-07T23:40:00Z"), data: { day: "2026-12-07", count: 1, rows: [{ symbol: "AAA" }], added: null, dropped: null, prevDay: null } })}::jsonb)`;
  await sql`insert into kv (key, value) values ('feed:sweep-cftc-mm', ${JSON.stringify({ at: Date.parse("2026-12-06T00:00:00Z"), data: { date: "2026-12-01", rows: [{ code: "088691", plain: "Gold", date: "2026-12-01", net: 150000, netShare: 0.3, change: 5000, inRange: 0.95, weeks: 52, producerNet: -1 }] } })}::jsonb)`;
}

test("the window: from 20 minutes after the close to 13:30 UTC on the next session", () => {
  assert.equal(sessionWindow(Date.parse("2026-12-07T20:00:00Z")), null, "market open");
  assert.deepEqual(sessionWindow(Date.parse("2026-12-07T22:00:00Z")), { day: "2026-12-07", shutsAt: "2026-12-08T13:30:00.000Z" });
  assert.deepEqual(sessionWindow(Date.parse("2026-12-05T12:00:00Z")), { day: "2026-12-04", shutsAt: "2026-12-07T13:30:00.000Z" }, "a Saturday belongs to Friday");
  assert.equal(sessionWindow(Date.parse("2026-12-08T13:45:00Z")), null);
});

test("a session: listing, earnings, charts, headlines, board, record; then grading and the tally", async () => {
  const sql = await migratedDb();
  await seed(sql);
  const calls: Calls = { urls: [] };
  const d = deps(fakeHosts(calls));
  const now = new Date("2026-12-07T22:30:00Z");
  let note = "";
  for (let k = 0; k < 6; k++) {
    note = await collectExplosiveBoard(sql, { now, budgetMs: 10_000, deps: d });
    const st = await sql<{ value: { built: boolean } }>`select value from kv where key = ${STAGE_KEY}`;
    if (st[0]?.value.built) break;
  }
  assert.match(note, /record for 2026-12-07 written/);
  assert.equal(calls.urls.filter((u) => u.includes("/screener/stocks")).length, 1, "the listing is read once a session");
  assert.equal(calls.urls.filter((u) => u.includes("/calendar/earnings")).length, 7);
  const { board, tally } = await readExplosiveBoard(sql);
  assert.ok(board);
  assert.equal(tally, null);
  assert.equal(board!.universe.eligible, SYMS.length - 1, "EEE is under $1");
  const aaa = board!.rows.find((r) => r.s === "AAA")!;
  assert.ok(aaa, "AAA is on the board");
  assert.equal(aaa.charted, true);
  assert.equal(aaa.regSho, true);
  assert.equal(aaa.dtc, 7.5);
  assert.deepEqual(aaa.earnings, { date: "2026-12-09", when: "ahead" });
  assert.equal(aaa.options?.topFifth, true);
  assert.ok(aaa.gap != null && aaa.gap > 0.1, `gap ${aaa.gap}`);
  assert.ok(aaa.rvol != null && aaa.rvol > 4, `rvol ${aaa.rvol}`);
  assert.equal(aaa.lined, true, aaa.ingredients.map((i) => i.text).join("; "));
  assert.deepEqual(aaa.tested, ["callsTopFifth"]);
  assert.equal(aaa.media?.tone, "leaning good");
  assert.ok(board!.assets.find((a) => a.id === "GC")!.readings.length >= 1);
  assert.equal(board!.sources.occDay, "2026-12-07");
  const [rec] = await sql<{ detail: BoardDay; due_at: string }>`select detail, due_at::text as due_at from estimates where kind = ${DAY_KIND}`;
  assert.deepEqual(rec.detail.arm.map((a) => a[0]), ["AAA"]);
  assert.ok(rec.detail.panel.every(([s]) => inPanel(s)));
  assert.ok(rec.detail.panel.length > 0, "some symbols land in the panel");
  assert.equal(rec.detail.listingOk, true);

  // A later run in the same window does nothing new.
  calls.urls.length = 0;
  assert.match(await collectExplosiveBoard(sql, { now: new Date("2026-12-08T00:30:00Z"), deps: d }), /done for 2026-12-07/);
  assert.equal(calls.urls.length, 0);

  // Not due before the 6th session's close.
  assert.match(await gradeExplosiveBoard(sql, { now: new Date("2026-12-10T22:00:00Z"), deps: d }), /graded 0/);
  const calls2: Calls = { urls: [] };
  const g = await gradeExplosiveBoard(sql, { now: new Date("2026-12-16T22:00:00Z"), budgetMs: 10_000, deps: { ...d, fetch: fakeHosts(calls2, { sparkJump: ["AAA"] }) } });
  assert.match(g, /graded 1/);
  assert.ok(calls2.urls.every((u) => u.includes("/v7/finance/spark")));
  const [graded] = await sql<{ outcome: { arm: Array<[string, string, number, number]> } }>`select outcome from estimates where kind = ${DAY_KIND}`;
  assert.deepEqual(graded.outcome.arm, [["AAA", "under10", 1, 1]], "AAA rose 60% after D: EXPLODE_1D and EXPLODE_RUN");
  const after = await readExplosiveBoard(sql);
  assert.equal(after.tally?.verdict, "COLLECTING");
  assert.equal(after.tally?.graded, 1);
  const kept = await sql`select key from kv where key = ${TALLY_KEY}`;
  assert.equal(kept.length, 1);
});

test("a refusal: Nasdaq stops the step and every reader of the host; Yahoo pauses the charts for a day", async () => {
  const sql = await migratedDb();
  await seed(sql);
  const calls: Calls = { urls: [] };
  const note = await collectExplosiveBoard(sql, { now: new Date("2026-12-07T22:30:00Z"), deps: deps(fakeHosts(calls, { nasdaqStatus: 429 })) });
  assert.match(note, /refused \(429\)/);
  assert.match(note, /last good board is kept/);
  const [own] = await sql<{ value: { status: number } }>`select value from kv where key = ${NASDAQ_REFUSAL_KEY}`;
  assert.equal(own.value.status, 429);
  const [shared] = await sql<{ value: Record<string, unknown> }>`select value from kv where key = 'cheap-growth-refusal'`;
  assert.ok(shared.value["api.nasdaq.com"], "written to the shared record the Under $10 reader honours");
  calls.urls.length = 0;
  await collectExplosiveBoard(sql, { now: new Date("2026-12-07T23:30:00Z"), deps: deps(fakeHosts(calls)) });
  assert.equal(calls.urls.length, 0, "no further ask of the host");
  assert.match(await collectGrowthAny(sql, { now: new Date("2026-12-07T23:30:00Z"), deps: { fetch: fakeHosts(calls), pauseMs: 0, universe: ["BBB"], onList: [] } }), /stopped/);
  assert.equal(calls.urls.length, 0);

  const sql2 = await migratedDb();
  await seed(sql2);
  const calls2: Calls = { urls: [] };
  const n2 = await collectExplosiveBoard(sql2, { now: new Date("2026-12-07T22:30:00Z"), budgetMs: 5000, deps: deps(fakeHosts(calls2, { yahooStatus: 429 })) });
  assert.match(n2, /charts stopped/);
  assert.equal(calls2.urls.filter((u) => u.includes("query1")).length, 1, "one chart asked, then the stop");
  const [y] = await sql2<{ value: { status: number } }>`select value from kv where key = ${YAHOO_REFUSAL_KEY}`;
  assert.equal(y.value.status, 429);
  const { board } = await readExplosiveBoard(sql2);
  assert.ok(board, "a board is still built from what is stored");
  assert.equal((board as ExplosiveBoard).rows.every((r) => !r.lined), true, "no chart, no arm");
});

test("the any-price figures reader: own keys, leaves the Under $10 group alone, reuses fresh Under $10 reads", async () => {
  const sql = await migratedDb();
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values ('cheap-base', 'group', '2026-12-07', now(), 1, ${JSON.stringify({ day: "2026-12-07", members: [["AAA", 5]] })}::jsonb)`;
  await sql`insert into kv (key, value) values ('cheap-growth-figs:CCC', ${JSON.stringify({ readAt: new Date("2026-12-06T00:00:00Z").toISOString(), status: "ok", figures: { quarters: [], balance: null, unitsChecked: null, problem: null } })}::jsonb)`;
  const calls: Calls = { urls: [] };
  const note = await collectGrowthAny(sql, { now: new Date("2026-12-07T23:00:00Z"), deps: { fetch: fakeHosts(calls), pauseMs: 0, universe: ["AAA", "BBB", "CCC", "DDD"], onList: ["DDD"] } });
  assert.match(note, /growth any read 2/);
  const asked = [...new Set(calls.urls.map((u) => u.match(/company\/([^/]+)/)?.[1]))];
  assert.deepEqual(asked, ["DDD", "BBB"], "board stocks first; AAA (Under $10 group) and CCC (fresh Under $10 read) not asked");
  const keys = await sql<{ key: string }>`select key from kv where key like ${`${OWN_PREFIX}%`} order by key`;
  assert.deepEqual(keys.map((k) => k.key), [`${OWN_PREFIX}BBB`, `${OWN_PREFIX}DDD`]);
  const cheapKeys = await sql`select key from kv where key like 'cheap-growth-figs:%'`;
  assert.equal(cheapKeys.length, 1, "the Under $10 store is untouched");
  const got = await figuresFor(sql, ["BBB", "CCC"]);
  assert.equal(got.get("BBB")?.from, "any-price");
  assert.equal(got.get("CCC")?.from, "under-10");
  assert.equal(got.get("BBB")?.stored.status, "ok");

  const calls2: Calls = { urls: [] };
  const sql2 = await migratedDb();
  assert.match(await collectGrowthAny(sql2, { now: new Date("2026-12-07T23:00:00Z"), deps: { fetch: fakeHosts(calls2, { nasdaqStatus: 403 }), pauseMs: 0, universe: ["BBB"], onList: [] } }), /stopped: api.nasdaq.com refused \(403\)/);
  const [r] = await sql2<{ value: { status: number } }>`select value from kv where key = ${GROWTH_REFUSAL}`;
  assert.equal(r.value.status, 403);
});

test("the loader reads one query and is null-safe before the first build", async () => {
  const sql = await migratedDb();
  const empty = await readExplosiveBoard(sql);
  assert.deepEqual(empty, { board: null, tally: null, at: null });
  await sql`insert into kv (key, value) values (${BOARD_KEY}, ${JSON.stringify({ rows: [] })}::jsonb)`;
  assert.deepEqual((await readExplosiveBoard(sql)).board, { rows: [] });
});

test("the record waits for D's OCC file until 04:00 UTC, then uses the newest stored", async () => {
  const sql = await migratedDb();
  await seed(sql);
  await sql`update estimates set slot = '2026-12-04' where kind = 'options-day'`;
  const d = deps(fakeHosts({ urls: [] }));
  let note = "";
  for (let k = 0; k < 6; k++) note = await collectExplosiveBoard(sql, { now: new Date("2026-12-07T22:30:00Z"), budgetMs: 10_000, deps: d });
  assert.match(note, /record waits for OCC's file for 2026-12-07/);
  assert.equal((await sql`select 1 from estimates where kind = ${DAY_KIND}`).length, 0);
  note = await collectExplosiveBoard(sql, { now: new Date("2026-12-08T04:10:00Z"), budgetMs: 10_000, deps: d });
  assert.match(note, /record for 2026-12-07 written/);
});

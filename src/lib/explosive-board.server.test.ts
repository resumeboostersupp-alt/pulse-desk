// The Explosive board's collector, record, grader and loader, and the any-price figures reader, against an in-memory
// Postgres (PGLite, every migration applied) and fake hosts. No network.
//
//   node --experimental-strip-types --test src/lib/explosive-board.server.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Sql } from "./db.ts";
import { migratedDb } from "./test-pglite.ts";
import { BOARD_KEY, DAY_KIND, EARNINGS_KEY, LISTING_KEY, STAGE_KEY, TALLY_KEY, YAHOO_REFUSAL_KEY, collectExplosiveBoard, gradeExplosiveBoard, readExplosiveBoard, sessionWindow, type BoardDeps, type ExplosiveBoard, type Fetcher } from "./explosive-board.server.ts";
import { collectGrowthAny, figuresFor, OWN_PREFIX, REFUSAL_KEY as GROWTH_REFUSAL } from "./growth-any.server.ts";
import { BOARD, inPanel, type BoardDay } from "./explosive-board.ts";
import { DAY_QUOTES_KEY } from "./day-listing.ts";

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
      // The listing and the earnings calendar are no longer read from this host (gated since 2026-12-08): a test
      // that asked for them would get this 404 and fail on its own assertions.
      const m = u.pathname.match(/\/api\/company\/([^/]+)\/(financials|revenue)/);
      if (m) return json(fixture(m[2] === "financials" ? "nasdaq-statements-SOUN.json" : "nasdaq-revenue-SOUN.json"));
      return new Response("", { status: 404 });
    }
    if (u.host === "query1.finance.yahoo.com") {
      if (opts.yahooStatus) return new Response("", { status: opts.yahooStatus });
      if (u.pathname.startsWith("/v8/finance/chart/")) {
        const s = decodeURIComponent(u.pathname.split("/").pop()!);
        return json(chart(s, "2026-12-09", s === "AAA"));
      }
      if (u.pathname === "/v7/finance/spark") {
        const syms = (u.searchParams.get("symbols") ?? "").split(",");
        return json({
          spark: {
            result: syms.map((s) => {
              const ch = chart(s, "2026-12-18").chart.result[0];
              const closes = ch.indicators.quote[0].close.map((c, k) => (opts.sparkJump?.includes(s) && ch.timestamp[k] * 1000 > Date.parse("2026-12-11T00:00:00Z") ? c * 1.6 : c));
              return { symbol: s, response: [{ timestamp: ch.timestamp, indicators: { quote: [{ close: closes }] } }] };
            }),
          },
        });
      }
    }
    if (u.host === "feeds.finance.yahoo.com") {
      const s = u.searchParams.get("s");
      const item = (t: string, d: string) => `<item><title>${t}</title><link>https://x/${s}</link><pubDate>${new Date(d).toUTCString()}</pubDate></item>`;
      return new Response(`<?xml version="1.0"?><rss><channel>${item(`${s} beats record growth surge`, "2026-12-09T15:00:00Z")}${item(`${s} wins contract approval`, "2026-12-08T15:00:00Z")}${item(`${s} upgrade strong`, "2026-12-07T15:00:00Z")}</channel></rss>`, { status: 200, headers: { "content-type": "application/rss+xml" } });
    }
    return new Response("", { status: 404 });
  };
}

const DIRECTORY = SYMS.map((s) => [s, `${s} Corp Common Stock`, "Q", "s", 0] as const);
const deps = (fetch: Fetcher): BoardDeps => ({ fetch, pauseMs: 0, markets: MARKETS, ranked: SYMS, perBand: 5, minListingRows: 2, directory: DIRECTORY, mainScan: new Set(SYMS), iex: { keys: null }, shortReadings: async (symbols) => new Map(symbols.filter((s) => s === "AAA" || s === "BBB").map((s) => [s, { daysToCover: s === "AAA" ? 7.5 : 1, date: "2026-11-28", change: 0.1 }])) });

const DAY = "2026-12-09";
/** What the nightly scans keep for the session (kv "day-quotes"), the wider scan's finished state, and the stored earnings calendar. */
async function seedListing(sql: Sql, opts: { symbols?: string[]; wideDone?: boolean } = {}): Promise<void> {
  const rows: Record<string, [number, number | null, number | null]> = {};
  for (const s of opts.symbols ?? SYMS) rows[s] = [priceOf(s), priceOf(s) / (s === "AAA" ? 1.3 : 1.005), 2_000_000];
  await sql`insert into kv (key, value) values (${DAY_QUOTES_KEY}, ${JSON.stringify({ day: DAY, rows })}::jsonb) on conflict (key) do update set value = excluded.value`;
  await sql`insert into kv (key, value) values ('screen-wide', ${JSON.stringify({ day: DAY, done: opts.wideDone ?? true, cursor: 0, total: 0, flagged: [] })}::jsonb) on conflict (key) do update set value = excluded.value`;
  const days: Record<string, { at: string; ok: boolean; rows: unknown[] }> = {};
  for (const d of ["2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-14", "2026-12-15", "2026-12-16"]) days[d] = { at: "2026-12-09T12:00:00Z", ok: true, rows: d === "2026-12-11" ? [["AAA", "-", null, null]] : [] };
  await sql`insert into kv (key, value) values ('catalysts-calendar', ${JSON.stringify({ source: "Alpha Vantage earnings calendar", readAt: "2026-12-09T12:00:00Z", days })}::jsonb) on conflict (key) do update set value = excluded.value`;
}

async function seed(sql: Sql): Promise<void> {
  // An OCC day: AAA trades mostly calls (top fifth among the ranked symbols).
  const v: Record<string, [number, number]> = {};
  for (const s of SYMS) v[s] = s === "AAA" ? [900, 100] : [400, 600];
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values ('options-day', 'occ', '2026-12-09', now(), 0, ${JSON.stringify({ fetchedAt: "2026-12-09T23:00:00Z", v })}::jsonb)`;
  await sql`insert into kv (key, value) values ('feed:sweep-regsho', ${JSON.stringify({ at: Date.parse("2026-12-09T23:40:00Z"), data: { day: "2026-12-09", count: 1, rows: [{ symbol: "AAA" }], added: null, dropped: null, prevDay: null } })}::jsonb)`;
  await sql`insert into kv (key, value) values ('feed:sweep-cftc-mm', ${JSON.stringify({ at: Date.parse("2026-12-08T00:00:00Z"), data: { date: "2026-12-01", rows: [{ code: "088691", plain: "Gold", date: "2026-12-01", net: 150000, netShare: 0.3, change: 5000, inRange: 0.95, weeks: 52, producerNet: -1 }] } })}::jsonb)`;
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
  await seedListing(sql);
  const calls: Calls = { urls: [] };
  const d = deps(fakeHosts(calls));
  const now = new Date("2026-12-09T22:30:00Z");
  let note = "";
  for (let k = 0; k < 6; k++) {
    note = await collectExplosiveBoard(sql, { now, budgetMs: 10_000, deps: d });
    const st = await sql<{ value: { built: boolean } }>`select value from kv where key = ${STAGE_KEY}`;
    if (st[0]?.value.built) break;
  }
  assert.match(note, /record for 2026-12-09 written/);
  assert.equal(calls.urls.filter((u) => u.includes("api.nasdaq.com")).length, 0, "api.nasdaq.com is never asked");
  assert.equal(calls.urls.filter((u) => u.includes("/v7/finance/spark")).length, 0, "the listing is built from what the scans kept: no listing request");
  const { board, tally } = await readExplosiveBoard(sql);
  assert.ok(board);
  assert.equal(tally, null);
  assert.equal(board!.version, "board-v2");
  assert.equal(board!.registerId, "2026-12-08-explosive-board-forward-v2");
  assert.equal(board!.universe.eligible, SYMS.length - 1, "EEE is under $1");
  assert.equal(board!.universe.listed, SYMS.length);
  assert.match(board!.sources.listingSource ?? "", /listing master .* nightly Yahoo scans/);
  assert.match(board!.sources.listingCheck ?? "", /Alpaca's keys are not set/);
  assert.equal(board!.sources.earningsSource, "Alpha Vantage earnings calendar");
  assert.equal(board!.sources.earningsNote, null);
  const aaa = board!.rows.find((r) => r.s === "AAA")!;
  assert.ok(aaa, "AAA is on the board");
  assert.equal(aaa.charted, true);
  assert.equal(aaa.regSho, true);
  assert.equal(aaa.dtc, 7.5);
  assert.deepEqual(aaa.earnings, { date: "2026-12-11", when: "ahead" });
  assert.equal(aaa.options?.topFifth, true);
  assert.ok(aaa.gap != null && aaa.gap > 0.1, `gap ${aaa.gap}`);
  assert.ok(aaa.rvol != null && aaa.rvol > 4, `rvol ${aaa.rvol}`);
  assert.equal(aaa.lined, true, aaa.ingredients.map((i) => i.text).join("; "));
  assert.deepEqual(aaa.tested, ["callsTopFifth"]);
  assert.equal(aaa.media?.tone, "leaning good");
  assert.ok(board!.assets.find((a) => a.id === "GC")!.readings.length >= 1);
  assert.equal(board!.sources.occDay, "2026-12-09");
  const [rec] = await sql<{ detail: BoardDay; due_at: string }>`select detail, due_at::text as due_at from estimates where kind = ${DAY_KIND}`;
  assert.deepEqual(rec.detail.arm.map((a) => a[0]), ["AAA"]);
  assert.equal(rec.detail.version, "board-v2");
  assert.ok(rec.detail.panel.every(([s]) => inPanel(s)));
  assert.ok(rec.detail.panel.length > 0, "some symbols land in the panel");
  assert.equal(rec.detail.listingOk, true);
  // models4: the record says how many shortlisted charts did not come back and why the charts ended early (none here).
  assert.equal(rec.detail.failed, rec.detail.shortlist - rec.detail.charted);
  assert.equal(rec.detail.chartsNote, null);
  // The stored listing keeps the shape its other readers take (price first), with the name and the source added.
  const [kept] = await sql<{ value: { day: string; source: string; rows: Record<string, unknown[]> } }>`select value from kv where key = ${LISTING_KEY}`;
  assert.equal(kept.value.day, DAY);
  assert.equal(kept.value.rows.AAA[0], 5);
  assert.ok(Math.abs((kept.value.rows.AAA[1] as number) - 0.3) < 1e-9, "day change from the close over the close before");
  assert.equal(kept.value.rows.AAA[2], 2_000_000);
  assert.equal(kept.value.rows.AAA[3], 500e6, "market value in dollars, from the site's list ($ millions)");
  assert.equal(kept.value.rows.AAA[6], "AAA Corp");
  // The earnings days are kept by the step, so the session before D survives the calendar store moving on.
  const [earn] = await sql<{ value: { days: Record<string, string[]> } }>`select value from kv where key = ${EARNINGS_KEY}`;
  assert.deepEqual(earn.value.days["2026-12-11"], ["AAA"]);
  assert.ok(earn.value.days["2026-12-08"], "the session before D is kept");

  // A later run in the same window does nothing new.
  calls.urls.length = 0;
  assert.match(await collectExplosiveBoard(sql, { now: new Date("2026-12-10T00:30:00Z"), deps: d }), /done for 2026-12-09/);
  assert.equal(calls.urls.length, 0);

  // Not due before the 6th session's close.
  assert.match(await gradeExplosiveBoard(sql, { now: new Date("2026-12-14T22:00:00Z"), deps: d }), /graded 0/);
  const calls2: Calls = { urls: [] };
  const g = await gradeExplosiveBoard(sql, { now: new Date("2026-12-18T22:00:00Z"), budgetMs: 10_000, deps: { ...d, fetch: fakeHosts(calls2, { sparkJump: ["AAA"] }) } });
  assert.match(g, /graded 1/);
  assert.ok(calls2.urls.every((u) => u.includes("/v7/finance/spark")));
  const [graded] = await sql<{ outcome: { arm: Array<[string, string, number, number]> } }>`select outcome from estimates where kind = ${DAY_KIND}`;
  assert.deepEqual(graded.outcome.arm, [["AAA", "under10", 1, 1]], "AAA rose 60% after D: EXPLODE_1D and EXPLODE_RUN");
  const after = await readExplosiveBoard(sql);
  assert.equal(after.tally?.verdict, "COLLECTING");
  assert.equal(after.tally?.graded, 1);
  const keptTally = await sql`select key from kv where key = ${TALLY_KEY}`;
  assert.equal(keptTally.length, 1);
});

test("the paused first version: a board-v1 record stays in the table and is never counted in the board-v2 tally", async () => {
  const sql = await migratedDb();
  const v1: BoardDay = { day: "2026-12-07", version: "board-v1", writtenAt: "2026-12-08T05:00:00Z", eligible: { under10: 1, "10to50": 1, "50plus": 1 }, panel: [["PAA", "under10", 5]], arm: [["AAA", "under10", 5]], shortlist: 1, charted: 1, listingOk: true, assets: [] };
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail, graded_at, outcome) values (${DAY_KIND}, 'day', '2026-12-07', now(), 1, ${JSON.stringify(v1)}::jsonb, now(), ${JSON.stringify({ gradedAt: "2026-12-15T22:00:00Z", arm: [["AAA", "under10", 1, 0]], panel: [["PAA", "under10", 0, 0]], missingArm: 0, missingPanel: 0, assets: [] })}::jsonb)`;
  const { refreshTally } = await import("./explosive-board.server.ts");
  const tally = await refreshTally(sql, new Date("2026-12-16T00:00:00Z"));
  assert.equal(tally.registerId, BOARD.registerId);
  assert.equal(tally.written, 0, "the board-v1 session is not a board-v2 session");
  assert.equal(tally.graded, 0);
  assert.equal((await sql`select 1 from estimates where kind = ${DAY_KIND}`).length, 1, "and it is still there, as written");
});

test("the listing: waits for the nightly scans, is not used when it is not whole; Yahoo pauses the charts for a day", async () => {
  // Nothing kept by the scans yet: the step waits, asks no host, and keeps the last good board.
  const sql = await migratedDb();
  await seed(sql);
  await sql`insert into kv (key, value) values (${BOARD_KEY}, ${JSON.stringify({ day: "2026-12-08", rows: [{ s: "OLD" }] })}::jsonb)`;
  const calls: Calls = { urls: [] };
  let note = await collectExplosiveBoard(sql, { now: new Date("2026-12-09T22:30:00Z"), deps: deps(fakeHosts(calls)) });
  assert.match(note, /waits for the nightly scans \(0 of 45 list stocks read so far\)/);
  assert.match(note, /last good board is kept/);
  assert.equal(calls.urls.length, 0, "waiting asks nobody");
  const [st] = await sql<{ value: { listingTries: number } }>`select value from kv where key = ${STAGE_KEY}`;
  assert.equal(st.value.listingTries, 0, "waiting is not a try");
  assert.deepEqual((await readExplosiveBoard(sql)).board, { day: "2026-12-08", rows: [{ s: "OLD" }] });
  // The scans finished with half the lists: not whole, not used (never a board on half a market).
  await seedListing(sql, { symbols: SYMS.slice(0, 20) });
  note = await collectExplosiveBoard(sql, { now: new Date("2026-12-09T23:00:00Z"), deps: deps(fakeHosts(calls)) });
  assert.match(note, /not whole: the scans finished with 20 of 45 list stocks read \(44%, 90% needed\)/);
  assert.equal((await sql`select 1 from kv where key = ${LISTING_KEY}`).length, 0);
  assert.equal(calls.urls.filter((u) => u.includes("api.nasdaq.com")).length, 0);
  // The whole listing arrives: the next pass builds it.
  await seedListing(sql);
  note = await collectExplosiveBoard(sql, { now: new Date("2026-12-09T23:30:00Z"), budgetMs: 0, deps: deps(fakeHosts(calls)) });
  assert.match(note, /listing built for 2026-12-09/);

  const sql2 = await migratedDb();
  await seed(sql2);
  await seedListing(sql2);
  const calls2: Calls = { urls: [] };
  const n2 = await collectExplosiveBoard(sql2, { now: new Date("2026-12-09T22:30:00Z"), budgetMs: 5000, deps: deps(fakeHosts(calls2, { yahooStatus: 429 })) });
  assert.match(n2, /charts stopped/);
  assert.equal(calls2.urls.filter((u) => u.includes("query1")).length, 1, "one chart asked, then the stop");
  const [y] = await sql2<{ value: { status: number } }>`select value from kv where key = ${YAHOO_REFUSAL_KEY}`;
  assert.equal(y.value.status, 429);
  const { board } = await readExplosiveBoard(sql2);
  assert.ok(board, "a board is still built from what is stored");
  assert.equal((board as ExplosiveBoard).rows.every((r) => !r.lined), true, "no chart, no arm");
});

test("a listing built before the wider scan finished is topped up with stocks outside the lists; a stored row never changes", async () => {
  const sql = await migratedDb();
  await seed(sql);
  await seedListing(sql, { wideDone: false });
  const d = { ...deps(fakeHosts({ urls: [] })), directory: [...DIRECTORY, ["ZED", "Zed Inc. Common Stock", "Q", "s", 0] as const] };
  let note = await collectExplosiveBoard(sql, { now: new Date("2026-12-09T22:30:00Z"), budgetMs: 0, deps: d });
  assert.match(note, /listing built for 2026-12-09/);
  let [st] = await sql<{ value: { listingWhole: boolean; listingNote: string | null } }>`select value from kv where key = ${STAGE_KEY}`;
  assert.equal(st.value.listingWhole, false);
  assert.match(st.value.listingNote ?? "", /added when the wider scan finishes/);
  // The wider scan finishes: ZED (outside the lists) arrives, and AAA is re-read with another close.
  const [q] = await sql<{ value: { day: string; rows: Record<string, unknown[]> } }>`select value from kv where key = ${DAY_QUOTES_KEY}`;
  q.value.rows.ZED = [7, 6.5, 900_000];
  q.value.rows.AAA = [9.99, 5, 1];
  await sql`update kv set value = ${JSON.stringify(q.value)}::jsonb where key = ${DAY_QUOTES_KEY}`;
  await sql`update kv set value = ${JSON.stringify({ day: DAY, done: true, cursor: 0, total: 0, flagged: [] })}::jsonb where key = 'screen-wide'`;
  note = await collectExplosiveBoard(sql, { now: new Date("2026-12-09T23:00:00Z"), budgetMs: 0, deps: d });
  assert.match(note, /listing topped up: 1 stocks outside the lists added/);
  const [kept] = await sql<{ value: { rows: Record<string, unknown[]> } }>`select value from kv where key = ${LISTING_KEY}`;
  assert.equal(kept.value.rows.ZED[0], 7);
  assert.equal(kept.value.rows.AAA[0], 5, "a row already stored is not changed");
  [st] = await sql<{ value: { listingWhole: boolean; listingNote: string | null } }>`select value from kv where key = ${STAGE_KEY}`;
  assert.deepEqual([st.value.listingWhole, st.value.listingNote], [true, null]);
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
  await seedListing(sql);
  await sql`update estimates set slot = '2026-12-08' where kind = 'options-day'`;
  const d = deps(fakeHosts({ urls: [] }));
  let note = "";
  for (let k = 0; k < 6; k++) note = await collectExplosiveBoard(sql, { now: new Date("2026-12-09T22:30:00Z"), budgetMs: 10_000, deps: d });
  assert.match(note, /record waits for OCC's file for 2026-12-09/);
  assert.equal((await sql`select 1 from estimates where kind = ${DAY_KIND}`).length, 0);
  note = await collectExplosiveBoard(sql, { now: new Date("2026-12-10T04:10:00Z"), budgetMs: 10_000, deps: d });
  assert.match(note, /record for 2026-12-09 written/);
});

test("models4: a record written while Yahoo is paused says so, beside its charted count", async () => {
  const sql = await migratedDb();
  await seed(sql);
  await seedListing(sql);
  // Another reader of the chart host was refused an hour before: this step honours it for a day.
  await sql`insert into kv (key, value) values (${YAHOO_REFUSAL_KEY}, ${JSON.stringify({ host: "query1.finance.yahoo.com", status: 429, at: "2026-12-09T21:30:00Z" })}::jsonb)`;
  const calls: Calls = { urls: [] };
  const d = deps(fakeHosts(calls));
  let note = "";
  for (let k = 0; k < 6; k++) {
    note = await collectExplosiveBoard(sql, { now: new Date("2026-12-09T22:30:00Z"), budgetMs: 10_000, deps: d });
    if (/record for 2026-12-09/.test(note)) break;
  }
  assert.match(note, /charts paused/);
  assert.match(note, /record for 2026-12-09 written/);
  assert.equal(calls.urls.filter((u) => u.includes("/v8/finance/chart")).length, 0, "no chart asked while paused");
  const [rec] = await sql<{ detail: BoardDay }>`select detail from estimates where kind = ${DAY_KIND}`;
  assert.equal(rec.detail.charted, 0);
  assert.equal(rec.detail.failed, 0);
  assert.match(rec.detail.chartsNote ?? "", /^charts paused: query1\.finance\.yahoo\.com refused this step \(429\)/);
});

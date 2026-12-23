// tabs31: every tab, back end to front end (run by scripts/tabs31-suite.test.mjs).
import "../../scripts/no-real-fetch.mjs"; // audit16: no request leaves the machine (scripts/fetch-guard.test.mjs)
import { aliasImports, DB_STUB, migratedDb } from "./test-pglite.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

aliasImports({ "@/lib/db": DB_STUB });
const useDb = (sql: unknown) => void ((globalThis as { __testSql__?: unknown }).__testSql__ = sql);
const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

test("live: the fast lane keeps eight quote requests in flight, and every group is still asked once", async () => {
  const { LaneClient, LANE_PARALLEL, FAST_LANE } = await import("./fast-lane.ts");
  assert.equal(LANE_PARALLEL, 8);
  let inFlight = 0;
  let most = 0;
  const asked: string[] = [];
  const lane = new LaneClient(async (url) => {
    asked.push(url);
    inFlight++;
    most = Math.max(most, inFlight);
    await new Promise((r) => setTimeout(r, 5));
    inFlight--;
    const s = decodeURIComponent(url.split("s=")[1] ?? "").split(",");
    return { ok: true, status: 200, json: async () => ({ quotes: s.map((id) => ({ id })), fetchedAt: 1, missing: [], failed: [], refused: false }) };
  });
  const wanted = Array.from({ length: 1001 }, (_, i) => `S${i}`);
  const snap = await lane.snapshot<{ quotes: Array<{ id: string }>; fetchedAt: number; missing: string[]; failed: string[]; refused: boolean }>(wanted);
  assert.equal(most, 8);
  assert.equal(asked.length, Math.ceil(1001 / FAST_LANE.group));
  assert.equal(new Set(snap.quotes.map((q) => q.id)).size, 1001);
});

test("live: first paint asks the first batch, then the whole rest in one round (not five rounds of 200)", () => {
  const src = read("src/lib/use-live-prices.ts");
  assert.match(src, /if \(\(await round\(\)\) && !cancelled\) await round\(all\.length\);/);
  assert.ok(!/Math\.ceil\(all\.length \/ POLL_BATCH\)/.test(src), "no round-by-round first paint");
});

test("markets: the store-wide voice mix is counted once per server for ten minutes, the daily record counts its own window", async () => {
  const S = await import("./sentiment3.server.ts");
  S.forgetStoreMix();
  const db = await migratedDb();
  useDb(db);
  const now = Date.parse("2026-12-22T15:00:00Z");
  await db.query(`insert into news_items (id, source, lane, url, title, title_norm, fetched, tickers, cluster) values ('a', 'benzinga', 'markets', 'https://www.benzinga.com/x', 'Apple rises', 'apple rises', $1, '{AAPL}', 'c1')`, [new Date(now - 3_600_000).toISOString()]);
  let counts = 0;
  const sql = new Proxy(db, {
    apply(target, self, args: [TemplateStringsArray, ...unknown[]]) {
      if (args[0].join("?").includes("group by source")) counts++;
      return Reflect.apply(target as never, self, args);
    },
  }) as typeof db;
  const a = await S.sentiment3For(sql, { symbol: "AAPL", kind: "equity", name: "Apple" }, now);
  const b = await S.sentiment3For(sql, { symbol: "MSFT", kind: "equity", name: "Microsoft" }, now + 60_000);
  assert.equal(counts, 1, "the second page view reuses the first count");
  assert.match(a?.limits?.[0] ?? "", /^Of the 1 stories the site stored in the last 37 days/);
  assert.equal(b?.limits?.[0], a?.limits?.[0]);
  await S.sentiment3For(sql, { symbol: "AAPL", kind: "equity", name: "Apple" }, now + S.STORE_MIX_KEEP_MS);
  assert.equal(counts, 2, "counted again once ten minutes have passed");
  await S.sentiment3For(sql, { symbol: "AAPL", kind: "equity", name: "Apple" }, now - 86_400_000);
  assert.equal(counts, 3, "a read as of an earlier time never takes a later count");
  await S.equityViews(sql, [{ symbol: "AAPL", name: "Apple" }], now + 120_000);
  assert.equal(counts, 4, "the daily record counts its own window");
  S.forgetStoreMix();
});

test("markets: the timing read measures each kind of market page's slow stored reads, and changes nothing", async () => {
  const { readTiming, TIMING_PAGES } = await import("./read-timing.server.ts");
  assert.ok(TIMING_PAGES.includes("market"));
  const sql = await migratedDb();
  useDb(sql);
  const r = await readTiming(sql, "market", "AAPL", Date.parse("2026-12-22T15:00:00Z"));
  assert.equal(r.symbol, "AAPL");
  assert.deepEqual(
    r.stages.map((s) => s.stage),
    ["what people are saying, AAPL", "what people are saying, AAPL again (shared parts in memory)", "what people are saying, the S&P 500", "what people are saying, bitcoin", "what people are saying, crude oil", "coin desk, bitcoin", "coin drivers, bitcoin", "asset context, AAPL (outside sources refused here)"],
  );
  assert.deepEqual(r.stages.map((s) => s.failed), r.stages.map(() => null), JSON.stringify(r.stages.map((s) => s.failed)));
  assert.ok(r.stages.every((s) => s.skippedWrites >= 0));
  assert.match(read("src/routes/api/jobs.ts"), /T\.TIMING_PAGES\.find/);
});

test("kalshi: the exchange notice is a kept answer the collector warms, and says when Kalshi's status was read", async () => {
  const { kalshiExchangeAnswer } = await import("./bets-board.functions.ts");
  const { storedAnswerWithState } = await import("./stored-answer.server.ts");
  assert.equal(kalshiExchangeAnswer.refreshMs, 30 * 60_000, "no older than the thirty minutes each server kept it before");
  assert.ok(kalshiExchangeAnswer.maxServeMs <= 6 * 3600_000 && kalshiExchangeAnswer.keep(null) === false);
  assert.match(read("src/lib/page-answers.server.ts"), /bb\.kalshiExchangeAnswer/);
  const sql = await migratedDb();
  let asked = 0;
  const state = { exchangeActive: true, tradingActive: false, resumesAt: null, maintenance: [], announcements: [], readAt: "2026-12-22T15:00:00.000Z" };
  const spec = { ...kalshiExchangeAnswer, compute: async () => (asked++, state) };
  let clock = Date.parse("2026-12-22T15:00:00Z");
  const deps = { sql, clock: () => clock, defer: () => undefined };
  assert.equal((await storedAnswerWithState(spec, deps)).state, "inline");
  clock += 10 * 60_000;
  const second = await storedAnswerWithState(spec, deps);
  assert.deepEqual([second.state, asked, (second.data as typeof state).readAt], ["fresh", 1, state.readAt]);
  assert.match(read("src/components/bet-board.tsx"), /Kalshi's status as read \{et\(state\.readAt\)\}; read again within half an hour\./);
  assert.ok(!/^import(?!\s+type)[^\n]*\.server/m.test(read("src/lib/bets-board.functions.ts")), "the page functions' file reaches a server file only inside a handler");
});

test("phones: Track record's model records, Shortages' long lists, the trades list and Everything's price lists start short", async () => {
  const card = read("src/components/call-scorecard.tsx");
  assert.match(card, /<PhoneFold holds=\{`the model records: ranges, chances/);
  assert.ok(card.indexOf("<PhoneFold holds={`the model records") < card.indexOf("<Models5Scorecard m={card.models5} />"), "the model records sit inside the phone fold");
  const sh = read("src/components/shortages.tsx");
  assert.match(sh, /<PhoneList as="ol" first=\{4\} total=\{flagged\.length\}[^>]*open=\{linked\}>/);
  assert.match(sh, /<PhoneList first=\{3\} total=\{v\.limited\.length\}/);
  assert.match(sh, /setLinked\(\/\^#\(commod\|shortage\)-\/\.test\(window\.location\.hash\)\)/, "a link to a row opens the short list");
  const { PHONE_ROWS } = await import("./tabs2-a.ts");
  assert.equal(PHONE_ROWS, 8);
  const wt = read("src/components/ui/windowed-table.tsx");
  assert.match(wt, /const phoneBoxed = !win\.on && rows\.length > 25 && pageView\.all;/);
  assert.match(wt, /max-sm:max-h-\[72vh\] max-sm:overflow-auto/);
});

test("markets: the outside-sources card says what failed and when it is asked again, and a figure with no time says so", () => {
  const c = read("src/components/asset-context.tsx");
  assert.match(c, /The outside sources did not load: the server sent no answer for \{symbol\}\. They are asked again when this page is next opened/);
  assert.match(c, /r\.asOf \? when\(r\.asOf\) : "the source gives no time for this figure"/);
});

test("after tabs30's live check: bet lines stack on a phone, halts and weather ladders start short, a ticking age is not a change", async () => {
  const b = read("src/components/bet-board.tsx");
  assert.match(b, /className="flex min-h-14 w-full flex-col items-start gap-1 px-3 py-2 text-left sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:px-4"/, "price and verdict under the question on a phone");
  const h = read("src/components/halts-body.tsx");
  assert.match(h, /const phone = usePhoneRows\(8, rows\.length, "halts shown here"\);/);
  assert.match(h, /\{phone\.more \? <div className="max-sm:hidden">\{more\}<\/div> : more\}/, "never two buttons at once on a phone");
  const d = read("src/components/desk.tsx");
  assert.match(d, /\{split\.open\.slice\(0, 1\)\.map\(dayBlock\)\}/);
  assert.match(d, /<PhoneFold holds=\{`the next \$\{split\.open\.length - 1 === 1/);
  const { settleSize, TICK_AGE } = await import("../../scripts/smoke-lib.mjs");
  assert.equal(settleSize("Gold\nlive · 9 s ago", 3), settleSize("Gold\nlive · 10 s ago", 3));
  assert.notEqual(settleSize("Gold\nlive · 2 min ago", 3), settleSize("Gold\nlive · 10 s ago", 3), "a minute label is still a change");
  assert.notEqual(settleSize("637 up", 3), settleSize("1637 up", 3), "a count is still a change");
  assert.ok(read("scripts/smoke.mjs").includes(`.replace(/${TICK_AGE.source}/g, "# s ago")`), "the page's probe measures the same way");
});

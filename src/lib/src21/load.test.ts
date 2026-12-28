// src21-c: Yahoo's prices are read once for every server, and an exchange that is shut is not asked over and over.
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, DB_STUB } from "../test-pglite.ts";
import { restKeyOf, restOf, restUntil, REST_MAX_MS, REST_SETTLE_MS } from "./exchange-rest.ts";
import { boardGroup, boardReadAt, boardUntil, btc15Until, chartUntil, COPY_NAME, edgeSeconds, GAP_MS, isRest, LIVE_BOARD_MS, LIVE_CHART_MS, usable } from "./copies.ts";

aliasImports({ "@/lib/db": DB_STUB });
const T = (iso: string) => Date.parse(iso);
const MIN = 60_000;
const SITE = "https://pulse-desk-kappa-two.vercel.app";

test("an open exchange, an unknown one and a weekday with no known holidays all count as open", () => {
  assert.equal(restOf("US", T("2026-12-29T15:00:00Z")), null);
  assert.equal(restOf("L", T("2026-12-29T09:00:00Z")), null);
  assert.equal(restOf("nowhere", T("2026-12-27T09:00:00Z")), null);
  for (const g of ["fx", "futures", "crypto", "other"]) assert.equal(restUntil(g, T("2026-12-27T09:00:00Z")), null);
  // NSE has no list for 2031: a weekday inside its hours is open, whatever day it is.
  assert.equal(restOf("NS", T("2031-01-01T06:00:00Z")), null);
});

test("a shut exchange: its real close and its next opening, holidays and lunch included", () => {
  // London: Boxing Day 2026 is a Saturday, kept on Monday the 28th, so it is shut from the 24th's half day to the 29th.
  const l = restOf("L", T("2026-12-28T10:00:00Z"))!;
  assert.equal(new Date(l.opensAt).toISOString(), "2026-12-29T08:00:00.000Z");
  assert.ok(l.closedAt < T("2026-12-24T13:00:00Z") && l.closedAt > T("2026-12-24T12:00:00Z"));
  const us = restOf("US", T("2026-12-25T15:00:00Z"))!;
  assert.deepEqual([new Date(us.closedAt).toISOString(), new Date(us.opensAt).toISOString()], ["2026-12-24T18:00:00.000Z", "2026-12-28T14:30:00.000Z"]);
  const lunch = restOf("T", T("2026-12-29T03:00:00Z"))!;
  assert.deepEqual([new Date(lunch.closedAt).toISOString(), new Date(lunch.opensAt).toISOString()], ["2026-12-29T02:30:00.000Z", "2026-12-29T03:30:00.000Z"]);
  const ext = restOf("US-EXT", T("2026-12-29T05:00:00Z"))!;
  assert.deepEqual([new Date(ext.closedAt).toISOString(), new Date(ext.opensAt).toISOString()], ["2026-12-29T01:00:00.000Z", "2026-12-29T09:00:00.000Z"]);
});

test("a price stands only when read well after the close, never past the opening, and six hours at most", () => {
  const close = T("2026-12-29T21:00:00Z");
  assert.equal(restUntil("US", close + REST_SETTLE_MS - 1), null);
  assert.equal(restUntil("US", close + REST_SETTLE_MS), close + REST_SETTLE_MS + REST_MAX_MS);
  assert.equal(restUntil("US", T("2026-12-30T12:00:00Z")), T("2026-12-30T14:30:00Z"));
  // Every five minutes of a week: a copy made then is never in use while the exchange is open, unless it is a live one.
  for (let t = T("2026-12-28T00:00:00Z"); t < T("2027-01-04T00:00:00Z"); t += 5 * MIN) for (const key of ["US", "T", "L", "TO", "NS"]) {
    const until = restUntil(key, t);
    if (until != null) for (let u = t; u < until; u += 5 * MIN) assert.notEqual(restOf(key, u), null, `${key} ${new Date(t).toISOString()} ${new Date(u).toISOString()}`);
  }
});

test("which exchange a symbol trades on: a coin, an index, a future or a currency is none", () => {
  assert.deepEqual(["AAPL", "BRK-B", "VOD.L", "7203.T", "SHOP.TO", "PETR4.SA", "M&M.NS"].map(restKeyOf), ["US", "US", "L", "T", "TO", "SA", "NS"]);
  assert.deepEqual(["BTC-USD", "^GSPC", "GC=F", "EURUSD=X", "000001.SS", "FTSEMIB.MI"].map(restKeyOf), [null, null, null, null, null, null]);
});

test("how long each copy stands", () => {
  const open = T("2026-12-29T15:00:00Z"), shut = T("2026-12-30T05:00:00Z"), whole = { missing: 0, failed: 0 };
  assert.equal(boardUntil("US", open, whole), open + LIVE_BOARD_MS);
  assert.equal(boardUntil("US", shut, whole), shut + REST_MAX_MS);
  assert.equal(boardUntil("US", shut, { missing: 1, failed: 0 }), shut + GAP_MS);
  assert.equal(boardUntil("US", shut, { missing: 20, failed: 1 }), shut + LIVE_BOARD_MS);
  for (const g of ["fx", "futures", "crypto", "other"]) assert.equal(boardUntil(g, shut, whole), shut + LIVE_BOARD_MS);
  assert.equal(chartUntil("SPY", open), open + LIVE_CHART_MS);
  assert.equal(chartUntil("SPY", shut), shut + 3600_000);
  assert.equal(chartUntil("BTC-USD", shut), shut + LIVE_CHART_MS);
  assert.equal(btc15Until(T("2026-12-29T15:14:50Z")), T("2026-12-29T15:15:00Z"));
  assert.equal(isRest({ at: open, until: open + LIVE_BOARD_MS }), false);
  assert.equal(isRest({ at: shut, until: shut + GAP_MS }), true);
  assert.equal(edgeSeconds({ until: open + 60_000 }, open + 900), 58);
  assert.equal(edgeSeconds({ until: open }, open + 1), 0);
  assert.equal(usable({ v: 1, at: open, until: open + 1000, data: 1 }, open + 1000), null);
  assert.equal(usable({ error: "x" }, open), null);
  for (const n of ["board:US", "board:L", "chart:^VIX", "chart:M&M.NS", "vix", "btc15", "fx:EURUSD=X,JPY=X"]) assert.match(n, COPY_NAME);
  for (const n of ["board:", "chart:a b", "https://x", "fx:SPY"]) assert.doesNotMatch(n, COPY_NAME);
});

test("the page's read time is the oldest live read, never a shut exchange's", () => {
  assert.equal(boardReadAt([{ readAt: 50 }, { readAt: 70 }, { readAt: 5, rest: true }, {}], 100), 50);
  assert.equal(boardReadAt([{ readAt: 5, rest: true }], 100), 100);
});

/** Two servers and one edge: a fake Yahoo that counts, and an edge that keeps what the copy route's headers allow. */
async function world(now: number, run: (w: { asked: Map<string, number>; board: (server: number) => Promise<Array<{ id: string; price: number; readAt?: number; rest?: true }>>; tick: (ms: number) => void; edgeDown: (v: boolean) => void }) => Promise<void>) {
  mock.timers.enable({ apis: ["Date"], now });
  const asked = new Map<string, number>();
  const edge = new Map<string, { until: number; body: string }>();
  let down = false;
  const servers = await Promise.all([1, 2].map(() => import(`../market.functions.ts?server=${Math.random()}`) as Promise<typeof import("../market.functions.ts")>));
  const copies = await import("./copies.server.ts");
  copies.forgetCopiesForTests();
  const real = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    if (url.origin === SITE) {
      const name = url.searchParams.get("copy");
      if (!name) return new Response("{}", { status: 503 });
      if (down) throw new TypeError("no edge");
      const hit = edge.get(name);
      if (hit && Date.now() < hit.until) return new Response(hit.body);
      const kept = await copies.copyAnswer(name);
      if (!kept) return new Response("{}", { status: 502 });
      const body = JSON.stringify(kept);
      edge.set(name, { until: Date.now() + edgeSeconds(kept, Date.now()) * 1000, body });
      return new Response(body);
    }
    if (url.host !== "query1.finance.yahoo.com" || !url.pathname.endsWith("/spark")) return new Response("", { status: 404 });
    const symbols = (url.searchParams.get("symbols") ?? "").split(",");
    const group = boardGroup({ kind: /=X$/.test(symbols[0]) ? "fx" : /=F$|^\^/.test(symbols[0]) ? "futures" : /-USD$/.test(symbols[0]) ? "crypto" : "equity", yahoo: symbols[0] });
    asked.set(group, (asked.get(group) ?? 0) + 1);
    return Response.json({ spark: { result: symbols.map((symbol) => ({ symbol, response: [{ meta: { regularMarketPrice: 100, chartPreviousClose: 99, regularMarketTime: Date.now() / 1000 - 60 } }] })) } });
  }) as typeof fetch;
  try {
    await run({
      asked,
      board: (server) => {
        // Another server has none of this one's memory.
        copies.forgetCopiesForTests();
        return servers[server].wideBoard("equity", { fast: true, store: false, origin: SITE });
      },
      tick: (ms) => mock.timers.setTime(Date.now() + ms),
      edgeDown: (v) => void (down = v),
    });
  } finally {
    globalThis.fetch = real;
    mock.timers.reset();
    copies.forgetCopiesForTests();
  }
}

test("US hours: two servers share one read of each exchange, a price lives a minute, shut exchanges are not asked again", async () => {
  await world(T("2026-12-29T18:00:00Z"), async ({ asked, board, tick }) => {
    const first = await board(0);
    const all = new Map(asked);
    assert.ok(all.get("US")! >= 50 && all.get("T")! >= 4, JSON.stringify([...all]));
    assert.ok(first.length > 1900);
    tick(20_000);
    const second = await board(1);
    assert.deepEqual(asked, all, "the second server asked Yahoo nothing");
    const aapl = (rows: typeof first) => rows.find((r) => r.id === "AAPL")!;
    assert.deepEqual([aapl(second).readAt, aapl(second).rest], [T("2026-12-29T18:00:00Z"), undefined], "the true read time, not the hand-out time");
    // 45 seconds on, the first read is over a minute old: the board built 20 seconds in must not go on handing it out.
    tick(45_000);
    const third = await board(1);
    assert.equal(aapl(third).readAt, T("2026-12-29T18:01:05Z"));
    assert.equal(asked.get("US"), 2 * all.get("US")!);
    // London and Tokyo closed hours ago; São Paulo and Toronto trade.
    assert.deepEqual([asked.get("T"), asked.get("L")], [all.get("T"), all.get("L")]);
    assert.deepEqual([asked.get("SA"), asked.get("TO")], [2 * all.get("SA")!, 2 * all.get("TO")!]);
    assert.equal(third.find((r) => r.id === "7203.T")?.rest, true);
  });
});

test("a shut exchange is asked again the moment it opens", async () => {
  await world(T("2026-12-29T23:55:00Z"), async ({ asked, board, tick }) => {
    await board(0);
    const before = asked.get("T")!;
    tick(4 * MIN);
    await board(1);
    assert.equal(asked.get("T"), before);
    tick(2 * MIN); // 09:01 in Tokyo
    const rows = await board(0);
    assert.equal(asked.get("T"), 2 * before);
    assert.equal(rows.find((r) => r.id === "7203.T")?.rest, undefined);
  });
});

test("no edge: the server reads Yahoo itself and the page is whole", async () => {
  await world(T("2026-12-29T18:00:00Z"), async ({ asked, board, edgeDown }) => {
    edgeDown(true);
    assert.ok((await board(0)).length > 1900);
    assert.ok(asked.get("US")! < 70, "once, not twice");
  });
});

test("another address, or none, reads as before: no shared copy, no read time", async () => {
  const { sharedOrigin } = await import("./copies.server.ts");
  assert.deepEqual(["http://pulse-desk-kappa-two.vercel.app", "https://evil.example", "https://x-pulse-desk.vercel.app", null, "nonsense"].map(sharedOrigin), [null, null, null, null, null]);
  assert.equal(sharedOrigin(`${SITE}/`), SITE);
});

test("a silent source is not asked twice, a refusing edge is left alone for a while, a strange name turns nothing off", async () => {
  const { sharedCopy, NoAnswer, forgetCopiesForTests } = await import("./copies.server.ts");
  forgetCopiesForTests();
  const real = globalThis.fetch;
  let outside = 0;
  globalThis.fetch = (async () => (outside++, new Response("", { status: 404 }))) as typeof fetch;
  try {
    let edge = 0;
    const says = (status: number) => (async () => (edge++, new Response("{}", { status }))) as typeof fetch;
    await assert.rejects(sharedCopy("chart:SPY", SITE, says(502)), NoAnswer);
    await assert.rejects(sharedCopy("chart:SPY", SITE, says(504)), /did not answer/);
    assert.deepEqual([edge, outside], [2, 0]);
    await assert.rejects(sharedCopy("chart:A/B", SITE, says(400)), NoAnswer);
    assert.deepEqual([edge, outside], [3, 0]);
    for (let i = 0; i < 2; i++) await assert.rejects(sharedCopy("chart:SPY", SITE, says(404)), /Upstream 404/);
    assert.deepEqual([edge, outside], [4, 2]);
  } finally {
    globalThis.fetch = real;
    forgetCopiesForTests();
  }
});

test("the collector's readers do not touch a shared copy", async () => {
  const { readFileSync } = await import("node:fs");
  const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
  assert.match(read("../ledger.server.ts"), /const pulse = await btcPulseNow\(\);/);
  assert.doesNotMatch(read("../ledger.server.ts"), /src21\/copies|loadBtcPulse/);
  const market = read("../market.functions.ts");
  const scored = market.slice(market.indexOf("export async function scoredBoardQuotes"), market.indexOf("const BOARD_TTL_MS"));
  assert.ok(scored.length > 500);
  assert.doesNotMatch(scored, /shared|copies|origin/);
  const pulse = market.slice(market.indexOf("export async function btcPulseNow"), market.indexOf("async function fredLatest"));
  assert.doesNotMatch(pulse, /shared|copies|origin/);
});

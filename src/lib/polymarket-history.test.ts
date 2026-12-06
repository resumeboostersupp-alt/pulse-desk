import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeFetch, fixture, memory, status } from "./__fixtures__/free-feeds/kit.ts";
import { loadPolymarketHistory } from "./polymarket-history.server.ts";
import { parsePmEvents, parsePmHistory, parsePmOi, pmOiUrl, pmOutsideView } from "./outside/polymarket-history.ts";

const NOW = Date.parse("2026-12-05T19:00:00Z");
const COND = "0x288b6cce271651a283ef7cd2a393014a19d2df004f0806fd1d20ac61221b0c72";

test("Polymarket parsers: busiest market per event, a week of prices, open interest by condition", () => {
  const picks = parsePmEvents(fixture("polymarket-events.json"));
  assert.equal(picks.length, 2);
  assert.match(picks[0].condition!, /^0x[0-9a-f]{64}$/);
  assert.match(picks[0].yesToken, /^\d{20,}$/);
  assert.ok(picks[0].price != null && picks[0].price >= 0 && picks[0].price <= 1);
  const h = parsePmHistory(fixture("polymarket-history.json"))!;
  assert.equal(h.weekAgo, 0.59);
  assert.ok(h.low! <= h.now! && h.now! <= h.high!);
  assert.ok(h.spark.length > 1 && h.spark.length <= 42);
  assert.ok(Math.abs(parsePmOi(fixture("polymarket-oi.json"), COND)! - 2216173.941281) < 1e-6);
  assert.equal(parsePmOi({ data: [] }, COND), null);
  assert.equal(parsePmHistory({ history: [{ t: 1, p: 2 }] }), null, "a price outside 0..1 is dropped");
  assert.deepEqual(parsePmEvents({}), []);
  assert.deepEqual(parsePmEvents([{ title: "x", markets: [{ clobTokenIds: "not json" }] }]), []);
  assert.match(pmOiUrl(COND), /\/v2\/oi\?condition=0x/, "the parameter is condition, not market");
});

test("Polymarket loader: events, then history and open interest per market; kept 30 minutes; a refusal pauses the panel", async () => {
  const sql = await memory();
  let refuse = false;
  const ff = fakeFetch([
    [/gamma-api\.polymarket\.com\/events/, fixture("polymarket-events.json")],
    [/clob\.polymarket\.com\/prices-history/, () => (refuse ? status(429)() : new Response(JSON.stringify(fixture("polymarket-history.json")), { status: 200 }))],
    [/data-api\.polymarket\.com\/v2\/oi/, fixture("polymarket-oi.json")],
  ]);
  const a = await loadPolymarketHistory({ sql, fetch: ff.fetch, now: NOW });
  assert.equal(ff.calls.length, 5, "one list, then two per market");
  assert.equal(a.data!.length, 2);
  assert.ok(a.data![0].history && a.data![0].openInterest != null);
  assert.ok(!ff.calls.some((c) => /kalshi/.test(c.url)));
  await loadPolymarketHistory({ sql, fetch: ff.fetch, now: NOW + 29 * 60_000 });
  assert.equal(ff.calls.length, 5);
  refuse = true;
  const b = await loadPolymarketHistory({ sql, fetch: ff.fetch, now: NOW + 31 * 60_000 });
  assert.match(b.note!, /429/);
  assert.equal(b.data!.length, 2, "last figures kept");
  const n = ff.calls.length;
  await loadPolymarketHistory({ sql, fetch: ff.fetch, now: NOW + 3 * 3600_000 });
  assert.equal(ff.calls.length, n);
});

test("Polymarket: an open market is picked first; a fully closed event shows its busiest closed market with its result", () => {
  const tok = (n: number) => JSON.stringify([`${n}000000`, `${n}111111`]);
  const open = parsePmEvents([{ title: "A", markets: [
    { question: "closed one", clobTokenIds: tok(1), outcomePrices: JSON.stringify(["1", "0"]), volume24hr: 900, closed: true },
    { question: "open one", clobTokenIds: tok(2), outcomePrices: JSON.stringify(["0.42", "0.58"]), volume24hr: 10, closed: false, endDate: "2026-12-31T00:00:00Z" },
  ] }]);
  assert.equal(open[0].question, "open one");
  assert.equal(open[0].closed, false);
  assert.equal(open[0].resolved, null);
  assert.equal(open[0].endDate, "2026-12-31T00:00:00Z");
  const shut = parsePmEvents([{ title: "B", markets: [
    { question: "yes won", clobTokenIds: tok(3), outcomePrices: JSON.stringify(["1", "0"]), volume24hr: 50, closed: true },
    { question: "no won", clobTokenIds: tok(4), outcomePrices: JSON.stringify(["0", "1"]), volume24hr: 5, closed: true },
  ] }, { title: "C", markets: [{ question: "pending", clobTokenIds: tok(5), outcomePrices: JSON.stringify(["0.5", "0.5"]), closed: true }] }]);
  assert.deepEqual(shut.map((p) => [p.question, p.closed, p.resolved]), [["yes won", true, "yes"], ["pending", true, null]]);
  assert.equal(parsePmEvents([{ title: "D", markets: [{ question: "no", clobTokenIds: tok(6), outcomePrices: JSON.stringify(["0", "1"]), closed: true }] }])[0].resolved, "no");
});

test("Polymarket outside view: the calibration band holding the price, with a 95% Wilson range; thin bands give none", () => {
  const bands = [
    { from: 0, to: 0.1, n: 400, said: 0.03, came: 0.02 },
    { from: 0.4, to: 0.5, n: 300, said: 0.45, came: 0.5 },
    { from: 0.5, to: 0.6, n: 4, said: 0.55, came: 0.25 },
    { from: 0.9, to: 1, n: 200, said: 0.97, came: 0.98 },
  ];
  const v = pmOutsideView(0.42, bands)!;
  assert.equal(v.from, 0.4);
  assert.equal(v.came, 0.5);
  assert.ok(v.lo < 0.5 && v.hi > 0.5 && v.hi - v.lo < 0.13 && v.hi - v.lo > 0.09);
  assert.equal(pmOutsideView(1, bands)!.from, 0.9, "a price of 1 sits in the top band");
  assert.equal(pmOutsideView(0.55, bands), null, "under 10 questions");
  assert.equal(pmOutsideView(0.75, bands), null, "no band");
  assert.equal(pmOutsideView(null, bands), null);
  assert.equal(pmOutsideView(1.2, bands), null);
});

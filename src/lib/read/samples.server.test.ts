// read1: one raw answer a source, kept once out of what the site reads anyway; never how a question ended, a name or a key.
//   node --experimental-strip-types --test src/lib/read/samples.server.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { setSwitch } from "../history/switches.ts";
import { meteredFetch, netMeter } from "../net-meter.ts";
import { closeAfter } from "../test-pglite.ts";
import { SOURCES } from "./cards.ts";
import { forget, offer, readSamples, turn } from "./samples.server.ts";
import { plainAddress, SAMPLE_MAX, sampleOf, WANTED } from "./wanted.ts";

type Sql = Parameters<typeof turn>[0];
async function db(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  for (const f of ["0003_kv.sql", "0426_read_samples.sql"]) await pg.exec(readFileSync(new URL(`../../../migrations/${f}`, import.meta.url), "utf8"));
  const run = async (text: string, params: unknown[]) => (await pg.query(text, params)).rows;
  const sql = (async (strings: TemplateStringsArray, ...values: unknown[]) => run(strings.reduce((t, s, i) => t + (i ? `$${i}` : "") + s, ""), values)) as unknown as Sql;
  (sql as { query: unknown }).query = (text: string, params: unknown[] = []) => run(text, params);
  return sql;
}
const K = "https://api.elections.kalshi.com/trade-api/v2";
const json = (x: unknown) => new Response(JSON.stringify(x), { status: 200 });

test("off: nothing is looked at and nothing is kept; on: one answer a source, once, and the reader still gets its own", async () => {
  const sql = await db();
  forget();
  await turn(sql, 1e12);
  assert.equal(offer(`${K}/series/KXA`, json({ series: {} })), null, "off");
  await setSwitch(sql, "read-samples", true);
  await turn(sql, 1e12 + 60_000);
  assert.equal(offer(`${K}/series/KXA`, json({ series: {} })), null, "the switch is read every ten minutes, not at every answer");
  await turn(sql, 1e12 + 700_000);
  // Through the site's own counted fetch, as a reader asks.
  let asked = 0;
  const f = meteredFetch((async () => { asked += 1; return json({ series: { ticker: "KXA", fee_type: "quadratic" } }); }) as typeof fetch, netMeter());
  assert.deepEqual(await (await f(`${K}/series/KXA`)).json(), { series: { ticker: "KXA", fee_type: "quadratic" } });
  assert.equal(asked, 1, "no request of its own");
  await offer(`${K}/markets/trades?ticker=A&limit=500`, json({ trades: [{ trade_id: "a" }] }));
  await f(`${K}/series/KXB`).then((r) => r.text());
  await turn(sql, 1e12 + 800_000);
  const seen = (await readSamples(sql)) as { on: boolean; kept: Array<{ source: string; address: string }>; wanted: string[] };
  assert.deepEqual(seen.kept.map((k) => [k.source, k.address]), [["kalshi-series", "api.elections.kalshi.com/trade-api/v2/series/KXA"], ["kalshi-trades", "api.elections.kalshi.com/trade-api/v2/markets/trades?ticker=A&limit=500"]]);
  assert.equal(seen.wanted.length, WANTED.length - 2);
  assert.deepEqual(((await readSamples(sql, "kalshi-series")) as { body: unknown }).body, { series: { ticker: "KXA", fee_type: "quadratic" } });
  // Another process, later: what is kept is not wanted again. Switched off: nobody is asked for anything.
  forget();
  await turn(sql, 2e12);
  assert.equal(offer(`${K}/series/KXC`, json({})), null);
  assert.ok(offer(`${K}/markets/A/orderbook?depth=12`, json({ orderbook_fp: {} })));
  await setSwitch(sql, "read-samples", false);
  await turn(sql, 2e12 + 700_000);
  assert.equal(offer("https://clob.polymarket.com/books", json([])), null);
  forget();
});

test("a refusal is no sample, and an answer that fails half way leaves the source wanted", async () => {
  const sql = await db();
  forget();
  await setSwitch(sql, "read-samples", true);
  await turn(sql, 1e12);
  assert.equal(offer(`${K}/series/KXA`, new Response("no", { status: 429 })), null);
  await offer(`${K}/series/KXA`, { status: 200, headers: new Headers(), clone: () => ({ text: () => Promise.reject(new Error("cut off")) }) } as unknown as Response);
  assert.ok(offer(`${K}/series/KXA`, json({ series: {} })), "asked for again");
  forget();
});

test("what is never kept: how a question ended, what is over, who someone is, keys", () => {
  const s = sampleOf(JSON.stringify({ markets: [
    { ticker: "A", status: "active", result: "", yes_bid_dollars: "0.40", settlement_value_dollars: "1.00" }, { ticker: "B", status: "finalized", result: "yes", last_price_dollars: "0.99" }, { question: "C", closed: true, outcomePrices: "[1,0]" },
    { question: "D", closed: false, token_id: "7", clobTokenIds: "[1,2]", umaResolutionStatus: "x", proxyWallet: "0x1", pseudonym: "P", api_key: "k", submitted_by: "0x2" },
  ], cursor: "abc" }))!;
  assert.deepEqual(s.body, { markets: [{ ticker: "A", status: "active", yes_bid_dollars: "0.40" }, { question: "D", closed: false, token_id: "7", clobTokenIds: "[1,2]" }], cursor: "abc" });
  assert.deepEqual(s.cut, { "markets (over, left out)": 2 });
  assert.equal(sampleOf(JSON.stringify({ closed: true, a: 1 })), null);
  assert.equal(sampleOf("<html>"), null);
  assert.equal(plainAddress("https://a.example/x?token_id=7&api_key=k&sig=2&limit=3"), "a.example/x?token_id=7&limit=3");
});

test("no address on the list asks for what is over", () => {
  const over = [`${K}/markets?series_ticker=A&status=settled&limit=20`, `${K}/markets?status=settled&tickers=A`, `${K}/events?status=settled&limit=200`, "https://gamma-api.polymarket.com/events?closed=true&limit=50", "https://data-api.polymarket.com/v2/holders?condition=1"];
  for (const u of over) assert.ok(!WANTED.some((w) => w.url.test(u)), u);
  const open = [`${K}/events?status=open&limit=200&with_nested_markets=true&cursor=`, `${K}/markets?tickers=A,B&limit=100`, "https://gamma-api.polymarket.com/events?closed=false&active=true&limit=50&offset=0&order=volume24hr&ascending=false", "https://clob.polymarket.com/book?token_id=1", "https://clob.polymarket.com/books"];
  for (const u of open) assert.equal(WANTED.filter((w) => w.url.test(u)).length, 1, u);
});

test("a long answer is cut to its first and last entries, side by side lists alike, and stays under the limit", () => {
  const n = 5000, text = "x".repeat(2900);
  const s = sampleOf(JSON.stringify({ t: Array.from({ length: n }, (_, i) => i), c: Array.from({ length: n }, (_, i) => i * 2), events: Array.from({ length: 200 }, (_, i) => ({ i, markets: Array.from({ length: 30 }, (_, k) => ({ k, rules_primary: text })) })) }))!;
  const b = s.body as { t: number[]; c: number[]; events: unknown[] };
  assert.deepEqual(b.c, b.t.map((x) => x * 2));
  assert.equal(b.t[0], 0);
  assert.equal(b.t.at(-1), n - 1);
  assert.equal(s.cut.t, n);
  assert.ok(Buffer.byteLength(JSON.stringify(b)) <= SAMPLE_MAX);
});

test("every source that waits for a true answer is asked for, when its address is one we may keep", () => {
  const waiting = SOURCES.filter((s) => s.card.checked.verdict === "waits").map((s) => s.card.id);
  assert.deepEqual(waiting.filter((id) => !WANTED.some((w) => w.id === id)), []);
});

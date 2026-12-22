// The News tab's board: grouping, de-duplication, topics, the filter, and the loader with fake feeds. No network.
//   node --experimental-strip-types --test src/lib/news-board.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { dedupe, fetchVia, filterItems, groupByTopic, loadNewsBoardData, mergeBoards, namePatterns, nearSame, normTitle, parseBbc, symbolsIn, topicOf, type NewsItem } from "./news-board.server.ts";

const item = (over: Partial<NewsItem>): NewsItem => ({ title: "t", url: "https://a.example/1", outlet: "X", via: "X", date: "2026-12-05T10:00:00.000Z", topic: "other", symbols: [], ...over });

test("near-identical titles and same links are one story, newest kept", () => {
  assert.ok(nearSame("Stocks rally as Fed signals pause - Reuters", "Stocks rally as Fed signals pause"));
  assert.ok(!nearSame("Stocks rally", "Stocks fall"));
  assert.equal(normTitle("It’s a test - CNBC"), "its a test");
  const out = dedupe([
    item({ title: "Old one", url: "https://www.a.example/x/", date: "2026-12-05T08:00:00Z" }),
    item({ title: "New one", url: "https://a.example/x", date: "2026-12-05T09:00:00Z" }),
    item({ title: "Oil jumps after OPEC output cut surprises traders", url: "https://b.example/1", date: "2026-12-05T07:00:00Z" }),
    item({ title: "Oil jumps after OPEC output cut surprises traders - Bloomberg", url: "https://c.example/2", date: "2026-12-05T06:00:00Z" }),
    item({ title: "No time", url: "https://d.example/3", date: null }),
  ]);
  assert.deepEqual(out.map((i) => i.title), ["New one", "Oil jumps after OPEC output cut surprises traders", "No time"]);
});

test("topics from words, a search's own topic first", () => {
  assert.equal(topicOf("Senate passes spending bill"), "politics");
  assert.equal(topicOf("Inflation cools in November"), "economy");
  assert.equal(topicOf("Wall Street stocks close higher"), "markets");
  assert.equal(topicOf("New AI chip unveiled"), "technology");
  assert.equal(topicOf("A cat found a hat"), "other");
  assert.equal(topicOf("A cat found a hat", "markets"), "markets");
});

test("company names match with case, tickers in brackets or with $", () => {
  const p = namePatterns([{ symbol: "AAPL", name: "Apple Inc." }, { symbol: "LLY", name: "Eli Lilly" }, { symbol: "X", name: null }]);
  assert.deepEqual(symbolsIn("Apple shares rise", p), ["AAPL"]);
  assert.deepEqual(symbolsIn("apple pie recipe", p), []);
  assert.deepEqual(symbolsIn("Eli Lilly (LLY) wins approval", p), ["LLY"]);
  assert.deepEqual(symbolsIn("Big move in $X today", p), ["X"]);
});

test("filter and grouping", () => {
  const items = [item({ title: "Apple up", topic: "company", symbols: ["AAPL"] }), item({ title: "Fed holds", topic: "economy", url: "https://a.example/2" })];
  assert.equal(filterItems(items, "aapl").length, 1);
  assert.equal(filterItems(items, "").length, 2);
  assert.deepEqual(groupByTopic(items).map((g) => g.topic), ["economy", "company"]);
});

test("BBC feed parse skips items with no link", () => {
  const xml = `<rss><item><title><![CDATA[Markets fall &amp; rise]]></title><link>https://www.bbc.co.uk/news/1</link><pubDate>Fri, 05 Dec 2026 10:00:00 GMT</pubDate></item><item><title>No link</title></item></rss>`;
  const got = parseBbc(xml);
  assert.equal(got.length, 1);
  assert.equal(got[0].title, "Markets fall & rise");
  assert.equal(got[0].date, "2026-12-05T10:00:00.000Z");
});

test("loader: fake feeds, keyless readers say which variable is missing, a failing feed is listed as failed", async () => {
  const asked: string[] = [];
  const fakeFetch = (async (input: string | URL | Request) => {
    const url = String(input);
    asked.push(new URL(url).hostname);
    if (url.includes("bbci")) return new Response(`<item><title>Stocks slide on Wall Street</title><link>https://www.bbc.co.uk/news/a</link><pubDate>Fri, 05 Dec 2026 11:00:00 GMT</pubDate></item>`, { status: 200 });
    if (url.includes("cnbc")) return new Response("down", { status: 503 });
    if (url.includes("bing")) return new Response(`<item><title>Apple unveils a thing</title><link>https://example.com/apple</link><pubDate>Fri, 05 Dec 2026 09:00:00 GMT</pubDate><News:Source>Example</News:Source></item>`, { status: 200 });
    if (url.includes("algolia")) return new Response(JSON.stringify({ nbHits: 1, hits: [{ title: "Show HN: a tool", objectID: "42", created_at: "2026-12-05T08:00:00Z", points: 300 }] }), { status: 200 });
    return new Response("", { status: 404 });
  }) as typeof fetch;
  const board = await loadNewsBoardData({ fetch: fakeFetch, env: {}, now: Date.parse("2026-12-05T12:00:00Z"), listed: async () => [{ symbol: "AAPL", name: "Apple" }] });
  for (const host of asked) assert.ok(["feeds.bbci.co.uk", "search.cnbc.com", "www.bing.com", "hn.algolia.com"].includes(host), host);
  const by = Object.fromEntries(board.sources.map((s) => [s.id, s]));
  assert.equal(by.cnbc.status, "failed");
  assert.equal(by.bbc.status, "read");
  assert.equal(by.guardian.note, "not read: GUARDIAN_API_KEY is not set");
  assert.equal(by.nyt.note, "not read: NYT_API_KEY is not set");
  assert.equal(by.gnews.note, "not read: GNEWS_API_KEY is not set");
  // Four Bing searches return the same headline: it is shown once, as company news.
  const apple = board.items.filter((i) => i.title === "Apple unveils a thing");
  assert.equal(apple.length, 1);
  assert.equal(apple[0].topic, "company");
  assert.deepEqual(apple[0].symbols, ["AAPL"]);
  assert.equal(board.items[0].title, "Stocks slide on Wall Street");
  assert.equal(board.items.find((i) => i.via === "Hacker News")?.topic, "technology");
  assert.doesNotMatch(JSON.stringify(board), /NaN|undefined|Invalid Date/);
});

test("loader: a keyed reader with a key is asked through its own helper", async () => {
  const calls: string[] = [];
  const fake = async (q: string) => {
    calls.push(q);
    return [{ title: `Story on ${q}`, outlet: "The Guardian", url: `https://www.theguardian.com/${q.replace(/\s/g, "-")}`, date: "2026-12-05T10:00:00Z" }];
  };
  const none = (async () => new Response("", { status: 500 })) as typeof fetch;
  const board = await loadNewsBoardData({ fetch: none, env: { GUARDIAN_API_KEY: "k".repeat(20) }, keyed: { guardian: fake }, listed: async () => [], now: Date.parse("2026-12-05T12:00:00Z") });
  assert.equal(calls.length, 4);
  const g = board.sources.find((s) => s.id === "guardian");
  assert.equal(g?.status, "read");
  assert.equal(g?.count, 4);
  assert.equal(board.items.find((i) => i.title === "Story on politics")?.topic, "politics");
  assert.ok(!JSON.stringify(board).includes("k".repeat(20)));
});

test("sentiment6: the kept copy reads the keyless readers only, the page adds the keyed searches, and the two merge into one board", async () => {
  const asked: string[] = [];
  const fakeFetch = (async (input: string | URL | Request) => {
    asked.push(new URL(String(input)).hostname);
    return new Response(`<item><title>Stocks slide on Wall Street</title><link>https://www.bbc.co.uk/news/a</link><pubDate>Fri, 05 Dec 2026 11:00:00 GMT</pubDate></item>`, { status: 200 });
  }) as typeof fetch;
  const keyedCalls: string[] = [];
  const fake = async (q: string) => {
    keyedCalls.push(q);
    return [{ title: `Story on ${q}`, outlet: "The Guardian", url: `https://www.theguardian.com/${q.replace(/\s/g, "-")}`, date: "2026-12-05T10:00:00Z" }];
  };
  const env = { GUARDIAN_API_KEY: "k".repeat(20) };
  const now = Date.parse("2026-12-05T12:00:00Z");
  const kept = await loadNewsBoardData({ fetch: fakeFetch, env, keyed: { guardian: fake }, listed: async () => [], now, only: "keyless" });
  assert.equal(keyedCalls.length, 0, "the collector's copy never spends a keyed allowance");
  assert.ok(asked.length > 0);
  assert.deepEqual(kept.sources.map((s) => s.id).sort(), ["bbc", "bing", "cnbc", "hn"]);
  asked.length = 0;
  const live = await loadNewsBoardData({ fetch: fakeFetch, env, keyed: { guardian: fake }, listed: async () => [], now, only: "keyed" });
  assert.deepEqual(asked, [], "a page view with a kept copy asks no keyless host");
  assert.equal(keyedCalls.length, 4);
  const board = mergeBoards(kept, live);
  assert.equal(board.at, kept.at);
  assert.ok(board.items.some((i) => i.title === "Stocks slide on Wall Street") && board.items.some((i) => i.title === "Story on politics"));
  assert.equal(board.sources.length, kept.sources.length + live.sources.length);
});

test("sentiment6: a refusal seen through the kept feed's getter is kept for the caller to rethrow, so the feed pauses", async () => {
  class Refused extends Error {}
  const refused: { first: unknown } = { first: null };
  const f = fetchVia(async (url) => {
    if (url.includes("bing")) throw new Refused("403");
    return url.includes("none") ? null : "<rss/>";
  }, refused, (e) => e instanceof Refused);
  assert.equal(await (await f("https://feeds.bbci.co.uk/x")).text(), "<rss/>");
  assert.equal((await f("https://none.example/")).status, 502);
  await assert.rejects(f("https://www.bing.com/news"));
  assert.ok(refused.first instanceof Refused);
});

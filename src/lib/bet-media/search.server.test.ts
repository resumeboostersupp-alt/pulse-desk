// The per-event search and the research-only licensed feed, against an in-memory Postgres and a fake fetch. No network, no key.
//   node --experimental-strip-types --test src/lib/bet-media/search.server.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { migratedDb } from "../test-pglite.ts";
import { GNEWS_EVENT_RULE, collectAlpacaNews, parseAlpacaNews, parseGnewsEvent, searchEvents, searchQueryFor, type SearchEvent } from "./search.server.ts";
import { storedArticles } from "./media.server.ts";

const NOW = Date.parse("2026-12-09T13:00:00Z");
const KEY = "test-key-0123456789";
const ev = (venue: string, eventId: string, title: string, subject: string, outcomes: string[] = [], closesAt: string | null = null): SearchEvent => ({ venue, eventId, title, subject, closesAt, outcomes: outcomes.map((label, i) => ({ id: `${eventId}-${i}`, label })) });
const GNEWS = { totalArticles: 2, articles: [{ title: "Newsom tells donors he is weighing a 2028 presidential run", url: "https://www.example-paper.com/newsom-2028", publishedAt: "2026-12-08T09:00:00Z", source: { name: "Example Paper" }, description: "Body text that must not be kept", content: "More body text" }, { title: "Leaked", url: `https://x.example/?k=${KEY}`, publishedAt: "2026-12-08T09:00:00Z", source: { name: "X" } }] };

function fakeFetch(answer: (url: string) => { status: number; body: unknown }) {
  const asked: Array<{ url: string; headers: Record<string, string> }> = [];
  const f = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    asked.push({ url, headers: (init?.headers ?? {}) as Record<string, string> });
    const a = answer(url);
    return new Response(JSON.stringify(a.body), { status: a.status, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  return { f, asked };
}

test("the query: the event's main name and its kind of question; nothing for a count, the weather or a coin price", () => {
  assert.equal(searchQueryFor(ev("k", "a", "2028 Democratic presidential nominee (In 2028)", "Politics", ["Gavin Newsom", "Jon Ossoff"])), '"gavin newsom" AND (2028 OR presidential OR president OR campaign)');
  assert.equal(searchQueryFor(ev("k", "b", "Pete Hegseth out as Secretary of Defense? (Before Jan 1, 2029)", "Politics", ["Before Apr 1, 2027"])), '"pete hegseth" AND (resign OR fired OR ousted OR "step down" OR replaced)');
  assert.equal(searchQueryFor(ev("k", "c", "Houston vs Memphis (HOU vs MEM (Dec 10))", "Sports", [], "2026-12-11T03:00:00Z")), '"rockets" AND "grizzlies"');
  assert.equal(searchQueryFor(ev("k", "d", "When will Tesla and SpaceX merge? (Corporate announcement)", "Economy", ["Before 2028"])), '"tesla" AND "spacex"');
  assert.equal(searchQueryFor(ev("p", "e", "Elon Musk # tweets in December 2026?", "Culture", ["1400+"])), null);
  assert.equal(searchQueryFor(ev("k", "f", "Highest temperature in Houston on Dec 9, 2026? (On Dec 9, 2026)", "Weather", ["57° to 58°"])), null);
  assert.equal(searchQueryFor(ev("k", "g", "BTC price on Dec 11, 2026 at 5pm EST? (On Dec 11, 2026 at 5pm EST)", "Crypto", ["$45,000 or above"])), null);
});

test("GNews per event: behind the switch and its key, two a run, counted by the day in the database, never the same event or query twice", async () => {
  const sql = await migratedDb();
  const events = [
    ev("kalshi", "KXDEM", "2028 Democratic presidential nominee (In 2028)", "Politics", ["Gavin Newsom"]),
    ev("polymarket", "pm-dem", "Democratic Presidential Nominee 2028", "Politics", ["Gavin Newsom"]),
    ev("kalshi", "KXHEG", "Pete Hegseth out as Secretary of Defense? (Before Jan 1, 2029)", "Politics", ["Before Apr 1, 2027"]),
    ev("kalshi", "KXMERGE", "When will Tesla and SpaceX merge? (Corporate announcement)", "Economy", ["Before 2028"]),
    ev("polymarket", "pm-tweets", "Elon Musk # tweets in December 2026?", "Culture", ["1400+"]),
  ];
  const a = fakeFetch(() => ({ status: 200, body: GNEWS }));
  assert.match(await searchEvents(sql, events, { fetch: a.f, now: NOW, env: {}, noncommercial: true }), /waits for its key/);
  assert.match(await searchEvents(sql, events, { fetch: a.f, now: NOW, env: { GNEWS_API_KEY: KEY }, noncommercial: false }), /off: the site is set as commercial/);
  assert.equal(a.asked.length, 0, "no key or a commercial site: nothing is asked");
  assert.match(await searchEvents(sql, events, { fetch: a.f, now: NOW, env: { GNEWS_API_KEY: KEY }, noncommercial: true }), /^event search: 2 asked \(2 of 60 today\), 1 new headlines$/);
  assert.equal(a.asked.length, 2);
  assert.ok(a.asked.every((x) => x.url.startsWith("https://gnews.io/api/v4/search?") && !x.url.includes(KEY) && x.headers["X-Api-Key"] === KEY), "the key travels in a header, never in the address");
  assert.deepEqual(a.asked.map((x) => new URL(x.url).searchParams.get("q")), ['"gavin newsom" AND (2028 OR presidential OR president OR campaign)', '"pete hegseth" AND (resign OR fired OR ousted OR "step down" OR replaced)'], "the second event with the same query is passed over");
  const rows = (await sql.query(`select source, outlet, url, title, lane from bet_news`)) as Array<Record<string, string>>;
  assert.deepEqual(rows, [{ source: "gnews", outlet: "Example Paper", url: "https://www.example-paper.com/newsom-2028", title: "Newsom tells donors he is weighing a 2028 presidential run", lane: "search" }]);
  assert.ok(!JSON.stringify(rows).includes("Body text") && !JSON.stringify(rows).includes(KEY));
  // the next run takes the next events; the ones asked are left alone for three days
  assert.match(await searchEvents(sql, events, { fetch: a.f, now: NOW + 600_000, env: { GNEWS_API_KEY: KEY }, noncommercial: true }), /1 asked \(3 of 60 today\)/);
  assert.match(await searchEvents(sql, events, { fetch: a.f, now: NOW + 1200_000, env: { GNEWS_API_KEY: KEY }, noncommercial: true }), /0 asked \(3 of 60 today\)/);
  assert.equal(a.asked.length, 3);
  // the day's allowance is counted in the database
  await sql.query(`insert into bet_news_asks (source, day, venue, event_id, query) select 'gnews', '2026-12-09', 'x', 'e' || g, 'q' || g from generate_series(1, 57) g`);
  assert.match(await searchEvents(sql, [ev("kalshi", "KXNEW", "Will Rahm Emanuel announce a presidential run? (2028)", "Politics", ["Before Feb 1, 2027"])], { fetch: a.f, now: NOW + 1800_000, env: { GNEWS_API_KEY: KEY }, noncommercial: true }), /the day's 60 searches are used/);
  assert.equal(GNEWS_EVENT_RULE.perDay, 60);
  // a refusal stops the reader until the next UTC day
  const refuse = fakeFetch(() => ({ status: 403, body: { errors: ["quota"] } }));
  const next = Date.parse("2026-12-10T13:00:00Z");
  assert.match(await searchEvents(sql, [ev("kalshi", "KXNEW", "Will Rahm Emanuel announce a presidential run? (2028)", "Politics", ["Before Feb 1, 2027"])], { fetch: refuse.f, now: next, env: { GNEWS_API_KEY: KEY }, noncommercial: true }), /answered 403: paused until 2026-12-11T00:05Z/);
  assert.match(await searchEvents(sql, [ev("kalshi", "KXNEW2", "Will Ro Khanna announce a presidential run? (2028)", "Politics", ["Before Feb 1, 2027"])], { fetch: refuse.f, now: next + 3600_000, env: { GNEWS_API_KEY: KEY }, noncommercial: true }), /paused until 2026-12-11T00:05Z/);
  assert.equal(refuse.asked.length, 1);
  assert.deepEqual(parseGnewsEvent({ articles: [{ title: " A  b ", url: "ftp://x", publishedAt: "2026-12-08T09:00:00Z" }] }, KEY, NOW), [], "a link that is not a web address is dropped");
});

test("the licensed feed is research only: stored without its outlet, matched as hidden, paused on a refusal", async () => {
  const sql = await migratedDb();
  const body = { news: [{ id: 1, headline: "Costco's Q1 Comparable Sales Improve 11% as Demand Gains Strength", author: "Someone", summary: "Summary text that must not be kept", url: "https://www.benzinga.com/news/1", created_at: "2026-12-09T12:00:00Z", source: "benzinga", symbols: ["COST"] }], next_page_token: null };
  const a = fakeFetch(() => ({ status: 200, body }));
  assert.match(await collectAlpacaNews(sql, { fetch: a.f, now: NOW, env: {} }), /waits for its keys/);
  assert.equal(a.asked.length, 0);
  const env = { Alpaca_Key_Marketdata: "id-0123456789", Alpaca_secret_key: "secret-0123456789" };
  assert.match(await collectAlpacaNews(sql, { fetch: a.f, now: NOW, env }), /^licensed news \(research only\): 1 read, 1 new$/);
  assert.equal(a.asked[0].headers["APCA-API-KEY-ID"], "id-0123456789");
  assert.ok(!a.asked[0].url.includes("0123456789"));
  assert.match(await collectAlpacaNews(sql, { fetch: a.f, now: NOW + 60_000, env }), /not due/);
  const rows = (await sql.query(`select source, outlet, lane, title from bet_news`)) as Array<Record<string, string>>;
  assert.deepEqual(rows, [{ source: "alpaca-news", outlet: "Licensed feed (not shown)", lane: "research", title: "Costco's Q1 Comparable Sales Improve 11% as Demand Gains Strength" }]);
  assert.ok(!JSON.stringify(rows).includes("Summary text") && !JSON.stringify(rows).includes("Someone"));
  const articles = await storedArticles(sql, NOW + 60_000);
  assert.equal(articles[0].hidden, true, "the matcher counts it and never lists it");
  const refuse = fakeFetch(() => ({ status: 403, body: {} }));
  assert.match(await collectAlpacaNews(sql, { fetch: refuse.f, now: NOW + 30 * 60_000, env }), /answered 403: paused six hours/);
  assert.match(await collectAlpacaNews(sql, { fetch: refuse.f, now: NOW + 60 * 60_000, env }), /paused until 2026-12-09T19:30Z/);
  assert.equal(refuse.asked.length, 1);
  assert.deepEqual(parseAlpacaNews({ news: [{ headline: "", url: "https://x" }, { headline: "t", url: "nope" }] }, NOW), []);
});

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
  assert.equal(searchQueryFor(ev("k", "c", "Houston vs Memphis (HOU vs MEM (Dec 10))", "Sports", [], "2026-12-11T03:00:00Z")), '"houston rockets" AND "grizzlies"');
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

// ------------------------------------------------------------------ the per-question readers (betsmedia3)

import { EVENT_READER_RULE, eventReadersNow, parseBingEvent, parseGoogleEvent, parseHnEvent, plainEventQuery, searchEventsWide } from "./search.server.ts";
import { BET_NEWS_READERS, offSourcesFor } from "./sources.ts";
import { sourcesNow, searchAsksFor } from "./media.server.ts";

const BING = `<?xml version="1.0"?><rss xmlns:News="https://www.bing.com/news/search"><channel>
<item><title>Vance widens lead in new 2028 Republican primary poll</title><link>http://www.bing.com/news/apiclick.aspx?ref=FexRss&amp;url=https%3a%2f%2fwww.example-paper.com%2fvance-poll&amp;c=1</link><pubDate>Tue, 08 Dec 2026 10:00:00 GMT</pubDate><News:Source>Example Paper</News:Source><description>Body text that must not be kept</description></item>
<item><title>No outlet named</title><link>https://www.example.com/x</link><pubDate>Tue, 08 Dec 2026 10:00:00 GMT</pubDate></item>
<item><title>Still on Bing</title><link>https://www.bing.com/news/whatever</link><pubDate>Tue, 08 Dec 2026 10:00:00 GMT</pubDate><News:Source>Bing</News:Source></item>
</channel></rss>`;

function textFetch(answer: (url: string) => { status: number; body: string; headers?: Record<string, string> }) {
  const asked: string[] = [];
  const f = (async (input: RequestInfo | URL) => {
    const url = String(input);
    asked.push(url);
    const a = answer(url);
    return new Response(a.body, { status: a.status, headers: a.headers ?? {} });
  }) as typeof fetch;
  return { f, asked };
}

test("the per-question parsers keep headline, outlet, time and the article's own link, and drop what cannot be judged", () => {
  const b = parseBingEvent(BING, NOW);
  assert.equal(b.length, 1, "no outlet, or a link that stays on Bing, is dropped");
  assert.deepEqual({ ...b[0], id: "" }, { id: "", source: "bing", outlet: "Example Paper", url: "https://www.example-paper.com/vance-poll", title: "Vance widens lead in new 2028 Republican primary poll", published: "2026-12-08T10:00:00.000Z" });
  assert.ok(!JSON.stringify(b).includes("Body text"));
  const g = parseGoogleEvent(`<rss><channel><item><title>Vance leads 2028 field - Example Paper</title><link>https://news.google.com/rss/articles/abc</link><pubDate>Tue, 08 Dec 2026 10:00:00 GMT</pubDate><source url="https://www.example-paper.com">Example Paper</source></item></channel></rss>`, NOW);
  assert.deepEqual([g[0].title, g[0].outlet, g[0].source], ["Vance leads 2028 field", "Example Paper", "google-news"]);
  const h = parseHnEvent({ hits: [{ title: "OpenAI ships a new model", url: "https://www.theverge.com/x", created_at: "2026-12-08T10:00:00Z" }, { title: "Ask HN: what model?", url: "https://news.ycombinator.com/item?id=1", created_at: "2026-12-08T10:00:00Z" }, { title: "No link", url: null, created_at: "2026-12-08T10:00:00Z" }] }, NOW);
  assert.deepEqual(h.map((x) => [x.title, x.outlet]), [["OpenAI ships a new model", "theverge.com"]]);
  assert.equal(plainEventQuery(ev("k", "b", "Pete Hegseth out as Secretary of Defense? (Before Jan 1, 2029)", "Politics", ["Before Apr 1, 2027"])), '"pete hegseth" resign');
  assert.equal(plainEventQuery(ev("k", "f", "Highest temperature in Houston on Dec 9, 2026? (On Dec 9, 2026)", "Weather", ["57° to 58°"])), null, "a question no search can help is not searched");
});

test("the wide search: keyless readers read, keyed ones wait for their key and switch on with it, Google is not asked, budgets are counted, a refusal holds one reader", async () => {
  const sql = await migratedDb();
  const events = [
    ev("kalshi", "KXREP", "2028 Republican presidential nominee (In 2028)", "Politics", ["J.D. Vance"]),
    ev("kalshi", "KXHEG", "Pete Hegseth out as Secretary of Defense? (Before Jan 1, 2029)", "Politics", ["Before Apr 1, 2027"]),
    ev("kalshi", "KXTIME", "TIME's Person of the Year for 2027 (In 2027)", "Culture", ["Pope Leo XIV"]),
    ev("kalshi", "KXTEMP", "Highest temperature in Houston on Dec 9, 2026? (On Dec 9, 2026)", "Weather", ["57° to 58°"]),
  ];
  const ok = textFetch((url) => (url.includes("bing.com") ? { status: 200, body: BING } : { status: 200, body: "{}" }));
  // No key: only Bing asks (Hacker News does not apply to these questions).
  const note = await searchEventsWide(sql, events, { fetch: ok.f, now: NOW, env: {}, noncommercial: true });
  assert.match(note, /^question search: bing 3 asked, 1 new; hn 0 asked, 0 new; guardian waiting for a key \(GUARDIAN_API_KEY\); nyt waiting for a key \(NYT_API_KEY\); google not asked: its few searches a day go to/);
  assert.equal(ok.asked.length, Math.min(EVENT_READER_RULE.bing.perRun, 3), "every searchable question up to the per-run allowance (the weather one never)");
  assert.ok(ok.asked.every((u) => u.startsWith("https://www.bing.com/news/search?q=") && u.endsWith("&format=rss")));
  // The same events are not asked again inside three days (the weather one never).
  const again = await searchEventsWide(sql, events, { fetch: ok.f, now: NOW + 3600_000, env: {}, noncommercial: true });
  assert.match(again, /bing 0 asked/);
  assert.equal(ok.asked.length, 3);
  const asks = await searchAsksFor(sql, [{ venue: "kalshi", eventId: "KXREP" }, { venue: "kalshi", eventId: "KXTEMP" }], NOW);
  assert.deepEqual(Object.keys(asks), ["kalshi|KXREP"]);
  assert.equal(asks["kalshi|KXREP"][0].reader, "Bing News");
  assert.equal(asks["kalshi|KXREP"][0].status, 200);
  // What was stored is a headline row in the search lane; it is not shown unless it passes the matcher like any other.
  const [row] = (await sql.query(`select source, outlet, lane, title from bet_news where source = 'bing'`)) as Array<Record<string, string>>;
  assert.deepEqual([row.source, row.outlet, row.lane], ["bing", "Example Paper", "search"]);
  // The commercial setting stops all of it.
  assert.match(await searchEventsWide(sql, events, { fetch: ok.f, now: NOW, env: {}, noncommercial: false }), /off: the site is set as commercial/);
  // The readers' state, for the sources line.
  const state = await eventReadersNow(sql, { now: NOW, env: {}, noncommercial: true });
  assert.deepEqual(state.map((s) => [s.id, s.on]), [["bing", true], ["hn", true], ["guardian", false], ["nyt", false], ["google", false]]);
  assert.equal((await eventReadersNow(sql, { now: NOW, env: { GUARDIAN_API_KEY: "g-key-0123456789" }, noncommercial: true })).find((s) => s.id === "guardian")!.on, true, "on the moment its key appears");
  // A refusal: that reader is held and nobody else is asked in its place.
  const sql2 = await migratedDb();
  const refuse = textFetch((url) => (url.includes("bing.com") ? { status: 429, body: "slow down" } : { status: 200, body: "{}" }));
  assert.match(await searchEventsWide(sql2, events, { fetch: refuse.f, now: NOW, env: {}, noncommercial: true }), /bing refused \(429\): held, 1 asked/);
  assert.equal(refuse.asked.length, 1);
  const again2 = (now: number) => searchEventsWide(sql2, events, { fetch: refuse.f, now, env: {}, noncommercial: true });
  assert.match(await again2(NOW + 59 * 60_000), /bing held \(answered 429\)/);
  assert.match((await eventReadersNow(sql2, { now: NOW + 60_000, env: {}, noncommercial: true }))[0].why ?? "", /held after it answered 429 .*; asked again after/);
  assert.equal(refuse.asked.length, 1);
  // weak48: a rate limit is an hour, then two; it was thirty days.
  assert.match(await again2(NOW + 3600_000), /bing refused \(429\)/);
  assert.match(await again2(NOW + 2.9 * 3600_000), /bing held/);
  assert.equal(refuse.asked.length, 2);
  // A thirty-day hold written for a rate limit before this rule ends by it; one written for a 403 does not.
  const old = (status: number) => sql2.query(`update kv set value = $1::jsonb where key = 'bet-news-search-hold'`, [JSON.stringify({ "event:bing": { until: new Date(NOW + 30 * 86400_000).toISOString(), status, lastTry: new Date(NOW).toISOString() } })]);
  const bing = async () => (await eventReadersNow(sql2, { now: NOW + 86400_000, env: {}, noncommercial: true }))[0].on;
  await old(429);
  assert.equal(await bing(), true);
  await old(403);
  assert.equal(await bing(), false);
  // A challenge page counts as a refusal.
  const sql3 = await migratedDb();
  const challenge = textFetch(() => ({ status: 200, body: "<html>", headers: { "cf-mitigated": "challenge" } }));
  assert.match(await searchEventsWide(sql3, events, { fetch: challenge.f, now: NOW, env: {}, noncommercial: true }), /bing refused \(403\)/);
});

test("the sources line: a keyed reader says which key it waits for, and the keyless search readers are named as read", () => {
  const on = sourcesNow({ SITE_NONCOMMERCIAL: "1" });
  assert.ok(on.readersOn.includes("bing-events") && on.readersOn.includes("hn-events"));
  assert.ok(!on.readersOn.includes("guardian") && !on.readersOn.includes("nyt") && !on.readersOn.includes("gnews-events"));
  assert.ok(sourcesNow({ SITE_NONCOMMERCIAL: "1", GUARDIAN_API_KEY: "g-key-0123456789" }).readersOn.includes("guardian"));
  assert.ok(!sourcesNow({ SITE_NONCOMMERCIAL: "0" }).readersOn.includes("bing-events"));
  const off = offSourcesFor("Politics", new Set(), new Set(on.readersOn));
  assert.ok(off.some((o) => o.name.startsWith("The Guardian") && o.why === "waiting for a key (GUARDIAN_API_KEY)"));
  assert.ok(off.some((o) => o.name.startsWith("GNews") && o.why === "waiting for a key (GNEWS_API_KEY)"));
  for (const r of BET_NEWS_READERS) if (r.needs === "key" || r.needs === "noncommercial+key") assert.ok(r.env.length > 0, `${r.id} names its key`);
  assert.ok(BET_NEWS_READERS.filter((r) => r.show && r.env.length).every((r) => r.id === "gnews-events" || /^https:\/\//.test(r.signup ?? "")), "each keyed reader gives the owner its sign-up page");
});

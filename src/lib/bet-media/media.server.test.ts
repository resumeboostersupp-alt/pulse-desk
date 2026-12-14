// The event cards' media step against an in-memory Postgres with every migration applied and a fake fetch. No network.
//   node --experimental-strip-types --test src/lib/bet-media/media.server.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { migratedDb } from "../test-pglite.ts";
import { QUEUE_KEY, REFUSALS_KEY, SUMMARY_KEY, cardReadings, companyArticles, coverageOf, searchQueue, collectBetNews, matchBetMedia, newsId, readAll, storedArticles, type EventForMedia } from "./media.server.ts";
import { BET_NEWS_SOURCES } from "./sources.ts";

const NOW = Date.parse("2026-12-09T13:00:00Z");
const item = (title: string, link: string, hoursAgo: number) => `<item><title><![CDATA[${title}]]></title><link>${link}</link><pubDate>${new Date(NOW - hoursAgo * 3600_000).toUTCString()}</pubDate><description>Body text that must never be stored.</description></item>`;
const FEED = `<?xml version="1.0"?><rss><channel>${item("President Trump Names Mike Waltz as White House Press Secretary", "https://www.whitehouse.gov/briefings/waltz/", 5)}${item("First Lady Unveils the White House Christmas", "https://www.whitehouse.gov/briefings/christmas/", 9)}</channel></rss>`;
const WH = BET_NEWS_SOURCES.filter((s) => s.id === "whitehouse");

function fakeFetch(answer: (url: string) => { status: number; body: string; type?: string }) {
  const asked: string[] = [];
  const f = (async (input: RequestInfo | URL) => {
    const url = String(input);
    asked.push(url);
    const a = answer(url);
    return new Response(a.body, { status: a.status, headers: { "content-type": a.type ?? "application/rss+xml" } });
  }) as typeof fetch;
  return { f, asked };
}

const EVENTS: EventForMedia[] = [
  { venue: "kalshi", eventId: "KXPRESS", title: "Who will be Trump's next Press Secretary? (Before Jan 20, 2029)", subject: "Politics", closesAt: "2029-01-27T00:00:00Z", outcomes: [{ id: "KXPRESS-MW", label: "Mike Waltz" }, { id: "KXPRESS-AK", label: "Anna Kelly" }], lead: [{ id: "KXPRESS-MW", label: "Mike Waltz" }] },
  { venue: "kalshi", eventId: "KXBTC", title: "BTC price on Dec 11, 2026 at 5pm EST? (On Dec 11, 2026 at 5pm EST)", subject: "Crypto", closesAt: "2026-12-11T22:00:00Z", outcomes: [{ id: "KXBTC-45", label: "$45,000 or above" }], lead: [{ id: "KXBTC-45", label: "$45,000 or above" }] },
  { venue: "polymarket", eventId: "pm-tweets", title: "Elon Musk # tweets in December 2026?", subject: "Culture", closesAt: "2027-01-01T00:00:00Z", outcomes: [{ id: "t1", label: "1400+" }], lead: [{ id: "t1", label: "1400+" }] },
  { venue: "kalshi", eventId: "KXQUIET", title: "Chicago Mayor winner? (In 2027)", subject: "Politics", closesAt: "2028-02-23T00:00:00Z", outcomes: [{ id: "q1", label: "Brandon Johnson" }], lead: [{ id: "q1", label: "Brandon Johnson" }] },
];
const CARDS = [
  { venue: "kalshi", eventId: "KXPRESS", subject: "Politics", dollarsDay: 9000, openInterest: 50_000, lead: { id: "KXPRESS-MW", price: 0.9, bid: 0.89, ask: 0.91, feeRate: null } },
  { venue: "kalshi", eventId: "KXBTC", subject: "Crypto", dollarsDay: 30_000, openInterest: 10_000, lead: { id: "KXBTC-45", price: 0.6, bid: 0.59, ask: 0.61, feeRate: null } },
];

test("the feed reader stores headline, outlet, time and link only, once, and a refusal pauses the host for good", async () => {
  const sql = await migratedDb();
  const ok = fakeFetch(() => ({ status: 200, body: FEED }));
  assert.match(await collectBetNews(sql, { fetch: ok.f, now: NOW, sources: WH }), /^bet news: read 1, 2 new$/);
  assert.deepEqual(ok.asked, ["https://www.whitehouse.gov/news/feed/"]);
  const rows = (await sql.query(`select * from bet_news order by published desc`)) as Array<Record<string, unknown>>;
  assert.deepEqual(Object.keys(rows[0]).sort(), ["fetched", "id", "lane", "outlet", "published", "source", "title", "url"]);
  assert.equal(rows[0].title, "President Trump Names Mike Waltz as White House Press Secretary");
  assert.equal(rows[0].id, newsId("https://www.whitehouse.gov/briefings/waltz/"));
  assert.ok(!JSON.stringify(rows).includes("Body text"));
  assert.match(await collectBetNews(sql, { fetch: ok.f, now: NOW + 5 * 60_000, sources: WH }), /nothing due/, "not asked again inside its interval");
  assert.match(await collectBetNews(sql, { fetch: ok.f, now: NOW + 61 * 60_000, sources: WH }), /read 1, 0 new/, "a re-read is a no-op");
  const refuse = fakeFetch(() => ({ status: 403, body: "<html>no</html>", type: "text/html" }));
  assert.match(await collectBetNews(sql, { fetch: refuse.f, now: NOW + 3 * 3600_000, sources: WH }), /whitehouse paused: answered 403/);
  const [kv] = (await sql.query(`select value from kv where key = $1`, [REFUSALS_KEY])) as Array<{ value: Record<string, unknown> }>;
  assert.ok((typeof kv.value === "string" ? JSON.parse(kv.value) : kv.value)["www.whitehouse.gov"]);
  assert.match(await collectBetNews(sql, { fetch: refuse.f, now: NOW + 30 * 3600_000, sources: WH }), /nothing due/, "never asked again until a person clears it");
  assert.equal(refuse.asked.length, 1);
  const off = fakeFetch(() => ({ status: 200, body: FEED }));
  await collectBetNews(sql, { fetch: off.f, now: NOW, env: "" });
  const offHosts = BET_NEWS_SOURCES.filter((x) => x.state === "off").map((x) => x.host);
  assert.ok(off.asked.length > 0 && off.asked.every((u) => !offHosts.includes(new URL(u).hostname)), "sources that are off are never asked");
  assert.ok(off.asked.length <= 2, "at most two feeds a run");
});

test("matching writes the readings, the summary and the day's forward record once; the page reads stored rows only", async () => {
  const sql = await migratedDb();
  await collectBetNews(sql, { fetch: fakeFetch(() => ({ status: 200, body: FEED })).f, now: NOW, sources: WH });
  // Headlines the site already keeps: a crypto story (read) and a press release (left out).
  const store = (id: string, source: string, lane: string, title: string, hoursAgo: number) =>
    sql.query(`insert into news_items (id, source, lane, url, title, title_norm, published, fetched, cluster) values ($1, $2, $3, $4, $5, lower($5), $6::timestamptz, $6::timestamptz, $1)`, [id, source, lane, `https://example.com/${id}`, title, new Date(NOW - hoursAgo * 3600_000).toISOString()]);
  await store("n1", "coindesk", "crypto", "Bitcoin slides below $46,000 as miners sell", 3);
  await store("n2", "prnewswire", "press", "Bitcoin surges, says a company selling mining rigs", 2);
  const articles = await storedArticles(sql, NOW);
  assert.deepEqual(articles.map((a) => a.outlet).sort(), ["CoinDesk", "The White House", "The White House"]);
  const { reads } = readAll(EVENTS, articles, NOW);
  assert.deepEqual(reads.map((r) => r.read.state), ["coverage", "coverage", "not-news", "none"]);
  assert.match(reads[0].read.shown[0].reason, /names Trump and Mike Waltz and the next press secretary/);
  assert.deepEqual([reads[0].read.shown[0].official, reads[0].read.shown[0].clause], [true, "reports an announcement"]);
  const open = async () => ({ events: EVENTS, cards: CARDS });
  assert.match(await matchBetMedia(sql, { now: NOW, force: true, open }), /^bet media: 2 of 4 events with coverage, 0 more with background only \(3 headlines\); 2 forward marks for 2026-12-09; 2 pairs logged for review$/);
  assert.match(await matchBetMedia(sql, { now: NOW + 60_000, open }), /matched recently/);
  assert.match(await matchBetMedia(sql, { now: NOW + 3600_000, force: true, open }), /0 forward marks for 2026-12-09; sample written today$/, "a day's record and its review sample are never rewritten");
  const marks = (await sql.query(`select event_id, outcome_id, n1, n14, versions from bet_media_marks order by event_id`)) as Array<Record<string, unknown>>;
  assert.deepEqual(marks.map((m) => [m.event_id, m.outcome_id, m.n1, m.n14]), [["KXBTC", "KXBTC-45", 1, 1], ["KXPRESS", "KXPRESS-MW", 1, 1]]);
  assert.equal(marks[0].versions, "match 6 quality 2 tone 1");
  const log = (await sql.query(`select kind, venue, event_id, payload, versions from bet_media_log order by event_id`)) as Array<Record<string, unknown>>;
  assert.deepEqual(log.map((l) => [l.kind, l.event_id]), [["media", "KXBTC"], ["media", "KXPRESS"]]);
  assert.deepEqual(Object.keys((typeof log[0].payload === "string" ? JSON.parse(log[0].payload as string) : log[0].payload) as object).sort(), ["at", "event", "official", "outlet", "reason", "tier", "title"], "the sample holds headline, outlet, time and the reason: no article text");
  assert.match(await matchBetMedia(sql, { now: Date.parse("2026-12-10T09:00:00Z"), force: true, open }), /marks wait for 12:00 UTC/);
  const [sum] = (await sql.query(`select value from kv where key = $1`, [SUMMARY_KEY])) as Array<{ value: unknown }>;
  const summary = typeof sum.value === "string" ? JSON.parse(sum.value) : (sum.value as Record<string, unknown>);
  assert.deepEqual([summary.events, summary.covered, summary.notNews], [4, 2, 1]);
  const day2 = Date.parse("2026-12-10T13:00:00Z");
  const cards = [
    { key: "kalshi|KXPRESS", venue: "kalshi", eventId: "KXPRESS", title: EVENTS[0].title, subject: "Politics", closesAt: EVENTS[0].closesAt, dollarsDay: 18_000, openInterest: 55_000, outcomes: [{ id: "KXPRESS-MW", label: "Mike Waltz", price: 0.9, bid: 0.89, ask: 0.91, changeDay: 0, changeHour: null }] },
    { key: "kalshi|KXQUIET", venue: "kalshi", eventId: "KXQUIET", title: EVENTS[3].title, subject: "Politics", closesAt: EVENTS[3].closesAt, dollarsDay: 10, openInterest: null, outcomes: [{ id: "q1", label: "Brandon Johnson", price: 0.2, bid: null, ask: null, changeDay: null, changeHour: null }] },
    { key: "polymarket|pm-tweets", venue: "polymarket", eventId: "pm-tweets", title: EVENTS[2].title, subject: "Culture", closesAt: EVENTS[2].closesAt, dollarsDay: 10, openInterest: null, outcomes: [{ id: "t1", label: "1400+", price: 0.2, bid: null, ask: null, changeDay: null, changeHour: null }] },
  ];
  const { readings, summary: kept } = await cardReadings(sql, cards, {}, new Map(), day2);
  assert.equal(readings["kalshi|KXPRESS"].media.state, "coverage");
  assert.match(readings["kalshi|KXPRESS"].market.line, /\$18k traded in the last day \(up 100% on 2026-12-09\)/);
  assert.equal(readings["kalshi|KXQUIET"].media.summary, "No reliable coverage of this event found in the last 14 days.");
  // The empty state says what was searched and which sources would cover it; the outside reading says why nothing prices it.
  const searched = readings["kalshi|KXQUIET"].media.searched;
  assert.deepEqual([searched?.names, searched?.days, searched?.headlines], [["Chicago", "Brandon Johnson"], 14, 3]);
  assert.ok(searched?.on.includes("The White House") && searched.off.some((o) => o.name === "NPR"));
  assert.equal(readings["kalshi|KXQUIET"].outside?.family, "race");
  assert.equal(readings["kalshi|KXQUIET"].outside?.state, "none");
  assert.match(readings["kalshi|KXQUIET"].outside?.line ?? "", /No other venue this site reads lists this exact race/);
  assert.equal(readings["polymarket|pm-tweets"].outside?.family, "count");
  assert.equal(readings["polymarket|pm-tweets"].media.state, "not-news");
  assert.match(readings["kalshi|KXQUIET"].beside, /Both quiet/);
  assert.equal(kept?.covered, 2);
});

test("betsmedia4: the matching turn writes the search queue (nothing first, one per search) and coverage by bucket", async () => {
  const sql = await migratedDb();
  await collectBetNews(sql, { fetch: fakeFetch(() => ({ status: 200, body: FEED })).f, now: NOW, sources: WH });
  const open = async () => ({ events: EVENTS, cards: CARDS });
  await matchBetMedia(sql, { now: NOW, force: true, open });
  const [q] = (await sql.query(`select value from kv where key = $1`, [QUEUE_KEY])) as Array<{ value: unknown }>;
  const queue = (typeof q.value === "string" ? JSON.parse(q.value) : q.value) as { events: Array<{ eventId: string }> };
  // No crypto story is stored here: BTC has none but a coin price is never searched; the tweet count is not news (it
  // counts as zero in "all", never in the queue); the mayor race has none; the press-secretary event one (thin).
  // Stage b (betsread): fewer than POPULAR_FIRST events are all popular, so bare and thin go busiest first, and with
  // no dollars given here, in board order.
  assert.deepEqual(queue.events.map((e) => e.eventId), ["KXPRESS", "KXQUIET"]);
  assert.ok(JSON.stringify(queue).length < 2000);
  const [sum] = (await sql.query(`select value from kv where key = $1`, [SUMMARY_KEY])) as Array<{ value: unknown }>;
  const summary = (typeof sum.value === "string" ? JSON.parse(sum.value) : sum.value) as { coverage: { all: unknown; bySubject: Record<string, unknown> }; queue: { n: number } };
  assert.deepEqual(summary.coverage.all, { events: 4, zero: 3, few: 1, some: 0, many: 0 });
  assert.deepEqual(summary.coverage.bySubject.Politics, { events: 2, zero: 1, few: 1, some: 0, many: 0 });
  assert.equal(summary.queue.n, 2);
});

test("betsmedia4: coverage buckets and the queue's order are pure functions of the reads", () => {
  const read = (n: number, state = "coverage") => ({ state, n14: n, nWindow: n }) as never;
  const reads = [
    { venue: "k", eventId: "a", subject: "Sports", read: read(0, "none") },
    { venue: "k", eventId: "b", subject: "Sports", read: read(4) },
    { venue: "k", eventId: "c", subject: "Politics", read: read(7) },
    { venue: "k", eventId: "d", subject: "Culture", read: read(0, "not-news") },
  ];
  const dollars = new Map([["k|a", 10], ["k|b", 500], ["k|c", 900], ["k|d", 5000]]);
  const c = coverageOf(reads, dollars);
  assert.equal(c.median, 500);
  assert.deepEqual(c.newsAboveMedian, { events: 2, zero: 0, few: 0, some: 1, many: 1 });
  const ev = (eventId: string, title: string) => ({ venue: "k", eventId, title, subject: "Sports", closesAt: null, outcomes: [], lead: [] });
  const q = searchQueue([ev("b", "B"), ev("a", "A"), ev("a2", "A")], [...reads, { venue: "k", eventId: "a2", subject: "Sports", read: read(0, "none") }], (e) => e.title);
  assert.deepEqual(q.map((x) => x.eventId), ["a"], "one entry per search; an event with four stories is not asked");
});

test("betsmedia4: a company question reads the company's stored headlines; a sports question never does", async () => {
  const sql = await migratedDb();
  const put = (key: string, items: Array<{ title: string; url: string; date: string }>) => sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, $3::timestamptz)`, [key, JSON.stringify({ readAt: new Date(NOW).toISOString(), items }), new Date(NOW).toISOString()]);
  await put("sentiment-news:AVGO", [
    { title: "Broadcom revenue forecast tops estimates on AI chip demand", url: "https://finance.yahoo.com/news/avgo-1", date: new Date(NOW - 3600_000).toISOString() },
    { title: "Broadcom revenue forecast tops estimates on AI chip demand", url: "https://finance.yahoo.com/news/avgo-1", date: new Date(NOW - 3600_000).toISOString() },
    { title: "An old Broadcom story", url: "https://finance.yahoo.com/news/avgo-old", date: new Date(NOW - 40 * 86400_000).toISOString() },
  ]);
  await put("explosive-news:AVGO", [{ title: "Broadcom shares slip before quarterly results", url: "https://finance.yahoo.com/news/avgo-2", date: new Date(NOW - 7200_000).toISOString() }]);
  await put("sentiment-news:SEA", [{ title: "Sea Limited shares jump", url: "https://finance.yahoo.com/news/se-1", date: new Date(NOW).toISOString() }]);
  const ev = (eventId: string, title: string, subject: string) => ({ venue: "kalshi", eventId, title, subject, closesAt: "2027-03-10T00:00:00Z", outcomes: [{ id: "a", label: "Above $19B" }], lead: [] });
  const events = [ev("KXAVGO", "Broadcom revenue in Q1 2027 (Total revenue in Q1 2027)", "Economy"), ev("KXNFLGAME-SEA", "New York G vs Seattle", "Sports")];
  const got = await companyArticles(sql, events, [], NOW);
  assert.deepEqual(got.map((a) => [a.title, a.outlet, a.source]).sort(), [["Broadcom revenue forecast tops estimates on AI chip demand", "Yahoo Finance", "yahoo-company"], ["Broadcom shares slip before quarterly results", "Yahoo Finance", "yahoo-company"]]);
  const { reads } = readAll(events, got, NOW);
  assert.equal(reads[0].read.state, "coverage");
  assert.equal(reads[0].read.n14, 2);
});

test("sources2: the CFTC press feed (stored sample, 2026-12-14) is read as an official feed, headline and link only", async () => {
  const { readFileSync } = await import("node:fs");
  const body = readFileSync(new URL("../__fixtures__/sources2/cftc-press.xml", import.meta.url), "utf8");
  const sql = await migratedDb();
  const CFTC = BET_NEWS_SOURCES.filter((s) => s.id === "cftc-press");
  assert.equal(CFTC.length, 1);
  assert.equal(CFTC[0].official, true);
  const ok = fakeFetch(() => ({ status: 200, body }));
  const at = Date.parse("2026-12-08T12:00:00Z");
  assert.match(await collectBetNews(sql, { fetch: ok.f, now: at, sources: CFTC }), /^bet news: read 1, 10 new$/);
  assert.deepEqual(ok.asked, ["https://www.cftc.gov/RSS/RSSGP/rssgp.xml"]);
  const rows = (await sql.query(`select * from bet_news where source = 'cftc-press' order by published desc`)) as Array<Record<string, unknown>>;
  assert.equal(rows.length, 10);
  assert.equal(rows[0].lane, "official");
  assert.equal(rows[0].outlet, "CFTC");
  assert.ok(rows.some((r) => r.title === "CFTC Approves Final Rule Concerning Event Contracts Involving Enumerated Activities"), "trailing space trimmed");
  assert.ok(rows.every((r) => String(r.url).startsWith("https://www.cftc.gov/PressRoom/PressReleases/")));
});

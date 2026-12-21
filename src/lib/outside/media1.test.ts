// media1 (2026-12-21): the three politics feeds added to the event cards, on the copies read once from the builder's
// machine (src/lib/__fixtures__/media1, cut to title, link and date). Pew Research Center is read behind the site's
// non-commercial switch; Ballotpedia News and Emerson College Polling are built and wait for the owner (BET_NEWS_ON).
// Every clock is injected: nothing here depends on today's date.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { migratedDb } from "../test-pglite.ts";
import { parseRss } from "../news-pipeline.ts";
import { NEWS_REFUSED } from "../news-pipeline.ts";
import { collectBetNews, readAll, storedArticles, type EventForMedia } from "../bet-media/media.server.ts";
import { BET_NEWS_NOT_ADDED, BET_NEWS_SOURCES, enabledSources } from "../bet-media/sources.ts";
import { sameStory } from "../bet-media/read.ts";
import { sourceOf } from "../bet-media/quality.ts";
import { CONNECTIONS } from "../connections.ts";
import { PAUSE_KEYS } from "../source-watch.ts";
import { refusedHost } from "../ingest/refused-hosts.ts";

const fixture = (name: string) => readFileSync(new URL(`../__fixtures__/media1/${name}`, import.meta.url), "utf8");
const IDS = ["pew-research", "ballotpedia-news", "emerson-polls"] as const;
const src = (id: string) => {
  const s = BET_NEWS_SOURCES.find((x) => x.id === id);
  assert.ok(s, id);
  return s;
};
// The fixtures were read on 2026-12-21; the run's clock is the morning after the newest item.
const NOW = Date.parse("2026-12-21T06:00:00Z");

function fakeFetch(body: string) {
  const asked: string[] = [];
  const f = (async (input: RequestInfo | URL) => {
    asked.push(String(input));
    return new Response(body, { status: 200, headers: { "content-type": "application/rss+xml; charset=UTF-8" } });
  }) as typeof fetch;
  return { f, asked };
}

test("each stored copy parses to five dated headlines on the source's own host", () => {
  for (const [id, file] of [["pew-research", "pew-research.xml"], ["ballotpedia-news", "ballotpedia-news.xml"], ["emerson-polls", "emerson-polls.xml"]] as const) {
    const items = parseRss(fixture(file));
    assert.equal(items.length, 5, id);
    for (const it of items) {
      assert.ok(it.title.length > 10, `${id}: a headline`);
      assert.equal(new URL(it.url).hostname, src(id).host, `${id}: the link is the source's own`);
      assert.ok(Number.isFinite(Date.parse(it.published ?? "")), `${id}: a date`);
    }
  }
  assert.match(parseRss(fixture("emerson-polls.xml"))[0].title, /35% Job Approval/, "the poll's figure is in the headline");
});

test("Pew is read behind the non-commercial switch; Ballotpedia and Emerson wait for the owner", () => {
  const nc = enabledSources(undefined, { noncommercial: true }).map((s) => s.id);
  assert.ok(nc.includes("pew-research"));
  assert.ok(!nc.includes("ballotpedia-news") && !nc.includes("emerson-polls"));
  assert.ok(!enabledSources(undefined, { noncommercial: false }).some((s) => s.id === "pew-research"), "the switch stops it");
  assert.deepEqual(enabledSources("emerson-polls,ballotpedia-news", { noncommercial: false }).map((s) => s.id).filter((id) => (IDS as readonly string[]).includes(id)), ["ballotpedia-news", "emerson-polls"], "the owner switches one on by naming it");
  for (const id of IDS) {
    const s = src(id);
    assert.equal(refusedHost(s.host, "any"), null, `${s.host} is not refused`);
    assert.equal(new URL(s.url).hostname, s.host);
    assert.ok(s.everyMin >= 180, `${id}: at most every three hours`);
    assert.ok(s.covers.includes("Politics"));
    assert.ok(!s.official);
  }
  // Emerson's robots.txt asks a 10 s crawl delay: one read every six hours is far inside it.
  assert.ok(src("emerson-polls").everyMin >= 360);
});

test("each new feed has a Data status row and sits in the event-card refusal watch", () => {
  const watch = PAUSE_KEYS["bet-news-refusals"];
  for (const [id, conn] of [["pew-research", "pew-research-rss"], ["ballotpedia-news", "ballotpedia-news-rss"], ["emerson-polls", "emerson-polls-rss"]] as const) {
    const row = CONNECTIONS.find((c) => c.id === conn);
    assert.ok(row, conn);
    assert.equal(row.host, src(id).host);
    assert.equal(row.needsKey, null);
    assert.ok(watch.connections?.includes(conn), `${conn} is watched`);
  }
});

test("the sources are tiered, and a copy of the same headline from another outlet is one story", () => {
  assert.equal(sourceOf("Pew Research Center", "pew-research", "https://www.pewresearch.org/x/").tier, 2);
  assert.equal(sourceOf("Ballotpedia News", "ballotpedia-news", "https://news.ballotpedia.org/x/").tier, 2);
  assert.equal(sourceOf("Emerson College Polling", "emerson-polls", "https://emersoncollegepolling.com/x/").tier, 2);
  const own = parseRss(fixture("emerson-polls.xml"))[0].title;
  assert.ok(sameStory(own, `${own} - Yahoo News`), "an outlet suffix does not make a second story");
  assert.ok(sameStory(own, own.toUpperCase()));
  assert.ok(!sameStory(own, parseRss(fixture("emerson-polls.xml"))[1].title), "two releases stay two");
});

test("on the stored copy: headline, outlet, time and link are kept, and an approval question finds the poll once", async () => {
  const sql = await migratedDb();
  const emerson = fakeFetch(fixture("emerson-polls.xml"));
  assert.match(await collectBetNews(sql, { fetch: emerson.f, now: NOW, sources: [src("emerson-polls")] }), /^bet news: read 1, 5 new$/);
  assert.deepEqual(emerson.asked, ["https://emersoncollegepolling.com/feed/"]);
  const rows = (await sql.query(`select * from bet_news order by published desc`)) as Array<Record<string, unknown>>;
  assert.equal(rows.length, 5);
  assert.deepEqual(Object.keys(rows[0]).sort(), ["fetched", "id", "lane", "outlet", "published", "source", "title", "url"]);
  assert.equal(rows[0].outlet, "Emerson College Polling");
  assert.equal(rows[0].lane, "feed");
  assert.match(await collectBetNews(sql, { fetch: emerson.f, now: NOW + 5 * 60_000, sources: [src("emerson-polls")] }), /nothing due/, "not asked again inside its interval");
  // Cross-source dedup on the card: a release worded the way the matcher reads it (full name, "Republican presidential
  // nomination"), once from the pollster and once re-posted by another outlet under its own link, is ONE story.
  // (The stored copy's own wording, "Rubio Leads 2028 GOP Nomination Contest", is not matched by the frozen matcher:
  // it asks for the full name. That is recorded in research/media1/audit.md, not tuned here.)
  const title = "Marco Rubio leads 2028 Republican presidential nomination poll";
  const at = new Date(NOW - 2 * 3600_000).toISOString();
  await sql.query(
    `insert into bet_news (id, source, outlet, url, title, published, fetched, lane) values
     ('own1', 'emerson-polls', 'Emerson College Polling', 'https://emersoncollegepolling.com/rubio-2028/', $1, $3::timestamptz, $3::timestamptz, 'feed'),
     ('copy1', 'yahoo-sports', 'Yahoo News', 'https://news.example.org/rubio-2028-copy', $2, $3::timestamptz, $3::timestamptz, 'feed')`,
    [title, `${title} - Yahoo News`, at],
  );
  const articles = await storedArticles(sql, NOW);
  assert.equal(articles.length, 7);
  const event: EventForMedia = { venue: "polymarket", eventId: "pm-gop-2028", title: "Republican Presidential Nominee 2028", subject: "Politics", closesAt: "2028-08-01T00:00:00Z", outcomes: [{ id: "r", label: "Marco Rubio" }, { id: "v", label: "JD Vance" }], lead: [{ id: "r", label: "Marco Rubio" }, { id: "v", label: "JD Vance" }] };
  const read = readAll([event], articles, NOW).reads[0].read;
  const hits = [...read.shown, ...read.more].filter((a) => /rubio leads 2028/i.test(a.title));
  assert.equal(read.state, "coverage");
  assert.equal(hits.length, 1, "the re-posted copy is folded into the pollster's story");
});

test("what was checked and not added is listed with its reason", () => {
  for (const host of ["centerforpolitics.org", "www.natesilver.net, news.polymarket.com", "maristpoll.marist.edu", "split-ticket.org", "www.calculatedriskblog.com"]) assert.ok(BET_NEWS_NOT_ADDED.some((x) => x.host === host), host);
  assert.equal(refusedHost("centerforpolitics.org", "builder machine")?.since, "2026-12-21");
  for (const host of ["blog.kraken.com", "finnhub.io", "api.marketaux.com"]) assert.ok(NEWS_REFUSED.some((x) => x.host === host), host);
});

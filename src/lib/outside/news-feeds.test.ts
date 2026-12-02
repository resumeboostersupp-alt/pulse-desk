import { test } from "node:test";
import assert from "node:assert/strict";
import { aboutQuery, feedText, parseBing, parseCnbc, queryWords, unwrapBing } from "./news-feeds.ts";

const BING = `<?xml version="1.0" encoding="utf-8" ?><rss version="2.0" xmlns:News="https://www.bing.com/news/search?q=Federal+Reserve+rate+cut&amp;format=rss"><channel><title>Federal Reserve rate cut - BingNews</title><item><title>Federal Reserve reveals latest interest rate cut decision</title><link>http://www.bing.com/news/apiclick.aspx?ref=FexRss&amp;aid=&amp;tid=6b0f40c648e04770ac1329714b9447d2&amp;url=https%3a%2f%2fwww.thestreet.com%2ffed%2ffederal-reserve-votes-on-interest-rates&amp;c=11899108448968301926&amp;mkt=en-us</link><description>The Federal Open Market Committee voted today to hold ...</description><pubDate>Wed, 30 Jul 2025 14:53:00 GMT</pubDate><News:Source>TheStreet</News:Source><News:Image>http://www.bing.com/th?id=ONUT.x&amp;pid=News</News:Image></item><item><title>No date here</title><link>http://www.bing.com/news/apiclick.aspx?url=https%3a%2f%2fexample.com%2fa</link></item></channel></rss>`;

const CNBC = `<rss version="2.0"><channel><title>US Top News and Analysis</title>    <item>      <link>https://www.cnbc.com/2026/12/01/aws-ergo-open-weight-ai-model.html</link>      <guid isPermaLink="false">108560971</guid>      <title>Amazon releases open-weight AI model as potential China crackdown looms</title>      <description><![CDATA[The introduction comes weeks after a report.]]></description>      <pubDate>Tue, 01 Dec 2026 17:45:01 GMT</pubDate>    </item>    <item>      <link>https://www.cnbc.com/2026/12/01/baaja.html</link>      <title>BAAJA permitting bill speeds towards Trump&apos;s desk after crucial House vote</title>      <pubDate>Tue, 01 Dec 2026 16:00:00 GMT</pubDate>    </item></channel></rss>`;

test("unwrapBing returns the article address carried in url=", () => {
  assert.equal(unwrapBing("http://www.bing.com/news/apiclick.aspx?ref=FexRss&url=https%3a%2f%2fwww.thestreet.com%2ffed%2fx&c=1"), "https://www.thestreet.com/fed/x");
  assert.equal(unwrapBing("https://example.com/a?url=https://evil.example"), "https://example.com/a?url=https://evil.example");
});

test("parseBing reads title, outlet, real link and ISO date, skipping undated items", () => {
  const items = parseBing(BING);
  assert.equal(items.length, 1);
  assert.deepEqual(items[0], {
    title: "Federal Reserve reveals latest interest rate cut decision",
    outlet: "TheStreet",
    url: "https://www.thestreet.com/fed/federal-reserve-votes-on-interest-rates",
    date: "2025-07-30T14:53:00.000Z",
  });
});

test("parseCnbc reads every item as CNBC's and unescapes titles", () => {
  const items = parseCnbc(CNBC);
  assert.equal(items.length, 2);
  assert.equal(items[0].outlet, "CNBC");
  assert.equal(items[0].date, "2026-12-01T17:45:01.000Z");
  assert.equal(items[1].title, "BAAJA permitting bill speeds towards Trump's desk after crucial House vote");
});

test("feedText unwraps CDATA and entities", () => {
  assert.equal(feedText("<![CDATA[A &amp; B]]>"), "A & B");
});

test("queryWords drops scaffolding", () => {
  assert.deepEqual(queryWords("Will Amazon release an AI model before 2027?"), ["Amazon", "release", "model", "2027"]);
});

test("aboutQuery keeps a headline naming the query's name and another word", () => {
  assert.equal(aboutQuery("Amazon releases open-weight AI model as potential China crackdown looms", "Amazon AI model"), true);
});

test("aboutQuery rejects a headline that shares only a common word", () => {
  assert.equal(aboutQuery("BAAJA permitting bill speeds towards Trump's desk after crucial House vote", "House Democrats majority 2026"), false);
  assert.equal(aboutQuery("Model trains collectors gather", "Amazon AI model"), false);
});

test("audit 2026-12-01: a headline about another country is not about a one-country query", () => {
  assert.equal(aboutQuery("Inflation in Canada eases in November", "November Inflation US - Annual"), false);
  assert.equal(aboutQuery("US inflation holds steady in November", "November Inflation US - Annual"), true);
  // A headline that names no country is still judged on its words.
  assert.equal(aboutQuery("Inflation cools in November as gas prices fall", "November Inflation US - Annual"), true);
  // A query with no country is unaffected.
  assert.equal(aboutQuery("China's Huang visit lifts Nvidia shares", "Jensen Huang NVIDIA CEO"), true);
});

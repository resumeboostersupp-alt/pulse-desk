// Small-company deals, companies' own newsrooms (owneryes, owner 2026-12-14: "https://wallbox.com/en/newsroom/
// wallbox-45m-strategic-investment - look for articles this and put them in the small company deals tab"). Pure parts.
// The fixtures are SHORT and WRITTEN HERE in the shape of a company release (a headline and a first paragraph); no
// release is copied, and no request is made.
//   node --experimental-strip-types --test src/lib/smalldeals/newsrooms.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { feedLinks, isRefusal, listLink, newsroomDeals, parseFeed, parseListPage, robotsAllows, sameSite, siteFromSubmissions, siteFromText } from "./newsrooms.ts";

const NOW = Date.parse("2026-12-14T15:00:00Z");

// Written for this test in the shape of the release the owner pointed at; the investor's name is made up.
const WALLBOX_LIKE_RSS = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel><title>Newsroom</title>
<item>
  <title>Wallbox secures $45M strategic investment from Northwind Power</title>
  <link>https://wallbox.example/en/newsroom/wallbox-45m-strategic-investment</link>
  <pubDate>Tue, 09 Dec 2026 07:00:00 GMT</pubDate>
  <description><![CDATA[<p>BARCELONA - Wallbox, a maker of electric-vehicle chargers, today said Northwind Power will invest $45 million in the company as a strategic investor.</p>]]></description>
</item>
<item>
  <title>Wallbox reports third quarter results</title>
  <link>https://wallbox.example/en/newsroom/q3-results</link>
  <pubDate>Thu, 06 Nov 2026 07:00:00 GMT</pubDate>
  <description>Revenue for the quarter rose.</description>
</item>
</channel></rss>`;

test("a newsroom feed shaped like the Wallbox release: the deal item is a hit with its phrase, date, headline and link", () => {
  const items = parseFeed(WALLBOX_LIKE_RSS);
  assert.equal(items.length, 2);
  assert.equal(items[0].day, "2026-12-09");
  const hits = newsroomDeals(items, NOW);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].phrase, "strategic investment");
  assert.equal(hits[0].title, "Wallbox secures $45M strategic investment from Northwind Power");
  assert.equal(hits[0].url, "https://wallbox.example/en/newsroom/wallbox-45m-strategic-investment");
  assert.equal(hits[0].day, "2026-12-09");
});

test("a company's own release: '$X million investment from <company>', collaborations, licences and an MOU count; old items do not", () => {
  const item = (title: string, day = "2026-12-01") => ({ title, url: `https://x.example/${encodeURIComponent(title)}`, day, summary: "" });
  const hits = newsroomDeals([
    item("Example Robotics receives $12 million investment from Big Motors"),
    item("Example Robotics and Acme Labs sign collaboration to develop sensors"),
    item("Example Robotics enters licensing deal for its battery patents"),
    item("Example Robotics signs MOU with a port operator"),
    item("Example Robotics announces joint venture in Brazil", "2026-05-01"),
    item("Example Robotics to present at an investor conference"),
  ], NOW);
  assert.deepEqual(hits.map((h) => h.phrase), ["$ million investment from a company", "collaboration", "license", "memorandum of understanding"]);
});

test("Atom feeds and a plain listing page are read too; a listing link's words come from its text and its address", () => {
  const atom = `<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Zeta forms strategic alliance</title><link rel="alternate" href="https://ir.zeta.example/news/1"/><updated>2026-12-10T12:00:00Z</updated><summary>Short.</summary></entry></feed>`;
  assert.deepEqual(parseFeed(atom).map((i) => [i.title, i.url, i.day]), [["Zeta forms strategic alliance", "https://ir.zeta.example/news/1", "2026-12-10"]]);
  const page = `<ul><li><a href="/en/newsroom/wallbox-45m-strategic-investment">Wallbox secures funding</a> <span>December 9, 2026</span></li>
    <li><a href="https://elsewhere.example/story">Somebody else's strategic partnership</a></li>
    <li><a href="/en/newsroom/q3">Third quarter results</a> <time datetime="2026-11-06">6 Nov</time></li></ul>`;
  const items = parseListPage(page, "https://wallbox.example/en/newsroom");
  assert.deepEqual(items.map((i) => [i.url, i.day]), [["https://wallbox.example/en/newsroom/wallbox-45m-strategic-investment", "2026-12-09"], ["https://wallbox.example/en/newsroom/q3", "2026-11-06"]]);
  assert.equal(newsroomDeals(items, NOW)[0].phrase, "strategic investment");
});

test("robots.txt: the group for every agent and our own group are honoured; the longest rule wins", () => {
  const robots = "User-agent: *\nDisallow: /private\nDisallow: /news/\nAllow: /news/feed\n\nUser-agent: OtherBot\nDisallow: /";
  assert.equal(robots ? robotsAllows(robots, "/news/2026/a") : true, false);
  assert.equal(robotsAllows(robots, "/news/feed"), true);
  assert.equal(robotsAllows(robots, "/about"), true);
  assert.equal(robotsAllows("User-agent: PulseDesk\nDisallow: /\n\nUser-agent: *\nAllow: /", "/news"), false);
  assert.equal(robotsAllows("", "/anything"), true);
});

test("finding the newsroom: a feed link on the home page, else a press-release listing link; never another company's site", () => {
  const home = `<html><head><link rel="alternate" type="application/rss+xml" title="News" href="/newsroom/rss.xml">
    <link rel="alternate" type="application/rss+xml" href="https://feeds.other.example/x.xml"></head>
    <body><a href="https://investors.zeta.example/press-releases">Press Releases</a><a href="/careers">Careers</a></body></html>`;
  assert.deepEqual(feedLinks(home, "https://www.zeta.example/"), ["https://www.zeta.example/newsroom/rss.xml"]);
  assert.equal(listLink(home, "https://www.zeta.example/"), "https://investors.zeta.example/press-releases");
  assert.equal(sameSite("investors.zeta.example", "www.zeta.example"), true);
  assert.equal(sameSite("zeta.example.other.com", "www.zeta.example"), false);
});

test("a company's site comes from its SEC record or the 'About' paragraph of its own release, never a wire or a regulator", () => {
  assert.equal(siteFromSubmissions({ website: "www.zeta.example", investorWebsite: "" }), "https://www.zeta.example/");
  assert.equal(siteFromSubmissions({ website: "", investorWebsite: "https://ir.zeta.example/home" }), "https://ir.zeta.example/");
  assert.equal(siteFromSubmissions({}), null);
  const text = "Some news.\nAbout Zeta Robotics\nZeta Robotics builds sensors. For more, visit www.zeta.example or follow it at twitter.com/zeta.\nContact: ir@zeta.example. Source: www.prnewswire.com";
  assert.equal(siteFromText(text), "https://www.zeta.example/");
  assert.equal(siteFromText("Filed with www.sec.gov. Distributed by www.prnewswire.com."), null);
});

test("a refusal is a 403, 418, 429 or 451, or a bot check in place of the page", () => {
  assert.equal(isRefusal(403, ""), true);
  assert.equal(isRefusal(451, ""), true);
  assert.equal(isRefusal(200, "<title>Just a moment...</title>"), true);
  assert.equal(isRefusal(200, "<rss></rss>"), false);
  assert.equal(isRefusal(404, ""), false);
});

test("a news row from a company's own newsroom says so", async () => {
  const { leadSourceWords } = await import("./deals-view.ts");
  assert.equal(leadSourceWords("newsroom:wallbox.com"), "the company's own newsroom (wallbox.com)");
  assert.equal(leadSourceWords("prnewswire"), "prnewswire");
});

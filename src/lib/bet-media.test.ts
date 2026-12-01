import { test } from "node:test";
import assert from "node:assert/strict";
import { mentions, parseFeed, queryFor, readMedia } from "./bet-media.ts";

const NOW = Date.parse("2026-12-01T12:00:00Z");
const item = (title: string, outlet = "Reuters", date = "2026-11-30T10:00:00Z") => ({ title, outlet, url: "https://example.com/a", date });

test("the search words drop the question's scaffolding", () => {
  assert.equal(queryFor("Who will win the 2028 Democratic nomination?"), "2028 Democratic nomination");
});

test("a feed item is read with its outlet taken off the title", () => {
  const xml = `<rss><channel><item><title>Fed likely to hold - CNBC</title><link>https://news.google.com/x</link><pubDate>Mon, 30 Nov 2026 10:00:00 GMT</pubDate><source url="https://cnbc.com">CNBC</source></item><item><title>No link</title></item></channel></rss>`;
  const items = parseFeed(xml);
  assert.equal(items.length, 1);
  assert.equal(items[0].title, "Fed likely to hold");
  assert.equal(items[0].outlet, "CNBC");
});

test("a person is matched by surname, a yes or a number is not matched at all", () => {
  assert.ok(mentions("Gavin Newsom")?.test("Newsom leads early poll"));
  assert.equal(mentions("Yes"), null);
  assert.ok(!mentions("25")?.test("Fed weighs 250 options"));
  assert.ok(!mentions("Kansas City")?.test("City officials meet"));
});

test("outcomes are ranked by headlines that make a call, and old or repeated headlines are left out", () => {
  const read = readMedia(
    [item("Newsom favored in new poll"), item("Newsom favored in new poll", "AP"), item("Newsom visits Ohio"), item("Buttigieg expected to run"), item("Buttigieg leads", "AP", "2026-10-01T00:00:00Z")],
    ["Gavin Newsom", "Pete Buttigieg", "Yes"],
    NOW,
  );
  assert.equal(read.found, 3);
  assert.deepEqual(read.named.map((n) => [n.label, n.headlines, n.calls]), [["Gavin Newsom", 2, 1], ["Pete Buttigieg", 1, 1]]);
  assert.equal(read.headlines[0].call, true);
});

test("likely and unlikely words are counted apart, and no headlines gives zeros", () => {
  const read = readMedia([item("Shutdown likely as talks stall"), item("Deal unlikely before Friday"), item("Senate meets")], [], NOW);
  assert.equal(read.likely, 1);
  assert.equal(read.unlikely, 1);
  assert.equal(readMedia([], ["Gavin Newsom"], NOW).found, 0);
});

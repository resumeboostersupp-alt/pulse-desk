import { test } from "node:test";
import assert from "node:assert/strict";
import { findHits, findTabs, groupOpen, parseIds, pushRecent, scoreItem, sectionScore, togglePin, usableHeading, type FinderItem } from "./tab-finder-logic.ts";

const items: FinderItem[] = [
  { id: "today", label: "Today", hint: "Start here", group: "Start" },
  { id: "equity", label: "Stocks", hint: "Live prices for every listed name", group: "Stocks" },
  { id: "cheap", label: "Under $10", hint: "Cheap stocks and what moves them", group: "Stocks" },
  { id: "crypto", label: "Crypto", hint: "Coins, live", group: "Crypto & assets" },
  { id: "kalshi", label: "Kalshi", hint: "Event bets and their prices", group: "Bets & sports" },
  { id: "changelog", label: "Changelog", hint: "What changed, by day", group: "Proof" },
];

test("a name match beats a match in the page's line", () => {
  assert.ok(scoreItem(items[1], "stocks") > scoreItem(items[2], "stocks"));
  assert.equal(findTabs(items, "stocks")[0].id, "equity");
});

test("words people type that the name lacks still find the page", () => {
  assert.equal(findTabs(items, "bitcoin")[0].id, "crypto");
  assert.equal(findTabs(items, "btc")[0].id, "crypto");
  assert.equal(findTabs(items, "what's new")[0]?.id, "changelog");
});

test("case, accents and punctuation do not matter; no match gives an empty list", () => {
  assert.equal(findTabs(items, "KALSHI")[0].id, "kalshi");
  assert.equal(findTabs(items, "kälshi")[0].id, "kalshi");
  assert.deepEqual(findTabs(items, "zzzz"), []);
});

test("with nothing typed, pinned pages come first, then recent, then the rest in menu order, each once", () => {
  const ids = findTabs(items, "  ", ["kalshi"], ["cheap", "kalshi", "gone"]).map((i) => i.id);
  assert.deepEqual(ids, ["kalshi", "cheap", "today", "equity", "crypto", "changelog"]);
});

test("recent keeps the newest first without repeats and caps its length", () => {
  assert.deepEqual(pushRecent(["a", "b", "c"], "b"), ["b", "a", "c"]);
  assert.deepEqual(pushRecent(["a", "b", "c"], "d", 3), ["d", "a", "b"]);
});

test("pinning toggles and caps", () => {
  assert.deepEqual(togglePin(["a"], "b"), ["a", "b"]);
  assert.deepEqual(togglePin(["a", "b"], "a"), ["b"]);
  assert.deepEqual(togglePin(["a", "b"], "c", 2), ["b", "c"]);
});

test("stored ids drop pages that no longer exist, repeats and anything malformed", () => {
  const valid = new Set(["a", "b"]);
  assert.deepEqual(parseIds('["a","x","a","b",3]', valid), ["a", "b"]);
  assert.deepEqual(parseIds("not json", valid), []);
  assert.deepEqual(parseIds('{"a":1}', valid), []);
  assert.deepEqual(parseIds(null, valid), []);
});

test("the open page's group is always open; others only when opened or while filtering", () => {
  assert.equal(groupOpen("Stocks", "Stocks", {}, false), true);
  assert.equal(groupOpen("Bets", "Stocks", {}, false), false);
  assert.equal(groupOpen("Bets", "Stocks", { Bets: true }, false), true);
  assert.equal(groupOpen("Bets", "Stocks", {}, true), true);
});

test("headings inside a page are found too, after the pages themselves", () => {
  const withDev = [...items, { id: "cryptodev", label: "Crypto dev ranking", hint: "Which coins have the most coding work", group: "Crypto & assets" }];
  const sections = { crypto: ["Developer activity", "Coins, live"], cryptodev: ["By sector ranking"] };
  for (const q of ["dev", "developer", "ranking"]) {
    const hits = findHits(withDev, q, [], [], sections);
    assert.ok(hits.some((h) => h.item.id === "cryptodev"), q);
  }
  const hits = findHits(withDev, "developer", [], [], sections);
  assert.equal(hits[0].item.id, "cryptodev");
  assert.ok(hits.some((h) => h.item.id === "crypto" && h.section === "Developer activity"));
  assert.equal(findHits(withDev, "", [], [], sections).every((h) => !h.section), true);
});

test("a heading matches only when every typed word starts one of its words", () => {
  assert.ok(sectionScore("Unusual options", "unus opt") > 0);
  assert.equal(sectionScore("Unusual options", "options flow"), 0);
});

test("headings that change with every read are not offered", () => {
  assert.equal(usableHeading("Supply-shock watch"), true);
  assert.equal(usableHeading("$1K challenge"), true);
  assert.equal(usableHeading("2,465 stocks scanned for 2026-12-07"), false);
  assert.equal(usableHeading("Heavy-volume days, Dec 7 session"), false);
  assert.equal(usableHeading("Up 4.5% today"), false);
  assert.equal(usableHeading("ok"), false);
  assert.equal(usableHeading("AAPL"), false);
  assert.equal(usableHeading("Chain explorer · SPY"), false);
  assert.equal(usableHeading("The 1 bet"), false);
  // tabs2 (watch W3): a loading line or an empty state that stands in a heading's place is not a section.
  assert.equal(usableHeading("Reading the funds…"), false);
  assert.equal(usableHeading("Loading the calendar..."), false);
  assert.equal(usableHeading("No prices contradict each other right now"), false);
  assert.equal(usableHeading("Nothing moved right now"), false);
  assert.equal(usableHeading("Not tested yet"), true);
  assert.equal(usableHeading("How this works"), false);
  assert.equal(usableHeading("Ranking: who is building the most"), true);
});

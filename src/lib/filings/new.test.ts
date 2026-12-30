// The pure rules of the same-day reader (earn2). SYNTHETIC feeds and days; no request is made.
import assert from "node:assert/strict";
import { test } from "node:test";
import { insideEdgarHours } from "./clock.ts";
import { MOST_READS, addDue, feedOpen, folderNames, foldersAbove, indexDays, judgeLateness, listOrder, parseFeed, trimmed, wanted, type Lateness } from "./new.ts";
import { clockWords, isToday, lateWords } from "./search.ts";

const item = (form: string, cik: string, acc: string) => `<item><title>Made Up Inc (${form})</title><edgar:xbrlFiling xmlns:edgar="https://www.sec.gov/Archives/edgar"><edgar:companyName>Made Up Inc</edgar:companyName><edgar:formType>${form}</edgar:formType><edgar:cikNumber>${cik}</edgar:cikNumber><edgar:accessionNumber>${acc}</edgar:accessionNumber></edgar:xbrlFiling></item>`;

test("the feed: papers of the forms looked for, once each; a page of another shape reads as none", () => {
  const f = parseFeed(`<rss><channel>${item("8-K", "0000001234", "0000001234-26-000001")}${item("8-K", "0000001234", "0000001234-26-000001")}${item("485BPOS", "0000000077", "0000000077-26-000002")}${item("10-Q", "0000005678", "bad")}</channel></rss>`);
  assert.deepEqual([f.items, f.read], [4, 3]);
  assert.deepEqual(f.rows, [{ cik: "1234", accession: "0000001234-26-000001", form: "8-K" }]);
  assert.deepEqual(parseFeed("<html>moved</html>"), { items: 0, read: 0, rows: [] });
  assert.ok(["8-K", "8-K/A", "10-Q", "10-K", "6-K", "20-F", "NT 10-K"].every(wanted));
  assert.ok(!wanted("4") && !wanted("S-1"));
});

test("when the feed and the index are asked", () => {
  assert.equal(feedOpen(Date.parse("2026-01-20T10:59:00Z")), false, "5:59 in New York");
  assert.equal(feedOpen(Date.parse("2026-01-20T21:05:00Z")), true);
  assert.equal(feedOpen(Date.parse("2026-01-17T18:00:00Z")), false, "a Saturday");
  // Monday 2026-01-19 is a market holiday: it is looked for only once Tuesday's index is due.
  assert.deepEqual(indexDays(Date.parse("2026-01-20T12:00:00Z"), "2026-01-16"), []);
  assert.deepEqual(indexDays(Date.parse("2026-01-21T02:59:00Z"), "2026-01-16"), [], "21:59 in New York");
  assert.deepEqual(indexDays(Date.parse("2026-01-21T03:00:00Z"), "2026-01-16"), ["2026-01-19", "2026-01-20"]);
  assert.deepEqual(indexDays(Date.parse("2026-01-21T03:00:00Z"), null), ["2026-01-13", "2026-01-14", "2026-01-15", "2026-01-16", "2026-01-19", "2026-01-20"]);
  assert.deepEqual(foldersAbove("2026-04-01").map((f) => [f.url.split("daily-index/")[1], f.must]), [["index.json", "2026"], ["2026/index.json", "QTR2"]]);
  assert.ok(folderNames({ directory: { item: [{ name: "QTR2/" }] } })?.has("QTR2"));
  assert.equal(folderNames({}), null);
});

test("what is still looked for: once each, fewest tries first, and not asked for ever", () => {
  const a = addDue([], [{ cik: "1", accession: "a", form: "8-K" }], "feed", "2026-01-20T15:00:00.000Z");
  const b = addDue(a, [{ cik: "1", accession: "a", form: "8-K" }, { cik: "2", accession: "b", form: "6-K" }], "index", "2026-01-20T16:00:00.000Z");
  assert.deepEqual(b.map((d) => [d.c, d.by]), [["1", "feed"], ["2", "index"]]);
  assert.deepEqual(listOrder(b), ["2", "1"]);
  assert.deepEqual(listOrder(b.map((d) => (d.c === "2" ? { ...d, t: 1 } : d))), ["1", "2"]);
  assert.deepEqual(listOrder(b.map((d) => ({ ...d, t: MOST_READS }))), []);
  assert.equal(trimmed({ due: b }, Date.parse("2026-02-20T00:00:00Z")).due?.length, 0);
});

const NOW = Date.parse("2026-01-20T18:00:00Z");
const good: Lateness = { on: true, since: "2026-01-15T00:00:00.000Z", paused: false, full: false, listed: { n: 400, median: 0.5, worst: 20, which: "ACME 6-K" }, read: { n: 100, median: 0.6, worst: 21, which: null }, unreadOverADay: 0, gaps: 0, gapNames: [], ranAt: "2026-01-20T17:35:00.000Z", lastDay: "2026-01-16", indexBehind: 0, feedUnreadable: false, feedRefused: false, outsideHours: 0 };
test("the alarm: what is green, amber and red", () => {
  const lv = (x: Partial<Lateness>) => judgeLateness({ ...good, ...x }, NOW).level;
  assert.equal(lv({}), "green");
  assert.match(judgeLateness(good, NOW).text, /Half of the 400 new filings since 2026-01-15 were here within 30 minutes; the slowest \(ACME 6-K\) took 20 hours\./);
  assert.equal(lv({ on: false, gaps: 9 }), "green", "off is not a fault");
  assert.equal(lv({ gaps: 1 }), "red");
  assert.equal(lv({ ranAt: "2026-01-20T11:00:00.000Z" }), "red");
  assert.equal(lv({ ranAt: null, since: "2026-01-20T17:00:00.000Z" }), "green", "just switched on");
  assert.equal(lv({ listed: { ...good.listed, median: 13 } }), "red");
  assert.equal(lv({ listed: { ...good.listed, median: 13, n: 5 } }), "green", "too few to judge");
  assert.equal(lv({ full: true }), "red");
  assert.equal(lv({ indexBehind: 3 }), "red");
  assert.equal(lv({ outsideHours: 40 }), "red");
  assert.equal(lv({ feedRefused: true }), "amber");
  assert.equal(lv({ paused: true, ranAt: null }), "amber", "the refusal pause has its own rest");
  assert.equal(lv({ unreadOverADay: 3 }), "amber");
});

test("the words: today's papers by their New York time, and lateness only as measured", () => {
  const at = "2026-01-20T17:05:00.000Z";
  assert.ok(isToday({ acceptedAt: at, filed: "2026-01-20" }, NOW));
  assert.ok(!isToday({ acceptedAt: "2026-01-20T04:30:00.000Z", filed: "2026-01-20" }, NOW), "23:30 the evening before");
  assert.match(clockWords(at), /^12:05\sPM New York$/);
  assert.match(lateWords(null), /about once a week/);
  assert.match(lateWords({ n: 1200, median: 0.5, worst: 70 }), /last 1,200 new filings were here within 30 minutes of reaching the SEC; the slowest took 3 days/);
  assert.ok(insideEdgarHours(Date.parse(at)) && !insideEdgarHours(Date.parse("2026-01-20T08:00:00Z")));
});

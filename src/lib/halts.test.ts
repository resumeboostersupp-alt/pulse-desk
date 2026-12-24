import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  answerVerdict,
  clockTime,
  clockWords,
  decodeXml,
  haltNote,
  HALTS_URL,
  inTradingDay,
  looksLikeHaltFeed,
  newestFirst,
  nyToUtc,
  parseHaltFeed,
  readEveryMs,
  reasonGroup,
  reasonWords,
  REASON_CODES,
  refusalWhy,
  restartWords,
  symbolKey,
  usDate,
  type StoredHalt,
} from "./halts.ts";

const FEED = readFileSync(new URL("../../data/fixtures/nasdaq-halts/tradehalts-2026-12-02.xml", import.meta.url), "utf8");
const CODES_PAGE = readFileSync(new URL("../../data/fixtures/nasdaq-halts/halt-codes-page-2026-12-02.html", import.meta.url), "utf8");

test("the real feed: 85 items, all parsed, channel time and count read", () => {
  assert.ok(looksLikeHaltFeed(FEED));
  const feed = parseHaltFeed(FEED);
  assert.equal(feed.numItems, 85);
  assert.equal(feed.halts.length, 85);
  assert.equal(feed.pubDate, "2026-12-02T21:22:13.000Z");
  assert.equal(new Set(feed.halts.map((h) => h.key)).size, 85);
  assert.equal(feed.halts.filter((h) => h.haltDate === "2026-12-02").length, 67);
  assert.deepEqual(
    [...new Set(feed.halts.map((h) => h.market))].sort(),
    ["AMEX", "NASDAQ", "NYSE", "NYSE Arca", "Non NASDAQ"],
  );
});

test("the real feed: a volatility pause with its restart", () => {
  const akan = parseHaltFeed(FEED).halts.find((h) => h.symbol === "AKAN");
  assert.deepEqual(akan, {
    key: "AKAN|2026-12-02T15:59:38.080",
    symbol: "AKAN",
    name: "Akanda Corp. Cm Sh",
    market: "NASDAQ",
    code: "LUDP",
    haltDate: "2026-12-02",
    haltTime: "15:59:38.080",
    haltAt: "2026-12-02T20:59:38.080Z",
    pauseThreshold: null,
    resumption: { date: "2026-12-02", quoteTime: "15:59:38", tradeTime: "16:00:00", at: "2026-12-02T21:00:00.000Z" },
  });
});

test("the real feed: open halts have no restart; old ones stay listed; entities are decoded", () => {
  const halts = parseHaltFeed(FEED).halts;
  const optt = halts.find((h) => h.symbol === "OPTT");
  assert.equal(optt?.code, "H11");
  assert.equal(optt?.resumption, null);
  const sva = halts.find((h) => h.symbol === "SVA");
  assert.equal(sva?.haltDate, "2019-02-22");
  assert.equal(sva?.haltTime, "16:02:01");
  assert.equal(sva?.code, "T12");
  assert.equal(halts.filter((h) => h.resumption == null).length, 13);
  assert.ok(halts.some((h) => h.name === "FT Vest TSLA & Target Income ETF"));
  // A news halt from the evening before, restarting the next morning with separate quote and trade times.
  const sxtp = halts.find((h) => h.symbol === "SXTP");
  assert.equal(sxtp?.code, "T3");
  assert.deepEqual(sxtp?.resumption, { date: "2026-12-02", quoteTime: "08:55:00", tradeTime: "09:00:00", at: "2026-12-02T14:00:00.000Z" });
  assert.equal(restartWords(sxtp!, "2026-12-02"), "Quotes were set to restart at 8:55 a.m. and trading at 9:00 a.m., New York time.");
  assert.equal(restartWords(optt!, "2026-12-02"), "No restart time had been posted when this site last read the feed.");
  // Before the posted time it is "due", not done.
  assert.equal(restartWords(sxtp!, "2026-12-02", Date.parse("2026-12-02T13:00:00Z")), "Quotes are due to restart at 8:55 a.m. and trading at 9:00 a.m., New York time.");
  assert.equal(restartWords(sxtp!, "2026-12-01", Date.parse("2026-12-02T01:00:00Z")), "Quotes are due to restart at 8:55 a.m. and trading at 9:00 a.m. on 2 December, New York time.");
});

test("every code seen in the feed has plain words, and each is on Nasdaq's published list", () => {
  const codes = [...new Set(parseHaltFeed(FEED).halts.map((h) => h.code))].sort();
  assert.deepEqual(codes, ["D", "H11", "LUDP", "M", "T12", "T3"]);
  for (const c of codes) {
    assert.doesNotMatch(reasonWords(c), /^reason code/);
    assert.match(CODES_PAGE, new RegExp(`>\\s*${c}\\s*<`), `${c} is on the published page`);
  }
  assert.equal(reasonWords("ZZ9"), "reason code ZZ9");
  assert.equal(reasonWords(" "), "no reason given");
  assert.equal(reasonWords("ludp"), reasonWords("LUDP"));
  assert.equal(reasonGroup("LUDP"), "pause");
  assert.equal(reasonGroup("H10"), "regulator");
  assert.equal(reasonGroup("nope"), "other");
});

test("dates, times, entities and New York time to UTC across daylight saving", () => {
  assert.equal(usDate("12/02/2026"), "2026-12-02");
  assert.equal(usDate("12/02/2026                    "), "2026-12-02");
  assert.equal(usDate("13/02/2026"), null);
  assert.equal(usDate(""), null);
  assert.equal(clockTime("9:05:00"), "09:05:00");
  assert.equal(clockTime("15:59:38.080"), "15:59:38.080");
  assert.equal(clockTime("25:00:00"), null);
  assert.equal(nyToUtc("2026-12-02", "09:30:00"), "2026-12-02T14:30:00.000Z");
  assert.equal(nyToUtc("2026-07-01", "09:30:00"), "2026-07-01T13:30:00.000Z");
  assert.equal(nyToUtc("2026-03-09", "09:30:00.5"), "2026-03-09T13:30:00.500Z");
  assert.equal(decodeXml("A &amp; B &#39;C&#x27; &lt;x&gt; &bogus;"), "A & B 'C' <x> &bogus;");
  assert.equal(clockWords("00:00:01"), "12:00 a.m.");
  assert.equal(clockWords("12:30:00"), "12:30 p.m.");
  assert.equal(clockWords("15:59:38.080"), "3:59 p.m.");
});

test("not the feed: a web page or empty text is refused; a feed with no items is empty, not an error", () => {
  assert.equal(looksLikeHaltFeed("<!DOCTYPE html><html><body>Request unsuccessful</body></html>"), false);
  assert.equal(looksLikeHaltFeed(""), false);
  const empty = `\uFEFF<?xml version="1.0"?><rss version="2.0" xmlns:ndaq="http://www.nasdaqtrader.com/"><channel><ndaq:numItems>0</ndaq:numItems></channel></rss>`;
  assert.ok(looksLikeHaltFeed(empty));
  assert.deepEqual(parseHaltFeed(empty), { pubDate: null, numItems: 0, halts: [] });
  assert.equal(HALTS_URL, "https://www.nasdaqtrader.com/rss.aspx?feed=tradehalts");
});

test("answer verdicts: blocks, limits, redirects and web pages pause the host; other failures do not", () => {
  assert.equal(answerVerdict(200, "text/xml", FEED), "feed");
  assert.equal(answerVerdict(403, "text/xml", ""), "refused");
  assert.equal(answerVerdict(429, "", ""), "refused");
  assert.equal(answerVerdict(302, "", ""), "refused");
  assert.equal(answerVerdict(200, "text/html; charset=utf-8", CODES_PAGE), "refused");
  assert.equal(answerVerdict(200, "text/xml", "<html><body>challenge</body></html>"), "refused");
  assert.equal(answerVerdict(503, "text/plain", "busy"), "failed");
  assert.equal(answerVerdict(200, "text/xml", ""), "failed");
  // audit20: a server's own error page (5xx) is a failure, tried again; a challenge or a 418/451 is still a refusal.
  assert.equal(answerVerdict(503, "text/html; charset=utf-8", "<!DOCTYPE html><html><body>Service Unavailable</body></html>"), "failed");
  assert.equal(answerVerdict(502, "text/html", ""), "failed");
  assert.equal(answerVerdict(503, "text/html", "", true), "refused");
  assert.equal(answerVerdict(418, "", ""), "refused");
  assert.equal(answerVerdict(451, "", ""), "refused");
  assert.equal(answerVerdict(404, "text/html", "<html>not found</html>"), "refused");
});

test("read pacing: every 5 minutes in the trading day, hourly at night and at weekends", () => {
  assert.ok(inTradingDay(Date.parse("2026-12-02T15:00:00Z"))); // 10:00 New York, Wednesday
  assert.ok(!inTradingDay(Date.parse("2026-12-02T02:00:00Z"))); // 21:00 Tuesday
  assert.ok(!inTradingDay(Date.parse("2026-12-05T15:00:00Z"))); // Saturday
  assert.equal(readEveryMs(Date.parse("2026-12-02T15:00:00Z")), 5 * 60_000);
  assert.equal(readEveryMs(Date.parse("2026-12-05T15:00:00Z")), 3600_000);
});

test("notes: newest halt in plain words, with the count of stored stops", () => {
  const halts = parseHaltFeed(FEED).halts;
  const stored: StoredHalt[] = halts.map((h) => ({ ...h, firstSeen: "2026-12-02T21:22:43.000Z", resumptionFirstSeen: h.resumption ? "2026-12-02T21:22:43.000Z" : null }));
  const now = Date.parse("2026-12-02T21:30:00Z");
  assert.equal(haltNote("AAPL", stored, now, "2026-12-02"), null);
  assert.equal(
    haltNote("QSPC", stored, now, "2026-12-02"),
    "Trading in QSPC was stopped today at 10:58 a.m. New York time: a short automatic pause after a sharp price move, in a stock listed on another exchange. Trading was set to restart at 11:04 a.m., New York time. This site has recorded 2 stops for it since 2 December.",
  );
  assert.equal(
    haltNote("OPTT", stored, now, null),
    "Trading in OPTT was stopped today at 10:09 a.m. New York time: a regulatory concern, together with another market. No restart time had been posted when this site last read the feed.",
  );
  assert.match(haltNote("SVA", stored, now, null) ?? "", /stopped on 22 February 2019 at 4:02 p\.m\. New York time/);
  const order = newestFirst(halts).map((h) => h.symbol);
  assert.equal(order[0], "AKAN");
  assert.equal(order[order.length - 1], "SVA");
});

test("review: code D's 00:00:01 placeholder is not read as a restart", () => {
  const halts = parseHaltFeed(FEED).halts;
  const psnl = halts.find((h) => h.symbol === "PSNL")!;
  assert.equal(psnl.code, "D");
  assert.equal(psnl.resumption?.tradeTime, "00:00:01");
  const words = restartWords(psnl, "2026-12-02", Date.parse("2026-12-02T21:30:00Z"));
  assert.equal(words, "The feed gives 2 December as the date this takes effect. That is not a time when trading restarts.");
  assert.doesNotMatch(words, /restart at|restarted/);
});

test("review: impossible dates and odd fields give nulls, not rolled-over days or numbers", () => {
  assert.equal(usDate("02/31/2026"), null);
  assert.equal(usDate("02/29/2026"), null);
  assert.equal(usDate("02/29/2028"), "2028-02-29");
  assert.equal(clockTime("9:5:00"), null);
  assert.equal(clockTime("12:00"), null);
  const item = (body: string) => `<rss version="2.0" xmlns:ndaq="http://www.nasdaqtrader.com/"><channel><item>${body}</item></channel></rss>`;
  const base = "<ndaq:HaltDate>12/02/2026</ndaq:HaltDate><ndaq:HaltTime>10:00:00</ndaq:HaltTime><ndaq:IssueSymbol>ABC</ndaq:IssueSymbol>";
  // Self-closing and garbage fields: no threshold, no restart.
  const odd = parseHaltFeed(item(`${base}<ndaq:PauseThresholdPrice>n/a</ndaq:PauseThresholdPrice><ndaq:ResumptionDate /><ndaq:ResumptionTradeTime>soon</ndaq:ResumptionTradeTime>`)).halts[0];
  assert.equal(odd.pauseThreshold, null);
  assert.equal(odd.resumption, null);
  assert.equal(odd.code, "");
  assert.equal(reasonWords(odd.code), "no reason given");
  // A filled threshold is read as a number.
  assert.equal(parseHaltFeed(item(`${base}<ndaq:PauseThresholdPrice>$1,234.50</ndaq:PauseThresholdPrice>`)).halts[0].pauseThreshold, 1234.5);
  // A restart date with no time gives a date and no moment.
  const noTime = parseHaltFeed(item(`${base}<ndaq:ReasonCode>T3</ndaq:ReasonCode><ndaq:ResumptionDate>12/03/2026</ndaq:ResumptionDate>`)).halts[0];
  assert.deepEqual(noTime.resumption, { date: "2026-12-03", quoteTime: null, tradeTime: null, at: null });
  assert.equal(restartWords(noTime, "2026-12-02"), "A restart date of 3 December was posted without a time.");
  // No halt date or time: left out.
  assert.equal(parseHaltFeed(item("<ndaq:IssueSymbol>ABC</ndaq:IssueSymbol><ndaq:HaltDate>02/31/2026</ndaq:HaltDate><ndaq:HaltTime>10:00:00</ndaq:HaltTime>")).halts.length, 0);
});

test("review: class-share spellings match the site's list; refusal words finish a sentence", () => {
  assert.equal(symbolKey("brk.b"), "BRK-B");
  assert.equal(symbolKey("BRK/B"), "BRK-B");
  const halts = parseHaltFeed(FEED).halts;
  const stored: StoredHalt[] = [{ ...halts[0], symbol: "BRK.B", key: "x", firstSeen: "2026-12-02T21:22:43.000Z", resumptionFirstSeen: null }];
  assert.match(haltNote("BRK-B", stored, Date.parse("2026-12-02T21:30:00Z"), null) ?? "", /^Trading in BRK-B was stopped today/);
  assert.equal(refusalWhy(403), "refused the request (status 403)");
  assert.equal(refusalWhy(429), "asked this site to slow down (status 429)");
  assert.equal(refusalWhy(302), "sent the request somewhere else (status 302)");
  assert.equal(refusalWhy(200), "answered with a web page instead of the feed");
});

test("review: no sentence a reader sees claims a forecast or gives advice", () => {
  const halts = parseHaltFeed(FEED).halts;
  const stored: StoredHalt[] = halts.map((h) => ({ ...h, firstSeen: "2026-12-02T21:22:43.000Z", resumptionFirstSeen: null }));
  const now = Date.parse("2026-12-02T21:30:00Z");
  const texts = [
    ...Object.keys(REASON_CODES).map(reasonWords),
    ...halts.map((h) => restartWords(h, "2026-12-02", now)),
    ...halts.map((h) => haltNote(h.symbol, stored, now, "2026-12-02") ?? ""),
  ];
  for (const t of texts) assert.doesNotMatch(t, /\b(buy|sell|predict|forecast|likely|signal|expect|should|will (rise|fall|drop|jump))\b/i, t);
});

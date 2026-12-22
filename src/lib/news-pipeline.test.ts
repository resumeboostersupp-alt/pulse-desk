// The news pipeline's pure parts, pinned to saved copies of every feed (src/lib/__fixtures__/news-pipeline/, trimmed
// to a few items each on 2026-12-07; summaries cut, no article text).
//   node --experimental-strip-types --test src/lib/news-pipeline.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  NEWS_SOURCES,
  assignClusters,
  buildNameIndex,
  chartFlags,
  cleanCompanyName,
  dueSources,
  eventKinds,
  isDilutive,
  itemId,
  normalise,
  parseFedReg,
  parseRss,
  perDay,
  bumpDay,
  publishedOrNull,
  dayStampAt,
  refusalOf,
  rotate,
  snippetOf,
  sourceRow,
  tagCoins,
  tagTickers,
  type NewsRow,
} from "./news-pipeline.ts";
import { cell, eventTally, type EventRecordRow } from "./news-events.ts";
import { CONNECTIONS } from "./connections.ts";

const FIX = new URL("./__fixtures__/news-pipeline/", import.meta.url);
const read = (name: string) => readFileSync(new URL(name, FIX), "utf8");
const NOW = Date.parse("2026-12-07T18:00:00Z");

const INDEX = buildNameIndex([
  { symbol: "AAPL", name: "Apple Inc.", sector: "Technology" },
  { symbol: "TSLA", name: "Tesla, Inc.", sector: "Consumer Discretionary" },
  { symbol: "CRM", name: "Salesforce, Inc.", sector: "Technology" },
  { symbol: "BA", name: "The Boeing Company", sector: "Industrials" },
  { symbol: "MTN", name: "Vail Resorts Inc.", sector: "Consumer Discretionary" },
  { symbol: "GS", name: "The Goldman Sachs Group Inc.", sector: "Finance" },
  { symbol: "PYPL", name: "PayPal Holdings, Inc.", sector: "Finance" },
  { symbol: "NVDA", name: "NVIDIA Corporation", sector: "Technology" },
  { symbol: "TGT", name: "Target Corporation", sector: "Consumer Staples" },
  { symbol: "APLD", name: "Applied Digital Corporation", sector: "Technology", last: 8.5 },
]);

test("every source is https, on its own host, with a connection row, and one connection per host", () => {
  const ids = new Set(NEWS_SOURCES.map((s) => s.id));
  assert.equal(ids.size, NEWS_SOURCES.length);
  for (const s of NEWS_SOURCES) {
    assert.ok(s.url.startsWith(`https://${s.host}/`), s.id);
    const c = CONNECTIONS.find((x) => x.id === s.connection);
    assert.ok(c, `${s.id} names connection ${s.connection}`);
    assert.equal(c.host, s.host, s.id);
    assert.ok(s.terms.length > 20, `${s.id} records what robots.txt and the terms said`);
  }
});

test("every saved feed parses: titles, https links, believable times, summaries of at most 300 characters", () => {
  for (const s of NEWS_SOURCES) {
    const text = read(s.format === "fedreg" ? `${s.id}.json` : `${s.id}.xml`);
    const raws = s.format === "fedreg" ? parseFedReg(JSON.parse(text)) : parseRss(text);
    assert.ok(raws.length >= 1, `${s.id} parsed nothing`);
    for (const r of raws) {
      assert.ok(r.title.length > 3 && !/[<>]/.test(r.title), `${s.id}: ${r.title}`);
      assert.match(r.url, /^https:\/\/\S+$/, s.id);
      assert.ok(r.published && Number.isFinite(Date.parse(r.published)), `${s.id} time ${r.published}`);
      const row = normalise(r, s, INDEX, NOW);
      if (row) {
        assert.ok(row.snippet.length <= 300, `${s.id} snippet ${row.snippet.length}`);
        assert.match(row.id, /^[0-9a-f]{16}$/);
      }
    }
  }
});

test("feed times: RFC 822 zones, 'Z' and 'UT' read as UTC; a time after the fetch is not believed", () => {
  const xml = `<rss><channel><item><title>A thing happened today here</title><link>https://example.com/a</link><pubDate>Mon, 07 Dec 2026 08:30:00 Z</pubDate></item><item><title>Another</title><link>https://example.com/b</link><pubDate>Thu, 03 Dec 2026 11:11:03 EST</pubDate></item></channel></rss>`;
  const [a, b] = parseRss(xml);
  assert.equal(a.published, "2026-12-07T08:30:00.000Z");
  assert.equal(b.published, "2026-12-03T16:11:03.000Z");
  assert.equal(publishedOrNull("2026-12-07T19:00:00.000Z", NOW), null);
  assert.equal(publishedOrNull("2026-12-07T17:00:00.000Z", NOW), "2026-12-07T17:00:00.000Z");
  assert.equal(publishedOrNull(null, NOW), null);
});

test("GlobeNewswire's stock categories tag US listings high; Toronto and Frankfurt are left out", () => {
  const [first] = parseRss(read("globenewswire.xml"));
  assert.deepEqual(first.feedTickers.map((t) => t.symbol), ["MATAF"]);
  const tags = tagTickers(first.title, first.body, first.feedTickers, INDEX);
  assert.deepEqual(tags.map((t) => [t.symbol, t.confidence]), [["MATAF", "high"]]);
});

test("Benzinga's ticker links count only in the lead paragraph, so a market wrap is not tagged with every name in it", () => {
  const items = parseRss(read("benzinga.xml"));
  const wrap = tagTickers(items[0].title, items[0].body, items[0].feedTickers, INDEX);
  assert.ok(wrap.length <= 4, `wrap tagged ${wrap.map((t) => t.symbol).join(",")}`);
  assert.ok(wrap.some((t) => t.symbol === "TSLA" && t.confidence === "high"));
});

test("Nasdaq's ticker list tags high when it names five or fewer, and nothing when it is a market wrap", () => {
  const items = parseRss(read("nasdaq-ticker.xml"));
  assert.equal(items[0].feedTickers.length, 0, "a 55-name wrap tags nothing");
  assert.deepEqual(items[1].feedTickers.map((t) => t.symbol), ["MP", "AAPL", "GM"]);
});

test("exchange-and-ticker patterns and cashtags are high; a cashtag the listings do not know is ignored", () => {
  const t = tagTickers("Acme reports", "<p>NEW YORK -- Applied Digital Corp. (NASDAQ: APLD) and Foo Inc. (NYSE American: FOO) said ... $AAPL $US $AI</p>", [], INDEX);
  assert.deepEqual(t.map((x) => `${x.symbol}:${x.confidence}`).sort(), ["AAPL:high", "APLD:high", "FOO:high"]);
  // Mutual-fund share classes of six letters are not stock tickers.
  assert.deepEqual(tagTickers("x", "(NASDAQ: ZIPTAX; ZIPTMX)", [], INDEX), []);
});

test("sentiment5: a dotted class share is stored as the site writes it (BRK.B to BRK-B); a plain ticker is unchanged", () => {
  const t = tagTickers("Berkshire buys", "<p>Berkshire Hathaway Inc. (NYSE: BRK.B) and Foo Inc. (NYSE: FOO) said</p>", [], INDEX);
  assert.deepEqual(t.map((x) => x.symbol).sort(), ["BRK-B", "FOO"]);
  assert.deepEqual(tagTickers("x", "", [{ symbol: "BF.B", exchange: "NYSE" }], INDEX).map((x) => x.symbol), ["BF-B"]);
});

test("exact company names are medium; a one-word name needs its suffix or a company word after it", () => {
  const by = (title: string, body = "") => tagTickers(title, body, [], INDEX).map((t) => `${t.symbol}:${t.confidence}`);
  assert.deepEqual(by("Vail Resorts and Telluride extend partnership"), ["MTN:medium"]);
  assert.deepEqual(by("Goldman Sachs raises its price target"), ["GS:medium"]);
  assert.deepEqual(by("Salesforce stock sinks 10% on weak forecast"), ["CRM:medium"]);
  assert.deepEqual(by("Target shares rise 7%"), ["TGT:medium"]);
  assert.deepEqual(by("Airworthiness Directives; The Boeing Company Airplanes"), ["BA:medium"]);
  assert.deepEqual(by("Why Nvidia is still at the center of AI"), ["NVDA:medium"]);
  assert.deepEqual(by("PayPal rolls out a wallet"), ["PYPL:medium"]);
  // Not guesses: a word in a sentence, the wrong case, a one-word name with no company word.
  assert.deepEqual(by("Target audience grows for apple growers"), []);
  assert.deepEqual(by("Our target is clear"), []);
  assert.deepEqual(by("A NICE TARGET FOR APPLE PIE BAKERS EVERYWHERE"), []);
  assert.equal(cleanCompanyName("The Goldman Sachs Group, Inc."), "Goldman Sachs");
  assert.equal(cleanCompanyName("Alphabet Inc. Class C Capital Stock"), "Alphabet");
});

test("coins: names anywhere; ambiguous names and bare tickers only in the crypto lane", () => {
  assert.deepEqual(tagCoins("Bitcoin falls as Ether holds", "markets"), ["BTC", "ETH"]);
  assert.deepEqual(tagCoins("Avalanche warning for the Alps", "regulator"), []);
  assert.deepEqual(tagCoins("Avalanche and SOL rally", "crypto"), ["AVAX", "SOL"]);
  assert.deepEqual(tagCoins("Fund buys $SOL", "markets"), ["SOL"]);
  // Every coin on the Crypto tab, with ordinary words kept to the crypto lane (2026-12-07).
  assert.deepEqual(tagCoins("Zcash rallies as privacy coins climb", "markets"), ["ZEC"]);
  assert.deepEqual(tagCoins("Bitcoin Cash upgrade goes live", "crypto"), ["BCH"]);
  assert.deepEqual(tagCoins("Blue sky over Near the Curve of the river", "markets"), []);
  assert.deepEqual(tagCoins("Curve and Sky governance votes pass", "crypto"), ["SKY", "CRV"]);
  assert.deepEqual(tagCoins("Hedera and Arbitrum see record activity", "markets"), ["HBAR", "ARB"]);
});

test("event kinds by fixed rules, with the regulator exceptions", () => {
  const k = (t: string, s = "") => eventKinds(t, s);
  assert.deepEqual(k("Snowflake pops 10% on Q3 revenue beat, strong forecast"), ["earnings", "guidance"]);
  assert.deepEqual(k("Walmart hikes outlook as sales climb"), ["guidance"]);
  assert.deepEqual(k("FDA Issues Final Guidance on Prescription Drug Apps"), ["fda"]);
  assert.deepEqual(k("Archer Aviation wins $80 million defense contract"), ["contract"]);
  assert.deepEqual(k("Acme to acquire Widget Co. in definitive agreement"), ["mna"]);
  assert.deepEqual(k("Acme Announces Pricing of $20 Million Registered Direct Offering"), ["offering"]);
  assert.deepEqual(k("Dell authorizes $25 billion share repurchase program"), ["buyback"]);
  assert.deepEqual(k("Shareholder alert: class action filed against Acme"), ["legal"]);
  assert.deepEqual(k("Home Depot names Richard McPhail as new CEO"), ["exec"]);
  assert.deepEqual(k("DoorDash partners with Alphabet on drone delivery"), ["partnership"]);
  assert.deepEqual(k("Apple unveils a folding phone"), ["launch"]);
  assert.deepEqual(k("Roblox jumps after Bank of America upgraded the stock"), ["rating"]);
  assert.deepEqual(k("Matador settles US$10.5M convertible note for collateral"), [], "settling a note is not a lawsuit");
  const fda = NEWS_SOURCES.find((s) => s.id === "fda-press")!;
  const doj = NEWS_SOURCES.find((s) => s.id === "doj-press")!;
  const raw = { title: "FDA Launches New Program", url: "https://www.fda.gov/x", published: null, body: "", feedTickers: [] };
  assert.deepEqual(normalise(raw, fda, INDEX, NOW)!.kinds, ["fda"], "a regulator's launch is not a product launch");
  const plea = { ...raw, title: "Contractor Pleads Guilty in Bid Rigging Over Awarded Contract", url: "https://www.justice.gov/y" };
  assert.deepEqual(normalise(plea, doj, INDEX, NOW)!.kinds, ["legal"]);
  const war = NEWS_SOURCES.find((s) => s.id === "war-contracts")!;
  assert.deepEqual(normalise({ ...raw, title: "Contracts for Dec. 4, 2026", url: "https://www.war.gov/z" }, war, INDEX, NOW)!.kinds, ["contract"]);
});

test("an offering that adds shares is dilutive; a plain notes deal is not", () => {
  const a = "Acme Announces Pricing of $20 Million Registered Direct Offering of Common Stock";
  assert.equal(isDilutive(a, "", eventKinds(a, "")), true);
  const b = "Applied Digital Announces Proposed Offering of $1.49 Billion of Senior Secured Notes";
  assert.equal(isDilutive(b, "", eventKinds(b, "")), false);
});

test("the Federal Register keeps documents that name a listed company or are a market agency's rule", () => {
  const docs = parseFedReg(JSON.parse(read("federal-register.json")));
  const s = NEWS_SOURCES.find((x) => x.id === "federal-register")!;
  const rows = docs.map((d) => normalise(d, s, INDEX, NOW)).filter(Boolean) as NewsRow[];
  assert.deepEqual(rows.map((r) => r.tickers), [["BA"]]);
  assert.deepEqual(rows[0].sectors, ["Industrials"]);
});

test("refusals: 403, 418, 429, 451, a redirect, or a web page where a feed was expected", () => {
  for (const code of [403, 418, 429, 451]) assert.match(refusalOf(code, "text/html", "", "rss")!, new RegExp(String(code)));
  assert.match(refusalOf(302, null, "", "rss")!, /redirect/);
  assert.match(refusalOf(200, "text/html; charset=utf-8", "<!DOCTYPE html><html><title>Just a moment...</title>", "rss")!, /web page/);
  assert.equal(refusalOf(200, "application/rss+xml", '<?xml version="1.0"?><rss>', "rss"), null);
  assert.equal(refusalOf(200, "application/json", '{"results":[]}', "fedreg"), null);
  assert.equal(refusalOf(500, "text/html", "", "rss"), null, "a server error is noted, not a refusal");
});

test("the read plan: due by interval, one source per host (the two FDA feeds never in one run), paused hosts skipped", () => {
  const all = dueSources(NEWS_SOURCES, {}, {}, NOW, 50);
  const hosts = all.map((s) => s.host);
  assert.equal(new Set(hosts).size, hosts.length);
  assert.equal(all.filter((s) => s.host === "www.fda.gov").length, 1);
  const paused = dueSources(NEWS_SOURCES, {}, { "www.benzinga.com": { status: 403, at: "2026-12-07T00:00:00Z", why: "answered 403", source: "benzinga" } }, NOW, 50);
  assert.ok(!paused.some((s) => s.host === "www.benzinga.com"));
  const justRead = Object.fromEntries(NEWS_SOURCES.map((s) => [s.id, { lastTry: new Date(NOW - 5 * 60_000).toISOString() }]));
  assert.deepEqual(dueSources(NEWS_SOURCES, justRead, {}, NOW, 50), []);
  const old = { ...justRead, "fda-medwatch": { lastTry: new Date(NOW - 3 * 3600_000).toISOString() } };
  assert.deepEqual(dueSources(NEWS_SOURCES, old, {}, NOW, 50).map((s) => s.id), ["fda-medwatch"]);
  assert.equal(dueSources(NEWS_SOURCES, {}, {}, NOW, 3).length, 3);
  assert.deepEqual(rotate(["A", "B"], 1), { pick: "B", next: 0 });
  assert.deepEqual(rotate([], 4), { pick: null, next: 0 });
});

test("syndicated copies within 24 hours share a cluster; later or short titles do not", () => {
  const mk = (id: string, title: string, at: string, lane: NewsRow["lane"] = "markets") => ({ id, titleNorm: title.toLowerCase(), lane, published: at, fetched: at });
  const rows = [
    mk("b", "acme wins big navy contract today", "2026-12-07T12:00:00Z"),
    mk("a", "acme wins big navy contract today", "2026-12-07T10:00:00Z", "press"),
    mk("c", "acme wins big navy contract today", "2026-12-09T10:00:00Z"),
    mk("d", "short title", "2026-12-07T10:00:00Z"),
  ];
  const c = assignClusters(rows, []);
  assert.equal(c.get("a"), "a");
  assert.equal(c.get("b"), "a");
  assert.equal(c.get("c"), "c");
  assert.equal(c.get("d"), "d");
  const later = assignClusters([mk("e", "acme wins big navy contract today", "2026-12-07T20:00:00Z")], [{ id: "a", titleNorm: "acme wins big navy contract today", cluster: "a", at: "2026-12-07T10:00:00Z" }]);
  assert.equal(later.get("e"), "a");
});

test("ids ignore tracking parameters; summaries are cut at a word", () => {
  assert.equal(itemId("https://www.example.com/a/b/?utm_source=x"), itemId("https://example.com/a/b"));
  assert.notEqual(itemId("https://decrypt.co/?p=1"), itemId("https://decrypt.co/?p=2"));
  const long = "word ".repeat(100);
  const s = snippetOf(long);
  assert.ok(s.length <= 300 && s.endsWith("…"));
  assert.equal(snippetOf("<p>Short &amp; plain</p>"), "Short & plain");
});

test("per-day counts and the status table", () => {
  let days = bumpDay(undefined, NOW, 10);
  days = bumpDay(days, NOW, 5);
  days = bumpDay(days, NOW - 86400_000, 7);
  assert.equal(perDay({ days }, NOW), 11);
  const s = NEWS_SOURCES[0];
  assert.equal(sourceRow(s, undefined, undefined, NOW).status, "waiting");
  assert.equal(sourceRow(s, { lastTry: new Date(NOW).toISOString(), lastOk: new Date(NOW).toISOString() }, undefined, NOW).status, "reading");
  assert.equal(sourceRow(s, { lastTry: new Date(NOW).toISOString(), lastOk: "2026-11-01T00:00:00Z" }, undefined, NOW).status, "failing");
  assert.equal(sourceRow(s, {}, { status: 403, at: "2026-12-07T00:00:00Z", why: "answered 403", source: s.id }, NOW).status, "paused");
});

test("chart flags: one per day with the kinds seen that day; items without a kind are not flagged", () => {
  const f = chartFlags([
    { at: "2026-12-07T13:00:00Z", kinds: ["contract"], title: "A" },
    { at: "2026-12-07T15:00:00Z", kinds: ["offering"], title: "B" },
    { at: "2026-12-08T15:00:00Z", kinds: [], title: "C" },
  ]);
  assert.equal(f.length, 1);
  assert.equal(f[0].t, Date.UTC(2026, 11, 7));
  assert.match(f[0].text, /Contract \/ award, Offering \/ dilution \(2 items/);
});

test("the press-events record: session means first, t over sessions, judged only at 100 rows or the end day", () => {
  const rows: EventRecordRow[] = [];
  for (let d = 0; d < 40; d++) {
    const day = `2027-0${1 + Math.floor(d / 20)}-${String(1 + (d % 20)).padStart(2, "0")}`;
    for (let j = 0; j < 3; j++) rows.push({ day, symbol: `S${j}`, kind: "offering", item: "x", source: "globenewswire", at: day, writtenAt: day, r20: -0.05 + (d % 3) * 0.01, b20: 0, r1: 0.001, b1: 0, r5: 0, b5: 0 });
  }
  const running = cell(rows, "offering", 20, false);
  assert.equal(running.sessions, 40);
  assert.equal(running.rows, 120);
  assert.equal(running.verdict, "running");
  assert.ok(running.meanExcess! < 0 && running.t! < -2);
  assert.equal(cell(rows, "offering", 20, true).verdict, "passed");
  assert.equal(cell(rows, "offering", 5, true).verdict, "did not pass", "a zero mean does not pass");
  const tally = eventTally(rows, 40);
  assert.equal(tally.judged, true, "120 graded offering rows reach the 100-row judgement");
  assert.equal(tally.cells.find((c) => c.kind === "fda" && c.h === 20)!.verdict, "running");
  assert.equal(eventTally(rows.slice(0, 30), 10).judged, false);
});

test("sentiment6: a Federal Register day stamp read before its noon stamp is dated at the fetch, never later; other times unchanged", () => {
  const fetched = Date.parse("2026-12-19T10:31:18.802Z");
  assert.equal(dayStampAt("2026-12-19T12:00:00.000Z", fetched), "2026-12-19T10:31:18.802Z");
  // Listed ahead of its publication day (public inspection): dated at the fetch.
  assert.equal(dayStampAt("2026-12-21T12:00:00.000Z", fetched), "2026-12-19T10:31:18.802Z");
  assert.equal(dayStampAt("2026-12-18T12:00:00.000Z", fetched), "2026-12-18T12:00:00.000Z");
  assert.equal(dayStampAt("2027-02-01T12:00:00.000Z", fetched), "2027-02-01T12:00:00.000Z");
  assert.equal(dayStampAt("2026-12-19T15:00:00.000Z", fetched), "2026-12-19T15:00:00.000Z");
  assert.equal(dayStampAt(null, fetched), null);
  const doc = { title: "Rule naming Apple Inc. in a market notice", url: "https://www.federalregister.gov/d/2026-1", published: "2026-12-19T12:00:00.000Z", body: "", feedTickers: [], keepAlways: true };
  const fed = NEWS_SOURCES.find((s) => s.id === "federal-register")!;
  assert.equal(normalise(doc, fed, null, fetched)?.published, "2026-12-19T10:31:18.802Z");
  // Feeds with full times are not touched: an RSS time after the fetch is still not believed.
  const rss = NEWS_SOURCES.find((s) => s.format === "rss")!;
  assert.equal(normalise({ ...doc, keepAlways: false }, rss, null, fetched)?.published, null);
});

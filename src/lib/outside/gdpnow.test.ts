import "../../../scripts/no-real-fetch.mjs"; // audit16: no request leaves the machine (scripts/fetch-guard.test.mjs)
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildGdpReads, matchGdpQuestion, meets, parseGdpNowFeed, parseThreshold, readGdpNow } from "./gdpnow.ts";
import type { OutsideQuestion } from "./types.ts";

// Trimmed from https://www.atlantafed.org/en/rss/GDPNow (2026-12-01).
const FEED = `<rss version="2.0"><channel><title>subscribeGDPNow</title>
<item>
  <title>Latest Fourth-Quarter GDP Growth Estimate 2.9 Percent</title>
  <link>https://www.atlantafed.org/research-and-data/data/gdpnow</link>
  <pubDate>Wed, 25 Nov 2026 11:34:00 EST</pubDate>
  <description>The GDPNow model estimate for real GDP growth (seasonally adjusted annual rate) in the fourth quarter of 2026 is 2.9 percent on November 25, down from 3.2 percent on November 18. After recent releases...</description>
</item>
<item>
  <title>Latest Fourth-Quarter GDP Growth Estimate 3.1 Percent</title>
  <link>https://www.atlantafed.org/research-and-data/data/gdpnow</link>
  <pubDate>Tue, 01 Dec 2026 10:59:00 EST</pubDate>
  <description>The GDPNow model estimate for real GDP growth (seasonally adjusted annual rate) in the fourth quarter of 2026 is 3.1 percent on December 1, up from 2.9 percent on November 25. After recent releases from the US Census Bureau...</description>
</item>
</channel></rss>`;

const q = (title: string, outcomes: string[], rules = ""): OutsideQuestion => ({
  venue: "kalshi",
  title,
  category: "Economics",
  closesAt: null,
  rules,
  outcomes: outcomes.map((label) => ({ label, price: null })),
});

test("parses the newest feed item", () => {
  const g = parseGdpNowFeed(FEED)!;
  assert.equal(g.quarter, 4);
  assert.equal(g.year, 2026);
  assert.equal(g.value, 3.1);
  assert.equal(g.onDate, "December 1");
  assert.equal(g.previous, 2.9);
  assert.equal(g.pubDate, "2026-12-01T15:59:00.000Z");
  assert.equal(parseGdpNowFeed("<html>blocked</html>"), null);
  const neg = FEED.replace("is 3.1 percent", "is -0.4 percent");
  assert.equal(parseGdpNowFeed(neg)!.value, -0.4);
});

test("matches quarter GDP questions and refuses others", () => {
  assert.deepEqual(matchGdpQuestion(q("GDP growth in Q4 2026?", ["Above 2.5%"])), { quarter: 4, year: 2026 });
  assert.deepEqual(matchGdpQuestion(q("US GDP growth in the fourth quarter of 2026", ["Yes"])), { quarter: 4, year: 2026 });
  // Must NOT match.
  assert.equal(matchGdpQuestion(q("China GDP growth Q4 2026", ["Above 5%"])), null);
  assert.equal(matchGdpQuestion(q("Will the US enter a recession in 2026?", ["Yes"])), null);
  assert.equal(matchGdpQuestion(q("GDP growth in 2026?", ["Above 2%"])), null);
  assert.equal(matchGdpQuestion(q("Will the Fed cut in December?", ["Yes"])), null);
  assert.equal(matchGdpQuestion(q("Texas GDP growth in Q4 2026?", ["Above 2%"])), null);
  assert.equal(matchGdpQuestion(q("Who will mention GDP on the Q4 2026 earnings call?", ["Yes"])), null);
});

test("thresholds", () => {
  assert.deepEqual(parseThreshold("Above 2.5%"), { op: ">", x: 2.5 });
  assert.deepEqual(parseThreshold("2.0% to 2.5%"), { op: "range", lo: 2, hi: 2.5 });
  assert.equal(meets(3.1, { op: ">", x: 2.5 }), true);
  assert.equal(meets(3.1, { op: "range", lo: 2, hi: 2.5 }), false);
});

test("builds a context read only for the same quarter, with no chance", () => {
  const g = parseGdpNowFeed(FEED)!;
  const question = q("GDP growth in Q4 2026?", ["Above 2.5%", "Above 3.5%"]);
  const reads = buildGdpReads(question, matchGdpQuestion(question)!, g, Date.now());
  assert.equal(reads.length, 1);
  assert.equal(reads[0].chance, undefined);
  assert.match(reads[0].value, /3\.1% at an annual rate, as of December 1 \(up from 2\.9%/);
  assert.match(reads[0].detail, /falls in "Above 2\.5%"\./);
  assert.deepEqual(buildGdpReads(question, { quarter: 3, year: 2026 }, g, Date.now()), []);
});

test("reader returns [] for a non-matching question without fetching", async () => {
  assert.deepEqual(await readGdpNow(q("Who wins the Super Bowl?", ["Chiefs"]), Date.now()), []);
});

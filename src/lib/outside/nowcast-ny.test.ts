import { test } from "node:test";
import assert from "node:assert/strict";
import { buildNyRead, labelsHolding, matchQuarterQuestion, parseNyNowcast, readNyNowcast, resetCache, splitCsvLine, updateDay } from "./nowcast-ny.ts";
import { parseGdpNowFeed } from "./gdpnow.ts";
import type { OutsideQuestion } from "./types.ts";

// Trimmed from https://www.newyorkfed.org/medialibrary/Research/Interactives/Data/NowCast/data/2026Q4.csv (2026-12-02).
const CSV = `\uFEFFUpdate,Release Date,RGB,Data Series,Reference Period,Units,Forecast,Actual,Weight,Impact,Nowcast,80_lb,80_ub,70_lb,70_ub,60_lb,60_ub,50_lb,50_ub,Description,Source,Note,Year
20-Nov,,205-205-209,Parameter revisions,,,,,,-0.002,2.849,0.12,5.43,0.61,4.92,1.05,4.54,1.41,4.17,Model parameter updates,Model Evaluation,,2026
20-Nov,,205-205-209,Data revisions,,,,,,0.005,2.849,0.12,5.43,0.61,4.92,1.05,4.54,1.41,4.17,Revisions of historical values of any data series,Model Evaluation,,2026
20-Nov,,,,,,,,,,2.849,0.12,5.43,0.61,4.92,1.05,4.54,1.41,4.17,,,,2026
20-Nov,,,,,,,,,,,,,,,,,,,,,"The New York Fed Staff Nowcast for 2026:Q4 is 2.8%, with the 50% probability interval at [1.4, 4.2]% and the 80% interval at [0.1, 5.4]%.",2026
27-Nov,,205-205-209,Parameter revisions,,,,,,-0.002,2.986,0.24,5.61,0.81,5.11,1.19,4.78,1.59,4.47,Model parameter updates,Model Evaluation,,2026
27-Nov, 8:31AM Nov 25,53-171-115,Real gross domestic income,Q3,QoQ % chg. AR,2.819,4.424,0.005,0.008,2.986,0.24,5.61,0.81,5.11,1.19,4.78,1.59,4.47,"Sum of incomes, minus inflation, earned in the production of GDP over the quarter.",U.S. Bureau of Economic Analysis,,2026
27-Nov,,,,,,,,,,2.986,0.24,5.61,0.81,5.11,1.19,4.78,1.59,4.47,,,,2026
27-Nov,,,,,,,,,,,,,,,,,,,,,"The New York Fed Staff Nowcast for 2026:Q4 is 3.0%, with the 50% probability interval at [1.6, 4.5]% and the 80% interval at [0.2, 5.6]%.",2026
4-Dec,,,,,,,,,,,,,,,,,,,,,,
11-Dec,,,,,,,,,,,,,,,,,,,,,,
`;

// Trimmed from https://www.atlantafed.org/en/rss/GDPNow (2026-12-01).
const FEED = `<rss version="2.0"><channel><item><pubDate>Tue, 01 Dec 2026 10:59:00 EST</pubDate>
<description>The GDPNow model estimate for real GDP growth (seasonally adjusted annual rate) in the fourth quarter of 2026 is 3.1 percent on December 1, up from 2.9 percent on November 25.</description></item></channel></rss>`;

const RULES = `This market will resolve according to the seasonally adjusted and annualized GDP "Advance Estimate" release for Q4 of 2026, scheduled for January 28, 2027.\n\nIf the reported value falls exactly between two brackets, then this market will resolve to the higher range bracket.`;

const q = (title: string, labels: string[], rules = RULES): OutsideQuestion => ({
  venue: "polymarket",
  title,
  category: "Economics",
  closesAt: "2027-01-29T04:59:00Z",
  rules,
  outcomes: labels.map((label) => ({ label, price: null })),
});

const NOW = Date.parse("2026-12-02T15:00:00Z");
const LABELS = ["<1.5%", "1.5% to 2.0%", "2.0% to 2.5%", "2.5% to 3.0%", "3.0% to 3.5%", "3.5% to 4.0%", "≥4.0%"];

test("CSV lines and dates", () => {
  assert.deepEqual(splitCsvLine('a,"b, c",,"d ""e"""'), ["a", "b, c", "", 'd "e"']);
  assert.equal(updateDay("27-Nov", "2026"), "2026-11-27");
  assert.equal(updateDay("8-Jan", "2027"), "2027-01-08");
  assert.equal(updateDay("Nov 27", "2026"), null);
});

test("parses the newest weekly estimate and the one before", () => {
  const ny = parseNyNowcast(CSV)!;
  assert.equal(ny.value, 2.986);
  assert.equal(ny.date, "2026-11-27");
  assert.deepEqual(ny.band50, [1.59, 4.47]);
  assert.deepEqual(ny.band80, [0.24, 5.61]);
  assert.equal(ny.previous, 2.849);
  assert.equal(ny.previousDate, "2026-11-20");
  assert.equal(parseNyNowcast("<html><body>Access denied</body></html>"), null);
  assert.equal(parseNyNowcast("Update,Nowcast\n"), null);
});

test("a boundary value goes to the higher bracket when the rules say so", () => {
  // 2.986 is published as 3.0, the edge of two brackets.
  assert.deepEqual(labelsHolding(q("US GDP growth in Q4 2026?", LABELS), 2.986), ["3.0% to 3.5%"]);
  assert.deepEqual(labelsHolding(q("US GDP growth in Q4 2026?", LABELS, "no tie rule"), 2.986), ["2.5% to 3.0%", "3.0% to 3.5%"]);
  assert.deepEqual(labelsHolding(q("US GDP growth in Q4 2026?", LABELS), 1.2), ["<1.5%"]);
});

test("builds a context read beside GDPNow, with no chance", () => {
  const question = q("US GDP growth in Q4 2026?", LABELS);
  const reads = buildNyRead(question, { quarter: 4, year: 2026 }, parseNyNowcast(CSV)!, parseGdpNowFeed(FEED), NOW);
  assert.equal(reads.length, 1);
  const r = reads[0];
  assert.equal(r.id, "nyfed-nowcast");
  assert.equal(r.chance, undefined);
  assert.equal(r.value, "3.0% at an annual rate, as of 2026-11-27 (up from 2.8% on 2026-11-20)");
  assert.match(r.detail, /falls in "3\.0% to 3\.5%"/);
  assert.match(r.detail, /50% chance on the figure landing between 1\.6% and 4\.5%, and 80% between 0\.2% and 5\.6%/);
  assert.match(r.detail, /Atlanta Fed's GDPNow model says 3\.1% \(as of December 1\)/);
  assert.equal(r.url, "https://www.newyorkfed.org/research/policy/nowcast");
  // A stale file says nothing; GDPNow for another quarter is left out.
  assert.deepEqual(buildNyRead(question, { quarter: 4, year: 2026 }, parseNyNowcast(CSV)!, null, Date.parse("2027-01-20T00:00:00Z")), []);
  const ny = parseNyNowcast(CSV)!, noon = Date.parse(`${ny.date}T16:00:00Z`), early = noon - 20 * 3600_000;
  assert.equal(buildNyRead(question, { quarter: 4, year: 2026 }, ny, null, early)[0].asOf, new Date(early).toISOString(), "put out the day before a holiday: as of the reading, not tomorrow");
  assert.equal(buildNyRead(question, { quarter: 4, year: 2026 }, ny, null, noon + 3600_000)[0].asOf, new Date(noon).toISOString());
  const noBeside = buildNyRead(question, { quarter: 4, year: 2026 }, parseNyNowcast(CSV)!, { ...parseGdpNowFeed(FEED)!, quarter: 3 }, NOW);
  assert.ok(!/GDPNow/.test(noBeside[0].detail));
});

test("quarter questions only; full-year and negative-growth questions refused", () => {
  assert.deepEqual(matchQuarterQuestion(q("US GDP growth in Q4 2026?", LABELS)), { quarter: 4, year: 2026 });
  assert.deepEqual(matchQuarterQuestion(q("GDP growth in the fourth quarter of 2026", ["Above 2.5%"])), { quarter: 4, year: 2026 });
  // Must NOT match (seen live: a full-year question whose rules mention the Q4 advance estimate).
  const fullYear = "This market will resolve to 'Yes' if the seasonally adjusted and annualized GDP growth rate for the full year 2026, as derived from the 'Advance Estimate' for Q4 2026, reports a growth rate below 0.";
  assert.equal(matchQuarterQuestion(q("Negative GDP growth in 2026?", ["Negative GDP growth in 2026?"], fullYear)), null);
  assert.equal(matchQuarterQuestion(q("GDP growth in 2026", ["Above 2%"], fullYear)), null);
  assert.equal(matchQuarterQuestion(q("Negative GDP growth in Q4 2026?", ["Yes"])), null);
  assert.equal(matchQuarterQuestion(q("UK GDP growth in Q4 2026 (QoQ)?", ["Above 0.2%"])), null);
  // The quarter the rules mention first is not the one the title names; two quarters; a revision.
  assert.equal(matchQuarterQuestion(q("GDP growth in Q4?", ["Above 2%"], "Resolves per the Q3 2026 third estimate and the Q4 2026 advance estimate.")), null);
  assert.equal(matchQuarterQuestion(q("GDP growth Q4 2026 vs Q3 2026 higher?", ["Yes"])), null);
  assert.equal(matchQuarterQuestion(q("US GDP Q3 2026 revised up?", ["Yes"])), null);
});

test("reader: [] for other questions without fetching; two requests then kept", async () => {
  const real = globalThis.fetch;
  const urls: string[] = [];
  try {
    resetCache();
    globalThis.fetch = (async (u: string) => { urls.push(String(u)); throw new Error("offline"); }) as typeof fetch;
    // Must NOT match.
    assert.deepEqual(await readNyNowcast(q("Eurozone GDP growth in Q4 2026", LABELS), NOW), []);
    assert.deepEqual(await readNyNowcast(q("China Annual GDP Growth 2026", LABELS), NOW), []);
    assert.deepEqual(await readNyNowcast(q("Negative GDP growth in 2026?", ["Yes"]), NOW), []);
    assert.deepEqual(await readNyNowcast(q("Fed Decision in December?", ["No change"]), NOW), []);
    assert.equal(urls.length, 0);
    assert.deepEqual(await readNyNowcast(q("US GDP growth in Q4 2026?", LABELS), NOW), []);
    resetCache();
    urls.length = 0;
    globalThis.fetch = (async (u: string) => {
      urls.push(String(u));
      const body = String(u).endsWith(".csv") ? CSV : FEED;
      return new Response(body, { status: 200 });
    }) as typeof fetch;
    const reads = await readNyNowcast(q("US GDP growth in Q4 2026?", LABELS), NOW);
    assert.equal(reads.length, 1);
    assert.deepEqual(urls, [
      "https://www.newyorkfed.org/medialibrary/Research/Interactives/Data/NowCast/data/2026Q4.csv",
      "https://www.atlantafed.org/en/rss/GDPNow",
    ]);
    await readNyNowcast(q("US GDP growth in Q4 2026?", LABELS), NOW + 60_000);
    assert.equal(urls.length, 2);
  } finally {
    globalThis.fetch = real;
    resetCache();
  }
});

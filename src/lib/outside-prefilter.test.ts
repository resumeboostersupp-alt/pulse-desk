import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { PREFILTERS, mayAnswer, readersFor } from "./outside-prefilter.ts";
import { READERS } from "./outside/readers.ts";
import type { OutsideQuestion } from "./outside/types.ts";

const here = dirname(fileURLToPath(import.meta.url));
const outsideDir = join(here, "outside");
const hooks = join(here, "outside-prefilter.hooks.mjs");

/**
 * The checks each reader starts with, by the file that defines them, and the readers that start with them. A question
 * one of these accepted in a test is a question that reader may answer, so it must pass the reader's pre-filter. The
 * reader itself returning a read counts too (recorded under its own name).
 */
const GATES: Record<string, string[]> = {
  "cboe.ts:matchIndex": ["cboe.ts"],
  "deribit.ts:matchCoin": ["deribit.ts", "deribit-options.ts", "crypto-funding.ts"],
  "deribit-options.ts:shapeQuestion": ["deribit-options.ts"],
  "fed-futures.ts:isFedDecisionQuestion": ["fed-futures.ts"],
  "clubelo.ts:mightApply": ["clubelo.ts"],
  "tennis-elo.ts:isSinglesMatch": ["tennis-elo.ts"],
  "smarkets.ts:isPolitics": ["smarkets.ts"],
  "cleveland-nowcast.ts:matchCpiQuestion": ["cleveland-nowcast.ts"],
  "gdpnow.ts:matchGdpQuestion": ["gdpnow.ts"],
  "bls.ts:matchBlsQuestion": ["bls.ts"],
  "central-banks.ts:matchBank": ["central-banks.ts"],
  "treasury-yields.ts:matchYield": ["treasury-yields.ts"],
  "mortgage-rates.ts:matchMortgage": ["mortgage-rates.ts"],
  "tsa.ts:matchTsa": ["tsa.ts"],
  "nws.ts:matchTempQuestion": ["nws.ts", "weather-corrected.ts", "weather-models.ts", "climatology.ts"],
  "usgs-quakes.ts:matchQuakeQuestion": ["usgs-quakes.ts"],
  "hurricanes.ts:matchStormQuestion": ["hurricanes.ts"],
  "launches.ts:matchLaunchQuestion": ["launches.ts"],
  "ai-leaderboard.ts:matchArenaQuestion": ["ai-leaderboard.ts"],
  "wikipedia-polls.ts:pollsApply": ["wikipedia-polls.ts"],
  "hackernews.ts:hnApplies": ["hackernews.ts"],
  "earnings-calendar.ts:matchEarnings": ["alpha-vantage.ts"],
  "coingecko.ts:matchCapQuestion": ["coingecko.ts"],
  "eia-energy.ts:matchEiaQuestion": ["eia-energy.ts"],
  "bea-releases.ts:matchBeaQuestion": ["bea-releases.ts"],
  "congress-bills.ts:matchBillQuestion": ["congress-bills.ts"],
  "fec-totals.ts:matchRace": ["fec-totals.ts"],
  "perps.ts:matchPerpCoin": ["perps.ts"],
  "binance.ts:matchBinancePair": ["binance.ts"],
  "crypto-sentiment.ts:matchFngQuestion": ["crypto-sentiment.ts"],
  "model-usage.ts:matchUsageQuestion": ["model-usage.ts"],
  "ai-releases.ts:matchReleaseQuestion": ["ai-releases.ts"],
  "rotten-tomatoes.ts:matchRtQuestion": ["rotten-tomatoes.ts"],
  "gas-prices.ts:matchGasQuestion": ["gas-prices.ts"],
  "netflix-top10.ts:matchNetflixQuestion": ["netflix-top10.ts"],
  "cdc-counts.ts:matchCdcQuestion": ["cdc-counts.ts"],
  "jobless-claims.ts:matchClaimsQuestion": ["jobless-claims.ts"],
  "steam-charts.ts:matchSteamQuestion": ["steam-charts.ts"],
  "soccer-odds.ts:mightApply": ["soccer-odds.ts"],
  "bookmaker-lines.ts:matchTwoWay": ["bookmaker-lines.ts"],
  "college-hoops.ts:matchHoops": ["college-hoops.ts"],
  // Stricter than the readers' own opening checks (the readers look at the venue or category first), so a question
  // these accept in a test must pass the filter whether or not the reader would have got that far.
  "polymarket-book.ts:matchQuestion": ["polymarket-book.ts", "polymarket-flow.ts"],
  "espn.ts:leagueOf": ["espn.ts"],
  "hockey-model.ts:findNhlGame": ["hockey-model.ts"],
};

type Rec = { file: string; name: string; q: { title: string; category: string; rules: string; venue: string } };

/** Runs every reader's own test file with the recording hooks and gathers what was accepted. Once, for all tests below. */
function gather(): { recs: Rec[]; ran: string[]; failedFiles: string[] } {
  const dir = mkdtempSync(join(tmpdir(), "prefilter-proof-"));
  const out = join(dir, "rec.jsonl");
  const ran: string[] = [];
  const failedFiles: string[] = [];
  try {
    const env: NodeJS.ProcessEnv = { ...process.env, PREFILTER_RECORD: out };
    // This file may itself be running under the test runner; its children must not report to it.
    delete env.NODE_TEST_CONTEXT;
    for (const f of readdirSync(outsideDir).filter((x) => x.endsWith(".test.ts")).sort()) {
      const r = spawnSync(process.execPath, ["--experimental-strip-types", "--no-warnings", "--import", hooks, join(outsideDir, f)], { env, encoding: "utf8", timeout: 60_000 });
      ran.push(f);
      if (r.status !== 0) failedFiles.push(`${f} (exit ${r.status})`);
    }
    const recs = existsSync(out)
      ? readFileSync(out, "utf8")
          .split("\n")
          .filter(Boolean)
          .map((l) => JSON.parse(l) as Rec)
      : [];
    return { recs, ran, failedFiles };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const proof = gather();

/** The questions a reader is known (from its tests) to answer or to pass its opening check. */
function acceptedFor(file: string, readerName: string): Rec["q"][] {
  return proof.recs.filter((r) => (r.file === file && r.name === readerName) || (GATES[`${r.file}:${r.name}`] ?? []).includes(file)).map((r) => r.q);
}

test("the proof ran every reader's own tests", () => {
  assert.ok(proof.ran.length >= 30, `ran ${proof.ran.length} test files`);
  assert.ok(proof.recs.length > 100, `recorded ${proof.recs.length} accepted questions`);
  // A reader test that fails on its own is reported, not hidden: its accepted questions still count.
  if (proof.failedFiles.length) console.log(`reader test files that did not pass on their own: ${proof.failedFiles.join(", ")}`);
});

for (const entry of PREFILTERS) {
  test(`pre-filter for ${entry.file} lets through every question its tests show it answering`, () => {
    const accepted = acceptedFor(entry.file, entry.reader.name);
    // A filter with nothing to check it against is not allowed: such a reader must be asked about everything.
    assert.ok(accepted.length > 0, `${entry.file}: no accepted question in its tests, so it may not have a pre-filter`);
    const missed = accepted.filter((q) => !mayAnswer(entry.reader, q as OutsideQuestion));
    assert.deepEqual(missed, [], `${entry.file} (${entry.from}) would be skipped for a question it accepts`);
  });
}

test("every pre-filtered reader is one of the readers in use, named by its own file", async () => {
  for (const entry of PREFILTERS) {
    assert.ok(READERS.includes(entry.reader), `${entry.file} is not in READERS`);
    const mod = (await import(`./outside/${entry.file}`)) as { default: unknown };
    assert.equal(mod.default, entry.reader, `${entry.file}'s default export is not the reader in the table`);
  }
});

test("readers with no entry are always asked, and an unknown reader is never filtered out", () => {
  const blank = { venue: "kalshi", title: "", category: "", closesAt: null, rules: "", outcomes: [] } as OutsideQuestion;
  const asked = readersFor(READERS, blank);
  const filtered = new Set(PREFILTERS.map((p) => p.reader));
  for (const r of READERS) if (!filtered.has(r)) assert.ok(asked.includes(r));
  const stranger = async () => [];
  assert.equal(mayAnswer(stranger, blank), true);
  assert.equal(mayAnswer(stranger, null), true);
});

test("the pre-filter narrows typical questions sharply and keeps the obvious reader", () => {
  const q = (title: string, category: string, venue = "polymarket", rules = ""): OutsideQuestion => ({ venue, title, category, closesAt: null, rules, outcomes: [] });
  const names = (x: OutsideQuestion) => readersFor(READERS, x).map((r) => r.name);
  const btc = names(q("Bitcoin above $100,000 on December 31?", "Crypto"));
  assert.ok(btc.includes("readDeribit") && btc.includes("readDeribitOptions"));
  assert.ok(!btc.includes("readTsa") && !btc.includes("nwsReader"));
  const nyc = names(q("Highest temperature in NYC on December 3?", "Weather", "kalshi"));
  assert.ok(nyc.includes("nwsReader") && nyc.includes("weatherModelsReader"));
  assert.ok(!nyc.includes("readPolymarketBook"));
  // Across a spread of ordinary questions, most readers are skipped.
  const spread = [q("Will the Fed cut rates in December?", "Economy"), q("Lakers vs. Celtics", "Sports"), q("Who will win the 2028 US presidential election?", "Politics"), q("Will Taylor Swift announce a tour?", "Culture")];
  const total = spread.reduce((n, x) => n + readersFor(READERS, x).length, 0);
  assert.ok(total < spread.length * READERS.length * 0.5, `asked ${total} of ${spread.length * READERS.length}`);
});

test("a filter that throws lets the reader be asked", () => {
  const evil = { get title(): string { throw new Error("bad"); } } as unknown as OutsideQuestion;
  // words() reads fields defensively; mayAnswer never throws and never filters on an error.
  assert.doesNotThrow(() => readersFor(READERS, evil));
});

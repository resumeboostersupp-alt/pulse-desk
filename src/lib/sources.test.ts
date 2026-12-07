// The Sources tab's two lists stay true to the code: nothing listed as "not used yet" is a source the site already
// reads (CONNECTIONS, connections.ts), except the few entries that name the PART of a source still unread.
//
//   node --experimental-strip-types --test src/lib/sources.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { SOURCES_MISSING, SOURCES_USED } from "./sources.ts";
import { CONNECTIONS } from "./connections.ts";

/**
 * Entries that share a name with a CONNECTIONS row but still read nothing a page shows: built and waiting for a key,
 * built and switched off, or a part of a host the site does not read yet.
 */
const PARTLY_READ: Record<string, string> = {
  "Census Bureau economic indicators (EITS)": "built; reads nothing until CENSUS_API_KEY is set (the release calendar page is read)",
  "USDA NASS Quick Stats": "built; reads nothing until NASS_API_KEY is set",
  "TMDB (The Movie Database)": "built; reads nothing until TMDB_API_KEY is set",
  CollegeFootballData: "built; reads nothing until CFBD_API_KEY is set",
  "FINRA OTC Transparency weekly summary": "built; reads nothing until FINRA_CLIENT_ID and FINRA_CLIENT_SECRET are set (daily short volume and short interest are read)",
  Bybit: "built and switched off: Bybit refuses this server's country unless PULSE_BYBIT_ON=1",
  "Kalshi historical markets and candlesticks": "open markets and settlements are read; the archive and candlesticks are not",
  GDELT: "the attention card asks it, but it refuses this host and no answer has been seen; the tone test is not done",
  "Google Trends": "Google News RSS is read; Trends is a different product with no official feed",
  "BLS release calendar (.ics)": "BLS figures are read; its release schedule is not",
  "Atlanta Fed Market Probability Tracker": "GDPNow is read from the same site; the probability tracker is not",
  "CoinGecko community and developer figures (/coins/{id})": "CoinGecko market values are read with the Demo key; the per-coin community and developer figures are not (empty without a key)",
};

const firstWord = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").trim().split(/\s+/)[0];

test("no source listed as not used yet is one the site already reads", () => {
  const read = new Set(CONNECTIONS.flatMap((c) => [firstWord(c.name), c.id.split("-")[0]]));
  for (const s of SOURCES_MISSING) {
    if (PARTLY_READ[s.name]) continue;
    assert.ok(!read.has(firstWord(s.name)), `"${s.name}" is listed as not used yet, but CONNECTIONS reads it`);
  }
  for (const name of Object.keys(PARTLY_READ)) assert.ok(SOURCES_MISSING.some((s) => s.name === name), `${name} is no longer listed; drop it here`);
});

test("nflverse is read (CONNECTIONS) and not listed as missing", () => {
  assert.ok(CONNECTIONS.some((c) => c.id === "nflverse"));
  assert.ok(!SOURCES_MISSING.some((s) => /nflverse/i.test(s.name)));
});

test("the groups of sources in use are not empty and name each source once", () => {
  const names = SOURCES_USED.flatMap((g) => g.sources.map((s) => s.name));
  assert.ok(names.length > 0);
  assert.equal(new Set(names).size, names.length);
});

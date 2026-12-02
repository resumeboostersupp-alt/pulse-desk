import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { archiveAtlas } from "./archive-atlas-results.ts";
import { atlasCategory, atlasCell, bandOf, classifyKalshiSeries, HOURLY_SERIES, kalshiGameLeague, parseTickerDate, type AtlasQuestion } from "./atlas-lookup.ts";

// The frozen series table the archive classified (scripts/atlas/kalshi-series.json): series -> first title and its class.
type SeriesRow = { title0: string; cat: string; league: string | null; bet: string | null; hourly: boolean };
const SERIES = JSON.parse(readFileSync(new URL("../../scripts/atlas/kalshi-series.json", import.meta.url), "utf8")) as Record<string, SeriesRow>;
const title = (series: string) => {
  assert.ok(SERIES[series], `${series} is in kalshi-series.json`);
  return SERIES[series].title0;
};

const H = 3600_000;
const D = 24 * H;
const at = (iso: string) => Date.parse(iso);
const iso = (ms: number) => new Date(ms).toISOString();

/** A live question, closing `left` ms after `now`. */
function q(id: string, yesPrice: number | null, now: number, left: number | null, over: Partial<AtlasQuestion> = {}): AtlasQuestion {
  const series = id.split("-")[0];
  return { venue: "kalshi", id, title: SERIES[series]?.title0 ?? "", closesAt: left == null ? null : iso(now + left), yesPrice, now, ...over };
}
/** The shown cell the results file has for (category, horizon, band): it must exist. */
function shown(category: string, horizon: string, band: string) {
  const c = archiveAtlas.cells.find((x) => x.shown && x.exchange === "kalshi" && x.category === category && x.horizon === horizon && x.band === band);
  assert.ok(c, `the results file shows ${category} ${horizon} ${band}`);
  return c;
}

test("the ported classifier agrees with the frozen one on every series the archive classified", () => {
  const keys = Object.keys(SERIES);
  assert.ok(keys.length > 5000);
  const wrong: string[] = [];
  for (const s of keys) {
    const row = SERIES[s];
    const c = classifyKalshiSeries(s, row.title0);
    if (c.cat !== row.cat || (c.league ?? null) !== row.league || (c.bet ?? null) !== row.bet) wrong.push(`${s}: ${JSON.stringify(c)} vs ${row.cat}/${row.league}/${row.bet}`);
  }
  assert.deepEqual(wrong, []);
});

test("the hourly-ladder list is the series table's hourly flag", () => {
  const hourly = Object.entries(SERIES).filter(([, v]) => v.hourly).map(([k]) => k).sort();
  assert.deepEqual([...HOURLY_SERIES].sort(), hourly);
});

test("every shown cell is Kalshi, in a category the classifier can produce or the pooled 'other sports'", () => {
  const cats = new Set(Object.entries(SERIES).map(([, v]) => atlasCategory({ cat: v.cat, league: v.league ?? undefined, bet: v.bet ?? undefined })));
  for (const c of archiveAtlas.cells.filter((x) => x.shown)) {
    assert.equal(c.exchange, "kalshi");
    assert.ok(cats.has(c.category) || c.category === "other sports", c.category);
  }
});

test("ticker dates, game leagues and bands follow anchors.mjs and cells.mjs", () => {
  assert.deepEqual(parseTickerDate("KXBTCD-24DEC0117-T96249.99"), { y: 2024, m: 12, d: 1, precision: "day", hour: 17 * 60 });
  assert.deepEqual(parseTickerDate("KXINXU-25APR01H1000-T5589.9999"), { y: 2025, m: 4, d: 1, precision: "day", hour: 10 * 60 });
  assert.deepEqual(parseTickerDate("KXNHLGAME-25APR19COLDAL-COL"), { y: 2025, m: 4, d: 19, precision: "day", hour: null });
  assert.equal(parseTickerDate("KXCPIYOY-24DEC-T2.5")?.precision, "month");
  assert.equal(parseTickerDate("KXALTMANEQUITY-25-JAN01"), null);
  assert.equal(kalshiGameLeague("KXNBASPREAD"), "NBA");
  assert.equal(kalshiGameLeague("KXNBASERIES"), null);
  assert.equal(kalshiGameLeague("KXEPLSPREAD"), null);
  assert.equal(bandOf(0), "[0,2)");
  assert.equal(bandOf(57), "[50,60)");
  assert.equal(bandOf(100), "[98,100]");
  assert.equal(bandOf(101), null);
});

// Real Kalshi tickers (from the archive's market rows) with the series' own title from kalshi-series.json.

test("weather: the 1d cell for a high-temperature bet a day and a half from the close", () => {
  const now = at("2024-11-30T12:00:00Z");
  assert.equal(atlasCell(q("KXHIGHNY-24DEC01-B33.5", 0.45, now, 36 * H)), shown("weather", "1d", "[40,50)"));
  assert.equal(atlasCell(q("KXHIGHCHI-24DEC01-T40", 0.03, now, 30 * H)), shown("weather", "1d", "[2,5)"));
  // 0.57 is 56.99999... cents as a decimal; it is still in [50,60).
  assert.equal(atlasCell(q("KXHIGHNY-24DEC01-B33.5", 0.57, now, 30 * H)), shown("weather", "1d", "[50,60)"));
  // Three hours left is more than a factor of two from the 1d window, and weather has no S: no record.
  assert.equal(atlasCell(q("KXHIGHNY-24DEC01-B33.5", 0.45, now, 3 * H)), null);
});

test("crypto: an hourly ladder takes S in its last hour and 1d a day out, nothing in between", () => {
  const now = at("2024-12-01T21:15:00Z");
  assert.equal(atlasCell(q("KXBTCD-24DEC0117-T96249.99", 0.55, now, 45 * 60_000)), shown("crypto", "S", "[50,60)"));
  assert.equal(atlasCell(q("KXETHD-24DEC0117-T3679.99", 0.97, now, 40 * 60_000)), shown("crypto", "S", "[95,98)"));
  assert.equal(atlasCell(q("KXBTCD-24DEC0117-T96249.99", 0.25, now, 30 * H)), shown("crypto", "1d", "[20,30)"));
  assert.equal(atlasCell(q("KXBTCD-24DEC0117-T96249.99", 0.55, now, 5 * H)), null);
  // crypto 1d shows no [60,70) cell, and S is not reached from a day out: no fall back to another horizon.
  assert.equal(atlasCell(q("KXBTCD-24DEC0117-T96249.99", 0.65, now, 30 * H)), null);
  // A path question ('reach') is not a fixed-time reading, so it never takes S (scheduledText).
  assert.equal(atlasCell(q("KXBTCD-24DEC0117-T96249.99", 0.55, now, 45 * 60_000, { title: "Will Bitcoin reach $100k?" })), null);
});

test("financial prices: S only for an hour-coded hourly ladder; a day-coded ticker has 1d only", () => {
  const now = at("2025-04-01T13:20:00Z");
  assert.equal(atlasCell(q("KXINXU-25APR01H1000-T5589.9999", 0.35, now, 40 * 60_000)), shown("financial prices (stocks, rates, FX, oil, gas)", "S", "[30,40)"));
  assert.equal(atlasCell(q("KXEURUSDH-24NOV0816-T1.07039", 0.85, now, 50 * 60_000)), shown("financial prices (stocks, rates, FX, oil, gas)", "S", "[80,90)"));
  assert.equal(atlasCell(q("KXINXU-24DEC02-T5924.99", 0.35, now, 40 * 60_000)), null);
  assert.equal(atlasCell(q("KXINXU-24DEC02-T5924.99", 0.15, now, 30 * H)), shown("financial prices (stocks, rates, FX, oil, gas)", "1d", "[10,20)"));
});

test("economics and the Fed: 7d a week out, 1d a day out", () => {
  const now = at("2024-12-02T12:00:00Z");
  assert.equal(atlasCell(q("KXCPIYOY-24DEC-T2.5", 0.85, now, 8 * D)), shown("economics and the Fed", "7d", "[80,90)"));
  assert.equal(atlasCell(q("KXPAYROLLS-24DEC-T0", 0.65, now, 30 * H)), shown("economics and the Fed", "1d", "[60,70)"));
  // 7d shows no [40,50) cell: no record.
  assert.equal(atlasCell(q("KXCPIYOY-24DEC-T2.5", 0.45, now, 8 * D)), null);
});

test("politics, mentions and entertainment: 1d", () => {
  const now = at("2024-12-03T00:00:00Z");
  assert.equal(atlasCell(q("KX538APPROVE-24DEC04-B36.7", 0.25, now, 30 * H)), shown("politics, elections and government", "1d", "[20,30)"));
  assert.equal(atlasCell(q("KXTRUMPMENTION-25APR02-JAPAN", 0.65, now, 26 * H)), shown("mentions (what will X say)", "1d", "[60,70)"));
  assert.equal(atlasCell(q("KXACKMANMENTION-25NOV19-50", 0.15, now, 40 * H)), shown("mentions (what will X say)", "1d", "[10,20)"));
  assert.equal(atlasCell(q("KXALBUMSALESSWIFT-25NOV07-15000", 0.85, now, 30 * H)), shown("entertainment and culture", "1d", "[80,90)"));
  assert.equal(atlasCell(q("KXRTSNOWWHITE-25MAR21-60", 0.05, now, 30 * H)), shown("entertainment and culture", "1d", "[5,10)"));
});

test("games: G on the day before the game date (New York), 1d two days before, nothing on game day", () => {
  // 2025-04-19 00:00 New York is 04:00 UTC.
  assert.equal(atlasCell(q("KXNHLGAME-25APR19COLDAL-COL", 0.55, at("2025-04-18T12:00:00Z"), 2 * D)), shown("sports / game winner / NHL", "G", "[50,60)"));
  assert.equal(atlasCell(q("KXNHLGAME-25APR19COLDAL-COL", 0.55, at("2025-04-17T12:00:00Z"), 3 * D)), shown("sports / game winner / NHL", "1d", "[50,60)"));
  assert.equal(atlasCell(q("KXNHLGAME-25APR19COLDAL-COL", 0.55, at("2025-04-19T12:00:00Z"), D)), null);
  assert.equal(atlasCell(q("KXNCAAFGAME-25AUG23FRESKU-FRES", 0.35, at("2025-08-21T15:00:00Z"), 3 * D)), shown("sports / game winner / NCAA football", "1d", "[30,40)"));
  // MLB's G prices were all taken before a known kickoff (anchors.mjs KALSHI_MIDNIGHT_G leaves MLB out), and the
  // kickoff is not known here: an MLB game never takes G, though the results file shows an MLB G cell.
  shown("sports / game winner / MLB", "G", "[40,50)");
  assert.equal(atlasCell(q("KXMLBGAME-25APR16ATHCWS-ATH", 0.45, at("2025-04-15T18:00:00Z"), D)), null);
  assert.equal(atlasCell(q("KXNBAGAME-25APR15ATLORL-ATL", 0.65, at("2025-04-14T20:00:00Z"), D)), shown("sports / game winner / NBA", "G", "[60,70)"));
  assert.equal(atlasCell(q("KXNFLSPREAD-25AUG21NENYG-NYG3", 0.45, at("2025-08-20T12:00:00Z"), D)), shown("sports / spread", "G", "[40,50)"));
  assert.equal(atlasCell(q("KXNFLSPREAD-25AUG21NENYG-NYG3", 0.45, at("2025-08-19T12:00:00Z"), 2 * D)), shown("sports / spread", "1d", "[40,50)"));
  assert.equal(atlasCell(q("KXNFLTOTAL-25AUG22PHINYJ-31", 0.55, at("2025-08-21T12:00:00Z"), D)), shown("sports / total", "G", "[50,60)"));
  assert.equal(atlasCell(q("KXNBA3PT-25NOV21PORGSW-GSWSCURRYPG-4", 0.15, at("2025-11-20T18:00:00Z"), D)), shown("sports / player prop", "G", "[10,20)"));
});

test("games in leagues with no G (soccer, other spreads) take 1d only", () => {
  assert.equal(atlasCell(q("KXEPLGAME-25AUG15LFCBOU-BOU", 0.15, at("2025-08-13T12:00:00Z"), 3 * D)), shown("sports / game winner / soccer", "1d", "[10,20)"));
  // Ten hours before the game date is too near for 1d, and soccer has no G: no record.
  assert.equal(atlasCell(q("KXEPLGAME-25AUG15LFCBOU-BOU", 0.15, at("2025-08-14T18:00:00Z"), D)), null);
  assert.equal(atlasCell(q("KXEPLSPREAD-25NOV08CFCWOL-WOL1", 0.25, at("2025-11-06T15:00:00Z"), 3 * D)), shown("sports / spread", "1d", "[20,30)"));
  assert.equal(atlasCell(q("KXEPLSPREAD-25NOV08CFCWOL-WOL1", 0.25, at("2025-11-07T20:00:00Z"), 2 * D)), null);
});

test("horizon edges: 3 hours, 20 hours, 3 days, 4 days and 20 days before the close", () => {
  const now = at("2024-12-03T00:00:00Z");
  const approve = (yes: number, left: number) => atlasCell(q("KX538APPROVE-24DEC04-B36.7", yes, now, left));
  const politics1d = shown("politics, elections and government", "1d", "[20,30)");
  // 3 hours is more than a factor of two short of the 1d window (24 to 48 hours): no record.
  assert.equal(approve(0.25, 3 * H), null);
  assert.equal(approve(0.25, 11.9 * H), null);
  assert.equal(approve(0.25, 12 * H), politics1d);
  assert.equal(approve(0.25, 20 * H), politics1d);
  assert.equal(approve(0.25, 3 * D), politics1d);
  // 4 days is nearer 7d (7 to 10 days) than 1d; politics shows no 7d cell, and 1d is not used in its place.
  assert.equal(approve(0.25, 4 * D), null);
  // 20 days is nearer 30d than 7d; economics shows no 30d cell: no record.
  assert.equal(atlasCell(q("KXCPIYOY-24DEC-T2.5", 0.85, now, 20 * D)), null);
  assert.equal(atlasCell(q("KXCPIYOY-24DEC-T2.5", 0.85, now, 14 * D)), shown("economics and the Fed", "7d", "[80,90)"));
  // A WNBA game the day before its date is nearest G; 'game winner / other' shows only 1d: no record.
  assert.equal(atlasCell(q("KXWNBAGAME-25AUG10LVNYL-LV", 0.55, at("2025-08-09T12:00:00Z"), D, { title: "Las Vegas at New York Winner?" })), null);
});

test("band edges: 10, 20 and 50 cents open their own band; 90 has no shown weather cell", () => {
  const now = at("2024-11-30T12:00:00Z");
  const high = (yes: number) => atlasCell(q("KXHIGHNY-24DEC01-B33.5", yes, now, 36 * H));
  assert.equal(bandOf(10), "[10,20)");
  assert.equal(bandOf(20), "[20,30)");
  assert.equal(bandOf(50), "[50,60)");
  assert.equal(bandOf(90), "[90,95)");
  assert.equal(high(0.1), shown("weather", "1d", "[10,20)"));
  assert.equal(high(0.0999), shown("weather", "1d", "[5,10)"));
  assert.equal(high(0.2), shown("weather", "1d", "[20,30)"));
  assert.equal(high(0.5), shown("weather", "1d", "[50,60)"));
  assert.equal(high(0.9), null);
});

test("no certain match gives null", () => {
  const now = at("2025-04-18T12:00:00Z");
  // Categories with no shown cell.
  assert.equal(atlasCell(q("KXALTMANEQUITY-25-JAN01", 0.25, now, 30 * H)), null);
  assert.equal(atlasCell(q("KXABRAHAMW-25JUN", 0.05, now, 30 * H)), null);
  assert.equal(atlasCell(q("KXPGATOUR-25NOV23-ZJOH", 0.05, now, 30 * H)), null);
  // Parlays were excluded from the archive (the suffix here is illustrative; the series decides).
  assert.equal(atlasCell(q("KXMVENFLMULTIGAMEEXTENDED-25NOV16-X", 0.25, now, 30 * H)), null);
  assert.equal(atlasCell(q("KXZZZPARLAY-25APR19", 0.25, now, 30 * H, { title: "yes Buffalo,no Miami" })), null);
  // Tennis and NFL game winners have no shown cell of their own; some of their cells were pooled into 'other sports',
  // but the results file does not say which, so they are never matched to it.
  assert.equal(atlasCell(q("KXATPMATCH-25AUG25DELMAJ-DEL", 0.55, at("2025-08-23T00:00:00Z"), 3 * D)), null);
  assert.equal(atlasCell(q("KXNFLGAME-25AUG07CINPHI-CIN", 0.55, at("2025-08-06T12:00:00Z"), D)), null);
  // A band with no shown cell at the horizon.
  assert.equal(atlasCell(q("KXNHLGAME-25APR19COLDAL-COL", 0.05, now, D)), null);
  // Polymarket, and a missing or impossible price, ticker, title or close.
  assert.equal(atlasCell(q("KXHIGHNY-24DEC01-B33.5", 0.45, now, 36 * H, { venue: "polymarket" })), null);
  for (const p of [null, NaN, -0.1, 1.2]) assert.equal(atlasCell(q("KXHIGHNY-24DEC01-B33.5", p, now, 36 * H)), null);
  assert.equal(atlasCell(q("", 0.45, now, 36 * H, { title: "Will the high temp in NYC be >48°?" })), null);
  assert.equal(atlasCell(q("KXHIGHNY-24DEC01-B33.5", 0.45, now, 36 * H, { title: "" })), null);
  assert.equal(atlasCell(q("KXHIGHNY-24DEC01-B33.5", 0.45, now, null)), null);
  assert.equal(atlasCell(q("KXHIGHNY-24DEC01-B33.5", 0.45, now, -H)), null);
  // An unknown series with a title no rule reads is 'other': no record.
  assert.equal(atlasCell(q("KXZZZUNKNOWN-25DEC01", 0.45, now, 36 * H, { title: "Will something happen?" })), null);
});

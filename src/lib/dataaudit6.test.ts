// dataaudit6 (owner 2026-12-14: "Run a third one also on data and formulas"). A third builder tries to BREAK what
// dataaudit4 and dataaudit5 fixed and picks up what they left open. Failing-first tests, one per finding
// (~/.config/pulse-desk/research/dataaudit6-findings.md, copied into research/ on delivery).
import "../../scripts/no-real-fetch.mjs"; // audit16: no request leaves the machine (scripts/fetch-guard.test.mjs)
import { test } from "node:test";
import assert from "node:assert/strict";
import { splitFactorAfter } from "./split-after.ts";
import { tradeReadDay } from "./split-after.ts";
import { nyTallyDay } from "./squeeze-day.ts";
import { foreignNote } from "./short-interest.ts";

test("G1 (break D6): one split stored by two sources a day apart is one split, not two", () => {
  // Marketstack stores the ex-date; the Dividends tab's Yahoo split is stamped from a timestamp. Should the two days
  // differ by one, the product would square the factor (a 2-for-1 read as 4: "since the trade" off by half).
  const splits = [
    { day: "2026-12-10", factor: 2 },
    { day: "2026-12-11", factor: 2 },
  ];
  assert.equal(splitFactorAfter(splits, "2026-12-01", "2026-12-14"), 2);
  // Two real splits months apart both count.
  assert.equal(splitFactorAfter([{ day: "2026-03-02", factor: 2 }, { day: "2026-09-01", factor: 2 }], "2026-01-05", "2026-12-14"), 4);
  // Different factors on neighbouring days are different events.
  assert.equal(splitFactorAfter([{ day: "2026-12-10", factor: 2 }, { day: "2026-12-11", factor: 3 }], "2026-12-01", "2026-12-14"), 6);
});

test("G2 (D6 left open): each stored price's basis day is the day that column was read, not the row's last pricing", () => {
  // px_trade read 12-01, the row priced again 12-20 (px_disclosed filled): a split on 12-10 applies to px_trade.
  assert.equal(tradeReadDay("2026-12-01T21:00:00Z", "2026-12-20T21:00:00Z"), "2026-12-01");
  // A row priced before the column existed falls back to priced_at (the old rule).
  assert.equal(tradeReadDay(null, "2026-12-20T21:00:00Z"), "2026-12-20");
  // New York day, not UTC: 01:00Z on 12-02 is the evening of 12-01 in New York.
  assert.equal(tradeReadDay("2026-12-02T01:00:00Z", null), "2026-12-01");
  assert.equal(tradeReadDay(null, null), null);
});

test("G3 (dataaudit5 note for models6): the squeeze tallies' 'as of' day is the New York day", () => {
  // 02:00Z on 12-15 is 21:00 on 12-14 in New York: the tally said 'as of Dec 15' for five hours every evening.
  assert.equal(nyTallyDay(new Date("2026-12-15T02:00:00Z")), "2026-12-14");
  assert.equal(nyTallyDay(new Date("2026-12-15T15:00:00Z")), "2026-12-15");
  // Summer time: 03:30Z on 07-01 is 23:30 on 06-30 in New York.
  assert.equal(nyTallyDay(new Date("2027-07-01T03:30:00Z")), "2027-06-30");
});

test("G4 (M21): a foreign filer's short interest says it counts US venues only", () => {
  assert.match(foreignNote(true) ?? "", /US brokers/);
  assert.equal(foreignNote(false), null);
});

test("G5b (M32): the Options lead says 'today' only for the current or last closed session's chains", async () => {
  const { flowIsCurrent } = await import("./options-flow.ts");
  // Monday 12-14 16:00Z (11:00 New York, session open): Friday 12-11's chains are the last closed session's: current.
  assert.equal(flowIsCurrent("2026-12-11", Date.parse("2026-12-14T16:00:00Z")), true);
  assert.equal(flowIsCurrent("2026-12-14", Date.parse("2026-12-14T16:00:00Z")), true);
  // The reader stopped on 12-08 (a Nasdaq refusal): the rows are 12-08's, not today's.
  assert.equal(flowIsCurrent("2026-12-08", Date.parse("2026-12-14T16:00:00Z")), false);
});

test("G6 (dataaudit4 inventory: spikes ratio not re-derivable): the check re-derives a stored spike row", async () => {
  const { checkAnswer } = await import("./accuracy-check.ts");
  const good = { symbol: "ABC", ret1: 0.12, z: 3.1, volumeRatio: 4, closeAt: 0.9, close: 10, kinds: ["up", "up-strong"], volume: 4_000_000, avgVolume: 1_000_000 };
  const tally: Record<string, number> = {};
  assert.deepEqual(checkAnswer({ rows: [good] }, Date.now(), tally).filter((f) => f.rule === "spike"), []);
  assert.equal(tally.spike, 1);
  const bad = checkAnswer({ rows: [{ ...good, volumeRatio: 5 }, { ...good, symbol: "DEF", kinds: ["up-faded"] }, { ...good, symbol: "GHI", ret1: -0.12 }] }, Date.now()).filter((f) => f.rule === "spike");
  assert.equal(bad.length, 3);
});

test("G7 (break D9): signedFixed never writes '-NaN' or '+Infinity'", async () => {
  const { signedFixed } = await import("./signed-text.ts");
  assert.equal(signedFixed(Number.NaN, 1), "–");
  assert.equal(signedFixed(Number.POSITIVE_INFINITY, 1), "–");
  assert.equal(signedFixed(-0.05, 1), "-0.1");
  assert.equal(signedFixed(-0.04, 1), "0.0");
});

test("G8: the Crypto tab's US bitcoin fund flow tile writes millions from a figure stored in dollars", async () => {
  const { etfFlowWords } = await import("./crypto-dev.ts");
  assert.equal(etfFlowWords(-1_234_000_000), "−$1,234M");
  assert.equal(etfFlowWords(535_599_577.09), "+$536M");
  assert.equal(etfFlowWords(null), "–");
});

test("G9: a coin whose recent commit count hit the page cap shows no coding trend (a floor against a full count)", async () => {
  const V = await import("./crypto-dev.ts");
  const { PROJECT_BY_COIN } = await import("./crypto-repos.ts");
  const now = Date.parse("2026-12-07T12:00:00Z");
  const at = new Date(now - 86_400_000).toISOString();
  const p = { ...PROJECT_BY_COIN.get("ATOM")!, repos: ["cosmos/gaia"] };
  // GitHub has 2,600 recent commits; the reader stops at 20 pages (2,000) and marks the count capped; 2,200 before.
  const store = { repos: { "cosmos/gaia": { commits: { at, v: { c84: 2000, p84: 2200, people: ["a"], capped: true } } } }, npm: {} } as unknown as import("./crypto-dev.ts").DevStore;
  const d = V.coinDev(p, store, now);
  assert.equal(d.trend, null);
  assert.equal(d.rising, null);
  assert.equal(d.commits12, 2000);
  assert.equal(d.peopleFloor, true);
  const full = V.coinDev(p, { ...store, repos: { "cosmos/gaia": { commits: { at, v: { c84: 1900, p84: 2200, people: ["a"], capped: false } } } } } as unknown as import("./crypto-dev.ts").DevStore, now);
  assert.ok(Math.abs((full.trend ?? 0) - (1900 / 2200 - 1)) < 1e-9);
});

test("G10: a finished NHL game quotes the price locked before the start, not the in-play price", async () => {
  const { lockedPrice } = await import("./sports-slate.ts");
  // Locked at 55% home on Kalshi before puck drop; the newest stored (in-play) price was 96%.
  const row = { kalshi: 0.55, kalshiAt: "2026-12-12T23:50:00Z", polymarket: 0.57, polymarketAt: "2026-12-12T23:40:00Z" };
  assert.deepEqual(lockedPrice(row), { home: 0.55, venue: "Kalshi", seenAt: "2026-12-12T23:50:00Z" });
  assert.equal(lockedPrice({ kalshi: null, kalshiAt: null, polymarket: 0.4, polymarketAt: null })?.venue, "Polymarket");
  assert.equal(lockedPrice(undefined), null);
});

test("G11: a deal's dilution is measured only on a share count dated before the filing", async () => {
  const { dealNumbers, countIsBefore } = await import("./smalldeals/perks.ts");
  const terms = { shares: { value: 10_000_000, quote: "" } };
  // A 1-for-50 reverse split in June left 1,000,000 shares; the March deal issued 10,000,000 (20% of the 50M then).
  const after = { sharesOut: 1_000_000, sharesAsOf: "2026-09-30", cash: null, burnPerQuarter: null, priorClose: null, priorCloseDay: null, flags: [] };
  assert.equal(dealNumbers(terms, after, "2026-03-10").dilution, null);
  const before = { ...after, sharesOut: 50_000_000, sharesAsOf: "2025-12-31" };
  assert.equal(dealNumbers(terms, before, "2026-03-10").dilution, 0.2);
  assert.equal(countIsBefore(null, "2026-03-10"), true);
});

test("G12: the deal money reader leaves other currencies unread, keeps letter units, and marks a ceiling", async () => {
  const { readTerms } = await import("./smalldeals/terms.ts");
  assert.equal(readTerms("The aggregate purchase price of HK$78 million will be paid in cash.").gross, undefined);
  assert.equal(readTerms("The aggregate purchase price of C$5.0 million will be paid in cash.").gross, undefined);
  assert.equal(readTerms("The aggregate purchase price of US$12 million will be paid in cash.").gross?.value, 12_000_000);
  assert.equal(readTerms("The Company will receive gross proceeds of $5M from the offering.").gross?.value, 5_000_000);
  assert.equal(readTerms("The Company will receive gross proceeds of $500K from the offering.").gross?.value, 500_000);
  const line = readTerms("The purchaser committed to buy shares for gross proceeds of up to $50 million under the equity line.").gross;
  assert.equal(line?.value, 50_000_000);
  assert.equal(line?.upTo, true);
  assert.equal(readTerms("Shares were sold at a price of C$0.50 per share.").price, undefined);
  assert.equal(readTerms("Shares were sold at a price of $0.50 per share.").price?.value, 0.5);
});

test("G13 (E5b, display only): Explosive's 'times its usual daily move' measures the day against the 20 changes before it", async () => {
  const { forgetTabExtras, loadFuturesExtra } = await import("./tab-extras.server.ts");
  const { fromExtra, futuresClass } = await import("./explosive-assets.ts");
  forgetTabExtras();
  const DAY = 86_400_000;
  const NOW = Date.parse("2026-12-05T15:00:00Z");
  // Alternating +1% / -1% for a year, then a +5% day: the 20 changes before it have a spread of about 1% a day.
  const closes: Array<{ t: number; c: number }> = [];
  let c = 100;
  for (let i = 0; i < 300; i++) {
    c *= i % 2 ? 1.01 : 1 / 1.01;
    closes.push({ t: NOW - (301 - i) * DAY, c });
  }
  closes.push({ t: NOW - DAY, c: c * 1.05 });
  const out = await loadFuturesExtra({ items: [{ id: "ZZ=F", symbol: "ZZ=F", name: "Test", feed: "ZZ=F" }] }, { now: () => NOW, closes: async () => closes, cot: async () => [], yields: async () => [], vixCsv: async () => "" });
  const row = out.rows[0];
  const before = row.vol20Before!;
  assert.ok(Math.abs(before / Math.sqrt(252) - 0.00995) < 0.0005, `vol before ${before}`);
  assert.ok(row.vol20! > before, "the spread that holds the +5% day is wider");
  const [a] = fromExtra([row], (r) => futuresClass(r.group), null);
  // log(1.05) / 0.00995 = 4.9 usual moves; against the spread that holds the day itself it read about 3.4.
  assert.ok(Math.abs((a.unusual ?? 0) - Math.log(1.05) / (before / Math.sqrt(252))) < 1e-6, `unusual ${a.unusual}`);
  assert.ok((a.unusual ?? 0) > 4.5);
});

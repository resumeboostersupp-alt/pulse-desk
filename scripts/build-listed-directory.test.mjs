import assert from "node:assert/strict";
import { test } from "node:test";
import { buildDirectory, cleanName, kindOf, parseNasdaqListed, parseOtherListed } from "./build-listed-directory.mjs";

// Lines in the files' own layout (shortened), test issues included.
const NASDAQ = [
  "Symbol|Security Name|Market Category|Test Issue|Financial Status|Round Lot Size|ETF|NextShares",
  "AAPL|Apple Inc. - Common Stock|Q|N|N|100|N|N",
  "QQQ|Invesco QQQ Trust, Series 1|G|N|N|100|Y|N",
  "AACOW|Abony Acquisition Corp. I - Warrant|S|N|N|100|N|N",
  "AACOU|Abony Acquisition Corp. I - Units|S|N|N|100|N|N",
  "AACPR|Apogee Acquisition Corp - Rights|S|N|N|100|N|N",
  "ADAMH|Adamas Trust, Inc. - 9.875% Senior Notes Due 2030|G|N|N|100|N|N",
  "HOVNP|Hovnanian Enterprises Inc - Depositary Share representing 1/1000th of 7.625% Series A Preferred Stock|G|N|N|100|N|N",
  "ADSE|ADS-TEC ENERGY PLC - Ordinary Shares|S|N|N|100|N|N",
  "ZAZZT|Tick Pilot Test Stock Class A Common Stock|G|Y|N|100|N|N",
  "File Creation Time: 1204202621:32|||||||",
].join("\n");

const OTHER = [
  "ACT Symbol|Security Name|Exchange|CQS Symbol|ETF|Round Lot Size|Test Issue|NASDAQ Symbol",
  "A|Agilent Technologies, Inc. Common Stock|N|A|N|100|N|A",
  "AAPL|Duplicate line that must lose to Nasdaq's own|N|AAPL|N|100|N|AAPL",
  "BRK.B|Berkshire Hathaway Inc. New Common Stock|N|BRK.B|N|100|N|BRK.B",
  "ABR$D|Arbor Realty Trust 6.375% Series D Cumulative Redeemable Preferred Stock|N|ABRpD|N|100|N|ABR-D",
  "AAC.U|Ares Acquisition Corporation III Units, each consisting of one Class A ordinary share and one-tenth of one redeemable warrant|N|AAC.U|N|100|N|AAC=",
  "AAC.W|Ares Acquisition Corporation III Redeemable warrants, each whole warrant exercisable for one Class A ordinary share|N|AAC.WS|N|100|N|AAC+",
  "BBN|BlackRock Taxable Municipal Bond Trust|N|BBN|N|100|N|BBN",
  "AAT|American Assets Trust, Inc. Common Stock|N|AAT|N|100|N|AAT",
  "SPY|SPDR S&P 500 ETF Trust|P|SPY|Y|100|N|SPY",
  "AVD|American Vanguard Corporation Common Stock ($0.10 Par Value)|N|AVD|N|100|N|AVD",
  "ATEST|Tick Pilot Test Control Common Stock|A|ATEST|N|100|Y|ATEST",
  "File Creation Time: 1204202621:32||||||",
].join("\n");

test("parseNasdaqListed drops test issues and the closing line, and reads kinds", () => {
  const rows = parseNasdaqListed(NASDAQ);
  const by = Object.fromEntries(rows.map((r) => [r[0], r]));
  assert.equal(rows.length, 8);
  assert.ok(!by.ZAZZT);
  assert.deepEqual(by.AAPL, ["AAPL", "Apple Inc.", "Q", "s", 0]);
  assert.deepEqual(by.QQQ.slice(3), ["f", 1]);
  assert.equal(by.AACOW[3], "w");
  assert.equal(by.AACOU[3], "u");
  assert.equal(by.AACPR[3], "r");
  assert.equal(by.ADAMH[3], "n");
  assert.equal(by.HOVNP[3], "p");
  assert.equal(by.ADSE[1], "ADS-TEC ENERGY PLC");
  assert.equal(by.AACOW[1], "Abony Acquisition Corp. I");
});

test("parseOtherListed reads exchanges, suffixes and boilerplate", () => {
  const by = Object.fromEntries(parseOtherListed(OTHER).map((r) => [r[0], r]));
  assert.ok(!by.ATEST);
  assert.deepEqual(by.A, ["A", "Agilent Technologies, Inc.", "N", "s", 0]);
  assert.deepEqual(by["BRK.B"], ["BRK.B", "Berkshire Hathaway Inc.", "N", "s", 0]);
  assert.equal(by["ABR$D"][3], "p");
  assert.equal(by["AAC.U"][3], "u");
  assert.equal(by["AAC.U"][1], "Ares Acquisition Corporation III");
  assert.equal(by["AAC.W"][3], "w");
  assert.equal(by["AAC.W"][1], "Ares Acquisition Corporation III");
  assert.equal(by.BBN[3], "f", "a sponsor's closed-end trust is a fund");
  assert.equal(by.AAT[3], "s", "a REIT called Trust stays a stock");
  assert.deepEqual(by.SPY.slice(2), ["P", "f", 1]);
  assert.equal(by.AVD[1], "American Vanguard Corporation");
});

test("buildDirectory keeps one row a symbol, Nasdaq's own first, sorted, with counts", () => {
  const dir = buildDirectory(NASDAQ, OTHER, "2026-12-05T00:00:00.000Z");
  const symbols = dir.rows.map((r) => r[0]);
  assert.equal(new Set(symbols).size, symbols.length);
  assert.deepEqual([...symbols].sort(), symbols);
  assert.equal(dir.rows.find((r) => r[0] === "AAPL")[2], "Q");
  assert.equal(dir.total, dir.rows.length);
  assert.equal(Object.values(dir.byKind).reduce((a, b) => a + b, 0), dir.total);
  assert.equal(Object.values(dir.byExchange).reduce((a, b) => a + b, 0), dir.total);
});

test("kindOf and cleanName edge cases", () => {
  assert.equal(kindOf("OILD", "MicroSectors Oil & Gas -3x Inverse Leveraged ETN", true), "note");
  assert.equal(kindOf("ET", "Energy Transfer LP Common Units", false), "stock");
  assert.equal(cleanName("Energy Transfer LP Common Units", "stock"), "Energy Transfer LP");
  assert.equal(kindOf("BAR", "GraniteShares Gold Trust", false), "fund");
  assert.ok(cleanName("x".repeat(200), "stock").length <= 72);
  assert.equal(cleanName("", "stock"), "");
});

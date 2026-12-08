// Who chose each trade, and the words a row is read in. Pure.
//   node --experimental-strip-types --test src/lib/congress-who.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { amountShort, assetWords, committeeShort, committeesLine, daysLate, fmtDay, fmtInt, fmtPct, fmtPrice, isSelfDirected, sinceLine, splitLine, tradeSentence, whoChose, emptySplit } from "./congress-who.ts";

test("who chose: the owner field, unless the filing's own words say someone else runs the account", () => {
  assert.equal(whoChose({ owner: "self" }).who, "own");
  assert.equal(whoChose({ owner: "spouse" }).who, "spouse");
  assert.equal(whoChose({ owner: "joint" }).who, "joint");
  assert.equal(whoChose({ owner: "dependent" }).who, "child");
  // Real wording from 2022-2026 House reports.
  const managed: Array<[string, Partial<Record<"description" | "comments" | "subholdingOf", string>>]> = [
    ["spouse", { description: "Independent professionally managed account." }],
    ["self", { description: "Professionally managed account" }],
    ["joint", { subholdingOf: "Morgan Stanley - Select UMA Account # 1" }],
    ["self", { subholdingOf: "Merrill Lynch- Advisor Discretion Account- IRA" }],
    ["self", { subholdingOf: "Morgan Stanley - Portfolio Management Active Assets Account" }],
    ["self", { subholdingOf: "Richard R Larsen IRA > Ameriprise SPS Managed Account" }],
    ["self", { comments: "All investment decisions related to my personal financial portfolio are delegated to professional financial advisors. I have no role in, nor am informed of, specific investment decisions prior to their execution." }],
    ["spouse", { comments: "Our broker purchased shares of ADP and ITW in my spouse's Roth IRA on 9/25/24. He failed to notify me of these transactions" }],
    ["self", { comments: "This investment is held within a publicly available, widely held independently managed portfolio over which I have no authority to exercise control" }],
    ["self", { description: "Part of advisor-driven quarterly rebalancing" }],
    ["self", { description: "This managed account within the RRL IRA was set up late 2020. At the time I received guidance that due to the account being one where i did not control selections or trades" }],
  ];
  for (const [owner, words] of managed) {
    const w = whoChose({ owner, ...words });
    assert.equal(w.who, "managed", JSON.stringify(words));
    assert.ok(w.why && w.why.length > 10);
    assert.equal(isSelfDirected(w.who), false);
  }
  // Words that do NOT say someone else chose: the owner label stands.
  const own: Array<Partial<Record<"description" | "comments" | "subholdingOf", string>>> = [
    { description: "Portfolio rebalance" },
    { description: "Dividend reinvestment" },
    { subholdingOf: "Charles Schwab - O'Shaughnessy Asset Management" },
    { subholdingOf: "Fidelity Rollover IRA" },
    { description: "Hedge fund. Fund manager letter on file with the Committee on Ethics." },
    { description: "non-discretionary transaction to filer as part of Paramount acquisition of WBD" },
    { subholdingOf: "Hern Family Revocable Trust > Brokerage Investment Account" },
  ];
  for (const words of own) assert.equal(whoChose({ owner: "self", ...words }).who, "own", JSON.stringify(words));
  assert.equal(isSelfDirected("own") && isSelfDirected("spouse") && isSelfDirected("joint"), true);
  assert.equal(isSelfDirected("child"), false);
});

test("numbers and dates are written by hand, the same on any machine", () => {
  assert.equal(fmtInt(1234567), "1,234,567");
  assert.equal(fmtInt(-1200), "-1,200");
  assert.equal(fmtPrice(1428.54), "$1,428.54");
  assert.equal(fmtPrice(1234567.8), "$1,234,567.80");
  assert.equal(fmtPrice(0.4567), "$0.4567");
  assert.equal(fmtPrice(null), "–");
  assert.equal(fmtPct(0.0412), "+4.1%");
  assert.equal(fmtPct(-0.02), "−2.0%");
  assert.equal(fmtPct(-0.0004), "0.0%", "a change that rounds to zero has no sign (it read \"-0.0%\" on the Politicians' tab)");
  assert.equal(fmtDay("2026-11-02", 2026), "Nov 2");
  assert.equal(fmtDay("2024-03-15", 2026), "Mar 15, 2024");
  assert.equal(fmtDay(null), "–");
  assert.equal(amountShort("$1,000,001 - $5,000,000"), "$1M–$5M");
  assert.equal(amountShort("$1,001 - $15,000"), "$1K–$15K");
  assert.equal(amountShort("$15,001 - $50,000"), "$15K–$50K");
  assert.equal(amountShort("$250,001 - $500,000"), "$250K–$500K");
  assert.equal(amountShort("Over $50,000,000"), "over $50M");
  assert.equal(amountShort(""), "an amount not stated");
});

test("a row reads as a sentence; the move since it was made public says how it did against the S&P 500", () => {
  const row = { member: "Nancy Pelosi", party: "D", state: "CA", tx: "buy", amount: "$1,000,001 - $5,000,000", ticker: "NVDA", asset: "NVIDIA Corporation", assetType: "option", description: "Purchased 50 call options with a strike price of $80", txDate: "2026-11-02", disclosed: "2026-12-01", lagDays: 29 };
  assert.equal(tradeSentence(row, 2026), "Nancy Pelosi (D, CA) bought $1M–$5M of NVDA call options on Nov 2; made public Dec 1 (29 days later).");
  assert.equal(sinceLine(0.041, 0.02), "Since made public: +4.1%, 2.0 points better than the S&P 500.");
  assert.equal(sinceLine(-0.03, -0.01), "Since made public: −3.0%, 1.0 point worse than the S&P 500.");
  assert.equal(sinceLine(0.01, null), "Since made public: +1.0% (the S&P 500 comparison is missing).");
  assert.equal(sinceLine(null, null), "Since made public: no price for it here.");
  // Late, sold, a bond and a stock with no ticker.
  assert.equal(tradeSentence({ ...row, tx: "sell", assetType: "stock", description: null, lagDays: 60, txDate: "2025-01-02", disclosed: "2025-03-03" }, 2026), "Nancy Pelosi (D, CA) sold $1M–$5M of NVDA shares on Jan 2, 2025; made public Mar 3, 2025 (60 days later, past the 45-day limit).");
  assert.equal(assetWords({ ticker: null, asset: "United States Treasury Bill", assetType: "bond", description: null }), "a bond (United States Treasury Bill)");
  assert.equal(assetWords({ ticker: null, asset: "Acme Private Holdings", assetType: "stock", description: null }), "shares of Acme Private Holdings");
  assert.equal(assetWords({ ticker: "AAPL", asset: "Apple Inc.", assetType: "option", description: "Sold 10 put options" }), "AAPL put options");
  assert.equal(daysLate(60), 15);
  assert.equal(daysLate(45), null);
  assert.equal(daysLate(null), null);
});

test("committees are short-named, with the full names kept for hover", () => {
  assert.equal(committeeShort("HSQJ", "House Select Subcommittee to Investigate the Remaining Questions Surrounding January 6, 2021"), "Jan. 6 select subcommittee");
  assert.equal(committeeShort("HSBA", "Financial Services"), "Financial Services");
  assert.equal(committeeShort("HSWM", "House Committee on Ways and Means"), "Ways and Means");
  assert.equal(committeeShort("HSSY", "Science, Space, and Technology"), "Science and Space");
  const line = committeesLine([{ code: "HSBA", name: "Financial Services" }, { code: "HSBA16", name: "Financial Services: Capital Markets" }, { code: "HSWM", name: "Ways and Means" }]);
  assert.equal(line.short, "Financial Services, Ways and Means");
  assert.equal(line.full, "Financial Services; Ways and Means");
  const s = emptySplit();
  s.own = 120;
  s.spouse = 80;
  s.managed = 1200;
  assert.equal(splitLine(s), "member's own 120 · spouse 80 · managed account 1,200");
  assert.equal(splitLine(emptySplit()), "–");
});

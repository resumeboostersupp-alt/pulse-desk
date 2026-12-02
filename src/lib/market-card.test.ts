// The simple card says only what the registered tests allow, in every state and for every kind of market.
// Build spec: research/levels-and-card-2026-12-02.md, "THE SIMPLE CARD: BUILD SPEC" (section 6, the wording guard).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { cardLines, holdLine, levelClassOf, levelsLine, moveLine, testedAbout, text, verdictPill, waitLine, GROUPS, NINE, type CardInput, type CardLine, type CardMarket, type PortfolioLike, type RangesLike, type FundRangesLike } from "./market-card.ts";
import { classFacts, type IssuedRange } from "./ranges.ts";
import { rangeCalibration as rc } from "./range-calibration-results.ts";
import { stockFundRange as sfr } from "./stock-fund-range-results.ts";
import { stockRanges } from "./stock-ranges-results.ts";
import { levelsFill } from "./levels-fill-results.ts";
import { levelsWait } from "./levels-wait-results.ts";
import { matchedRisk } from "./matched-risk-results.ts";
import { afterOutLine } from "./sell-tests.ts";
import { verdictFor, type RegisterEntry } from "./test-ledger.ts";
import type { FundRange } from "./stock-ranges-live.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const register = (JSON.parse(readFileSync(`${root}research/register.json`, "utf8")) as { entries: RegisterEntry[] }).entries;

const mk = (id: string, kind: CardMarket["kind"], symbol = id): CardMarket => ({ id, symbol, name: id, kind });
const MARKETS: Record<string, CardMarket> = {
  TLT: mk("TLT", "equity"), IEF: mk("IEF", "equity"), GLD: mk("GLD", "equity"), DBC: mk("DBC", "equity"),
  SPY: mk("SPY", "equity"), IWM: mk("IWM", "equity"), VNQ: mk("VNQ", "equity"), EFA: mk("EFA", "equity"), EEM: mk("EEM", "equity"),
  AAPL: mk("AAPL", "equity"), MSFT: mk("MSFT", "equity"), SMALL: mk("GME", "equity"), QQQ: mk("QQQ", "equity"),
  BTC: mk("BTC-USD", "crypto", "BTC"), SOL: mk("SOL-USD", "crypto", "SOL"),
  EURUSD: mk("EURUSD", "fx", "EUR/USD"), AUDUSD: mk("AUDUSD", "fx", "AUD/USD"),
  CL: mk("CL=F", "futures", "CL"), GSPC: mk("^GSPC", "equity"),
};

const fund = (symbol: string, price: number, up: boolean | null, exit: number | null) => ({ symbol, price, up, line: exit, exit, checkOn: "2026-12-31" });
const PORT: PortfolioLike = {
  asOf: "2026-12-01",
  funds: [fund("TLT", 92, true, 90), fund("IEF", 95, true, 96), fund("SPY", 600, false, 610), fund("EFA", 100, false, 104), fund("GLD", 300, true, 250), fund("DBC", 22, null, null), fund("IWM", 220, true, 200), fund("VNQ", 90, false, 91), fund("EEM", 50, true, 45)],
};
const issuedOf = (series: string, h: 0 | 1) => rc.site.markets.find((m) => m.series === series)!.horizons[h].issued as unknown as IssuedRange;
const RANGES: RangesLike = {
  classes: classFacts(rc),
  markets: [
    { yahoo: "TLT", horizons: [{ horizon: "week", issued: issuedOf("TLT", 0) }] },
    { yahoo: "GLD", horizons: [{ horizon: "week", issued: issuedOf("GLD", 0) }] },
    { yahoo: "EURUSD=X", horizons: [{ horizon: "week", issued: issuedOf("EURUSD=X", 0) }, { horizon: "month", issued: issuedOf("EURUSD=X", 1) }] },
  ],
};
const efaRow = sfr.site.markets.find((m) => m.symbol === "EFA")!;
const efaRange = (payout = 0): FundRange => ({
  originDate: efaRow.originDate, targetWeek: efaRow.targetWeek, targetFriday: "2026-12-04", rows: 5, closeAtOrigin: efaRow.closeAtOrigin,
  ewmaDailyVariance: efaRow.ewmaDailyVariance, swingLog5d: efaRow.swingLog5d, label: efaRow.label as FundRange["label"],
  ranges: efaRow.ranges as FundRange["ranges"], payouts: payout ? [{ date: "2026-12-02", amount: payout }] : [], payoutTotal: payout,
});
const FUND_RANGES: FundRangesLike = { markets: [{ symbol: "EFA", issued: efaRange() }, { symbol: "EEM", issued: null }] };
const input = (m: CardMarket, over: Partial<CardInput> = {}): CardInput => ({ market: m, today: "2026-12-02", held: false, portfolio: PORT, ranges: RANGES, fundRanges: FUND_RANGES, ...over });

/** Every state of every line, for every market: loaded, loading, failed, stale, held. */
function everyLine(): CardLine[] {
  const out: CardLine[] = [];
  for (const m of Object.values(MARKETS)) {
    for (const over of [{}, { held: true }, { portfolio: undefined, ranges: undefined, fundRanges: undefined }, { portfolio: null, ranges: null, fundRanges: null }, { today: "2026-12-20" }, { fundRanges: { markets: [{ symbol: "EFA", issued: efaRange(0.42) }] } }, { ranges: { classes: classFacts(rc), markets: [] } }]) {
      out.push(...cardLines(input(m, over)));
    }
  }
  return out;
}
const face = (l: CardLine) => [text(l.answer), ...l.caption, l.pill?.text ?? "", l.chip ?? ""].join(" ");

test("the four questions, in order, one line each", () => {
  const lines = cardLines(input(MARKETS.TLT));
  assert.deepEqual(lines.map((l) => l.id), ["hold", "move", "levels", "wait"]);
  assert.deepEqual(lines.map((l) => l.q), ["Hold or not?", "How far might it move this week?", "Where could a buy or sell order sit?", "What does waiting cost?"]);
});

test("wording guard: the site's own words never give advice or a direction", () => {
  const banned = /\b(should|will|buy now|sell now|recommend|expected to|likely to (rise|fall)|most likely|which way it will|better to|don't wait|good price|buy here|sell here|target|stop)\b/i;
  for (const l of everyLine()) {
    // sellCall's own rule-reading lines and the registered afterOutLine are the rule's words, kept word for word.
    const own = [text(l.answer), ...l.caption.filter((c) => c !== afterOutLine("SPY")), l.pill?.text ?? "", l.chip ?? ""].join(" ");
    assert.doesNotMatch(own, banned, `${l.id} ${l.state}: ${own}`);
    // "buy" and "sell" only in the question labels and in "No tested rule says when to buy or sell X."
    assert.doesNotMatch(own.replace(/No tested rule says when to buy or sell \S+\./, ""), /\b(buy|sell)\b/i, `${l.id} ${l.state}: ${own}`);
    assert.doesNotMatch(face(l), /calibrated across asset classes|odds hold|tested and held|scaled to this week's expected swing|has traded within the next 5 trading days/i);
  }
});

test("line 1: the ten-month rule's reading, in every state", () => {
  const chip = matchedRisk.pass !== true ? "Same as a smaller stock holding" : null;
  const tlt = holdLine(input(MARKETS.TLT));
  assert.equal(tlt.state, "in");
  assert.deepEqual(tlt.pill, { tone: "up", text: "Rule: in" });
  assert.equal(text(tlt.answer), "Ten-month rule: in. It stays in if the December 31 close is above about 90.00.");
  assert.equal(tlt.chip, chip);
  assert.ok(tlt.evidence.some((e) => e.kind === "link" && e.go === "works"));
  const ief = holdLine(input(MARKETS.IEF));
  assert.equal(ief.state, "watch");
  assert.equal(text(ief.answer), "Ten-month rule: in until the December 31 check. Today is 1.0% below about 96.00, the level that check uses.");
  const spy = holdLine(input(MARKETS.SPY));
  assert.equal(spy.state, "out");
  assert.deepEqual(spy.pill, { tone: "muted", text: "Rule: out" }, "out is muted, never red");
  assert.equal(text(spy.answer), "Ten-month rule: out, in cash. It comes back in if the December 31 close is above about 610.00.");
  // On an out reading a stock fund carries the registered afterOutLine sentence; a bond fund never does.
  if (afterOutLine("SPY")) assert.ok(spy.caption.includes(afterOutLine("SPY")!));
  assert.equal(holdLine(input(MARKETS.DBC)).state, "too-new");
  assert.equal(text(holdLine(input(MARKETS.DBC)).answer), "Too little history to read the ten-month rule for DBC.");
  const loading = holdLine(input(MARKETS.TLT, { portfolio: undefined }));
  assert.equal(loading.status, "loading");
  assert.equal(text(loading.answer), "Reading the ten-month rule…");
  const failed = holdLine(input(MARKETS.TLT, { portfolio: null }));
  assert.equal(failed.status, "error");
  assert.equal(text(failed.answer), "Fund prices did not load, so the ten-month rule cannot be read just now.");
  assert.deepEqual(failed.caption, ["The refresh button at the top tries again."]);
  const stale = holdLine(input(MARKETS.TLT, { today: "2026-12-20" }));
  assert.equal(stale.state, "in-stale");
  assert.match(text(stale.answer), /^As of the 2026-12-01 close: Ten-month rule: in\./);
  assert.ok(stale.caption.includes("Prices may be out of date."));
  // Not one of the nine: no loading, at once.
  for (const [m, cap] of [[MARKETS.AAPL, "Every stock-picking rule tried here failed once failed companies were counted."], [MARKETS.BTC, "Patterns, trend rules and macro states were tested for direction; none held up."], [MARKETS.CL, "Patterns, trend rules and macro states were tested for direction; none held up."]] as const) {
    const l = holdLine(input(m, { portfolio: undefined }));
    assert.equal(l.state, "none");
    assert.equal(text(l.answer), `No tested rule says when to buy or sell ${m.symbol}.`);
    assert.deepEqual(l.caption, [cap]);
  }
  // The face never uses the price paid (it has no such input), and the nine are the nine.
  assert.deepEqual([...NINE], ["SPY", "IWM", "EFA", "EEM", "VNQ", "TLT", "IEF", "GLD", "DBC"]);
});

test("line 2: a range only where its test passed, by the registered sentences", () => {
  // Bond and commodity funds and the three pairs: register 2026-12-02-range-calibration.
  const tlt = moveLine(input(MARKETS.TLT));
  assert.equal(tlt.state, "shown");
  const want = issuedOf("TLT", 0);
  assert.match(text(tlt.answer), new RegExp(`^80-in-100 range for .+: \\$${want.ranges[1][3].toFixed(2)} to \\$${want.ranges[1][4].toFixed(2).replace(".", "\\.")} \\(value including payouts\\), issued .+\\.$`));
  assert.match(tlt.caption[0], /^This is how far it may move, not which way\. Ranges like this held \d+ in 100 on bond funds history this forecast never scored \(\d{4}-\d{4}\)\.$/);
  // The tails go behind the tap (owner decision 1).
  assert.ok(tlt.evidence.some((e) => e.kind === "text" && /^It ended below the range \d+ in 100 times and above it \d+ in 100\.$/.test(e.text)));
  assert.ok(!tlt.caption.join(" ").includes("ended below"));
  const eur = moveLine(input(MARKETS.EURUSD));
  assert.equal(eur.state, "shown");
  assert.match(eur.caption[0], /Width not shown to beat a constant range\.$/);
  assert.match(text(eur.answer), /\(price\)/);
  assert.equal(moveLine(input(MARKETS.TLT, { ranges: undefined })).state, "loading");
  assert.equal(text(moveLine(input(MARKETS.TLT, { ranges: undefined })).answer), "Reading this week's range…");
  assert.equal(text(moveLine(input(MARKETS.TLT, { ranges: null })).answer), "This week's range did not load.");
  assert.equal(text(moveLine(input(MARKETS.GLD, { ranges: { classes: classFacts(rc), markets: [] } })).answer), "This week's range could not be issued: the price history did not load or is out of date.");

  // Foreign stock funds: the repair passed; the registered card wording, filled from the live origin.
  const efa = moveLine(input(MARKETS.EFA));
  assert.equal(efa.state, "shown");
  const w = sfr.site.classes.find((c) => c.cls === "foreign-stock-funds")!.wording;
  const filled = w.card.replace("<date>", "4 Dec 2026").replace("$A", `$${efaRow.ranges[1][3].toFixed(2)}`).replace("$B", `$${efaRow.ranges[1][4].toFixed(2)}`);
  assert.equal(`${text(efa.answer)} ${efa.caption[0]}`, filled);
  assert.ok(efa.evidence.some((e) => e.kind === "text" && e.text === w.edges), "the edges line travels with the range");
  assert.ok(efa.evidence.some((e) => e.kind === "text" && e.text === w.payoutUnknown));
  assert.ok(efa.evidence.some((e) => e.kind === "text" && e.text.includes(sfr.site.classes[1].armLabel)), "the seen-status label travels with the evidence");
  const paid = moveLine(input(MARKETS.EFA, { fundRanges: { markets: [{ symbol: "EFA", issued: efaRange(0.42) }] } }));
  assert.ok(paid.caption.includes("Lowered by this week's $0.42 payout."));
  assert.ok(text(paid.answer).includes(`$${(efaRow.ranges[1][3] - 0.42).toFixed(2)}`));
  assert.equal(moveLine(input(MARKETS.EEM)).state, "not-issued");
  assert.equal(moveLine(input(MARKETS.EFA, { fundRanges: undefined })).status, "loading");
  assert.equal(moveLine(input(MARKETS.EFA, { fundRanges: null })).status, "error");

  // US stock funds: no range, the registered kill sentence; never a range even though the file computes one.
  for (const m of [MARKETS.SPY, MARKETS.IWM, MARKETS.VNQ]) {
    const l = moveLine(input(m));
    assert.equal(l.state, "not-calibrated");
    assert.equal(text(l.answer), "No range shown.");
    assert.deepEqual(l.caption, [sfr.site.classes[0].wording.card]);
    assert.doesNotMatch(face(l), /\$\d/);
  }
  // Single stocks: the registered kill sentence, for any stock.
  for (const m of [MARKETS.AAPL, MARKETS.SMALL, MARKETS.QQQ]) assert.deepEqual(moveLine(input(m)).caption, [stockRanges.site.wording.card]);
  assert.equal(moveLine(input(MARKETS.BTC)).state, "too-few");
  assert.equal(moveLine(input(MARKETS.BTC)).caption[0], "Weekly, crypto: too little clean history to test; no range shown.");
  assert.equal(moveLine(input(MARKETS.SOL)).caption[0], "No weekly range was tested for this coin. For Bitcoin and Ether there was too little clean history to test.");
  assert.equal(moveLine(input(MARKETS.AUDUSD)).caption[0], "Weekly ranges were tested on EURUSD, JPY, GBPUSD; this pair was not in that test.");
  assert.equal(moveLine(input(MARKETS.CL)).caption[0], "No weekly range was tested for futures contracts.");
  // Never "most likely between", never up or down colours (no tone but accent and muted).
  for (const l of everyLine().filter((x) => x.id === "move")) {
    assert.doesNotMatch(face(l), /most likely|calibrated across/i);
    assert.ok(!l.pill || l.pill.tone === "accent" || l.pill.tone === "muted");
  }
});

test("line 3: no price level and no odds anywhere, by the registered sentences", () => {
  // No class held as stated; if one ever does, the card must first be taught to build its levels (and this fails).
  assert.ok(levelsFill.classes.every((c) => c.verdict !== "holds as stated"));
  const classes: Array<[CardMarket, string]> = [[MARKETS.AAPL, "single-stocks"], [MARKETS.SPY, "us-stock-funds"], [MARKETS.EFA, "foreign-stock-funds"], [MARKETS.TLT, "bond-funds"], [MARKETS.GLD, "commodity-funds"], [MARKETS.EURUSD, "currencies"], [MARKETS.GSPC, "us-index-long"]];
  for (const [m, cls] of classes) {
    assert.equal(levelClassOf(m), cls);
    const l = levelsLine(input(m));
    assert.equal(l.state, "too-few");
    assert.equal(text(l.answer), "No price levels shown.");
    assert.deepEqual(l.caption, [levelsFill.site.sentences.find((s) => s.kind === cls)!.line]);
    assert.deepEqual(l.caption, ["Not enough clean history to test odds."]);
  }
  for (const m of [MARKETS.BTC, MARKETS.SOL, MARKETS.AUDUSD, MARKETS.CL]) {
    assert.equal(levelClassOf(m), null);
    assert.deepEqual(levelsLine(input(m)).caption, ["Odds untested for this market."]);
  }
  for (const m of [MARKETS.SMALL, MARKETS.QQQ]) assert.deepEqual(levelsLine(input(m)).caption, ["Odds untested for this stock."]);
  for (const l of everyLine().filter((x) => x.id === "levels")) {
    const all = [face(l), ...l.evidence.map((e) => (e.kind === "text" ? e.text : ""))].join(" ");
    // No odds, no fill rate, no price: the exam rates belong on the research page only.
    assert.doesNotMatch(all, /\d+\s*(in 100|%)|\$\d/, `${l.state}: ${all}`);
    assert.doesNotMatch(all.replace(/Register entry/g, ""), /fill odds scored|odds scored|when scored|\bentry\b/i);
  }
});

test("line 4: the registered wait sentence at the 50 level, verbatim, beside the levels", () => {
  const want: Record<string, [string, string]> = {
    "single-stocks": ["Waiting for a lower price made no clear difference on average (within about 0.16%).", "Waiting for a higher price made no clear difference on average (within about 0.22%)."],
    "us-stock-funds": ["Waiting for a lower price came out about the same on average (within about 0.10%).", "Waiting for a higher price made no clear difference on average (within about 0.20%)."],
    "foreign-stock-funds": ["Waiting for a lower price made no clear difference on average (within about 0.15%).", "Waiting for a higher price made no clear difference on average (within about 0.22%)."],
    "bond-funds": ["Waiting for a lower price came out about the same on average (within about 0.08%).", "Waiting for a higher price made no clear difference on average (within about 0.12%)."],
    "commodity-funds": ["Waiting for a lower price made no clear difference on average (within about 0.18%).", "Waiting for a higher price made no clear difference on average (within about 0.17%)."],
    currencies: ["Waiting for a lower price came out about the same on average (within about 0.06%).", "Waiting for a higher price came out about the same on average (within about 0.08%)."],
  };
  const of: Record<string, CardMarket> = { "single-stocks": MARKETS.MSFT, "us-stock-funds": MARKETS.IWM, "foreign-stock-funds": MARKETS.EEM, "bond-funds": MARKETS.IEF, "commodity-funds": MARKETS.DBC, currencies: MARKETS.EURUSD };
  for (const [cls, [buy, sell]] of Object.entries(want)) {
    const a = waitLine(input(of[cls]));
    assert.equal(text(a.answer), buy, cls);
    assert.deepEqual(a.pill, { tone: "muted", text: "No clear difference" });
    assert.equal(text(waitLine(input(of[cls], { held: true })).answer), sell, `${cls} held`);
  }
  // The bond-funds sell 75 cell ("waiting saved") goes in the details only, with both cost readings.
  const bond = waitLine(input(MARKETS.TLT, { held: true }));
  const detail = bond.evidence.find((e) => e.kind === "text" && /sell above the price at the 75-in-100 level/.test(e.text));
  assert.ok(detail && detail.kind === "text");
  assert.match(detail.text, /no clear difference with no trading cost/);
  assert.match(detail.text, /waiting saved at double the stated cost/);
  assert.ok(levelsWait.classes[3].cells[5].verdictAtCost.length === 3);
  // Not on the card's face anywhere, and never a figure like the withdrawn 0.3%.
  for (const l of everyLine().filter((x) => x.id === "wait")) {
    assert.doesNotMatch(face(l), /waiting (costs|saves|saved)|\b0\.3\d?%|buy now|direction/i);
    assert.doesNotMatch(l.evidence.map((e) => (e.kind === "text" ? e.text : "")).join(" "), /\b0\.3\d?%/);
  }
  // ^GSPC, coins, futures, other pairs and small stocks: not tested.
  for (const m of [MARKETS.GSPC, MARKETS.BTC, MARKETS.SOL, MARKETS.AUDUSD, MARKETS.CL, MARKETS.SMALL]) assert.equal(text(waitLine(input(m)).answer), "Not tested for this kind of market.");
  // The single-stock sentence is limited to large US companies.
  assert.match(waitLine(input(MARKETS.AAPL)).caption[0], /^Tested on large US companies/);
});

test("the tested fold: grouped, in order, the earlier check last, and every register row settles in the ledger", async () => {
  for (const m of Object.values(MARKETS)) {
    const rows = testedAbout(m, { held: true });
    assert.equal(rows[rows.length - 1].id, "earlier-levels-check");
    assert.equal(rows[rows.length - 1].pill?.text, "Not registered");
    const order = rows.slice(0, -1).map((r) => GROUPS.indexOf(r.group));
    assert.deepEqual(order, [...order].sort((a, b) => a - b), `${m.id} groups in order`);
    assert.ok(rows.some((r) => r.id === levelsFill.registerId) && rows.some((r) => r.id === levelsWait.registerId), `${m.id} lists the levels tests`);
    for (const r of rows) {
      assert.doesNotMatch([r.asked, ...r.found, r.here ?? ""].join(" "), /\bwill\b|buy now|recommend/i, r.id);
      if (!r.ledgerId) continue;
      const out = await verdictFor(r.ledgerId, register);
      assert.notEqual(out.verdict, "see results file", `${m.id}: ${r.ledgerId} does not settle`);
      assert.ok(verdictPill(out.verdict).text.length > 0);
    }
  }
  const tlt = testedAbout(MARKETS.TLT, { held: true });
  assert.ok(tlt.some((r) => r.id === "2026-12-01-derisking-matched-risk"));
  assert.ok(tlt.some((r) => r.id === "2026-12-02-portfolio-comovement"));
  assert.ok(!testedAbout(MARKETS.TLT).some((r) => r.id === "2026-12-02-portfolio-comovement"), "the co-movement test shows for holdings only");
  assert.ok(testedAbout(MARKETS.EFA).some((r) => r.id === sfr.registerId));
  assert.ok(testedAbout(MARKETS.AAPL).some((r) => r.id === "strongest-tenth" && r.pill?.text));
  assert.ok(testedAbout(MARKETS.CL).some((r) => r.id === "futures-none"));
  // The chart's old 1.5x / 2.2x caveats moved to the pullback row, word for word in substance.
  const pull = tlt.find((r) => r.id === "2026-11-30-pullback-corrected")!;
  assert.ok(pull.found.some((f) => /did not replicate, so they are not prices to aim at/.test(f)));
  assert.ok(pull.found.some((f) => /not a price target/.test(f)));
});

test("the ledger maps the four new tests to their results files", async () => {
  assert.equal((await verdictFor("2026-12-02-levels-fill-odds", register)).verdict, "too few to tell");
  assert.equal((await verdictFor("2026-12-02-stock-weekly-ranges", register)).verdict, "did not pass");
  const repair = await verdictFor("2026-12-02-stock-fund-range-repair", register);
  assert.equal(repair.verdict, "passed in part");
  assert.deepEqual(repair.parts?.passed.map((p) => p.startsWith("Foreign stock funds")), [true]);
  const wait = await verdictFor("2026-12-02-levels-wait-or-now", register);
  assert.equal(wait.verdict, "passed in part");
  assert.equal(wait.parts?.passed.length, 1);
  assert.match(wait.parts!.passed[0], /^Bond funds, sell at 75 in 100/);
});

test("the tested fold: a test scored class by class shows THIS market's verdict, never another class's pass", () => {
  const pill = (m: CardMarket, id: string) => testedAbout(m).find((r) => r.id === id);
  // The waiting test called one direction (bond funds, selling at the 75 level), so its overall ledger verdict is
  // "passed in part"; a stock's card must show the stock class's own result.
  const wait = pill(MARKETS.AAPL, "2026-12-02-levels-wait-or-now");
  assert.deepEqual([wait?.pill?.text, wait?.pass], ["No clear difference", false]);
  // The repaired fund range passed for foreign stock funds only.
  assert.deepEqual([pill(MARKETS.SPY, "2026-12-02-stock-fund-range-repair")?.pill?.text, pill(MARKETS.EFA, "2026-12-02-stock-fund-range-repair")?.pill?.text], ["Did not pass", "Passed"]);
  // Ranges: calibrated for bond funds, too few for Bitcoin, and a pair outside the test borrows nothing.
  assert.equal(pill(MARKETS.TLT, "2026-12-02-range-calibration")?.pill?.text, "Passed");
  assert.equal(pill(MARKETS.BTC, "2026-12-02-range-calibration")?.pill?.text, "Too few to tell");
  for (const id of ["2026-12-02-range-calibration", "2026-12-02-swing-size-forecast"]) {
    const r = pill(MARKETS.AUDUSD, id);
    assert.deepEqual([r?.pill?.text, r?.pass], ["Not tested here", false]);
    assert.equal(pill(MARKETS.SOL, id)?.pill?.text, "Not tested here");
  }
  // A market outside the levels tests says so on both rows.
  for (const id of ["2026-12-02-levels-fill-odds", "2026-12-02-levels-wait-or-now"]) assert.equal(pill(MARKETS.BTC, id)?.pill?.text, "Not tested here");
  // Nothing on a stock, a coin or an untested pair counts as passed in the fold's count.
  for (const m of [MARKETS.AAPL, MARKETS.SOL, MARKETS.AUDUSD, MARKETS.CL]) assert.equal(testedAbout(m).filter((r) => r.pill && r.pass).length, 0, m.symbol);
});

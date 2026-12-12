// The specific big-trades table: each rule and formatter on hand-made rows.
//   node --experimental-strip-types --test src/lib/options-flow-detail.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { flagReasons, likelyTypes, needsOf, sortValue, spreadSide, summaryLine, TYPE_RULES, unitPrice, type DetailRow, type PrintMatch } from "./options-flow-detail.ts";
import { FLOW_RULE } from "./options-flow.ts";

const row = (o: Partial<DetailRow> = {}): DetailRow => ({ type: "C", strike: 110, expiry: "2027-01-15", volume: 4210, openInterest: 1180, premium: 4210 * 2.5 * 100, priceFrom: "mid", otm: 0.1, daysLeft: 39, iv: 0.45, spot: 100, flags: ["vol-oi", "whale"], ...o });
const match = (o: Partial<PrintMatch> = {}): PrintMatch => ({ ownMean: null, share: null, excluded: null, why: null, last: null, bid: null, ask: null, ...o });

test("why flagged carries the numbers, and each flag keeps its threshold in the hover text", () => {
  const rs = flagReasons(row(), null, null);
  assert.equal(rs[0].text, "4,210 contracts vs 1,180 open interest (3.6x)");
  assert.match(rs[0].title, new RegExp(`at least ${FLOW_RULE.volOi}x .* at least ${FLOW_RULE.volOiMinVolume} contracts`));
  assert.equal(rs[1].text, "premium $1.1M (4,210 x $2.50 mid), whale size");
  assert.match(rs[1].title, /\$250k or more; \$1\.0M or more is "whale"/);
  assert.equal(flagReasons(row({ openInterest: 0 }), null, null)[0].text, "4,210 contracts vs 0 open interest (none open before today)");
});

test("burst, own-average, share and expiry reasons", () => {
  const rs = flagReasons(row({ flags: ["short-burst"], daysLeft: 4, areaMean: 210 }), match({ ownMean: 233, share: null }), 11_000);
  assert.deepEqual(
    rs.map((r) => r.text),
    ["20.0x the nearby strikes' average (210), expires in 4 days", "18.1x this contract's usual daily volume", "38% of the stock's option volume today"],
  );
  assert.match(rs[0].title, new RegExp(`${FLOW_RULE.shortDays} days or fewer`));
  // Expiry shows as context when the burst flag did not already say it.
  assert.ok(flagReasons(row({ daysLeft: 3 }), null, null).some((r) => r.text === "expires in 3 days"));
  // The matching print's share wins over the stock total.
  assert.ok(flagReasons(row(), match({ share: 0.5 }), 1e9).some((r) => r.text === "50% of the stock's option volume today"));
});

test("where it traded: at/near/mid/near/at, and no quote with the reason", () => {
  assert.equal(spreadSide({ last: 2.6, bid: 2.4, ask: 2.6 }).label, "at ask");
  assert.equal(spreadSide({ last: 2.6, bid: 2.4, ask: 2.6 }).bought, true);
  assert.equal(spreadSide({ last: 2.564, bid: 2.4, ask: 2.6 }).label, "near ask (82% of spread)");
  assert.equal(spreadSide({ last: 2.502, bid: 2.4, ask: 2.6 }).label, "mid (51%)");
  assert.equal(spreadSide({ last: 2.42, bid: 2.4, ask: 2.6 }).label, "near bid (10% of spread)");
  assert.equal(spreadSide({ last: 2.4, bid: 2.4, ask: 2.6 }).label, "at bid");
  assert.equal(spreadSide({ last: 2.5, bid: 2.4, ask: 2.6 }).bought, false, "only the ask earns bought-side likely");
  const none = spreadSide({ last: null, bid: 1, ask: 2 });
  assert.equal(none.label, "no quote at the time");
  assert.match(none.title, /No last trade/);
  assert.match(spreadSide({ last: 2, bid: null, ask: 2.1 }).title, /no two-sided bid and ask/);
  assert.match(spreadSide({ last: 2.6, bid: 2.4, ask: 2.6 }).title, /no trade tape/);
});

test("what it needs: breakeven, move needed, and the priced move from our IV", () => {
  const n = needsOf(row(), 100, null)!;
  assert.equal(unitPrice(row()), 2.5);
  assert.equal(n.breakeven, 112.5);
  assert.ok(Math.abs(n.need - 0.125) < 1e-9);
  assert.ok(Math.abs(n.implied! - 0.45 * Math.sqrt(39 / 365)) < 1e-9);
  assert.equal(n.text, "needs +12.5% by Jan 15; options price ±14.7% by then");
  const put = needsOf(row({ type: "P", strike: 95, otm: 0.05 }), 100, null)!;
  assert.equal(put.breakeven, 92.5);
  assert.match(put.text, /^needs −7\.5% by Jan 15/);
  // No contract IV: the stock's 30-day IV is used and the hover says so.
  const s = needsOf(row({ iv: null }), 100, 0.3)!;
  assert.equal(s.ivFrom, "stock");
  assert.match(s.title, /30-day implied volatility/);
  assert.match(needsOf(row({ strike: 90 }), 100, null)!.text, /^already past breakeven/);
  assert.equal(needsOf(row({ premium: null }), 100, null), null);
  // The live price is used when there is one, else the price at read.
  assert.ok(Math.abs(needsOf(row(), null, null)!.need - 0.125) < 1e-9);
});

test("likely type: deep in the money, options2's exclusions, closing, long-dated, else no rule", () => {
  assert.equal(likelyTypes(row({ otm: -0.486 }), null, null)[0].label, "Stock substitute / financing, not a directional bet");
  assert.equal(likelyTypes(row({ otm: -0.05 }), null, 0.9)[0].label, "Stock substitute / financing, not a directional bet", "delta beyond the rule");
  assert.equal(likelyTypes(row({ otm: -0.05 }), null, 0.8)[0].label, "No rule matched");
  assert.equal(likelyTypes(row(), match({ excluded: "spread", why: "w" }), null)[0].label, "Likely spread leg");
  assert.equal(likelyTypes(row(), match({ excluded: "closing" }), null)[0].label, "Likely closing or roll");
  assert.equal(likelyTypes(row(), match({ excluded: "dividend" }), null)[0].label, "Dividend play");
  assert.equal(likelyTypes(row({ confirmation: "likely closed/rolled" }), null, null)[0].label, "Closing");
  const leaps = likelyTypes(row({ daysLeft: 774, otm: -0.983 }), null, null).map((t) => t.label);
  assert.deepEqual(leaps, ["Stock substitute / financing, not a directional bet", "Long-dated"]);
  assert.equal(likelyTypes(row({ daysLeft: TYPE_RULES.leapsDays }), null, null)[0].directional, true, "365 days is not long-dated");
});

test("one plain line per row for a phone, and the sorts", () => {
  const r = row();
  const line = summaryLine({ symbol: "SNDK", r, side: spreadSide({ last: 2.6, bid: 2.4, ask: 2.6 }), needs: needsOf(r, 100, null), types: likelyTypes(r, null, null) });
  assert.equal(line, "SNDK $110 call Jan 15: 4,210 contracts, $1.1M, at ask; needs +12.5% by Jan 15; options price ±14.7% by then.");
  const deep = row({ otm: -0.5, daysLeft: 400 });
  assert.match(summaryLine({ symbol: "X", r: deep, side: spreadSide({}), needs: null, types: likelyTypes(deep, null, null) }), /no quote at the time; stock substitute \/ financing, not a directional bet, long-dated\.$/);
  assert.ok(sortValue("premium", row({ premium: 2e6 }), null) < sortValue("premium", row({ premium: 1e6 }), null));
  assert.ok(sortValue("ratio", row({ openInterest: 100 }), null) < sortValue("ratio", row({ openInterest: 1000 }), null));
  assert.ok(sortValue("days", row({ daysLeft: 2 }), null) < sortValue("days", row({ daysLeft: 20 }), null));
});

// dataaudit W4 (2026-12-12): a print flagged on an earlier day read "2851% of the stock's option volume today".
import { volumeShare } from "./options-flow-detail.ts";
test("a contract's share of its stock's option volume is never above 100%", () => {
  assert.equal(volumeShare(4210, null, 11_000), 4210 / 11_000);
  assert.equal(volumeShare(4210, null, 148), null, "the total is another day's: no share");
  assert.equal(volumeShare(4210, 28.51, null), null);
  assert.equal(volumeShare(4210, null, null), null);
  assert.ok(!flagReasons(row(), null, 148).some((r) => /of the stock's option volume/.test(r.text)));
  assert.ok(flagReasons(row(), null, 11_000).some((r) => /^38% of the stock's option volume today$/.test(r.text)));
});

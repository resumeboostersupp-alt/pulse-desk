// sig25 part 1: the seventy tests sig24 called "not a fair test", each with what stored data can do about it now, and how
// likely the new tests are to see a lead of 1, 2 or 3 points. Written before any result; reads no price and no result.
//   node --experimental-strip-types scripts/sig25-list.mjs <out dir of the noise readings>    writes research/sig25/list.json
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { registerPs } from "./sig21.mjs";
import { studentTail } from "../src/lib/buytest/bench.ts";
import { normCdf } from "../src/lib/multiple-testing.ts";
import { BATCH_ID, CELLS } from "../src/lib/sig25/batch.ts";

const here = (p) => fileURLToPath(new URL(p, import.meta.url)), read = (p) => JSON.parse(readFileSync(here(p), "utf8"));
export const WORDS = {
  "asked again": "In this batch",
  answered: "A later, fairer test here has answered it",
  "no data": "The data a fair test needs is not stored",
  "no new days": "Every stored day or case is used, or there are too few; only time, or a live record, can answer",
  "live record": "A live record is already asking it; starting over would throw its days away",
  "another round": "Belongs to another round that is planned or running",
  "not a profit": "Asks how large, not whether it pays; no BUY could come of it",
};
const no = (state, why, change) => ({ state, why, change });
const NONE = "Nothing on a page rests on it";
export const READ = {
  "2026-11-30-fund-entry-exit": no("answered", "pullback-corrected asked the dip part again on far more days and it did not pass", NONE),
  "2026-11-30-pullback-repeat": no("answered", "Withdrawn; pullback-corrected replaced it", NONE),
  "2026-12-01-volshare-episodes": no("no new days", "Needs more large falls. sig21 asked the rule month by month on commodity, currency and bond funds; this batch asks it on stocks", "The rule itself is asked on stocks here"),
  "2026-12-01-deep-break-exit": no("no new days", "One large break in a half; the stored market histories are used", NONE),
  "2026-12-01-trend-age": { state: "asked again", cells: ["AGE"], why: "Thirty industries move together. Thousands of single stocks do so less, and none was used", change: "Whether a stock page may say that an old uptrend is a worse, or no worse, time to buy than a new one" },
  "2026-12-01-ten-month-fresh-markets": no("no new days", "The country markets and their years are used", NONE),
  "2026-12-01-century-trend-yearly": no("no new days", "Yearly figures give one case a year; the century is used", NONE),
  "2026-12-02-xasset-swing-within": no("answered", "Version 2 passed on fresh markets", NONE),
  "2026-12-02-xasset-flip-recal": no("answered", "Version 2 was run", NONE),
  "2026-12-02-levels-fill-odds": no("not a profit", "How often a waiting price is reached; seven classes had too few", NONE),
  "2026-12-02-earnings-week-swing": no("answered", "rise3 had checked report days and showed the size of moves after them", NONE),
  "2026-12-02-polymarket-onchain-atlas": no("no data", "The source stopped answering", NONE),
  "2026-12-02-bet-price-range": no("another round", "The bet rounds own prices of bets (kpm, algo)", NONE),
  "2026-12-02-model-stock-portfolio": no("no data", "Owning past winners is the rule missing failures flatter most. It needs lists of stocks as they stood; the store holds today's companies", "The Portfolio page already says it did not pass"),
  "2026-12-02-entry-after-earnings-gap": no("answered", "rise3: 96,609 results days 2012 to 2026, with rises and falls at the open as groups of their own; none held up", NONE),
  "2026-12-02-exploder-exit-rules": { state: "asked again", cells: ["STOP", "BRACKET"], why: "Seven separate stretches; ten earlier years of checked highs and lows are now stored. The score that picked its stocks needs volume, so the tenth with the widest swings stands in", change: "Whether a page may say that a fixed way out helps, hurts or does nothing on wild stocks" },
  "2026-12-06-explosive-h1-days-to-cover": no("answered", "The long record with failed companies failed (published signals). Short reports are stored for the used years only", NONE),
  "2026-12-06-explosive-h5-gap-rvol-daily": no("no data", "Rests on volume against usual; stored volume did not pass its check", NONE),
  "2026-12-06-explosive-h6-max-effect": { state: "asked again", cells: ["MAX"], why: "28 separate stretches; needs closes only, and 2012 to 2021 was never used", change: "The Explosive tab's warning about stocks that just jumped: tested, or not" },
  "2026-12-06-explosive-h8-crypto-flush-history": no("live record", "22 cases; its forward record runs", NONE),
  "2026-12-07-after-hours-to-open-history": no("no data", "After-hours prices are not stored for more years", NONE),
  "2026-12-07-sources-worldbank-fx": no("no new days", "One case a year", NONE),
  "2026-12-07-sources-owid-commodities": no("no new days", "One case a year", NONE),
  "2026-12-07-pead-history": no("answered", "The long record with failed companies failed, and rise3 found nothing on 15 years of results days", NONE),
  "2026-12-07-congress-clusters-history": no("no new days", "Disclosures are stored from 2022 and all are used", "The Congress page already says copying has not beaten the market"),
  "2026-12-07-congress-fast-filers-history": no("no new days", "Disclosures are stored from 2022 and all are used", "The Congress page already says copying has not beaten the market"),
  "2026-12-07-congress-member-persistence-history": no("no new days", "Disclosures are stored from 2022 and all are used", "The Congress page already says copying has not beaten the market"),
  "2026-12-07-combined-regime-history": no("not a profit", "Asks when a chance of a big move is better, on days of short reports; those days are used", NONE),
  "2026-12-07-history-crypto-weekend": no("no data", "Dead coins are not stored", NONE),
  "2026-12-07-explosive-direction-trend-agree-history": no("no data", "Coins and futures: dead coins and prices by contract are not stored", NONE),
  "2026-12-08-sig-02-industry-momentum": no("no new days", "sig24 read it again with a sound check: 0.14% a month since 2006 (t 0.6), nothing on real sector funds. The years are used; other countries' industries are not stored", "A new live record could be opened later; history cannot earn more"),
  "2026-12-08-sig-03-coin-xs-momentum": no("no data", "Dead coins are not stored", NONE),
  "2026-12-08-sig-04-crypto-carry-crash": no("no data", "Two coins", NONE),
  "2026-12-08-sig-17-fx-carry": no("no data", "Interest really paid overnight, and more than nine currencies, are not stored", NONE),
  "2026-12-08-m4-vol-forecast-history": no("not a profit", "A forecast of the size of moves", NONE),
  "2026-12-08-explosive4-coins-vs-implied-history": no("not a profit", "Two coins; the size of moves", NONE),
  "2026-12-08-sw2-families-history": { state: "asked again", cells: ["BOUNCE", "STRONG"], why: "24 stretches or fewer. Two of its nine families need no volume: oversold with a reversal bar, and the strongest stocks of the strongest sectors. The other seven read volume, short sales or report days, or are a dip in an uptrend, which has had a fair test", change: "The Swing page's 'watching' lines for these two" },
  "2026-12-08-sw2-flagship-history": no("no data", "Rests on money flow by volume and on report days known beforehand", NONE),
  "2026-12-08-sw2-checklist-history": no("no data", "Several of its points are volume readings", NONE),
  "2026-12-08-sw2-ensemble-history": no("live record", "Its forward record runs; many of its 58 readings need volume", "Its page already says untested ranking"),
  "2026-12-13-catalysts4-after-the-news": no("answered", "rise4: seven kinds of company news since 2019, none held up", NONE),
  "2026-12-19-catboll-squeeze-volume-break-history": no("no data", "Rests on volume; without it the break upward had a fair test and failed", NONE),
  "2026-12-19-sources2-onchain-history": no("no data", "Two coins", NONE),
  "2026-12-14-learn1-wl-model-history": no("live record", "The winners and losers model has its forward record", "The band already says not a proven edge"),
  "2026-12-19-learn1-wl-challenger-a1-history": no("live record", "A version of the same model, dropped", "The band already says not a proven edge"),
  "2026-12-19-learn1-wl-challenger-a2-history": no("live record", "The model behind the laggard list; its forward record runs. The longest history gives 19% at best", "The band already says not a proven edge"),
  "2026-12-19-learn2-a2-rerun-fixed-export": no("live record", "The same model on repaired prices", "The band already says not a proven edge"),
  "2026-12-20-bets7-history-v2-backtest": no("another round", "Bets: too few trades; the bet rounds own it", NONE),
  "2026-12-20-learn3-asset-trend": no("no data", "Futures prices by contract for 20 or more markets are not stored", NONE),
  "2026-12-20-bets8-history-v3-backtest": no("another round", "Bets: its forward record runs", NONE),
  "2026-12-20-learn5-wl-refit-repaired-history": no("live record", "Wrong prices in its rows; the model's forward record runs", "The band already says not a proven edge"),
  "2026-12-21-learn6-signal-inputs-challenger": no("live record", "A version of the same model, dropped", "The band already says not a proven edge"),
  "2026-12-21-learn7-quality-value-challenger": no("live record", "A version of the same model, dropped", "The band already says not a proven edge"),
  "2026-12-21-learn8-edge-scan": no("answered", "Its best cell, after new shares are offered, was asked again by rise4 and did not hold up", NONE),
  "2026-12-22-ratings5-edge-family": no("live record", "Likely laggards: the live record runs, as the owner was advised to let it", "The laggard list, by its live record"),
  "2026-12-22-sentiment5-btc-fund-flows-history": no("no new days", "The funds are two years old", NONE),
  "2026-12-23-models8-bet-pick-pooled-held-out": no("another round", "Eight days; bets", NONE),
  "2026-12-23-models8-bet-pick-recalibrated-held-out": no("another round", "Eight days; bets", NONE),
  "2026-12-23-models8-btc15-recalibrated-held-out": no("another round", "Eight days; its forward record runs", NONE),
  "2026-12-23-weak1-stance-fast-entry-history": no("live record", "Nine events; its forward record runs", NONE),
  "2026-12-27-buys4-no-call-history": no("another round", "The market line of the stock BUY is sig26's own question", "The stock BUY's market line"),
  "2026-12-28-models11-previous-season-2024-read": no("no new days", "One season", NONE),
  "2026-12-28-models11-props-role-change-history": no("live record", "Seven weeks; the role records run forward", NONE),
  "2026-12-28-buys5-filing-day-shift": no("no new days", "Late filers: every stored year since 2013 is used. History can only earn a live test, and the filings round beside this one owns filings", "A line about late filers, after a live record"),
  "2026-12-28-bp13-own-chance-after-fees-history": no("another round", "27 and 17 days; bets", NONE),
  "2026-12-28-algo15-which-contracts-mispriced-history": no("another round", "Bets", NONE),
  "2026-12-29-algo18-own-college-rating-history": no("no new days", "Ten days; one season", NONE),
  "2026-12-30-sig22-pages-buy-coins-history": no("no data", "Dead coins are not stored; the bench's part for coins was compared on made-up cases only", "The coin BUY is already shown as not passed"),
  "2026-12-30-sig22-pages-buy-commodities-history": no("no data", "Prices by contract are not stored; the bench's part for commodities was compared on made-up cases only", "The commodity BUY is already shown as not passed"),
  "2026-12-30-sig22-coin-cells-batch": no("no data", "Dead coins are not stored", NONE),
};
export const OWN = { id: "2026-12-29-sig21-empty-cells-batch", why: "Own less when it swings more: the one kind never run on single stocks, or on large, mid-size and small companies apart. Added to the seventy by the program", cells: ["VM1", "VML", "VMM", "VMS"], change: "Whether a stock page may say that owning less in wild months has paid" };

/** The old test's error, moved to the new count of separate stretches; none where sig24 had no figure. */
const OLD = { AGE: ["2026-12-01-trend-age", null], STOP: ["2026-12-02-exploder-exit-rules", 105 * 21 / 60], BRACKET: ["2026-12-02-exploder-exit-rules", 105 * 21 / 60], MAX: ["2026-12-06-explosive-h6-max-effect", 107], STRONG: ["2026-12-08-sw2-families-history", 107], BOUNCE: ["2026-12-08-sw2-families-history", 107 * 2.1] };
const tFor = (p, v) => { let lo = 0, hi = 60; for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2; if (studentTail(m, v) > p) lo = m; else hi = m; } return lo; };
const chance = (edge, error, line) => Math.round(1000 * (1 - normCdf(line - edge / error))) / 1000;

export async function build(dir) {
  const verdicts = read("../research/sig24/verdicts.json").rows, unfair = verdicts.filter((r) => r.call === "not a fair test"), at = new Map(verdicts.map((r) => [r.id, r]));
  const m = (await registerPs(read("../research/register.json").entries.filter((e) => e.id !== BATCH_ID))).length + CELLS.length;
  const cells = Object.fromEntries(CELLS.map((id) => {
    const n = JSON.parse(readFileSync(`${dir}/noise-${id}.json`, "utf8")), e = n.errors.filter((x) => x > 0).sort((p, q) => p - q), lot = e[e.length >> 1], o = OLD[id], b = o && at.get(o[0])?.best, scaled = b && o[1] ? (b.smallestSeen / 2.8016) * Math.sqrt(b.stretches / o[1]) : null;
    const error = Math.max(1.5 * lot, scaled ?? 0), line = tFor((id === "AGE" ? 0.025 : 0.05) / m, n.degrees);
    const see = (x) => ({ "twice its error": chance(x, error, 2), "and the correction": chance(x, error, line) });
    return [id, { calls: n.calls, days: n.days, degrees: n.degrees, errorByLot: lot, errorFromOldTest: scaled, planned: error, tNeeded: line, points: id.startsWith("VM") ? { "0.25": see(0.0025), "0.5": see(0.005), "1": see(0.01), "2": see(0.02), "3": see(0.03) } : { "1": see(0.01), "2": see(0.02), "3": see(0.03) } }];
  }));
  const rows = unfair.map((r) => { const x = READ[r.id]; if (!x) throw new Error(`no reading of ${r.id}`); const se = r.best ? r.best.smallestSeen / 2.8016 : null; return { id: r.id, ledger: r.ledger, unfair: r.why, state: x.state, now: x.why, couldChange: x.change, cells: x.cells ?? null, oldTestSaw: se ? { sessions: r.best.sessions, "1": chance(0.01, se, 1.96), "2": chance(0.02, se, 1.96), "3": chance(0.03, se, 1.96) } : null }; });
  if (Object.keys(READ).length !== unfair.length) throw new Error("a reading without its test");
  return { words: WORDS, tried: m, cells, added: OWN, rows };
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const x = await build(process.argv[2]);
  writeFileSync(here("../research/sig25/list.json"), `${JSON.stringify(x, (_k, v) => (typeof v === "number" && !Number.isInteger(v) ? Number(v.toPrecision(4)) : v), 1)}\n`);
  const n = {}; for (const r of x.rows) n[r.state] = (n[r.state] ?? 0) + 1;
  console.log(x.rows.length, n, x.tried); for (const [k, c] of Object.entries(x.cells)) console.log(k, c.calls, c.days, `err ${(100 * c.planned).toFixed(2)} need t ${c.tNeeded.toFixed(1)}`, JSON.stringify(c.points));
}

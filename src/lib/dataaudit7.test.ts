// dataaudit7 (fourth data audit, 2026-12-14): every test here was run on the dataaudit6 head first and failed there.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { addressWrite } from "./url-state.ts";

test("A1: Back to a page whose address carries its own filters does not push (Forward survives)", () => {
  // options/unusual: the sub-tab wrote its filter; the desk's rebuilt address lacks it. Same page: no write.
  assert.equal(addressWrite("?tab=options&v=unusual&side=calls", "?tab=options&v=unusual"), "none");
  // markets:coin: the rebuilt address adds the coin's name; same market: no write.
  assert.equal(addressWrite("?tab=markets&s=BTC-USD&k=crypto", "?tab=markets&s=BTC-USD&k=crypto&sym=BTC&n=Bitcoin"), "none");
  assert.equal(addressWrite("?s=AAPL", "?tab=markets&s=AAPL&k=equity"), "none");
  // Another page or another market is a new entry.
  assert.equal(addressWrite("?tab=options&v=unusual", "?tab=glossary"), "push");
  assert.equal(addressWrite("?tab=markets&s=AAPL&k=equity", "?tab=markets&s=MSFT&k=equity"), "push");
  assert.equal(addressWrite("", "?tab=options"), "push");
  assert.equal(addressWrite("?tab=options", ""), "push");
});

test("A1: the desk pushes a history entry only through addressWrite", () => {
  const src = readFileSync(new URL("../components/desk.tsx", import.meta.url), "utf8");
  const pushes = src.split("window.history.pushState(").length - 1;
  assert.equal(pushes, 1);
  const at = src.indexOf("window.history.pushState(");
  assert.match(src.slice(Math.max(0, at - 300), at), /addressWrite\(/);
});

import { plainDeal, type DealRow } from "./smalldeals/deals-view.ts";

const deal = (over: Partial<DealRow>): DealRow => ({
  accession: "0000000001-26-000001", symbol: "ACME", filed: "2026-12-11", cls: "financing", confidence: "firm", counterparty: null,
  partnerSymbol: null, house: null, agentHouse: null, size: 5e6, sizeUpTo: false, dilution: null, vsMarket: -0.2,
  perks: [], cons: [], claim: false, priorClose: 1.25, priorCloseDay: "2026-12-10", ...over,
} as unknown as DealRow);

test("A2: the deal card names the day and price of 'the last close before the news', and says when it is days before the filing", () => {
  const now = Date.parse("2026-12-13T00:00:00Z");
  const near = plainDeal(deal({}), now).means;
  assert.match(near, /20% below the last close before the news \(\$1\.25 on Thu Dec 10\)\./);
  // dataaudit6 left open: the stored close can be several sessions before the filing (a thin stock that did not trade).
  const far = plainDeal(deal({ priorCloseDay: "2026-11-30" }), now).means;
  assert.match(far, /below the last close before the news \(\$1\.25 on Mon Nov 30, 11 days before the filing\)\./);
  // No day stored: the price alone, never a made-up day.
  const noDay = plainDeal(deal({ priorCloseDay: null }), now).means;
  assert.match(noDay, /the last close before the news \(\$1\.25\)\./);
});

import * as mp from "./model-portfolio.ts";

test("A3: the model portfolio's 'a year' says it is the average month x 12, not compounded (registered scorer kept)", () => {
  // The registered scorer (register 2026-12-02-model-stock-portfolio, rule 13) is unchanged: 12 x the mean month.
  assert.ok(Math.abs(mp.curve([0.1, -0.1]).yearly - 0) < 1e-12);
  const words = (mp as Record<string, unknown>).yearlyBasisHeadline as ((h: string) => string) | undefined;
  assert.equal(typeof words, "function");
  const h = "The 20-stock rule returned 29.6% a year after costs, 2001 to 2026, against 18.4% for owning every stock.";
  assert.equal(words!(h), "The 20-stock rule returned 29.6% a year after costs (the average month × 12, not compounded), 2001 to 2026, against 18.4% for owning every stock.");
  assert.equal(words!(words!(h)), words!(h), "said once");
  const src = readFileSync(new URL("../components/model-portfolio.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(src, /\{(first|history)\.headline\}/, "headlines go through yearlyBasisHeadline");
  assert.doesNotMatch(src, />A year: rule \/ every stock</, "the table head names the basis");
  assert.match(src, /Return: \{pc\(run\.whole\.portfolio\.yearly\)\} a year after costs \(\{YEARLY_BASIS\}\)/);
});

test("A3b: other pages whose 'a year' is the same 12 x mean-month arithmetic say so (Picks, Picks history tiles, Trend)", () => {
  const read = (f: string) => readFileSync(new URL(f, import.meta.url), "utf8");
  assert.match(read("../components/picks.tsx"), /returned \{signedPct\(h\.list\.yearly\)\} a year after costs \(\{YEARLY_BASIS\}\)/);
  const tiles = read("../components/picks-history.tsx");
  assert.doesNotMatch(tiles, /\["A year, after costs"/);
  assert.doesNotMatch(tiles, /\["A year, no cost"/);
  assert.match(read("../components/desk.tsx"), /returned \{pc\(scored\.trend\.yearly\)\} a year \(\{YEARLY_BASIS\}\)/);
});

import * as splitAfter from "./split-after.ts";

test("A4: shipped congress history rows are split-adjusted from the record's own price day (dataaudit6 left open)", () => {
  const rowReadDay = (splitAfter as Record<string, unknown>).rowReadDay as ((src: "store" | "record", col: string | null, priced: string | null, recordPricesTo: string | null) => string | null) | undefined;
  assert.equal(typeof rowReadDay, "function");
  // A record row has no read time of its own; its closes are from series that ended on the record's pricesTo day.
  assert.equal(rowReadDay!("record", null, null, "2026-12-02"), "2026-12-02");
  assert.equal(rowReadDay!("record", null, null, null), null);
  // A stored row keeps dataaudit6 G2's rule (the column's own time, else priced_at), in New York days.
  assert.equal(rowReadDay!("store", "2026-12-01T15:00:00Z", "2026-12-20T15:00:00Z", "2026-12-02"), "2026-12-01");
  assert.equal(rowReadDay!("store", null, "2026-12-20T03:00:00Z", null), "2026-12-19");
  // A 2-for-1 on 12-10 halves a record row's trade close; one before the record's day does not.
  const f = splitAfter.splitFactorAfter([{ day: "2026-12-10", factor: 2 }, { day: "2025-06-02", factor: 4 }], rowReadDay!("record", null, null, "2026-12-02"), "2026-12-14");
  assert.equal(f, 2);
  const src = readFileSync(new URL("./congress-trades.server.ts", import.meta.url), "utf8");
  assert.doesNotMatch(src, /source === "store" && ticker \? splitFactorAfter/, "record rows are adjusted too");
});

test("A5: the signed-zero sweep's leftovers (dataaudit5 D9 missed four) write no '-0.00%', '-0.0 pts' or '-0 bp'", () => {
  const read = (f: string) => readFileSync(new URL(f, import.meta.url), "utf8");
  assert.doesNotMatch(read("../components/news-by-ticker.tsx"), /\$\{mv\.pct > 0 \? "\+" : ""\}\$\{mv\.pct\.toFixed\(2\)\}/);
  assert.doesNotMatch(read("../components/exploder-forward.tsx"), /\$\{\(x \* 100\)\.toFixed\(1\)\} pts/);
  assert.doesNotMatch(read("./coin-drivers.ts"), /\$\{i\.tnx30 > 0 \? "\+" : ""\}\$\{\(i\.tnx30 \* 100\)\.toFixed\(0\)\} bp/);
  assert.doesNotMatch(read("./coin-drivers.ts"), /up\"\} \$\{Math\.abs\(i\.tnx30 \* 100\)\.toFixed\(0\)\} basis points/);
});

import { checkPageText } from "./accuracy-dom.ts";

test("R1: the standing check's page-text rules catch a regression of rounds 5-7 (units, dilution, the close's day, plus zero, the yearly basis)", () => {
  const now = Date.parse("2026-12-14T15:00:00Z");
  const rules = (t: string) => checkPageText(t, now).map((f) => `${f.rule}:${f.severity}`);
  // dataaudit6 G8: dollars written as millions.
  assert.deepEqual(rules("US bitcoin fund flows −$1234000000M"), ["dom-units:fail"]);
  assert.deepEqual(rules("US bitcoin fund flows −$1,234M"), []);
  // dataaudit6 G11: dilution measured on a share count dated after the deal.
  assert.deepEqual(rules("New shares add 1,000% to the shares there were before."), ["dom-dilution:warn"]);
  assert.deepEqual(rules("New shares add 20% to the shares there were before."), []);
  // dataaudit7 A2: the close a deal price is compared with names its price and day.
  assert.deepEqual(rules("The price is 20% below the last close before the news."), ["dom-close-day:warn"]);
  assert.deepEqual(rules("The price is 20% below the last close before the news ($1.25 on Thu Dec 10)."), []);
  // dataaudit5 D9: a figure that rounds to zero carries no sign (the minus was caught; the plus was not).
  assert.deepEqual(rules("Day +0.0%"), ["dom-plus-zero:warn"]);
  assert.deepEqual(rules("Day +0.04%"), []);
  // dataaudit7 A3: an arithmetic "a year after costs" says it is not compounded.
  assert.deepEqual(rules("The 20-stock rule returned 29.6% a year after costs, 2001 to 2026."), ["dom-yearly-basis:warn"]);
  assert.deepEqual(rules("returned 29.6% a year after costs (the average month × 12, not compounded)"), []);
  assert.deepEqual(rules("12.1% a year after costs, compounded"), []);
});

import { checkAnswer } from "./accuracy-check.ts";

test("R2: the standing check re-derives a coin's coding trend and refuses one from a capped count (dataaudit6 G9)", () => {
  const now = Date.parse("2026-12-14T15:00:00Z");
  const rules = (v: unknown) => checkAnswer(v, now).map((f) => `${f.rule}:${f.severity}`);
  const coin = { coin: "ETH", commits12: 2600, commitsPrior12: 2200, peopleFloor: false, trend: 2600 / 2200 - 1 };
  assert.deepEqual(rules([coin]), []);
  assert.deepEqual(rules([{ ...coin, trend: -0.09 }]), ["dev-trend:fail"]);
  assert.deepEqual(rules([{ ...coin, commits12: 2000, peopleFloor: true, trend: 2000 / 2200 - 1 }]), ["dev-trend:fail"]);
  assert.deepEqual(rules([{ ...coin, commits12: 2000, peopleFloor: true, trend: null }]), []);
  const tally: Record<string, number> = {};
  checkAnswer([coin], now, tally);
  assert.equal(tally["dev-trend"], 1, "counted, so a page with no coins cannot pass on nothing unseen");
});

import { foreignNote } from "./short-interest.ts";

test("B1: a foreign filer is not claimed to be 'listed at home abroad' (break of dataaudit6 G4: PDD files a 20-F and trades only in the US)", () => {
  const note = foreignNote(true)!;
  assert.doesNotMatch(note, /^Listed at home abroad/);
  assert.match(note, /foreign company/);
  assert.match(note, /if it has one/);
  const src = readFileSync(new URL("../components/short-interest.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(src, /US venues only \(listed at home abroad\)/);
});

import { toneOfText } from "../components/ui/format.ts";

test("R3: round-4 fixes that had no test keep one: M5 (challenge gap needs a yardstick above 0), M6 (header tone from the written change)", () => {
  const ch = readFileSync(new URL("../components/challenge.tsx", import.meta.url), "utf8");
  assert.match(ch, /bench == null \|\| !\(bench > 0\) \|\| !Number\.isFinite\(value\)\) return null;/);
  // M6: a change written as 0.00% is neither up nor down.
  assert.equal(toneOfText("0.00%"), "text-muted");
  assert.equal(toneOfText("+0.01%"), "text-up");
  assert.equal(toneOfText("−0.01%"), "text-down");
  const hdr = readFileSync(new URL("../components/ticker-header.tsx", import.meta.url), "utf8");
  assert.match(hdr, /toneOfText\(shown\)/);
  // B2 (found writing R3): the challenge's "The test" line said "0.00% behind" for a gap that rounds to zero.
  assert.match(ch, /gapText === "0\.00" \? "level with"/);
});

import { parseBlsExtras } from "./outside/macro-sweep.ts";

test("C1: Economy 'Change on year' for a rate is in points (was a % of a rate, hidden as '–'); a missing year-ago month is named", () => {
  const xs = parseBlsExtras(JSON.parse(readFileSync(new URL("./__fixtures__/free-feeds/sweep-bls-v1.json", import.meta.url), "utf8")))!;
  const by = (id: string) => xs.find((x) => x.id === id)! as (typeof xs)[number] & { yearAgoMissing?: string | null };
  // Quits rate 2.1% (Oct 2026); the fixture's Oct 2025 is 1.9%: +0.2 pts, not "+10.5%".
  const quits = by("JTS000000000000000QUR");
  assert.equal(quits.yoy, Math.round((quits.value - 1.9) * 10) / 10);
  assert.equal(by("PRS85006092").yoy, Math.round((3.6 - 4.5) * 10) / 10);
  // Import prices: BLS published no October 2025 figure (the 2025 shutdown), so there is no change on the year, and the row says which month is missing.
  assert.equal(by("EIUIR").yoy, null);
  assert.equal(by("EIUIR").yearAgoMissing, "October 2025");
  const src = readFileSync(new URL("../components/free-sweep.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(src, /x\.unit === "%" \? "–" : signed\(x\.yoy, 1, "%"\)/);
});

test("R4: round-5 fixes with no test keep one: D7 (strategic market value says when no price moved it), D8 (fx 20-day vol on full days); B3: the 60-day figure beside it is on full days too", () => {
  const st = readFileSync(new URL("../components/strategic.tsx", import.meta.url), "utf8");
  assert.match(st, /", not moved since \(no price now\)"/);
  const fx = readFileSync(new URL("../components/fx-extra.tsx", import.meta.url), "utf8");
  assert.match(fx, /r\.closed && r\.closedVol20 != null \? r\.closedVol20 : r\.vol20/);
  // B3 (found writing R4): the 60-day figure in the same cell still held today's unfinished bar.
  assert.match(fx, /r\.closed && r\.closedVol60 != null \? r\.closedVol60 : r\.vol60/);
  const srv = readFileSync(new URL("./tab-extras.server.ts", import.meta.url), "utf8");
  assert.match(srv, /closedVol60: full \? realizedVol\(full, 60, kind\) : null/);
});

test("B4: a currency's market page ('What moves this') gives realised vol on full days, like the Currencies table (B3)", () => {
  const src = readFileSync(new URL("../components/macro-markets.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(src, /20-day \{ok\(row\.vol20\) \? `\$\{\(row\.vol20 \* 100\)/);
  assert.match(src, /row\.closed && ok\(row\.closedVol20\) \? row\.closedVol20 : row\.vol20/);
  assert.match(src, /row\.closed && ok\(row\.closedVol60\) \? row\.closedVol60 : row\.vol60/);
});

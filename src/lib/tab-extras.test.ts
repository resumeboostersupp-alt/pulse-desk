// The Futures and Currencies tabs' extra sections, with fake readers: no network.
//   node --experimental-strip-types --test src/lib/tab-extras.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { cftcKey, changesFrom, cotLine, futuresGroup, pairOf, parseCboeCloses, rateGap, yieldCards, pctText, levelText, rateDateWords, emptyRowNote, type Close } from "./tab-extras.ts";
import { forgetTabExtras, loadFuturesExtra, loadFxExtra, yahooCloses } from "./tab-extras.server.ts";

const DAY = 86400_000;
const NOW = Date.parse("2026-12-05T15:00:00Z");
/** A year and a bit of daily closes rising 0.1% a day, last one yesterday. */
const series = (start = 100, days = 400): Close[] => Array.from({ length: days }, (_, i) => ({ t: NOW - DAY - (days - 1 - i) * DAY, c: start * Math.pow(1.001, i) }));

test("changes over a day, week, month and year, and the 52-week place", () => {
  const c = changesFrom(series());
  assert.ok(Math.abs((c.d1 ?? 0) - 0.001) < 1e-9);
  assert.ok(Math.abs((c.w1 ?? 0) - (Math.pow(1.001, 7) - 1)) < 1e-9);
  assert.ok(Math.abs((c.m1 ?? 0) - (Math.pow(1.001, 30) - 1)) < 1e-9);
  assert.ok(Math.abs((c.y1 ?? 0) - (Math.pow(1.001, 365) - 1)) < 1e-9);
  assert.equal(c.place52, 1);
});

test("a short history leaves the long periods and the range empty, never a guess", () => {
  const c = changesFrom(series(50, 20));
  assert.notEqual(c.w1, null);
  assert.equal(c.m1, null);
  assert.equal(c.y1, null);
  assert.equal(c.place52, null);
  assert.equal(pctText(c.y1), "–");
  const none = changesFrom([]);
  assert.equal(none.price, null);
  assert.equal(levelText(none.price), "–");
  // Junk closes are dropped.
  assert.equal(changesFrom([{ t: NaN, c: 1 }, { t: NOW, c: -3 }]).price, null);
});

test("groups, CFTC keys and pairs", () => {
  assert.equal(futuresGroup("GC=F"), "Metals");
  assert.equal(futuresGroup("ES=F"), "Stock indexes");
  assert.equal(futuresGroup("ZW=F"), "Grains and oilseeds");
  assert.equal(futuresGroup("XYZ=F"), "Other");
  assert.equal(cftcKey("GC=F", "futures"), "GC");
  assert.equal(cftcKey("EURUSD=X", "fx"), "EUR");
  assert.equal(cftcKey("JPY=X", "fx"), "JPY");
  assert.equal(cftcKey("EURJPY=X", "fx"), "EURJPY"); // a cross: no CFTC market
  assert.equal(futuresGroup("6E=F"), "Currencies");
  assert.deepEqual(pairOf("JPY=X"), { base: "USD", quote: "JPY" });
  assert.deepEqual(pairOf("GBPUSD=X"), { base: "GBP", quote: "USD" });
});

test("rate gap: first currency's rate less the second's; a missing rate is named", () => {
  const rates = { USD: { ccy: "USD", bank: "Fed", rate: 3.625, label: "", date: "2026-12-04", source: "", url: "" }, EUR: { ccy: "EUR", bank: "ECB", rate: 2, label: "", date: "2026-12-04", source: "", url: "" } } as const;
  assert.equal(rateGap("EURUSD=X", rates)?.gap, -1.625);
  const yen = rateGap("JPY=X", rates);
  assert.equal(yen?.gap, null);
  assert.deepEqual(yen?.missing, ["JPY"]);
});

test("CFTC line: net and change on the week before; a far older report is not 'last week'", () => {
  const w = (date: string, net: number) => ({ date, largeSpecNet: net, openInterest: 1000, netShareOfOpenInterest: net / 1000 });
  const l = cotLine("gold futures", [w("2026-11-18", 100), w("2026-11-25", 140), w("2026-12-02", 120)]);
  assert.equal(l?.net, 120);
  assert.equal(l?.change, -20);
  assert.equal(cotLine("x", [w("2026-09-01", 10), w("2026-12-02", 20)])?.change, null);
  assert.equal(cotLine("x", []), null);
});

test("VIX file and yield cards", () => {
  const csv = "DATE,OPEN,HIGH,LOW,CLOSE\n12/03/2026,15,16,14,15.5\n12/04/2026,15.5,17,15,16.2\n";
  const closes = parseCboeCloses(csv);
  assert.equal(closes.length, 2);
  assert.equal(closes[1].c, 16.2);
  assert.deepEqual(parseCboeCloses("<html>"), []);
  const rows = Array.from({ length: 30 }, (_, i) => ({ date: `2026-11-${String(i + 1).padStart(2, "0")}`, values: { "10": 4 + i / 100 } }));
  const cards = yieldCards(rows);
  assert.equal(cards.length, 1);
  assert.equal(cards[0].tenor, "10");
  assert.equal(cards[0].week, 0.05);
  assert.equal(cards[0].month, 0.21);
});

test("Yahoo chart answer to closes", () => {
  assert.deepEqual(yahooCloses({ chart: { result: [{ timestamp: [1, 2, 3], indicators: { quote: [{ close: [10, null, 12] }] } }] } }), [{ t: 1000, c: 10 }, { t: 3000, c: 12 }]);
  assert.equal(yahooCloses({}), null);
});

test("futures batch from fake readers: rows from the board's own list, CFTC where it maps, yields and VIX", async () => {
  forgetTabExtras();
  const asked: string[] = [];
  const out = await loadFuturesExtra(
    { items: [{ id: "GC=F", symbol: "GC=F", name: "Gold", feed: "GC=F" }, { id: "HG=F", symbol: "HG=F", name: "Copper", feed: "HG=F" }, { id: "bad", symbol: "bad", name: "x", feed: "https://evil" }] },
    {
      now: () => NOW,
      closes: async (feed) => (asked.push(feed), series()),
      cot: async () => [
        { date: "2026-11-25", largeSpecNet: 200, commercialNet: 0, openInterest: 1000, netShareOfOpenInterest: 0.2 },
        { date: "2026-12-02", largeSpecNet: 250, commercialNet: 0, openInterest: 1000, netShareOfOpenInterest: 0.25 },
      ],
      yields: async () => [{ date: "2026-12-03", values: { "2": 3.5, "10": 4.1 } }, { date: "2026-12-04", values: { "2": 3.52, "10": 4.12 } }],
      vixCsv: async () => "DATE,OPEN,HIGH,LOW,CLOSE\n12/03/2026,15,16,14,15.5\n12/04/2026,15.5,17,15,16.2\n",
    },
  );
  assert.deepEqual(asked, ["GC=F", "HG=F"]);
  assert.equal(out.rows.length, 2);
  assert.equal(out.rows[0].cot?.change, 50);
  assert.equal(out.rows[1].cot, null); // copper has no CFTC market in the site's table
  assert.equal(out.yields?.value.length, 2);
  assert.equal(out.vix?.value.changes.price, 16.2);
  assert.ok(out.pricesAt && out.cotAt);
  assert.doesNotMatch(JSON.stringify(out), /NaN|Invalid Date/);
});

test("prices are kept five minutes: a second ask within that reads nothing new", async () => {
  forgetTabExtras();
  let n = 0;
  const deps = { now: () => NOW, closes: async () => (n++, series()), cot: async () => [], yields: async () => [], vixCsv: async () => null };
  const items = [{ id: "CL=F", symbol: "CL=F", name: "Oil", feed: "CL=F" }];
  await loadFuturesExtra({ items }, deps);
  await loadFuturesExtra({ items }, { ...deps, now: () => NOW + 60_000 });
  assert.equal(n, 1);
  await loadFuturesExtra({ items }, { ...deps, now: () => NOW + 6 * 60_000 });
  assert.equal(n, 2);
});

test("currency batch: rates from the banks and the Fed, the gap per pair; a stale bank series is left out", async () => {
  forgetTabExtras();
  const out = await loadFxExtra(
    { items: [{ id: "EURUSD", symbol: "EUR", name: "Euro", feed: "EURUSD=X" }, { id: "USDCAD", symbol: "CAD", name: "Canadian dollar", feed: "USDCAD=X" }, { id: "USDJPY", symbol: "JPY", name: "Yen", feed: "JPY=X" }] },
    {
      now: () => NOW,
      closes: async () => series(1.1),
      cot: async () => [],
      bank: async (b) => (b === "ecb" ? { policy: [{ date: "2026-12-01", value: 2 }], overnight: [] } : b === "boc" ? { policy: [{ date: "2026-01-01", value: 2.25 }], overnight: [] } : null),
      fed: async () => ({ date: "2026-12-04", lo: 3.5, hi: 3.75 }),
      moreRates: async () => ({ CHF: { ccy: "CHF", bank: "Swiss National Bank", rate: 0, label: "SNB policy rate", date: "2026-11-27", source: "Swiss National Bank", url: "https://data.snb.ch/" } }),
    },
  );
  assert.equal(out.rates?.value.EUR?.rate, 2);
  assert.equal(out.rates?.value.CHF?.rate, 0);
  assert.match(out.rates?.value.USD?.source ?? "", /New York Fed/);
  assert.ok(out.rows.every((r) => r.vol20 != null && r.vol60 != null), "realized volatility on each row with a year of closes");
  assert.equal(out.rates?.value.CAD, undefined);
  assert.equal(out.rows[0].gap?.gap, -1.625);
  assert.equal(out.rows[1].gap?.gap, null);
  assert.deepEqual(out.rows[2].gap?.missing, ["JPY"]);
});

test("everything failing gives empty parts, never a throw", async () => {
  forgetTabExtras();
  const fail = async () => {
    throw new Error("down");
  };
  const f = await loadFuturesExtra({ items: [{ id: "GC=F", symbol: "GC=F", name: "Gold", feed: "GC=F" }] }, { now: () => NOW, closes: fail, cot: fail, yields: fail, vixCsv: fail });
  assert.equal(f.yields, null);
  assert.equal(f.vix, null);
  assert.deepEqual(f.missing, ["GC=F"]);
  const x = await loadFxExtra({ items: "nonsense" }, { now: () => NOW, closes: fail, cot: fail, bank: fail, fed: fail, moreRates: fail });
  assert.equal(x.rows.length, 0);
  assert.equal(x.rates, null);
});

// dataaudit W6 (2026-12-12): one basis per row; a daily bar far from the live price shows no change.
import { BAR_OFF_LIMIT, barBasis } from "./tab-extras.ts";
test("the context table keeps the bars' own changes, and holds them back when the bar disagrees with the live price", () => {
  const c = { price: 82.89, lastAt: 1, d1: 0.037, w1: 0.01, m1: 0.02, y1: 0.03, lo52: 80, hi52: 95, place52: 0.2, closes: 260 };
  assert.equal(barBasis(c, 83.1), c, "within 2%: the bars' own figures, untouched (never the list's change)");
  assert.equal(barBasis(c, null), c);
  const bnd = barBasis({ ...c, price: 1.2507 }, 1.2962);
  assert.deepEqual([bnd.d1, bnd.w1, bnd.m1, bnd.y1, bnd.barOff], [null, null, null, null, true]);
  assert.equal(bnd.price, 1.2507);
  assert.equal(BAR_OFF_LIMIT, 0.02);
});

// dataaudit M31 (2026-12-12): "EUR policy rate … as of Dec 12, 2026" (a Saturday, the read day of a daily level series).
test("a policy rate names the day it was set when the series shows it", () => {
  const day = (d: string) => d;
  assert.equal(rateDateWords({ bank: "European Central Bank", date: "2026-12-12", since: "2026-06-11" }, day), "European Central Bank, set 2026-06-11; in force 2026-12-12");
  assert.equal(rateDateWords({ bank: "Swiss National Bank", date: "2026-09-25", since: null }, day), "Swiss National Bank, as of 2026-09-25");
});

// dataaudit M17 (2026-12-12): a context row of dashes with no reason.
test("a context row with no figures says why", () => {
  const none = { price: null, closes: 0, d1: null, w1: null, m1: null, y1: null };
  assert.equal(emptyRowNote(none), "no daily closes stored for this market yet (the live list prices it)");
  assert.equal(emptyRowNote({ ...none, price: 4.1, closes: 1 }), "only 1 daily close stored, too few for a change");
  assert.equal(emptyRowNote({ ...none, price: 4.1, closes: 30, d1: 0.01 }), null);
  assert.equal(emptyRowNote({ ...none, barOff: true }), null);
});

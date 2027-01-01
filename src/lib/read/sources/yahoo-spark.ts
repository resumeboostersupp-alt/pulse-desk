import { parseSparkDaily } from "../../store/collect.server.ts";
import type { Row, Source } from "../card.ts";

const june = { spark: { result: [{ symbol: "EURUSD=X", response: [{ meta: { exchangeTimezoneName: "Europe/London" }, timestamp: [1749423600, 1749510000, 1749596400], indicators: { quote: [{ close: [1.14, null, 1.15] }] } }] }] } };

export const yahooSpark: Source = {
  card: {
    id: "yahoo-spark",
    publisher: "Yahoo Finance (an open answer, no written description of its own)",
    addresses: ["query1.finance.yahoo.com/v7/finance/spark"],
    measures: "the last price of each day (or few minutes) for up to 20 symbols at once",
    unit: "the currency the answer names",
    smallestStep: "a cent for a stock",
    time: { is: "seconds since 1970 of the moment the day's trading starts", zone: "the answer's own zone: New York, London for currencies, UTC for coins" },
    published: "while trading runs; the last one is unfinished until the close",
    corrected: "a split rewrites every older price, with no mark; a payout is never taken out (the answer has no adjusted row)",
    missing: "null at that place; a symbol it does not know is left out",
    description: { from: "our notes", where: "src/lib/day-listing.ts, src/lib/intraday.ts; zone and unit are in the answer" },
    reader: { file: "src/lib/store/collect.server.ts", names: ["parseSparkDaily"] },
    key: ["symbol", "day"],
    fields: [{ name: "close", is: "last price of the day, splits taken out, payouts left in" }],
    raws: [
      { file: "data/fixtures/live-now/yahoo-spark-1mo.json", real: true },
      { file: "src/lib/day-listing-fixtures/spark-2026-12-08.json", real: true },
      { file: null, real: false, note: "a currency in summer time", made: june },
    ],
    checked: { on: "2027-01-01", round: 1, verdict: "mended", says: "right for stocks, funds and coins; a currency's day would have been one early from 28 March 2027, when London's clocks change; the store's label said payouts were taken out and they are not" },
    open: [[7, "no true answer that holds a split is kept beside this card"]],
  },
  ours: (raw) => [...parseSparkDaily(raw)].flatMap(([symbol, rows]) => rows.map(([day, close]) => ({ symbol, day, close }))),
  second(raw) {
    const rows: Row[] = [];
    for (const s of (raw as typeof june).spark.result) {
      const r = s.response[0];
      // An answer saved without its zone is of US stocks (its own exchange code says so).
      const zone = r.meta.exchangeTimezoneName ?? "America/New_York";
      r.timestamp.forEach((t, i) => {
        const c = r.indicators.quote[0].close[i];
        if (c !== null) rows.push({ symbol: s.symbol, day: new Date(t * 1000).toLocaleDateString("sv-SE", { timeZone: zone }), close: c });
      });
    }
    return rows;
  },
};

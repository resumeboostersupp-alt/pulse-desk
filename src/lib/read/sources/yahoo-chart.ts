import { yahooDays } from "../../data-quality.ts";
import type { Row, Source } from "../card.ts";

const day = (sec: number, zone: string) => new Date(sec * 1000).toLocaleDateString("sv-SE", { timeZone: zone });

/** A made-up fortnight of a currency in June: its day starts at midnight in London, which is 23:00 the day before in UTC. */
const june = { chart: { result: [{ meta: { symbol: "EURUSD=X", exchangeTimezoneName: "Europe/London", gmtoffset: 3600 }, timestamp: [1749423600, 1749510000, 1749596400], indicators: { quote: [{ close: [1.14, null, 1.15], high: [1.15, null, 1.16], low: [1.13, null, 1.14], volume: [0, null, 0] }] } }] } };

export const yahooChart: Source = {
  card: {
    id: "yahoo-chart",
    publisher: "Yahoo Finance (an open answer, no written description of its own)",
    addresses: ["query1.finance.yahoo.com/v8/finance/chart/*"],
    measures: "one bar a day for one symbol: first, highest, lowest and last price and the shares traded",
    unit: "the currency the answer names; shares",
    smallestStep: "a cent for a stock, 0.0001 for most currencies; sent as a 32-bit number, so about seven figures hold",
    time: { is: "seconds since 1970 of the moment the day's trading starts, never of the close", zone: "the day is the one in the answer's own zone: New York, London for currencies, UTC for coins" },
    published: "while trading runs; the last bar is unfinished until the close",
    corrected: "a split rewrites every older bar; a payout rewrites only the separate adjusted row; no mark says so",
    missing: "null in every list at that place",
    description: { from: "our notes", where: "src/lib/price-quality.ts, src/lib/data-quality.ts; zone and unit are in the answer" },
    reader: { file: "src/lib/data-quality.ts", names: ["yahooDays"] },
    key: ["day"],
    fields: [{ name: "close", is: "last price of the day" }, { name: "high", is: "highest price; for currencies Yahoo's own high can lie a hair under its close, and ours is then the close", within: 0.0002 }, { name: "low", is: "lowest price, the same way", within: 0.0002 }],
    raws: [
      { file: "src/lib/data-quality-fixtures/yahoo-SPY-2026-12-06.json", real: true },
      { file: "src/lib/data-quality-fixtures/yahoo-EURUSD-2026-12-06.json", real: true },
      { file: "src/lib/data-quality-fixtures/yahoo-BTC-USD-2026-12-06.json", real: true },
      { file: null, real: false, note: "a currency in summer time, with a day that gave nothing", made: june },
    ],
    checked: { on: "2027-01-01", round: 1, verdict: "right", says: "the shared reader gives the same day, close, high and low on three true answers; other readers of this address cut the day out of UTC (round1.md)" },
    open: [[7, "no true answer that holds a split is kept beside this card"], [4, "a later rewrite shows only when two answers are compared"]],
  },
  ours: (raw) => yahooDays(raw).map((d) => ({ day: d.day, close: d.close, high: d.high ?? null, low: d.low ?? null })),
  second(raw) {
    const r = (raw as typeof june).chart.result[0];
    const q = r.indicators.quote[0] as Record<string, Array<number | null>>;
    const rows: Row[] = [];
    r.timestamp.forEach((t, i) => {
      if (q.close[i] === null) return;
      rows.push({ day: day(t, r.meta.exchangeTimezoneName), close: q.close[i], high: q.high?.[i] ?? null, low: q.low?.[i] ?? null });
    });
    return rows;
  },
};

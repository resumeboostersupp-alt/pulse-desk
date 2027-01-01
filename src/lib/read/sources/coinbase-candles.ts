import { parseCoinbaseCandles } from "../../intraday.ts";
import type { Row, Source } from "../card.ts";

export const coinbaseCandles: Source = {
  card: {
    id: "coinbase-candles",
    publisher: "Coinbase Exchange, its public candles",
    addresses: ["api.exchange.coinbase.com/products/*/candles", "api.exchange.coinbase.com/products/*-USD/candles"],
    measures: "for each slice of time: lowest, highest, first and last trade and the coins traded",
    unit: "dollars a coin; coins (not dollars)",
    smallestStep: "a cent for Bitcoin",
    time: { is: "seconds since 1970 of the START of the slice; the newest slice is unfinished", zone: "UTC" },
    published: "running; at most 300 slices an answer, newest first",
    corrected: "no",
    missing: "a slice without a trade has no row",
    description: { from: "our notes", where: "src/lib/intraday.ts; the order of the columns also follows from the answer: each slice starts where the one before it ended" },
    reader: { file: "src/lib/intraday.ts", names: ["parseCoinbaseCandles"] },
    key: ["at"],
    fields: [{ name: "first", is: "first trade" }, { name: "high", is: "highest" }, { name: "low", is: "lowest" }, { name: "last", is: "last trade" }, { name: "coins", is: "coins traded" }],
    raws: [{ file: "src/lib/__fixtures__/coin-flow/coinbase-candles-5m.json", real: true, note: "60 slices of five minutes" }],
    checked: { on: "2027-01-01", round: 1, verdict: "right", says: "all five figures of all 60 slices" },
    open: [[5, "a slice without a trade is a hole, which our reader leaves as one"]],
  },
  ours: (raw) => parseCoinbaseCandles(raw).bars.map((b): Row => ({ at: new Date(b.t).toISOString(), first: b.o ?? null, high: b.h ?? null, low: b.l ?? null, last: b.c, coins: b.v ?? null })),
  second(raw) {
    const rows = raw as number[][];
    // Which column is the first price and which the last is worked out, not taken on trust: a slice opens near the last
    // price of the one before it. Lowest and highest are the smallest and largest of the four prices.
    const off = (first: number, last: number) => rows.slice(0, -1).reduce((s, r, i) => s + Math.abs(r[first] - rows[i + 1][last]), 0);
    let best = [1, 2];
    for (let a = 1; a <= 4; a++) for (let b = 1; b <= 4; b++) if (a !== b && off(a, b) < off(best[0], best[1])) best = [a, b];
    return rows.map((r): Row => ({ at: new Date(r[0] * 1000).toISOString(), first: r[best[0]], high: Math.max(...r.slice(1, 5)), low: Math.min(...r.slice(1, 5)), last: r[best[1]], coins: r[5] }));
  },
};

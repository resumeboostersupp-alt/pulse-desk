import { parseKalshiTrades } from "../../bets-strategy.ts";
import type { Row, Source } from "../card.ts";

type Answer = { trades: Array<Record<string, string>>; cursor: string };
const made: Answer = { trades: [
  { trade_id: "b", ticker: "KXA-26DEC-1", yes_price_dollars: "0.4200", no_price_dollars: "0.5800", count_fp: "10.50", taker_side: "no", created_time: "2026-12-07T21:00:00.123Z" },
  { trade_id: "a", ticker: "KXA-26DEC-1", yes_price_dollars: "0.0400", no_price_dollars: "0.9600", count_fp: "3.00", taker_side: "yes", created_time: "2026-12-07T20:59:00Z" },
], cursor: "" };

export const kalshiTrades: Source = {
  card: {
    id: "kalshi-trades",
    publisher: "Kalshi, its public list of trades",
    addresses: ["api.elections.kalshi.com/trade-api/v2/markets/trades"],
    measures: "each trade in one market: price, contracts, which side the taker bought",
    unit: "dollars a contract as text, always the price of Yes; contracts as text",
    smallestStep: "0.01, on some markets 0.001; a hundredth of a contract",
    time: { is: "when the trade was made", zone: "UTC, written with Z" },
    published: "running",
    corrected: "no",
    missing: "a market with no trade has an empty list",
    description: { from: "our notes", where: "src/lib/kalshi-sources.ts" },
    reader: { file: "src/lib/bets-strategy.ts", names: ["parseKalshiTrades"] },
    key: ["id"],
    fields: [{ name: "at", is: "time of the trade" }, { name: "yes", is: "price of Yes, also when No was bought" }, { name: "size", is: "contracts" }, { name: "taken", is: "the side the taker bought" }],
    raws: [{ file: null, real: false, note: "one trade a side", made }],
    checked: { on: "2027-01-01", round: 1, verdict: "waits", says: "agrees on a made-up answer; no true one is kept" },
    open: [[8, "we ask for the newest 500 since the last one we hold and do not follow the cursor: in a market with more, the older ones are lost (round 2)"]],
  },
  ours: (raw) => parseKalshiTrades(raw, (raw as Answer).trades[0]?.ticker ?? "").map((t): Row => ({ id: t.tradeId, at: new Date(t.at).toISOString(), yes: t.yesPrice, size: t.size, taken: t.takerSide })),
  second: (raw) => (raw as Answer).trades.map((t): Row => ({ id: t.trade_id, at: new Date(t.created_time).toISOString(), yes: Number((1 - Number(t.no_price_dollars)).toFixed(4)), size: Number(t.count_fp), taken: t.taker_side })),
  more: (raw) => (raw as Answer).cursor !== "",
};

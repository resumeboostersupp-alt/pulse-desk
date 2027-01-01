import { parseKalshiBook } from "../../bets-board.ts";
import type { Row, Source } from "../card.ts";

type Answer = { orderbook_fp: { yes_dollars: Array<[string, string]>; no_dollars: Array<[string, string]> } };
const made: Answer = { orderbook_fp: { yes_dollars: [["0.0100", "900.00"], ["0.3900", "20.00"], ["0.4100", "120.00"]], no_dollars: [["0.0200", "800.00"], ["0.5500", "70.00"], ["0.5700", "35.50"]] } };

export const kalshiBook: Source = {
  card: {
    id: "kalshi-book",
    publisher: "Kalshi, its public order book",
    addresses: ["api.elections.kalshi.com/trade-api/v2/markets/*/orderbook"],
    measures: "the orders that stand in one market: bids for Yes and bids for No, never asks",
    unit: "dollars a contract as text; contracts as text",
    smallestStep: "0.01, on some markets 0.001; a hundredth of a contract",
    time: { is: "the answer carries no time", zone: "none" },
    published: "running",
    corrected: "no",
    missing: "an empty or absent list: nobody bids on that side",
    description: { from: "our notes", where: "src/lib/bets-board.ts; a bid for No at 57 cents is an ask for Yes at 43" },
    reader: { file: "src/lib/bets-board.ts", names: ["parseKalshiBook"] },
    key: ["side", "price"],
    fields: [{ name: "size", is: "contracts at that price" }, { name: "place", is: "1 is the best price" }],
    raws: [{ file: null, real: false, note: "three prices a side, best last", made }],
    checked: { on: "2027-01-01", round: 1, verdict: "waits", says: "agrees on a made-up book; no true one is kept" },
    open: [[8, "we ask for 12 or 25 prices a side: that they are the best ones, not the first, is not in our notes"]],
  },
  ours: (raw) => { const d = parseKalshiBook(raw, 1000); return (["bids", "asks"] as const).flatMap((side) => (d?.[side] ?? []).map((l, i): Row => ({ side, price: l.price, size: l.size, place: i + 1 }))); },
  second(raw) {
    const b = (raw as Answer).orderbook_fp;
    const yes = [...b.yes_dollars].reverse().map(([p, s], i): Row => ({ side: "bids", price: Number(p), size: Number(s), place: i + 1 }));
    const no = [...b.no_dollars].reverse().map(([p, s], i): Row => ({ side: "asks", price: (10000 - Math.round(Number(p) * 10000)) / 10000, size: Number(s), place: i + 1 }));
    return [...yes, ...no];
  },
};

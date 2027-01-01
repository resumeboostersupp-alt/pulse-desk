import { historyPrices } from "../../bets-board.ts";
import type { Source } from "../card.ts";

type Answer = { history: Array<{ t: number; p: number }> };

export const polymarketPriceHistory: Source = {
  card: {
    id: "polymarket-price-history",
    publisher: "Polymarket, past prices of one outcome",
    addresses: ["clob.polymarket.com/prices-history"],
    measures: "the price of one outcome at regular moments, the middle of bid and ask",
    unit: "dollars a share, 0 to 1",
    smallestStep: "half a market step: 0.0005",
    time: { is: "seconds since 1970", zone: "UTC" },
    published: "running; one point an hour when 60 minutes are asked for, the newest one out of step",
    corrected: "no",
    missing: "an empty list",
    description: { from: "our notes", where: "src/lib/outside/polymarket-history.ts and two saved answers" },
    reader: { file: "src/lib/bets-board.ts", names: ["historyPrices"] },
    key: ["n"],
    fields: [{ name: "price", is: "price of the first outcome" }],
    raws: [
      { file: "src/lib/__fixtures__/free-feeds/polymarket-history.json", real: true },
      { file: "src/lib/__fixtures__/event-tabs/pm-history.json", real: true },
    ],
    checked: { on: "2027-01-01", round: 1, verdict: "right", says: "every price in its order on two true answers" },
    open: [[3, "the small chart keeps the order and not the times: two points a few seconds apart are drawn as an hour"]],
  },
  ours: (raw) => historyPrices(raw, 1, 1e6).map((price, n) => ({ n, price })),
  second: (raw) => [...(raw as Answer).history].sort((a, b) => a.t - b.t).map((x, n) => ({ n, price: x.p })),
};

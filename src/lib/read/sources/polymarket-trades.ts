import { parsePolymarketTrades } from "../../bets-strategy.ts";
import type { Row, Source } from "../card.ts";

type Trade = { side: string; condition_id: string; size: number; price: number; timestamp: number; outcome: string; outcome_index: number };
const groups = (raw: unknown) => {
  const by = new Map<string, Trade[]>();
  for (const t of (raw as { data: Trade[] }).data) by.set(t.condition_id, [...(by.get(t.condition_id) ?? []), t]);
  return by;
};

export const polymarketTrades: Source = {
  card: {
    id: "polymarket-trades",
    publisher: "Polymarket, its public list of trades",
    addresses: ["data-api.polymarket.com/v2/trades"],
    measures: "each trade: which side was taken, of which outcome, at what price, how many shares",
    unit: "dollars a share, 0 to 1; shares (not dollars: dollars are price times shares)",
    smallestStep: "a millionth of a share; the price is an average over the fills, so it is finer than the market's own step",
    time: { is: "seconds since 1970 of the trade's block", zone: "UTC" },
    published: "within seconds of the trade",
    corrected: "no",
    missing: "a market with no trade has no row",
    description: { from: "our notes", where: "src/lib/bets-strategy.ts and the saved answer; whose side a row tells is not written there" },
    reader: { file: "src/lib/bets-strategy.ts", names: ["parsePolymarketTrades"] },
    key: ["market", "n"],
    fields: [{ name: "at", is: "time of the trade" }, { name: "yes", is: "price of the first outcome", within: 1e-9 }, { name: "size", is: "shares" }, { name: "taken", is: "the outcome that was bought, or whose opposite was sold" }],
    raws: [{ file: "src/lib/__fixtures__/free-feeds/sweep-pm-trades.json", real: true, note: "80 trades of 13 markets" }],
    checked: { on: "2027-01-01", round: 1, verdict: "right", says: "time, price, side and shares agree on all 80; no trade stands in it twice, once for each party" },
    open: [[8, "the answer holds the newest 500 and does not say when there were more"], [2, "that a row is the taker's side is read off the answer, not written by the publisher"]],
  },
  ours: (raw) =>
    [...groups(raw)].flatMap(([market, list]) => {
      const name = (i: number) => list.find((t) => t.outcome_index === i)?.outcome ?? "";
      return parsePolymarketTrades({ data: list }, market, name(0), name(1)).map((t, n): Row => ({ market, n, at: new Date(t.at).toISOString(), yes: t.yesPrice, size: t.size, taken: t.takerSide }));
    }),
  second: (raw) =>
    [...groups(raw)].flatMap(([market, list]) =>
      list.map((t, n): Row => {
        const zero = t.outcome_index === 0;
        return { market, n, at: new Date(t.timestamp * 1000).toISOString(), yes: zero ? t.price : 1 - t.price, size: t.size, taken: zero === (t.side === "BUY") ? "yes" : "no" };
      }),
    ),
};

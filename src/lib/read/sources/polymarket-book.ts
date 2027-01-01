import { parsePolyBook } from "../../kalshi-sources.ts";
import type { Row, Source } from "../card.ts";

type Level = { price: string; size: string };
const made = { market: "0xabc", asset_id: "1", timestamp: "1796500000000", bids: [{ price: "0.01", size: "900" }, { price: "0.39", size: "20" }, { price: "0.40", size: "100.5" }], asks: [{ price: "0.99", size: "800" }, { price: "0.43", size: "70" }, { price: "0.42", size: "55" }] };

export const polymarketBook: Source = {
  card: {
    id: "polymarket-book",
    publisher: "Polymarket, its public order book",
    addresses: ["clob.polymarket.com/book", "clob.polymarket.com/books"],
    measures: "every price at which one outcome can be bought or sold now, and how many shares stand there",
    unit: "dollars a share, as text; shares, as text",
    smallestStep: "0.01 or 0.001, by market; a hundredth of a share",
    time: { is: "milliseconds since 1970 of the book, as text", zone: "UTC" },
    published: "running",
    corrected: "no",
    missing: "an empty list: nobody stands on that side",
    description: { from: "our notes", where: "src/lib/kalshi-sources.ts; the best price stands LAST in both lists, so the order must never be relied on" },
    reader: { file: "src/lib/kalshi-sources.ts", names: ["parsePolyBook"] },
    key: ["side", "price"],
    fields: [{ name: "size", is: "shares at that price" }, { name: "place", is: "1 is the best price" }],
    raws: [{ file: null, real: false, note: "three prices a side, best last", made }],
    checked: { on: "2027-01-01", round: 1, verdict: "waits", says: "agrees on a made-up book; no true one is kept" },
    open: [[6, "the shares are of the outcome whose code was asked for: that the first code is Yes is taken from the list of questions"]],
  },
  ours: (raw) => {
    const d = parsePolyBook(raw, 1000);
    return (["bids", "asks"] as const).flatMap((side) => (d?.[side] ?? []).map((l, i): Row => ({ side, price: l.price, size: l.size, place: i + 1 })));
  },
  second: (raw) =>
    (["bids", "asks"] as const).flatMap((side) => {
      const list = (raw as Record<string, Level[]>)[side];
      const better = (a: string, b: string) => (side === "bids" ? Number(a) > Number(b) : Number(a) < Number(b));
      return list.map((l): Row => ({ side, price: Number(l.price), size: Number(l.size), place: 1 + list.filter((x) => better(x.price, l.price)).length }));
    }),
};

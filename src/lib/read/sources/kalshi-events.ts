import { fromKalshi } from "../../bets.ts";
import type { Row, Source } from "../card.ts";
import { kalshiMade, kalshiQuote, type KalshiMarket } from "./kalshi-markets.ts";

type Answer = { events: Array<{ event_ticker: string; series_ticker: string; title: string; mutually_exclusive: boolean; markets: KalshiMarket[] }>; cursor: string };
const made: Answer = { events: [{ event_ticker: "KXA-26DEC", series_ticker: "KXA", title: "Who wins A?", mutually_exclusive: true, markets: kalshiMade }], cursor: "" };
const utc = (x: unknown) => `${String(x).slice(0, 19)}.000Z`;

export const kalshiEvents: Source = {
  card: {
    id: "kalshi-events",
    publisher: "Kalshi, its public list of questions with their markets",
    addresses: ["api.elections.kalshi.com/trade-api/v2/events"],
    measures: "every open question and, for each of its markets, bid, ask, contracts traded and held, when it opens and shuts",
    unit: "dollars a contract as text; contracts as text (never dollars)",
    smallestStep: "0.01, on some markets 0.001; a hundredth of a contract",
    time: { is: "close_time: when trading stops at the latest; the outcome may be known earlier or paid later", zone: "UTC, written with Z" },
    published: "running; we read the whole list about once an hour and a half",
    corrected: "close_time is moved up when a question is decided early",
    missing: "bid \"0.0000\" and ask \"1.0000\" mean nobody stands there",
    description: { from: "our notes", where: "src/lib/bets.ts, src/lib/bets.server.ts" },
    reader: { file: "src/lib/bets.ts", names: ["fromKalshi"] },
    key: ["ticker"],
    fields: [
      { name: "bid", is: "best bid for Yes" }, { name: "ask", is: "best ask for Yes" }, { name: "bidSize", is: "contracts at the bid" }, { name: "askSize", is: "contracts at the ask" }, { name: "traded", is: "contracts traded in all" },
      { name: "day", is: "contracts traded in 24 hours" }, { name: "held", is: "contracts held" }, { name: "opens", is: "trading opens" }, { name: "shuts", is: "trading stops" }, { name: "oneWinner", is: "only one of the group can win" },
      { name: "change", is: "middle of bid and ask now less a day ago, only where all four are there", within: 1e-9 },
    ],
    raws: [{ file: null, real: false, note: "one question with three markets", made }],
    checked: { on: "2027-01-01", round: 1, verdict: "waits", says: "agrees on a made-up answer; no true one is kept" },
    open: [[8, "the answer's cursor says there is more, and the site follows it; what a stopped pass missed is counted by its own note"], [3, "close_time is not the time of the outcome (round 3)"]],
  },
  ours: (raw) => (raw as Answer).events.flatMap((e) => fromKalshi(e as never)).map((b): Row => ({ ticker: b.id, bid: b.bid, ask: b.ask, bidSize: b.bidSize ?? null, askSize: b.askSize ?? null, traded: b.volume, day: b.volumeDay, held: b.openInterest ?? null, opens: b.listedAt ?? null, shuts: b.closesAt, oneWinner: b.exclusive, change: b.changeDay })),
  second: (raw) =>
    (raw as Answer).events.flatMap((e) =>
      e.markets.filter((m) => m.status === "active").map((m): Row => {
        const q = kalshiQuote(m), was = [Number(m.previous_yes_bid_dollars), Number(m.previous_yes_ask_dollars)];
        const whole = q.bid !== null && q.ask !== null && was[0] !== 0 && was[1] !== 1;
        return { ticker: m.ticker, ...q, traded: Number(m.volume_fp), day: Number(m.volume_24h_fp), held: Number(m.open_interest_fp), opens: utc(m.open_time), shuts: utc(m.close_time), oneWinner: e.mutually_exclusive, change: whole ? (q.bid! + q.ask! - was[0] - was[1]) / 2 : null };
      }),
    ),
  more: (raw) => (raw as Answer).cursor !== "",
};

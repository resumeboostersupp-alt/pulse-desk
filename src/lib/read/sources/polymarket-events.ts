import { fromPolymarket } from "../../bets.ts";
import type { Row, Source, Value } from "../card.ts";

type Market = Record<string, unknown> & { question: string };
type Event = { id?: string; slug: string; title: string; markets: Market[] };
const events = (raw: unknown) => (Array.isArray(raw) ? raw : ((raw as { events?: Event[]; data?: Event[] }).events ?? (raw as { data: Event[] }).data)) as Event[];
const n = (v: unknown): Value => (v === undefined || v === null || v === "" ? null : Number(v));

const made = [{ id: "9", slug: "a", title: "Who wins A?", negRisk: true, endDate: "2026-12-31T12:00:00Z", markets: [
  { id: "1", question: "Will X win A?", outcomes: '["Yes", "No"]', outcomePrices: '["0.41", "0.59"]', bestBid: 0.4, bestAsk: 0.42, lastTradePrice: 0.4, volume24hr: 1200.5, volumeNum: 90000.25, oneDayPriceChange: -0.03, feesEnabled: true, feeSchedule: { rate: 0.04, exponent: 1 }, startDate: "2026-11-01T00:00:00Z", closed: false, active: true },
  { id: "2", question: "Will Y win A?", outcomes: '["Yes", "No"]', outcomePrices: '["0.01", "0.99"]', bestBid: 0, bestAsk: 0.02, lastTradePrice: 0.01, volume24hr: 0, volumeNum: 10, feesEnabled: false, closed: false, active: true },
  { id: "3", question: "Will Z win A?", outcomes: '["Yes", "No"]', outcomePrices: '["0", "1"]', volumeNum: 5, closed: true, active: true },
] }];

export const polymarketEvents: Source = {
  card: {
    id: "polymarket-events",
    publisher: "Polymarket, its public list of questions",
    addresses: ["gamma-api.polymarket.com/events", "gamma-api.polymarket.com/markets"],
    measures: "each open question: best bid and ask, last price, dollars traded, when it ends, what it charges",
    unit: "dollars a share, 0 to 1; dollars traded; the fee rate is a fraction of price times (1 - price)",
    smallestStep: "0.01 or 0.001, by market",
    time: { is: "endDate: when the question is due to end, which is not when it is decided", zone: "UTC, written with Z" },
    published: "running; the list is a few minutes behind the order book",
    corrected: "no; the next answer replaces it",
    missing: "the field is absent; a side with no order is 0 (bid) or 1 (ask)",
    description: { from: "our notes", where: "src/lib/bets.ts, src/lib/bets.server.ts" },
    reader: { file: "src/lib/bets.ts", names: ["fromPolymarket", "polymarketFeeRate"] },
    key: ["id"],
    fields: [
      { name: "bid", is: "best bid for the first outcome" }, { name: "ask", is: "best ask for the first outcome" }, { name: "day", is: "dollars traded in 24 hours" }, { name: "all", is: "dollars traded in all" },
      { name: "fee", is: "fee rate" }, { name: "change", is: "price now less a day ago" }, { name: "ends", is: "due to end" }, { name: "oneWinner", is: "only one of the group can win" }, { name: "listed", is: "price the list itself gives, where there is no bid and ask" },
    ],
    raws: [
      { file: "src/lib/__fixtures__/event-tabs/gamma-politics.json", real: true, note: "saved without bids, asks and ids: settles the price of the list only" },
      { file: "src/lib/__fixtures__/free-feeds/polymarket-events.json", real: true, note: "the same, with the day's dollars" },
      { file: null, real: false, note: "every field, a side with no order, a closed market", made },
    ],
    checked: { on: "2027-01-01", round: 1, verdict: "waits", says: "the listed price, its side and the day's dollars are right on two true answers; bid, ask, fee and end agree on a made-up one only" },
    open: [[8, "600 events a pass, most traded first: a quiet question is not seen, and the answer does not say so"], [6, "the last price may be of either outcome: the publisher does not say which"]],
  },
  ours: (raw) =>
    events(raw).flatMap((e) =>
      // The two saved answers were cut down when they were kept: what the site asks for and they lack is put back here.
      fromPolymarket({ id: e.slug, ...e, markets: e.markets.map((m) => ({ id: m.question, outcomes: '["Yes", "No"]', ...m })) } as never).map((b): Row => ({ id: b.id, bid: b.bid, ask: b.ask, day: b.volumeDay || null, all: b.volume || null, fee: b.feeRate ?? null, change: b.changeDay, ends: b.closesAt, oneWinner: b.exclusive, listed: b.bid == null && b.ask == null ? b.price : null })),
    ),
  second: (raw) =>
    events(raw).flatMap((e) =>
      e.markets.filter((m) => m.closed !== true).map((m): Row => {
        const bid = n(m.bestBid), ask = n(m.bestAsk), end = (m.endDate ?? (e as unknown as Market).endDate) as string | undefined, fee = m.feeSchedule as { rate: number } | undefined;
        return {
          id: (m.id as string) ?? m.question, bid: bid === 0 ? null : bid, ask: ask === 1 ? null : ask, day: n(m.volume24hr) || null, all: n(m.volumeNum) || null, fee: m.feesEnabled ? (fee ? fee.rate : null) : 0,
          change: n(m.oneDayPriceChange), ends: end ? new Date(end).toISOString() : null, oneWinner: (e as unknown as Market).negRisk === true, listed: bid === null && ask === null ? Number(JSON.parse(m.outcomePrices as string)[0]) : null,
        };
      }),
    ),
};

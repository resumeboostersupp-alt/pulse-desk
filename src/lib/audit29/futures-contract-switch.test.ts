// audit29 (2026-12-28): a futures symbol can move to the next contract in the middle of a session, and its previous close
// moves with it. The rows are the live check's own saved readings of LE=F (live cattle) and SOL=F for 2026-12-24.
import { test } from "node:test";
import assert from "node:assert/strict";
import { futuresTradeDate, mergeSessionPrevs, pollFuturesBase, sessionPrevOf, settleFutures, type SessionPrevs } from "../futures-prior.ts";

const et = (hhmm: string) => Date.parse(`2026-12-24T${hhmm}:00-05:00`);
/** Price and previous close as read, 15 minutes after the print. */
const LE = [
  { at: et("09:57"), price: 222.15, prev: 219.5 }, // the first contract
  { at: et("11:22"), price: 222.5, prev: 219.5 },
  { at: et("12:36"), price: 226.825, prev: 224.33 }, // the next one, measured from its own settlement
];
const AFTER = et("19:00");
const entry = (r: { at: number; price: number; prev: number }, readAt = r.at + 15 * 60_000) => sessionPrevOf({ price: r.price, change: r.price / r.prev - 1, asOf: r.at }, readAt);

test("a session that ends on another contract is measured from that contract's settlement, in any order of merging", () => {
  const stores = LE.map((r): SessionPrevs => ({ "LE=F": entry(r)! }));
  for (const order of [[0, 1, 2], [2, 1, 0], [1, 2, 0]]) {
    const kept = order.reduce<SessionPrevs>((a, i) => mergeSessionPrevs(a, stores[i], AFTER), {});
    const pct = (226.725 / kept["LE=F"].prev - 1) * 100;
    assert.ok(Math.abs(pct - 1.07) < 0.01, `live cattle's day read ${pct.toFixed(2)}%, not +1.07%`);
  }
});

test("from 17:00 New York the previous close is the session's own settlement, so none is taken from then on", () => {
  // SOL=F: 59.3 all day; read at 17:52 with a print of 17:21, its previous close was its own price.
  assert.ok(Math.abs(entry({ at: et("16:40"), price: 61.35, prev: 59.3 })!.prev - 59.3) < 1e-9);
  assert.equal(entry({ at: et("17:21"), price: 61.4, prev: 61.4 }), null);
  assert.equal(entry({ at: et("16:55"), price: 61.4, prev: 61.4 }, et("17:05")), null, "printed before 17:00, read after");
  // The evening session that starts at 18:00 is taken again.
  const night = entry({ at: et("18:20"), price: 61.6, prev: 61.4 });
  assert.equal(night?.session, futuresTradeDate(et("18:20")));
  assert.equal(night?.session, "2026-12-25");
});

test("between 17:00 and 18:00 the board and the Live tile measure a future from its kept settlement when they hold it", () => {
  const now = et("17:52");
  const kept: SessionPrevs = { "SOL=F": entry({ at: et("16:40"), price: 61.35, prev: 59.3 })! };
  const rows = [{ feed: "SOL=F", price: 61.4, change: 0, asOf: et("17:21") }, { feed: "ES=F", price: 7000, change: 0.004, asOf: et("16:59") }];
  const [sol, es] = settleFutures(rows, kept, now, {});
  assert.ok(Math.abs(sol.change - (61.4 / 59.3 - 1)) < 1e-9, `read ${(sol.change * 100).toFixed(2)}%`);
  assert.equal(es, rows[1], "with nothing kept the row passes as it came: its own previous close is still right for most");
  assert.equal(settleFutures(rows, kept, et("16:50"), {})[0].change, 0, "before 17:00 the feed's own figure stands");
  const q = { id: "SOL=F", price: 61.4, prevClose: 61.4, asOf: et("17:21") };
  assert.equal(pollFuturesBase(q, kept, now).base!.toFixed(2), "59.30");
  assert.equal(pollFuturesBase(q, {}, now).base, 61.4);
});

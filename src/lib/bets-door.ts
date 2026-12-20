// The bet lists at the door (pipeline3). The refresh's own guard (bets-guard.ts cleanBet) already drops a bet with no
// id, event or event id and empties a price, bid or ask that cannot be a chance; it did so without a word. This counts
// both against bets' declared shape (ingest/door.ts BET_ROW) and keeps them in ingest_quarantine by exchange:
// "not stored: ..." for a dropped row, "kept, field emptied: ..." for a repaired one. The guard itself is unchanged,
// so what the tabs show is unchanged; what changes is that a burst of broken rows from one exchange is visible.
import type { Bet } from "./bets.ts";
import { cleanBet } from "./bets-guard.ts";
import { BET_ROW, rowProblem, type Bad } from "./ingest/door.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

const sample = (b: Bet) => ({ venue: b.venue, id: b.id, eventId: b.eventId, event: b.event, price: b.price, bid: b.bid, ask: b.ask, closesAt: b.closesAt });

/** Each sent bet's verdict at the door, by exchange. Pure. */
export function betDoor(sent: readonly Bet[], now: number): Map<string, Array<Bad<ReturnType<typeof sample>>>> {
  const by = new Map<string, Array<Bad<ReturnType<typeof sample>>>>();
  const add = (venue: string, b: Bet, reason: string) => by.set(venue, [...(by.get(venue) ?? []), { row: sample(b), reason }]);
  for (const b of sent) {
    const venue = typeof b.venue === "string" && b.venue ? b.venue : "unknown";
    const problem = rowProblem(BET_ROW, sample(b) as unknown as Record<string, unknown>, { now });
    const clean = cleanBet(b);
    if (!clean) add(venue, b, `not stored: ${problem ?? "no id, event or event id"}`);
    else if (problem) add(venue, b, `kept, field emptied: ${problem}`);
    else if (b.bid != null && b.ask != null && clean.bid == null && clean.ask == null) add(venue, b, "kept, field emptied: bid above ask");
  }
  return by;
}

export async function noteBetDoor(sql: Sql, sent: readonly Bet[], now: number = Date.now()): Promise<number> {
  const { quarantine } = await import("./ingest/door.server.ts");
  let n = 0;
  for (const [venue, bad] of betDoor(sent, now)) n += await quarantine(sql, BET_ROW.dataset, venue, bad, now);
  return n;
}

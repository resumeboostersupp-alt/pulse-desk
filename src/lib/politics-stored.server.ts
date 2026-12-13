// The stored politics fields of both venues, for the Politics page's pairing (debugall A5). One query per venue over
// the collector's `bets` table: the 200 busiest open political events, every outcome of each. Never throws.
import { fieldsFromRows, POLITICS_CATEGORY, type StoredBetRow } from "./politics-stored.ts";
import type { Field } from "./odds.ts";

type Sql = { query: (text: string, params?: unknown[]) => Promise<unknown> };

export const STORED_EVENTS_PER_VENUE = 200;

export const STORED_POLITICS_SQL = `with ev as (
    select event_id from bets
    where venue = $1 and category ~* $2 and (closes_at is null or closes_at > now())
    group by event_id order by sum(volume_day) desc limit $3)
  select b.venue, b.event_id, b.event, b.outcome, b.price, b.bid, b.ask, b.volume_day, b.closes_at::text as closes_at, b.seen_at::text as seen_at
  from bets b join ev on ev.event_id = b.event_id
  where b.venue = $1 and (b.closes_at is null or b.closes_at > now())`;

async function venueFields(sql: Sql, venue: "kalshi" | "polymarket"): Promise<Field[]> {
  const rows = (await sql.query(STORED_POLITICS_SQL, [venue, POLITICS_CATEGORY, STORED_EVENTS_PER_VENUE])) as StoredBetRow[];
  return fieldsFromRows(rows, venue === "kalshi" ? "Kalshi" : "Polymarket");
}

/** Both venues' stored politics fields; an empty list for a venue whose read failed (the live lists still show). */
export async function storedPoliticsFields(sql: Sql): Promise<{ kalshi: Field[]; poly: Field[]; failed: boolean }> {
  const [kalshi, poly] = await Promise.all([venueFields(sql, "kalshi").catch(() => null), venueFields(sql, "polymarket").catch(() => null)]);
  return { kalshi: kalshi ?? [], poly: poly ?? [], failed: kalshi == null || poly == null };
}

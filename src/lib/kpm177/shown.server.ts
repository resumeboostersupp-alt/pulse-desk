// kpm177: the terms an opened bet is shown with. Apart from whole.server.ts so that the opened bet loads no more than this.
import type { Terms } from "../plain/bet-terms-words.ts";
import type { Sql } from "../db.ts";
import { wholeRule, withoutPoints, withPoints } from "./points.ts";
import { wholeOn } from "./whole.server.ts";

/** Off: the terms without this round's two fields. On: with them, from the answer just read (`raw`) or as stored. */
export async function shownTerms(sql: Sql, venue: string): Promise<(t: Terms | null, raw?: Record<string, unknown>) => Terms | null> {
  const on = await wholeOn(sql);
  return (t, raw) => (!on ? withoutPoints(t) : t && raw ? withPoints(t, wholeRule(venue, raw)) : t);
}

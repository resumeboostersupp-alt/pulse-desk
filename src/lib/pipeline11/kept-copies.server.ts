// pipeline11 (brief item 5): the kept copies worked out from the scan rows or the daily closes, in one place, so a
// repair that rewrites stored rows forgets them all and each is worked out again from the corrected rows on its next
// read or build. Only views are listed: a forward record, a tally, a grade or a verdict is never dropped (they stay as
// written; the amendments' reporting duties count their rows on changed sessions instead).
import type { Sql } from "../db.ts";

export type KeptCopy = { key: string; what: string; rebuilt: string };

/**
 * Each one checked by reading its builder (2026-12-21): with its key gone the builder works it out again, and the page
 * shows its own "not built yet" words in between.
 */
export const KEPT_COPIES: readonly KeptCopy[] = [
  { key: "screen-all-history", what: "Screen everything's history fields (52-week range, 63-session move, RSI) from the stored closes", rebuilt: "on the next read of the tab (screen-all.server.ts historyFields)" },
  { key: "live-now-breadth", what: "Live now's market breadth (stocks above their 50-session average, new highs and lows) from the stored closes", rebuilt: "on the next read (live-now.server.ts breadthKept works it out when missing)" },
  { key: "bb-squeeze", what: "the Bollinger squeeze list from the stored closes", rebuilt: "by the collector's 'bb squeeze' step on its next run (it builds when no view of the session is kept); its forward record is separate and not touched" },
  { key: "explosive-closes-view", what: "the Explosive tab's closes-only top ten from the stored closes", rebuilt: "by the collector's 'explosive closes' step on its next run; its record row is written once a session (on conflict do nothing) and is not touched" },
];

/** Copies that read the same rows but are not dropped here, and why (listed in research/pipeline11/audit.md too). */
export const NOT_DROPPED: readonly KeptCopy[] = [
  { key: "screen-all", what: "Screen everything's snapshot", rebuilt: "kept 20 minutes and built from screen-all-history, so it follows within 20 minutes" },
  { key: "swing-today / swing2-today / signals1-today / learn1 ratings / under10 setup / catalyst-size", what: "views whose builders also write a forward record for the session", rebuilt: "left: a rebuild beside a record already written would show a list the record does not hold" },
];

/** Forgets every kept copy in KEPT_COPIES; returns the keys that were there. */
export async function forgetKeptCopies(sql: Sql): Promise<string[]> {
  const keys = KEPT_COPIES.map((k) => k.key);
  const gone = await sql.query<{ key: string }>("delete from kv where key = any($1::text[]) returning key", [keys]);
  return gone.map((r) => String(r.key));
}

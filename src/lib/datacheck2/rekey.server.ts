// datacheck2 item 4: the stored bets rows still on a key written before datacheck1, re-keyed from their own stored
// words (rekey.ts). A dry run unless apply=1 (then only in the database window, checked by the caller):
//   GET /api/collect?only=pipeline7&step=rekey-pairs[&apply=1]
// The write changes match_key only, only on open rows, and only where the row still holds the key read here.
import type { Sql } from "../db.ts";
import { NEW_KEY, pairCount, rekeyed, type KeyRow } from "./rekey.ts";

export async function rekeyPairs(sql: Sql, opts: { apply: boolean; now: () => number }): Promise<Record<string, unknown>> {
  const rows = await sql.query<{ venue: string; id: string; event: string; closes_at: string | null; match_key: string }>(
    `select venue, id, event, to_char(closes_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as closes_at, match_key from bets
     where venue in ('kalshi', 'polymarket') and match_key <> '' and (closes_at is null or closes_at > now())`, []);
  const before: KeyRow[] = rows.map((r) => ({ venue: String(r.venue), id: String(r.id), key: String(r.match_key) }));
  const change: Array<{ venue: string; id: string; old: string; now: string }> = [];
  const after: KeyRow[] = rows.map((r) => {
    const now = rekeyed(String(r.match_key), String(r.event ?? ""), r.closes_at);
    if (now !== r.match_key) change.push({ venue: String(r.venue), id: String(r.id), old: String(r.match_key), now });
    return { venue: String(r.venue), id: String(r.id), key: now };
  });
  const old = (v: string) => before.filter((r) => r.venue === v && !NEW_KEY.test(r.key)).length;
  let wrote = 0;
  if (opts.apply && change.length) {
    for (let i = 0; i < change.length; i += 2000) {
      const got = await sql.query<{ id: string }>(
        `update bets b set match_key = r.now from jsonb_to_recordset($1::jsonb) as r(venue text, id text, old text, now text)
         where b.venue = r.venue and b.id = r.id and b.match_key = r.old returning b.id`, [JSON.stringify(change.slice(i, i + 2000))]);
      wrote += got.length;
    }
  }
  return {
    at: new Date(opts.now()).toISOString(), apply: opts.apply,
    open: { kalshi: rows.filter((r) => r.venue === "kalshi").length, polymarket: rows.filter((r) => r.venue === "polymarket").length },
    oldKeys: { kalshi: old("kalshi"), polymarket: old("polymarket") },
    rekeyed: { kalshi: change.filter((c) => c.venue === "kalshi").length, polymarket: change.filter((c) => c.venue === "polymarket").length },
    pairs: { now: pairCount(before), after: pairCount(after) },
    examples: change.slice(0, 12),
    wrote,
  };
}

// kpm151: how many BUYs of each kind the site has written down on each exchange. A count by exchange and kind; no ending is read.
import type { Sql } from "../db.ts";

export type Written = Record<string, Record<string, number>>;
export const WRITTEN_SQL = `select venue, kind, count(*)::int as n from bet_verdicts group by venue, kind`;
export async function writtenBuys(sql: Sql): Promise<Written> {
  const out: Written = {};
  for (const r of (await sql.query(WRITTEN_SQL)) as Array<{ venue: string; kind: string; n: number }>) (out[r.venue] ??= {})[r.kind] = Number(r.n) || 0;
  return out;
}

const KEPT_MS = 30 * 60_000;
const kept = new WeakMap<object, { at: number; p: Promise<Written | null> }>();
/** The same for a page view: read once in half an hour (the record is written twice an hour); null when it cannot be read. */
export function writtenKept(sql: Sql, now: number): Promise<Written | null> {
  const k = kept.get(sql as object);
  if (k && now - k.at < KEPT_MS) return k.p;
  const p = writtenBuys(sql).catch(() => {
    kept.delete(sql as object);
    return null;
  });
  kept.set(sql as object, { at: now, p });
  return p;
}

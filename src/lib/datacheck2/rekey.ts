// datacheck2 item 4 (the standing check's pairs:periods-differ, 17 of 316 at 22:00Z, 0 of 121 at 22:30Z): datacheck1
// made a pair's key end with the year its question covers (bets.ts periodYear), and a row takes the new key only when
// it is read again. Kalshi's rows come round within a lap (about 3.5 hours); Polymarket's are re-read only for the 600
// most traded events each half hour, so a quiet Polymarket question keeps its old key and loses its partner for good
// (316 pairs at 22:00Z, 121 at 22:30Z). Pure: the new key of a stored row from its own stored words, exactly as the
// reader builds it (bets.ts: Kalshi's stored event is "title (sub title)", the text its period is read from;
// Polymarket's stored event is the title it is read from).
import { periodYear } from "../bets.ts";

/** A key written before datacheck1 ends without " | y<year>". */
export const NEW_KEY = / \| y\d{4}$/;

/** The key the reader would write for this stored row now; the same key when it already has its year or is empty. */
export function rekeyed(key: string, event: string, closesAt: string | null): string {
  if (!key || NEW_KEY.test(key)) return key;
  const y = periodYear(event, closesAt);
  return y ? `${key} | y${y}` : key;
}

export type KeyRow = { venue: string; id: string; key: string };

/** Kalshi-Polymarket pairs the keys make (every Kalshi row against every Polymarket row of the same key). */
export function pairCount(rows: readonly KeyRow[]): number {
  const k = new Map<string, number>();
  const p = new Map<string, number>();
  for (const r of rows) {
    if (!r.key) continue;
    const m = r.venue === "kalshi" ? k : r.venue === "polymarket" ? p : null;
    m?.set(r.key, (m.get(r.key) ?? 0) + 1);
  }
  let n = 0;
  for (const [key, a] of k) n += a * (p.get(key) ?? 0);
  return n;
}

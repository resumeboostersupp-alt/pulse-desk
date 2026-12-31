// kpm171: why kpm158's record (2026-12-30-kpm158-coins-own-chance-forward) holds rows of one exchange and none of the other. Counts and
// ages only: which questions stand in their hours now, how old the price is that the record's step can see, and how old the newest
// price held anywhere is. No price, no chance and no result is given out, and the record is not touched. Asks nobody.
//
// IMPORTS: relative ".ts" paths and "@/" for what is loaded late, as the other steps.
import type { Sql } from "../db.ts";
import type { HotQuote } from "../bets-board.ts";
import { RULE } from "../kpm158/ids.ts";
import type { KeptCoins } from "../kpm158/show.ts";

const HOUR = 3600_000, MIN = 60_000, iso = (t: number) => new Date(t).toISOString();
export type Hours = "before its hours" | "in its hours" | "after its hours" | "settled";
/** Where a question stands: the record writes it only with 12 to 15 hours left. */
export function hoursOf(end: number, now: number): Hours {
  const left = (end - now) / HOUR;
  return left <= 0 ? "settled" : left > RULE.toHours ? "before its hours" : left >= RULE.fromHours ? "in its hours" : "after its hours";
}
/** The hours, in UTC, in which a question settling at `end` can be written. */
export const writtenFrom = (end: number) => ({ from: iso(end - RULE.toHours * HOUR), to: iso(end - RULE.fromHours * HOUR) });

type Venue = { questions: number; hours: Record<Hours, number>; settling: Record<string, { questions: number; from: string; to: string }>; now: { questions: number; written: number; priceYoungEnough: number; onlyAnotherStoreHasOne: number; tooOldEverywhere: number; notListed: number } };
const empty = (): Venue => ({ questions: 0, hours: { "before its hours": 0, "in its hours": 0, "after its hours": 0, settled: 0 }, settling: {}, now: { questions: 0, written: 0, priceYoungEnough: 0, onlyAnotherStoreHasOne: 0, tooOldEverywhere: 0, notListed: 0 } });

export async function coinCounts(sql: Sql, now = Date.now()) {
  const [r] = (await sql.query(`select value from kv where key = 'kpm158-coins'`)) as Array<{ value: unknown }>;
  const kept = (typeof r?.value === "string" ? JSON.parse(r.value) : r?.value) as KeptCoins | undefined;
  if (!kept?.rows) return { note: "the coin step has kept nothing yet" };
  const out: Record<string, Venue> = { kalshi: empty(), polymarket: empty() }, open: Array<{ key: string; venue: string; id: string }> = [];
  for (const [key, [, , , end]] of Object.entries(kept.rows)) {
    const bar = key.indexOf("|"), venue = key.slice(0, bar), v = out[venue], h = hoursOf(end, now);
    if (!v) continue;
    v.questions += 1;
    v.hours[h] += 1;
    if (h !== "settled") (v.settling[iso(end)] ??= { questions: 0, ...writtenFrom(end) }).questions += 1;
    if (h === "in its hours") open.push({ key, venue, id: key.slice(bar + 1) });
  }
  if (open.length) {
    const args = [open.map((x) => x.venue), open.map((x) => x.id)], on = "unnest($1::text[], $2::text[]) as k(venue, id) on k.venue = t.venue and k.id = t.id";
    const { newestAll, newestReads } = await import("@/lib/bets-board.server"), { withCoinQuotes } = await import("../card3/places.server.ts");
    const [seen, wrote, mine, all] = await Promise.all([
      sql.query(`select t.venue, t.id, t.seen_at, t.bid is not null and t.ask is not null as both from bets t join ${on}`, args) as Promise<unknown> as Promise<Array<{ venue: string; id: string; seen_at: string; both: boolean }>>,
      sql.query(`select t.venue, t.id from coin_chances t join ${on}`, args) as Promise<unknown> as Promise<Array<{ venue: string; id: string }>>,
      newestReads(sql), newestAll(sql).then((m) => withCoinQuotes(sql, m)),
    ]);
    const list = new Map(seen.map((x) => [`${x.venue}|${x.id}`, x])), written = new Set(wrote.map((x) => `${x.venue}|${x.id}`));
    const young = (key: string, m: ReadonlyMap<string, HotQuote>) => {
      const s = list.get(key), q = m.get(key), t = s ? new Date(s.seen_at).getTime() : NaN, later = q && !(Date.parse(q.at) <= t) ? q : null;
      return (later ? later.bid != null && later.ask != null : s?.both === true) && now - (later ? Date.parse(later.at) : t) <= RULE.quoteMin * MIN;
    };
    for (const { key, venue } of open) {
      const n = out[venue].now;
      n.questions += 1;
      if (written.has(key)) n.written += 1;
      else if (!list.has(key)) n.notListed += 1;
      else if (young(key, mine)) n.priceYoungEnough += 1;
      else if (young(key, all)) n.onlyAnotherStoreHasOne += 1;
      else n.tooOldEverywhere += 1;
    }
  }
  return { keptAt: kept.at, rule: { hoursLeft: [RULE.fromHours, RULE.toHours], priceAtMostMinutes: RULE.quoteMin, rowsARun: RULE.perRun }, passedWithoutAPrice: kept.missed, ...out };
}

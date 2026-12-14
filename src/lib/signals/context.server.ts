// signals1 stage 2: the stored rows behind a Signal card's context chips (context.ts). The site's own tables and records
// only: sentiment3's daily records (estimates kind sentiment3-day), short_interest_reports, insider_trades and
// senate_trades. No outside host. A table that is not there or a failed read gives that chip's "none stored" line.
import type { Sql } from "../db.ts";
import type { S3Row } from "../sentiment3-day.ts";
import { insiderChip, moodChips, senateChip, shortChip, type ContextChip, type InsiderRow, type SenateRow, type ShortRow } from "./context.ts";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

/** The asset's own row in each of the newest 31 sentiment3 daily records (oldest first). Tries each name in `symbols`. */
async function moodRows(sql: Sql, symbols: readonly string[]): Promise<Array<{ day: string; row: S3Row }>> {
  const rows = await sql<{ day: string; row: unknown }>`
    select slot as day, (select r from jsonb_array_elements(detail->'rows') r where upper(r->>0) = any(${[...symbols]}::text[]) limit 1) as row
    from estimates where kind = 'sentiment3-day' and (detail->>'skipped') is null order by slot desc limit 31`;
  return rows.filter((r) => r.row != null).map((r) => ({ day: String(r.day).slice(0, 10), row: asJson<S3Row>(r.row) })).reverse();
}

export async function contextChipsFor(sql: Sql, kind: string, symbols: readonly string[], today: string): Promise<ContextChip[]> {
  const names = [...new Set(symbols.map((s) => s.toUpperCase()).filter(Boolean))];
  const mood = await moodRows(sql, names).catch(() => []);
  const chips = moodChips(mood);
  if (kind !== "equity") return chips;
  const sym = names[0];
  const [short, insider, senate] = await Promise.all([
    sql<{ settle: string; shares: number | null; previous: number | null; dtc: number | null }>`
      select settle_date::text as settle, short_shares as shares, previous_shares as previous, days_to_cover as dtc
      from short_interest_reports where symbol = ${sym} order by settle_date desc limit 1`
      .then(([r]): ShortRow | null => (r ? { settle: String(r.settle).slice(0, 10), shares: r.shares == null ? null : Number(r.shares), previous: r.previous == null ? null : Number(r.previous), daysToCover: r.dtc == null ? null : Number(r.dtc) } : null))
      .catch(() => null),
    sql<{ filed: string; code: string; shares: number | null; price: number | null }>`
      select filed::text as filed, code, shares, price from insider_trades
      where symbol = ${sym} and filed >= ${today}::date - 400 order by filed desc limit 400`
      .then((rs): InsiderRow[] => rs.map((r) => ({ filed: String(r.filed).slice(0, 10), code: r.code, shares: r.shares == null ? null : Number(r.shares), price: r.price == null ? null : Number(r.price) })))
      .catch(() => [] as InsiderRow[]),
    sql<{ filed: string; tx: string | null }>`
      select filed::text as filed, tx from senate_trades where upper(ticker) = ${sym} and filed >= ${today}::date - 400 order by filed desc limit 400`
      .then((rs): SenateRow[] => rs.map((r) => ({ filed: String(r.filed).slice(0, 10), tx: r.tx })))
      .catch(() => [] as SenateRow[]),
  ]);
  return [...chips, shortChip(short), insiderChip(insider, today), senateChip(senate, today)];
}

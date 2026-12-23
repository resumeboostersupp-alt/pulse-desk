// signals1 stage 2: the stored rows behind a Signal card's context chips (context.ts). The site's own tables and records
// only: sentiment3's daily records (estimates kind sentiment3-day), short_interest_reports, insider_trades and
// senate_trades. No outside host. A table that is not there or a failed read gives that chip's "none stored" line.
import type { Sql } from "../db.ts";
import type { S3Row } from "../sentiment3-day.ts";
import { insiderChip, moodChips, senateChip, shortChip, type ContextChip, type InsiderCover, type InsiderRow, type SenateRow, type ShortRow } from "./context.ts";
import { GATED_DATASETS, gateOf, offLine, type StatusRow } from "../learn/feature-gate.ts";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

/** The asset's own row in each of the newest 31 sentiment3 daily records (oldest first). Tries each name in `symbols`. */
async function moodRows(sql: Sql, symbols: readonly string[]): Promise<Array<{ day: string; row: S3Row }>> {
  const rows = await sql<{ day: string; row: unknown }>`
    select slot as day, (select r from jsonb_array_elements(detail->'rows') r where upper(r->>0) = any(${[...symbols]}::text[]) limit 1) as row
    from estimates where kind = 'sentiment3-day' and (detail->>'skipped') is null order by slot desc limit 31`;
  return rows.filter((r) => r.row != null).map((r) => ({ day: String(r.day).slice(0, 10), row: asJson<S3Row>(r.row) })).reverse();
}

const FORM4_LIST_CAP = 12; // insider-filings.server.ts FORM4_MAX_FILINGS (not imported: that module reaches the SEC reader)
/** The coverage of a stored Form 4 list (kv sec-form4:<symbol>, refs newest first, at most FORM4_MAX_FILINGS). */
export function insiderCoverOf(refs: ReadonlyArray<{ filed?: string }> | null): InsiderCover {
  if (refs == null) return { read: false, since: null };
  const days = refs.map((r) => String(r?.filed ?? "").slice(0, 10)).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  return { read: true, since: refs.length >= FORM4_LIST_CAP && days.length ? days[0] : null };
}

/** Every spelling a Senate report may use for a class share: eFD writes BRK.B where the scan writes BRK-B (dataaudit10 L4). */
export function senateNames(names: readonly string[]): string[] {
  return [...new Set(names.flatMap((n) => [n, n.replace(/-/g, "."), n.replace(/\./g, "-")]))];
}

export async function contextChipsFor(sql: Sql, kind: string, symbols: readonly string[], today: string): Promise<ContextChip[]> {
  const names = [...new Set(symbols.map((s) => s.toUpperCase()).filter(Boolean))];
  const mood = await moodRows(sql, names).catch(() => []);
  const chips = moodChips(mood);
  if (kind !== "equity") return chips;
  const sym = names[0];
  const [short, insider, senate, cover, status, senateHeld] = await Promise.all([
    sql<{ settle: string; shares: number | null; previous: number | null; dtc: number | null }>`
      select settle_date::text as settle, short_shares as shares, previous_shares as previous, days_to_cover as dtc
      from short_interest_reports where symbol = ${sym} order by settle_date desc limit 1`
      .then(([r]): ShortRow | null => (r ? { settle: String(r.settle).slice(0, 10), shares: r.shares == null ? null : Number(r.shares), previous: r.previous == null ? null : Number(r.previous), daysToCover: r.dtc == null ? null : Number(r.dtc) } : null))
      .catch(() => null),
    sql<{ filed: string; code: string; shares: number | null; price: number | null }>`
      select filed::text as filed, code, shares, price from insider_trades
      where symbol = ${sym} and filed >= ${today}::date - 400
        -- audit12: the rows the data check's insider rules count (feature-gate.ts INSIDER_BAD_ROW_SQL) are left out here,
        -- so one bad row no longer switches the whole card off.
        and not coalesce((price < 0 or shares <= 0 or trade_day > coalesce(filed, current_date) + 1 or trade_day > current_date + 1), false)
      order by filed desc limit 400`
      .then((rs): InsiderRow[] => rs.map((r) => ({ filed: String(r.filed).slice(0, 10), code: r.code, shares: r.shares == null ? null : Number(r.shares), price: r.price == null ? null : Number(r.price) })))
      .catch(() => [] as InsiderRow[]),
    sql<{ filed: string; tx: string | null }>`
      select filed::text as filed, tx from senate_trades where upper(ticker) = any(${senateNames(names)}::text[]) and filed >= ${today}::date - 400 order by filed desc limit 400`
      .then((rs): SenateRow[] => rs.map((r) => ({ filed: String(r.filed).slice(0, 10), tx: r.tx })))
      .catch(() => [] as SenateRow[]),
    // dataaudit10 F3: whether this stock's Form 4 list was ever read, and how far back its newest 12 filings reach.
    sql<{ refs: unknown }>`select value->'refs' as refs from kv where key = ${`sec-form4:${sym}`}`
      .then(([r]): InsiderCover => insiderCoverOf(r ? asJson<Array<{ filed?: string }> | null>(r.refs) : null))
      .catch((): InsiderCover => ({ read: true, since: null })),
    // learn3 stage C item 5: the collector's newest data status judgement of each dataset a chip is built from
    sql<{ dataset: string; state: string; checked_at: unknown; findings: unknown }>`
      select distinct on (dataset) dataset, state, checked_at, findings from data_status
      where dataset = any(${[...GATED_DATASETS]}::text[]) and checked_at > now() - interval '2 days' order by dataset, checked_at desc`
      .then((rs) => new Map(rs.map((r): [string, StatusRow] => [r.dataset, { dataset: r.dataset, state: r.state, checkedAt: r.checked_at instanceof Date ? r.checked_at.toISOString() : String(r.checked_at), findings: asJson<StatusRow["findings"]>(r.findings) ?? [] }])))
      .catch(() => new Map<string, StatusRow>()),
    // audit12: the Senate reader's hold (senate-trades.server.ts SENATE_REFUSAL_KEY). eFD answered 403 on 2026-12-15 and
    // the reader has asked nothing since, so "none in a year" is only true up to that day.
    sql<{ at: string | null }>`select value->>'at' as at from kv where key = 'senate-refusal'`
      .then(([r]) => (r?.at ? String(r.at).slice(0, 10) : null))
      .catch(() => null),
  ]);
  const now = Date.now();
  const gated = (c: ContextChip, g: ReturnType<typeof gateOf>): ContextChip =>
    !g.on ? { ...c, value: "off", line: offLine(g), asOf: null } : g.notes.length ? { ...c, line: `${c.line} Note: ${g.notes.join("; ")}.` } : c;
  return [...chips, gated(shortChip(short), gateOf("shortInterest", status, now)), gated(insiderChip(insider, today, cover), gateOf("insiderTrades", status, now)), senateChip(senate, today, senateHeld)];
}

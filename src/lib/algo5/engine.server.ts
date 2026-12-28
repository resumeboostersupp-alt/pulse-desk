// algo5 (the learning engine, round 5 of 175): the store reads and writes of the missing-input read and the stock watch.
// Routes (src/routes/api/jobs.ts, cron secret, database window only):
//   mode=algo5-dry     tonight's algo5 block computed in full and printed; writes nothing.
//   mode=algo5-check   counts only: nights carrying the block, what each asked for, the stock records as they stand, and
//                      how many Weather rows carry the two shadow challengers (wx-width-v1, wx-models-v1).
// The nightly step (algo2/nightly.server.ts) writes the block into the night's algo_nightly row (summary->'algo5'). Reads:
//   the board: algo1's readBoard (the shown chance's own graded first rows) and the first rows' labels;
//   the season file's box scores and the stations' finished days, both already stored;
//   the stock records: kind, slot, names written and whether graded_at is set: never detail, hit or outcome.
// No forward challenger's field is read. It proposes only: no chance, pick, page, verdict or register entry changes.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import { algo1Scan, readBoard } from "../algo1/engine.server.ts";
import { JUDGE_FENCE } from "../algo1/params.ts";
import { scoredRows } from "../algo1/scan.ts";
import { algo5Params as A, missRule, SERIES_READING, stockRecords, stockWatch } from "./params.ts";
import { missingInputs, type MissRow, type Reading, type Season } from "./missing.ts";
import { watchStocks, type StockRow } from "./stocks.ts";
import { milestone, selfNotes5 } from "./self.ts";

/** Labels of the first crowd rows (the player's name, the range of degrees). No grade is selected. */
async function readLabels(sql: Sql): Promise<Map<string, string>> {
  const rows = await sql<{ subject: string; label: string | null }>`
    select distinct on (subject) subject, detail->>'label' as label from estimates
    where kind = 'crowd' and detail->>'group' = any(${[...missRule.groups]}::text[]) order by subject, made_at`;
  return new Map(rows.map((r) => [r.subject, r.label ?? ""]));
}

/** The stations' finished days from both stores: a final climate report first, then NCEI, then ACIS, per figure. */
export async function readStations(sql: Sql, from: string): Promise<Map<string, Map<string, Reading>>> {
  const stations = [...new Set(Object.values(SERIES_READING).map((s) => s.station))];
  const rows = await sql<{ station: string; day: string; high: number | null; low: number | null; precip: number | null; at: number }>`
    select station, to_char(day, 'YYYY-MM-DD') as day, high, low, precip, case when source = 'cli' then 0 else 1 end as at from climate_reports
      where station = any(${stations}::text[]) and day >= ${from}::date and final
    union all
    select station, to_char(day, 'YYYY-MM-DD') as day, high, low, precip, 2 as at from climate_acis where station = any(${stations}::text[]) and day >= ${from}::date
    order by at`;
  const out = new Map<string, Map<string, Reading>>();
  const n = (v: number | null) => (v == null ? null : Number(v));
  for (const r of rows) {
    const days = out.get(r.station) ?? new Map<string, Reading>();
    const was = days.get(r.day);
    days.set(r.day, { high: was?.high ?? n(r.high), low: was?.low ?? n(r.low), precip: was?.precip ?? n(r.precip) });
    out.set(r.station, days);
  }
  return out;
}

export async function readStockRows(sql: Sql): Promise<StockRow[]> {
  const rows = await sql<{ kind: string; slot: string; names: number | null; graded: boolean }>`
    select kind, slot, quoted as names, graded_at is not null as graded from estimates
    where subject = 'stocks' and kind = any(${stockRecords.map((r) => r.kind)}::text[]) order by kind, slot`;
  return rows.map((r) => ({ kind: r.kind, slot: r.slot, names: r.names == null ? null : Number(r.names), graded: r.graded === true }));
}

type Weak = Array<{ kind: string; key: string }>;

/** Tonight's algo5 block, computed (no write). `weaknesses` is the night's own ranked list. */
export async function algo5Block(sql: Sql, now: number, weaknesses: Weak, season: Season) {
  const t0 = Date.now();
  const night = new Date(now).toISOString().slice(0, 10);
  const board = (await readBoard(sql)).filter((b) => Date.parse(b.made) <= now);
  const [labels, made] = [await readLabels(sql), new Map(board.map((b) => [b.subject, b.made]))];
  const rows: MissRow[] = scoredRows(board).rows.filter((r) => missRule.groups.includes(r.g)).map((r) => ({ ...r, made: made.get(r.t) ?? "", label: labels.get(r.t) ?? "" }));
  // A station store that cannot be read leaves the Weather inputs unread and says so; the rest of the block still stands.
  const unread: string[] = [];
  const store = await readStations(sql, new Date(now - (missRule.dueDays + 60) * 86_400_000).toISOString().slice(0, 10)).catch((e) => {
    unread.push(`station days: ${e instanceof Error ? e.message.slice(0, 120) : "unknown"}`);
    return new Map<string, Map<string, Reading>>();
  });
  const missing = missingInputs({ night, rows, weaknesses, season, store });
  const stocks = { registerId: stockWatch.registerId, records: watchStocks(await readStockRows(sql), now), note: "counts only: no return, hit or benchmark of a stock record is read" };
  const ms = milestone(JUDGE_FENCE, night);
  return { version: A.version, night, at: new Date(now).toISOString(), missing, unread, stocks, milestone: ms, self: selfNotes5({ missing, unread, stocks: stocks.records, milestone: ms }), ms: Date.now() - t0, scored: rows.length };
}

const loadSeason = async (sql: Sql): Promise<Season> => (await import("../nfl-season.server.ts")).loadNflSeason({ sql });

/** The dry route: tonight's weakness list computed on the store as it is, then the block. */
export async function algo5Dry(sql: Sql, now: number = Date.now()) {
  const { summary } = await algo1Scan(sql, now);
  return { ok: true, dry: true, wrote: false, ...(await algo5Block(sql, now, summary.weaknesses, await loadSeason(sql))) };
}

/** The night's write: the block into the night's algo_nightly row, once. */
export async function algo5Store(sql: Sql, now: number = Date.now(), season?: Season): Promise<{ wrote: boolean; note: string }> {
  const night = new Date(now).toISOString().slice(0, 10);
  const [row] = await sql<{ has: boolean; weaknesses: unknown }>`select (summary -> ${A.summaryKey}) is not null as has, summary -> 'weaknesses' as weaknesses from algo_nightly where night = ${night}::date`;
  if (!row) return { wrote: false, note: `no engine night ${night} stored yet` };
  if (row.has) return { wrote: false, note: `algo5 block already stored for ${night}` };
  const w = (typeof row.weaknesses === "string" ? JSON.parse(row.weaknesses) : row.weaknesses) as Weak | null;
  const b = await algo5Block(sql, now, Array.isArray(w) ? w : [], season ?? (await loadSeason(sql)));
  await sql`update algo_nightly set summary = summary || jsonb_build_object(${A.summaryKey}::text, ${JSON.stringify(b)}::jsonb) where night = ${night}::date`;
  return { wrote: true, note: `algo5: ${b.missing.pairs.filter((p) => p.asked).length} inputs asked for of ${b.missing.pairs.length} pairs, ${b.stocks.records.filter((r) => r.flags.length).length} stock records flagged${b.unread.length ? `, not read: ${b.unread.map((u) => u.split(":")[0]).join(", ")}` : ""}` };
}

/** Counts only. */
export async function algo5Check(sql: Sql, now: number = Date.now()) {
  const nights = await sql<{ night: string; block: unknown }>`
    select night::text as night, jsonb_build_object('pairs', summary->'algo5'->'missing'->'pairs', 'unread', summary->'algo5'->'missing'->'unread', 'notRead', summary->'algo5'->'unread', 'self', summary->'algo5'->'self', 'ms', summary->'algo5'->'ms') as block
    from algo_nightly where (summary -> 'algo5') is not null order by night desc limit 7`;
  // The two shadow Weather challengers: rows written and spoken by day, and why a row is silent. No grade is selected.
  const shadow = await sql<{ day: string; rows: number; width: number; models: number; why: string | null }>`
    select to_char(made_at at time zone 'UTC', 'YYYY-MM-DD') as day, count(*)::int as rows, count(*) filter (where jsonb_typeof(detail->'oursWidth') = 'number')::int as width,
      count(*) filter (where jsonb_typeof(detail->'oursModels') = 'number')::int as models, max(detail->>'oursWidthWhy') as why
    from estimates where kind = 'crowd' and detail->>'group' = 'Weather' and detail ? 'widthV' group by 1 order by 1 desc limit 7`;
  return { ok: true, version: A.version, nightsWithBlock: nights, shadow, stocks: watchStocks(await readStockRows(sql), now), milestone: milestone(JUDGE_FENCE, new Date(now).toISOString().slice(0, 10)), note: "names and counts only: no size, direction, return or forward row's outcome is selected" };
}

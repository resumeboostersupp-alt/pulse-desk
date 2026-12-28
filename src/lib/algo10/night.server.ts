// algo10 (the learning engine, round 10 of 175, the retrospective): what the nightly blocks share. Before this each block
// asked for the night's row up to three times and read the first crowd rows for itself (the board four times, the first
// rows' stamps and labels once each). Now a night asks for each of them once and hands it on.
//   nightRow     the night's stored row: which blocks it holds, its search and its weakness list.
//   nightReads   the board and the first rows' stamps and labels, each read at most once, when first asked for.
//   storeBlock   a block into the night's row, only if that night does not hold it yet; the check is part of the write.
// Store only; proposes only.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import type { BoardRow } from "../bp2/scoreboard.ts";
import { readBoard } from "../algo1/engine.server.ts";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

export type NightRow = { blocks: ReadonlySet<string>; search: unknown; weaknesses: unknown };
/** The night's stored row, or null while the scan has not run. */
export async function nightRow(sql: Sql, night: string): Promise<NightRow | null> {
  const [r] = await sql<{ keys: string[] | null; search: unknown; weaknesses: unknown }>`
    select (select array_agg(k) from jsonb_object_keys(summary) k) as keys, summary -> 'search' as search, summary -> 'weaknesses' as weaknesses from algo_nightly where night = ${night}::date`;
  return r ? { blocks: new Set(r.keys ?? []), search: asJson(r.search), weaknesses: asJson(r.weaknesses) } : null;
}

/** A contract's first crowd row: its write time, our chance's own input stamps and its label. */
export type FirstNote = { subject: string; made: string; forecastAt: string | null; correctionAt: string | null; seasonAt: string | null; label: string | null };
/** One read for the skeptic's stamps and the missing-input read's labels. No grade and no chance is selected. */
export async function readFirstNotes(sql: Sql): Promise<FirstNote[]> {
  return sql<FirstNote>`
    select distinct on (subject) subject, to_char(made_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as made,
      detail->>'forecastAt' as "forecastAt", detail->>'correctionAt' as "correctionAt", detail->>'seasonAt' as "seasonAt", detail->>'label' as label
    from estimates where kind = 'crowd' order by subject, made_at`;
}

export type NightReads = { board: () => Promise<BoardRow[]>; firstNotes: () => Promise<FirstNote[]> };
/** Each read is made when first asked for and then handed on. A read that failed is asked again by the next block. */
export function nightReads(sql: Sql): NightReads {
  const once = <T,>(read: () => Promise<T>) => {
    let kept: Promise<T> | null = null;
    return () => (kept ??= read().catch((e) => { kept = null; throw e; }));
  };
  return { board: once(() => readBoard(sql)), firstNotes: once(() => readFirstNotes(sql)) };
}

export type Night = { night: string; row: NightRow | null; reads: NightReads };
export async function openNight(sql: Sql, now: number): Promise<Night> {
  const night = new Date(now).toISOString().slice(0, 10);
  return { night, row: await nightRow(sql, night), reads: nightReads(sql) };
}

export type Stored = { wrote: boolean; note: string };
/** Works a block out and stores it under `key`, once a night. */
export async function storeBlock(sql: Sql, n: Night, key: string, build: (row: NightRow) => Promise<{ block: unknown; note: string }>): Promise<Stored> {
  if (!n.row) return { wrote: false, note: `no engine night ${n.night} stored yet` };
  const already = { wrote: false, note: `${key} block already stored for ${n.night}` };
  if (n.row.blocks.has(key)) return already;
  const { block, note } = await build(n.row);
  const wrote = await sql<{ ok: number }>`update algo_nightly set summary = summary || jsonb_build_object(${key}::text, ${JSON.stringify(block)}::jsonb) where night = ${n.night}::date and (summary -> ${key}::text) is null returning 1 as ok`;
  return wrote.length ? { wrote: true, note } : already;
}

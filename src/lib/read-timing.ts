// tabs26: what a page's stored reads cost, measured on the server. A timing read runs the page's own loaders one at a
// time over an sql that notes each statement (when it started, how long it took, how many rows came back) and answers
// with the notes, so a slow page is changed where the time goes. It reads only: a statement that would write is not
// sent (it answers no rows and is counted). Pure apart from the sql it wraps.
import type { Sql } from "./db.ts";

export type QueryNote = { sql: string; startMs: number; ms: number; rows: number; bytes: number; failed?: string };
export type StageNote = { stage: string; ms: number; dbMs: number; queries: QueryNote[]; queriesCut: number; skippedWrites: number; failed: string | null };

/** Whether a statement only reads: it starts with select or with, and holds no data-changing clause. */
export function readsOnly(text: string): boolean {
  const t = text.replace(/--[^\n]*/g, " ").trim();
  return /^(select|with)\b/i.test(t) && !/\b(insert\s+into|delete\s+from|update\s+[a-z_."]+(\s+(as\s+)?[a-z_]+)?\s+set|for\s+update)\b/i.test(t);
}

/** The statement on one line, cut short. Values are parameters ($1), so nothing a caller sent is in it. */
export const shortSql = (text: string, max = 110): string => {
  const one = text.replace(/\s+/g, " ").trim();
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
};

/** The time covered by at least one statement: overlapping statements are counted once. */
export function coveredMs(notes: ReadonlyArray<{ startMs: number; ms: number }>): number {
  let end = -Infinity;
  let sum = 0;
  for (const n of [...notes].sort((a, b) => a.startMs - b.startMs)) {
    const to = n.startMs + n.ms;
    if (to <= end) continue;
    sum += to - Math.max(end, n.startMs);
    end = to;
  }
  return Math.round(sum);
}

type Raw = Omit<QueryNote, "bytes"> & { got: unknown[] };

/** An sql with the same shape that notes every read and sends no write. */
export function timedSql(sql: Sql, clock: () => number = () => performance.now()): { sql: Sql; notes: Raw[]; skippedWrites: () => number; begin: () => void } {
  let t0 = clock();
  let skipped = 0;
  const notes: Raw[] = [];
  const run = async <T>(text: string, params: unknown[]): Promise<T[]> => {
    if (!readsOnly(text)) {
      skipped++;
      return [];
    }
    const started = clock();
    const note = (got: unknown[], failed?: string) => notes.push({ sql: shortSql(text), startMs: Math.round(started - t0), ms: Math.round(clock() - started), rows: got.length, got, ...(failed ? { failed } : {}) });
    try {
      const rows = await sql.query<T>(text, params);
      note(rows);
      return rows;
    } catch (error) {
      note([], error instanceof Error ? error.message.slice(0, 160) : "failed");
      throw error;
    }
  };
  const tagged = (<T>(strings: TemplateStringsArray, ...values: unknown[]): Promise<T[]> => {
    let text = strings[0];
    for (let i = 0; i < values.length; i++) text += `$${i + 1}${strings[i + 1]}`;
    return run<T>(text, values);
  }) as unknown as Sql;
  tagged.query = <T = Record<string, unknown>>(text: string, params: unknown[] = []) => run<T>(text, params);
  return { sql: tagged, notes, skippedWrites: () => skipped, begin: () => void (t0 = clock()) };
}

const MAX_QUERIES = 40;

/** Runs each stage alone, in order, and says what it cost. The rows' sizes are worked out after the stage's clock stops. */
export async function timeStages(sql: Sql, stages: ReadonlyArray<{ stage: string; run: (sql: Sql) => Promise<unknown> }>, clock: () => number = () => performance.now()): Promise<StageNote[]> {
  const out: StageNote[] = [];
  for (const s of stages) {
    const t = timedSql(sql, clock);
    const began = clock();
    t.begin();
    let failed: string | null = null;
    try {
      await s.run(t.sql);
    } catch (error) {
      failed = error instanceof Error ? error.message.slice(0, 200) : "failed";
    }
    const ms = Math.round(clock() - began);
    const queries = t.notes
      .map(({ got, ...n }) => ({ ...n, bytes: got.length ? JSON.stringify(got).length : 0 }))
      .sort((a, b) => b.ms - a.ms);
    out.push({ stage: s.stage, ms, dbMs: coveredMs(queries), queries: queries.slice(0, MAX_QUERIES), queriesCut: Math.max(0, queries.length - MAX_QUERIES), skippedWrites: t.skippedWrites(), failed });
  }
  return out;
}

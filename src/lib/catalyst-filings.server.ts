// Keeps the catalyst identifier's filing history (catalysts4 stage B; table catalyst_filings, migration 0090) from the
// SEC filing list the Under $10 context step already fetched. No request of its own. Off by default: switched with
// /api/jobs?mode=catalyst-filings-on|catalyst-filings-off. The rows feed the event study once enough history is kept;
// until then the "What moves stocks most" table counts them as "history being filled".
import type { Sql } from "./company-fundamentals.server.ts";
import { kvGet, kvSet } from "./company-fundamentals.server.ts";
import { filingRows, filingTypeKey } from "./catalyst-id/filing-history.ts";

export const FILINGS_STATE_KEY = "catalyst-filings:state";
export type FilingsState = { on: boolean; since: string | null; updatedAt: string | null };

export async function readFilingsState(sql: Sql): Promise<FilingsState> {
  const s = await kvGet<Partial<FilingsState>>(sql, FILINGS_STATE_KEY).catch(() => null);
  return { on: s?.on === true, since: s?.since ?? null, updatedAt: s?.updatedAt ?? null };
}

/** Switches the step on or off. Switching off keeps every stored row. */
export async function setFilingsMode(sql: Sql, on: boolean, now: number = Date.now()): Promise<FilingsState> {
  const was = await readFilingsState(sql);
  const s: FilingsState = { on, since: on ? (was.on ? was.since : new Date(now).toISOString()) : was.since, updatedAt: new Date(now).toISOString() };
  await kvSet(sql, FILINGS_STATE_KEY, s);
  return s;
}

/** Stores the typed rows of one submissions answer when the step is on. Returns how many rows were new (0 when off). */
export async function keepFilingHistory(sql: Sql, symbol: string, json: unknown, today: string, state?: FilingsState): Promise<number> {
  const s = state ?? (await readFilingsState(sql));
  if (!s.on) return 0;
  const rows = filingRows(json, symbol, today);
  if (!rows.length) return 0;
  let added = 0;
  for (let i = 0; i < rows.length; i += 200) {
    const part = rows.slice(i, i + 200);
    const got = await sql<{ accession: string }>`
      insert into catalyst_filings (accession, symbol, form, day, accepted_at, items)
      select accession, symbol, form, day, accepted_at, case when items_text = '' then '{}'::text[] else string_to_array(items_text, ',') end
      from unnest(${part.map((r) => r.accession)}::text[], ${part.map((r) => r.symbol)}::text[], ${part.map((r) => r.form)}::text[],
        ${part.map((r) => r.day)}::date[], ${part.map((r) => r.acceptedAt)}::timestamptz[], ${part.map((r) => r.items.join(","))}::text[])
        as t(accession, symbol, form, day, accepted_at, items_text)
      on conflict (accession) do nothing
      returning accession`.catch(() => null);
    added += got?.length ?? 0;
  }
  return added;
}

/** Counts of stored filing events by identified type (for "history being filled"), with the date range. */
export async function filingHistoryCounts(sql: Sql): Promise<{ on: boolean; total: number; first: string | null; last: string | null; companies: number; byType: Record<string, number> }> {
  const s = await readFilingsState(sql);
  const rows = await sql<{ form: string; items: string[]; n: number }>`select form, items, count(*)::int as n from catalyst_filings group by form, items`.catch(() => []);
  const [span] = await sql<{ first: string | null; last: string | null; companies: number }>`select min(day)::text as first, max(day)::text as last, count(distinct symbol)::int as companies from catalyst_filings`.catch(() => [{ first: null, last: null, companies: 0 }]);
  const byType: Record<string, number> = {};
  let total = 0;
  for (const r of rows) {
    const k = filingTypeKey(r.form, r.items ?? []);
    byType[k] = (byType[k] ?? 0) + Number(r.n);
    total += Number(r.n);
  }
  return { on: s.on, total, first: span?.first ?? null, last: span?.last ?? null, companies: span?.companies ?? 0, byType };
}

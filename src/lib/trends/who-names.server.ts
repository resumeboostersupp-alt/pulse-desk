// earn10: how many kept sentences of yearly and quarterly reports name another listed company, and beside which words
// (/api/jobs?numbers=names; research/earn/round10.md). Counts only: no sentence, no company and no name leaves here. It reads the store,
// writes nothing and asks nobody. Reports filed in 2023 and 2024 are held back and never read.
import type { Sql } from "../db.ts";
import { names, plain } from "./store.server.ts";
import { NEEDED, counter, enough, nameList, namedIn, othersIn, tiesIn, type Count } from "./who-names.ts";

export const PAGE = 1500, BUDGET_MS = 40_000;
/** The years whose papers may be read. */
export const openYear = (y: number, now: number): boolean => Number.isInteger(y) && y >= 2019 && y !== 2023 && y !== 2024 && y <= new Date(now).getUTCFullYear();

export type Held = { year: number; reports: number; count: Count; enough: boolean; needed: typeof NEEDED; next: string | null; ms: number };
/** One year of reports, by their number. `next` is null when the year was read to its end; else ask again with after=next: a part's companies cannot be added to another's. */
export async function namesHeld(sql: Sql, opts: { year: number; after?: string; now?: number; clock?: () => number; page?: number; budgetMs?: number }): Promise<Held | null> {
  const now = opts.now ?? Date.now(), clock = opts.clock ?? (() => performance.now()), page = opts.page ?? PAGE, t0 = clock();
  if (!openYear(opts.year, now)) return null;
  const who = await names(), firms = await sql<{ cik: string; symbol: string }>`select cik, symbol from filing_companies where symbol is not null`;
  const symbolOf = new Map(firms.map((f) => [f.cik, plain(f.symbol)])), c = counter(nameList([...who].map(([s, v]) => [s, v.name] as const)));
  let after = opts.after ?? "", reports = 0, next: string | null = null;
  for (;;) {
    const rows = await sql<{ accession: string; cik: string; added: unknown }>`
      with p as (select accession, cik from filing_queue where accession > ${after} and kind = 'periodic' and status = 'done' and filed >= ${`${opts.year}-01-01`}::date and filed <= ${`${opts.year}-12-31`}::date order by accession limit ${page})
      select p.accession, p.cik, (select coalesce(jsonb_agg(s), '[]'::jsonb) from filing_changes c, jsonb_array_elements_text(c.added) s where c.accession = p.accession) as added from p order by p.accession`;
    for (const r of rows) {
      const added = (typeof r.added === "string" ? JSON.parse(r.added) : r.added) as unknown;
      if (!Array.isArray(added) || !added.length) continue;
      reports++;
      for (const s of added) c.add(symbolOf.get(r.cik) ?? "", String(s));
    }
    const last = rows[rows.length - 1];
    if (!last || rows.length < page) break;
    after = last.accession;
    if (clock() - t0 > (opts.budgetMs ?? BUDGET_MS)) { next = after; break; }
  }
  const count = c.done();
  return { year: opts.year, reports, count, enough: enough(count), needed: NEEDED, next, ms: Math.round(clock() - t0) };
}

export type LotRow = { cik: string; paper: string; form: string; filed: string; place: number; name: string; text: string };
/** earn13: the kept sentences themselves, for the readers of part one (register 2026-12-31-earn13-who-names-whom), gzipped by the route: each
 *  with the first listed company it names, without those that stand only beside words for a lender, a merger or a court (NEEDED's lot). At
 *  most two a company and the order are the drawing script's. `next` as in namesHeld. */
export async function namesLot(sql: Sql, opts: { year: number; after?: string; now?: number; clock?: () => number; page?: number; budgetMs?: number }): Promise<{ registerId: string; lot: "kept"; year: number; next: string | null; rows: LotRow[] } | null> {
  const now = opts.now ?? Date.now(), clock = opts.clock ?? (() => performance.now()), page = opts.page ?? PAGE, t0 = clock(), rows: LotRow[] = [];
  if (!openYear(opts.year, now)) return null;
  const who = await names(), firms = await sql<{ cik: string; symbol: string }>`select cik, symbol from filing_companies where symbol is not null`;
  const symbolOf = new Map(firms.map((f) => [f.cik, plain(f.symbol)])), list = nameList([...who].map(([s, v]) => [s, v.name] as const));
  let after = opts.after ?? "", next: string | null = null;
  for (;;) {
    const got = await sql<{ accession: string; cik: string; form: string; filed: string; added: unknown }>`
      with p as (select accession, cik, form, filed from filing_queue where accession > ${after} and kind = 'periodic' and status = 'done' and filed >= ${`${opts.year}-01-01`}::date and filed <= ${`${opts.year}-12-31`}::date order by accession limit ${page})
      select p.accession, p.cik, p.form, p.filed::text as filed, (select coalesce(jsonb_agg(s.v order by c.section, s.i), '[]'::jsonb) from filing_changes c, jsonb_array_elements_text(c.added) with ordinality s(v, i) where c.accession = p.accession) as added from p order by p.accession`;
    for (const r of got) {
      const added = (typeof r.added === "string" ? JSON.parse(r.added) : r.added) as unknown;
      if (Array.isArray(added)) added.forEach((x, place) => {
        const text = String(x), first = namedIn(text, list, symbolOf.get(r.cik) ?? "").find((n) => n.sure);
        if (first && (tiesIn(text).length || !othersIn(text).length)) rows.push({ cik: r.cik, paper: r.accession, form: r.form, filed: r.filed, place, name: first.name, text });
      });
    }
    const last = got[got.length - 1];
    if (!last || got.length < page) break;
    after = last.accession;
    if (clock() - t0 > (opts.budgetMs ?? BUDGET_MS)) { next = after; break; }
  }
  return { registerId: "2026-12-31-earn13-who-names-whom", lot: "kept", year: opts.year, next, rows };
}

// earn7: how many papers of each kind are stored, by year, and how many of them were ever opened (/api/jobs?filings=forms). It is the
// ground for choosing the next kind of paper to read. One query over the store: no outside host, nothing written, no price.
type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;
export type FormYear = { papers: number; companies: number; opened: number };

/** Amendments stand with their form, all 424B prospectuses together; an 8-K stands once under each of its items. */
export async function formsByYear(sql: Sql): Promise<{ v: 1; what: Record<string, Record<string, FormYear>>; note: string }> {
  const rows = await sql.query<{ what: string; y: number; n: number; c: number; o: number }>(`
    with p as (
      select f.accession, f.cik, extract(year from f.filed)::int as y, regexp_replace(upper(trim(f.form)), '/A$', '') as form, f.items, (q.accession is not null) as opened
      from sec_filings f left join filing_queue q on q.accession = f.accession and q.status = 'done')
    select k.what, p.y, count(*)::int as n, count(distinct p.cik)::int as c, count(*) filter (where p.opened)::int as o
    from p cross join lateral (
      select case when p.form ~ '^424B' then '424B' else p.form end as what where p.form <> '8-K'
      union all select distinct '8-K ' || i from unnest(regexp_split_to_array(p.items, '[,\\s]+')) i where p.form = '8-K' and i ~ '^\\d\\.\\d\\d$') k
    group by 1, 2 order by 1, 2`);
  const what: Record<string, Record<string, FormYear>> = {};
  for (const r of rows) (what[r.what] ??= {})[String(r.y)] = { papers: Number(r.n), companies: Number(r.c), opened: Number(r.o) };
  return { v: 1, what, note: "opened counts the papers the filings reader has read; other readers (small deals, insiders, causes) keep their own" };
}

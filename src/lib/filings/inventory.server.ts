// What the filings store holds and how late it is (earn1, 2026-12-30): counts only, for the builders and the integrator
// (/api/jobs?filings=inventory). Reads the store; asks no outside host, writes nothing, reads no price.
import { trueAcceptedSql } from "./clock.ts";
import { SIZE_CAP_BYTES, filingsStatus, tableBytes } from "./reader.server.ts";
import { SIZE_CAP_BYTES as LISTS_CAP_BYTES } from "../history/sec-filings.server.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;
/** Days back over which the lateness of new filings is measured. */
export const LATE_DAYS = 14;

export async function filingsInventory(sql: Sql, now: number): Promise<Record<string, unknown>> {
  const since = new Date(now - LATE_DAYS * 86_400_000).toISOString();
  const byYear = await sql`
    select kind, extract(year from filed)::int as year, count(*)::int as papers, count(*) filter (where status = 'done')::int as read, count(*) filter (where status = 'skip')::int as "couldNotRead", count(distinct cik)::int as companies
    from filing_queue group by 1, 2 order by 1, 2`;
  // Hours from the SEC's acceptance (its clock read right) to our list row, then to the paper being read. Rows a first list read brought in late
  // (a company's back years) are not in it: only papers accepted in the last days are.
  const T = trueAcceptedSql("f");
  const lists = await sql.query(`
    select form, count(*)::int as n, percentile_cont(array[0.5, 0.9, 1]) within group (order by extract(epoch from first_seen - ${T}) / 3600.0) as "hoursHalfNineTenthsAll"
    from sec_filings f where filed >= $1::timestamptz::date and ${T} >= $1::timestamptz and form in ('8-K', '10-Q', '10-K', '6-K', '20-F') group by 1 order by 1`, [since]);
  const papers = await sql.query(`
    select kind, count(*)::int as n, count(*) filter (where status = 'done')::int as read,
      percentile_cont(array[0.5, 0.9, 1]) within group (order by extract(epoch from first_seen - ${T}) / 3600.0) as "hoursToTheList",
      percentile_cont(array[0.5, 0.9, 1]) within group (order by extract(epoch from done_at - ${T}) / 3600.0) filter (where status = 'done') as "hoursToRead"
    from filing_queue f where filed >= $1::timestamptz::date and ${T} >= $1::timestamptz group by 1 order by 1`, [since]);
  const [kept] = await sql`
    select (select count(*) from filing_changes where section = 'PR')::int as "releaseSentences", (select count(distinct accession) from filing_changes where section <> 'PR')::int as "reportsWithChanges",
      (select count(*) from filing_events)::int as warnings, (select count(*) from filing_features where f ? 'tone_doc_neg' or f ? 'tone_pr_neg')::int as "withTone", (select count(*) from filing_features where f ? 'xbrl_end')::int as "withFigures"`;
  const [lb] = await sql<{ b: number; n: number }>`select pg_total_relation_size('sec_filings'::regclass)::float8 as b, (select count(*) from sec_filings)::int as n`;
  const status = await filingsStatus(sql, now);
  const left = (status.queue as Array<{ status: string; kind: string; n: number }>).filter((q) => q.status === "due" || q.status === "served");
  // A yearly or quarterly paper is one request; a release or an auditor paper needs the filing's index first.
  const requestsLeft = left.reduce((a, q) => a + q.n * (q.kind === "periodic" ? 1 : q.kind === "event" ? 0 : 2), 0);
  return {
    at: new Date(now).toISOString(), companies: status.companies, waiting: status.waiting, requestsLeft, byYear, kept,
    late: { acceptedSince: since.slice(0, 10), lists, papers },
    room: { papersBytes: await tableBytes(sql), papersCap: SIZE_CAP_BYTES, listsBytes: Number(lb?.b ?? 0), listsRows: Number(lb?.n ?? 0), listsCap: LISTS_CAP_BYTES },
  };
}

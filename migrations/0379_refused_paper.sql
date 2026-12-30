-- 2026-12-30. The SEC refused one paper (403) at 15:36 UTC, on the first request of the back-years reader. The reader takes
-- the first company not finished and its oldest paper not read, so that paper would have been asked for first again and could
-- stop every SEC reader each day. It is set aside by name, as src/lib/filings/reader.server.ts now does itself (REFUSED_NOTE).
-- Nothing is deleted. Only while the pause of that refusal is the one on record.
update filing_queue set status = case when status = 'done' then 'done' else 'skip' end, note = 'the SEC refused this paper (403)'
where accession = (
  select q.accession from filing_queue q
  where q.cik = (select c.cik from filing_companies c where not c.pass1_done order by c.cik limit 1)
    and q.pass = 1 and q.kind <> 'event' and (q.status = 'due' or (q.status = 'done' and q.note = 'read ahead of its turn'))
  order by q.filed, q.accession limit 1)
and exists (select 1 from kv where key = 'sec-refusal' and value->>'status' = '403' and (value->>'at')::float8 between 1798644900000 and 1798645200000);

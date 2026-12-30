# The years before 2019: what to fetch, from where, and what it costs (plan for round 5)

Nothing here has been fetched. Every number marked "about" is a sum I made, not a measurement. Sizes marked "measured" were read from the live database on 2026-12-30 at 07:00 UTC.

## What is missing

Our stored company filings start on 1 January 2019. The price history starts in December 2011. So for the big rises of 2012 to 2018 we hold two kinds of event already and lack the rest.

| Event, 2012 to 2018 | Held? | Free, permitted source | Requests | Room needed |
|---|---|---|---:|---:|
| Results dates | **Yes**: Nasdaq's calendar kept from earlier rounds, 52,988 stock-days, 2012 to 2018 | none needed | 0 | 0 |
| Splits | **Yes**, with the price history | none needed | 0 | 0 |
| Agreements, deals closed, change of chiefs, other news (8-K with its item codes) | No | SEC filing lists, the older pages | about 6,000 | about 8 MB packed |
| Offering papers, stakes over 5%, insider-form days | No | the same pages | 0 more | in the 8 MB |
| Which companies were taken off an exchange, and when | No | SEC quarterly index of all filings, 32 files | 32 | about 5 MB kept |
| Fed decision days | 2026 on in the kept export | the Fed's own yearly calendar pages | 8 | nothing to speak of |
| Drug approvals | No | openFDA, which the site already reads | about 50 | under 1 MB |
| Headlines | No | none found that is free, dated and allowed for 2011 to 2018 | - | - |

**Headlines stay a gap.** A rise caused by a news story with no filing will read "no event found". The page has to say so.

## The filing pages

The SEC gives each company one list of its latest filings, and the older ones in further pages. The site's backfill reads only the first and drops everything before 2019.

- **Who.** About 2,500 of today's stocks were trading by 2018. Each needs its first list (to learn the names of its older pages) and one or two older pages: about 6,000 requests.
- **Pace.** The site's existing SEC reader: one request each 250 ms, the contact header, and a full day's stop for every SEC reader after one refusal. 30 companies a run, as the backfill does now. 120 a run would finish in about 21 runs. Nothing runs from this Mac.
- **Order.** First the companies with a main-list rise before 2019, so the study can start before the rest is in.

**Room.** `sec_filings` is at 475 MB of its 600 MB cap (measured: 1,989,425 rows, 251 bytes each with indexes). The older years written the same way would need about 200 MB and pass the cap. So they should go in a table of their own, one row a company: the day and the kind of each filing, packed. That is about 10 bytes a filing, about 8 MB in all. The accession number is not kept there. The study only needs day and kind, and the document can be found again from them.

**The helper, as designed.** A collector step `filings before 2019`, off until switched on:

1. Take the next companies from the ordered list. Stop at the time limit, at 120, or when the SEC pause is on.
2. Read the list, then only those older pages whose dates touch 2011 to 2018.
3. Keep `[day, kind]` for the forms the site already types, with the same rule for the first session a filing could move. Then forget the page.
4. Write the company's row whole, with the count of pages read. A company with a page unread is marked and asked again, never shown as "no filings".
5. Answer with counts only.

It needs one small table, so one migration: 0370, written in round 3 with the step (`round3.md`).

**Check before use:** for 2019, where both exist, the packed kinds must match the stored ones day for day.

## Companies that failed or were bought

This is the larger hole. The site's list of US stocks for research has 22,391 names, 15,382 of which no longer trade. The price history has almost none of them.

**Does the stored Marketstack directory hold them? Yes, all six I looked up.** On the site's own explorer page: Twitter, SVB Financial, Xilinx, Activision, Celgene and First Republic are all in it. For SVB (Nasdaq) and First Republic (NYSE) the directory says it **has end-of-day prices**. We never asked for them: neither is in the work list. The directory as a whole counts 8,145 tickers with end-of-day prices that are not in the work list. How many of those are US companies that left is not counted.

**But they are not served.** The registered test of 20 gone companies was run on 2026-12-30 (`2026-12-30-rise2-gone-companies-price-test`): 1 came back full, 3 answered at all, 15 were refused and 2 were empty. Its line was 7 or fewer means no. A name in the directory does not mean its prices are there. So reading all gone companies from Marketstack is **not planned**. The count of companies gone stays as a number beside every result, and the years before 2019 are read as "of the companies still here". Details: `round2.md`, section 4.

**Their filings** are free either way. The SEC keeps the lists of companies that are gone, and the 32 quarterly index files name every company that filed a notice of removal from an exchange. Matching those names to old tickers is hand-heavy and is not costed here.

## Order

1. The 20-name test: done, the answer is no.
2. The filing pages for today's companies with a rise before 2019: built in round 3, off.
3. The index files, for the count of companies taken off an exchange.
4. Fed days and drug approvals.

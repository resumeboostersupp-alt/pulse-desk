# src21: seven small sources stopped, by the owner's yes of 2026-12-28

bp15 listed every outside host against its recorded terms check. The owner said yes to stopping seven small ones now and to adding permitted replacements. Yahoo and Nasdaq.com are not stopped: their replacements are prepared first and shown to the owner.

| Stopped | Record | What it fed | What a visitor sees |
|---|---|---|---|
| bea.gov | robots.txt disallows every path | release dates (GDP, personal income, trade), GDP and PCE questions | the calendar has no BEA lines; the question says why |
| cnbc.com | robots.txt disallows every path but for one search engine | two news feeds | fewer headlines |
| bankofcanada.ca | its terms page refused a builder | Canada's policy rate, rate questions | the rate comes from the other kept source where there is one; the question says why |
| cbssports.com | the publisher's terms forbid automated gathering | NFL role news | items from Google News only (register amendment, entered before the code) |
| federalregister.gov | showed a bot check to a builder | rules and notices naming companies | fewer items |
| boxofficemojo.com | terms forbid robots and scraping | box office questions | the question says why |
| billboard.com | terms forbid tools that aggregate or analyse | Hot 100 and Billboard 200 questions | the question says why |

All seven sit on the gate every server request passes (`src/lib/ingest/refused-hosts.ts`), so no reader, probe or retry can reach them. Question figures stored earlier are not shown (`src/lib/outside/stopped.ts`). The readers' code stays for now and answers as refused; it goes when a replacement lands.

## Changelog lines

- data: We stopped reading seven sources whose rules do not allow it or could not be confirmed: BEA, CNBC, the Bank of Canada, CBS Sports, the Federal Register, Box Office Mojo and Billboard. Some headlines, economic dates and entertainment figures are gone until we add permitted replacements.
- feature: The Swing tab folds away today's stocks from the two setups that did clearly worse than SPY in their own test. They are one tap away, and their full record stays on the page.

## Swing, in the same release

The owner also said yes to folding away the two setups clearly behind SPY. The page picks them from the stored history (both halves' t together at -2 or lower: pullback -6.3, relative-strength leader -3.0; the other three are within chance at that bar). Nothing about their rules, candidates or grading changes.

## Check after the deploy

1. The connection list shows each of the seven as "Not asked", with the reason.
2. The request tally shows no request to any of the seven after the deploy hour.
3. The Economy tab's calendar still shows Census, Labor Department and Fed dates.

# media6: more free sources, and where each one stands (2026-12-14)

Owner, verbatim, 2026-12-14: "we need to improve our sentiment m. Let's continue looking for free sources to add".
Earlier: "We need better sentiment media for everything and attach it to each tab bet and asset stock and commodity price".

Base: refs/remotes/origin/main 5da8014d. Migrations claimed 0235 to 0239.

Earlier verdicts are not re-asked: research/media5-sources.md (19 hosts, 2026-12-14), news-pipeline.ts NEWS_REFUSED,
bet-media/sources.ts, research/sources2-candidates.md, sources4-verdicts.md, and src/lib/ingest/refused-hosts.ts. The
brief adds Business Wire, Accesswire, FRED's CSV and Yahoo options to the refused list; none of them is asked here.

## How each host was checked

From the builder's machine on 2026-12-14, one request at a time per host, User-Agent PulseDesk/1.0: robots.txt first,
then the feed, then the terms page. A 403, 418, 429, 451 or a bot check stops the host: it is recorded and not asked
again by any route. A host is added only when it is free, robots.txt allows the feed, the terms allow automated reading
for a personal, non-commercial site, and no key or account is needed.

## Central banks and regulators

| Source | Host | Verdict | Why |
|---|---|---|---|
| Bank of Japan "what's new" | www.boj.or.jp | ADDED (boj-news) | robots.txt answered 404 (no rules); the feed answers (RSS 2.0); the Bank's copyright page lets its information be copied or reproduced with the Bank named, except for commercial purposes. Note: many items are statistics notices; the yen page matches only items whose title names the Bank of Japan or the yen |
| Swiss National Bank press releases | www.snb.ch | ADDED (snb-press) | robots.txt has no rules for any agent; the feed answers; the SNB's copyright page lets its information be saved, transmitted or used for non-commercial purposes with the source named. Its titles start with their date, which the parser now drops |
| Consumer Financial Protection Bureau newsroom | www.consumerfinance.gov | ADDED (cfpb-news) | robots.txt allows the feed path; US government work. Names banks, card issuers, lenders and fintechs in rules and enforcement actions |
| Sveriges Riksbank press releases | www.riksbank.se | NOT ADDED (terms unclear) | robots.txt allows; the feed answers; the "about the website" and open-data pages describe re-use of archive documents under the Swedish open-data act but say nothing about the website's press releases. A person should read it before it is added |
| Norges Bank press releases | www.norges-bank.no | NOT ADDED (no feed found) | robots.txt allows (crawl delay 5 s); the press-release feed address tried answered 404; not searched further |
| Reserve Bank of New Zealand | www.rbnz.govt.nz | NOT ADDED (not needed) | robots.txt allows every agent but names AI crawlers (ClaudeBot, GPTBot and others) as disallowed; the site's reader is not one, but the kiwi has no page of its own on the site, so no feed was asked |
| UK Financial Conduct Authority news | www.fca.org.uk | NOT ADDED (terms) | robots.txt allows and the feed answers, but the legal terms (3.2) allow pages only for personal viewing and forbid circulating copies to third parties; the Open Government Licence covers only the Data section's figures |
| European Securities and Markets Authority | www.esma.europa.eu | NOT ASKED FURTHER | robots.txt read (no rule against feeds); no feed address was confirmed within this pass |
| US Comptroller of the Currency news | www.occ.gov | NOT ADDED (no feed found) | robots.txt allows; the feed address tried answered 404 |
| FDIC | www.fdic.gov | REFUSED | robots.txt answered 403; not asked again |
| CPSC recalls | www.cpsc.gov | REFUSED | robots.txt answered 403; not asked again |
| Nuclear Regulatory Commission | www.nrc.gov | REFUSED | robots.txt answered 403; not asked again |
| NHTSA recalls API | api.nhtsa.gov | REFUSED | robots.txt answered 403; not asked again |
| FERC news | www.ferc.gov | REFUSED | robots.txt allowed, but the feed answered 403 with a bot check ("Just a moment..."); not asked again |
| FINRA news | www.finra.org | NOT ASKED FURTHER | robots.txt read; no news feed address confirmed within this pass |
| EPA news | www.epa.gov | NOT ASKED FURTHER | robots.txt read; its newsroom feed was not confirmed within this pass |

The outlet table (sentiment-core/outlets.ts) now names the Bank for International Settlements and the Reserve Bank of
Australia (both added by media5) and the three new sources as official voices. Before this they fell through to "not
on the list" and counted as less-established media in the media score; no outlet already on the list changed tier.

## Companies' own announcements

| Source | Verdict | Why |
|---|---|---|
| Company IR newsrooms | ADDED (reuse) | owneryes' newsroom reader (smalldeals/newsrooms.server.ts) already reads band companies' own release feeds and listing pages, robots.txt first, one request a host, refusals held for good. It kept only deal hits; now every item from the last 14 days is also stored as a headline (news_items, source "newsroom", the company's ticker as a high-confidence tag, the company's own voice: listed, never counted as media). No new request: the same body is parsed once more |
| SEC 8-K item text | REUSE, no new request | The filings reader (owneryes, filings/reader.server.ts, mode filings-on, through secRequest) already reads a results 8-K's EX-99.1 and auditor 8-Ks. media6 adds no SEC request while the SEC pause holds. The entity features read the 8-K item codes the site already stores (sec_filings, first_seen as the time known): adverse items 1.03, 2.05, 2.06, 3.01, 4.01, 4.02 are counted as an untested feature |
| PR Newswire | IN (existing) | |
| Business Wire, Accesswire, GlobeNewswire, Newsfile | REFUSED / NOT ADDED (earlier) | never asked |

## Social and community

| Source | Verdict | Why |
|---|---|---|
| Reddit | REFUSED | never asked (refused host) |
| Hacker News | IN (existing) | the bet-media reader already reads it; the Firebase API needs no key |
| Stocktwits | NOT ADDED (earlier verdict kept) | its terms (rev. 2026-07-10) forbid automated access; not re-surveyed |
| GDELT | REFUSED | never asked |

## Transcripts and podcasts

| Source | Verdict | Why |
|---|---|---|
| Earnings-call transcripts (Motley Fool, Seeking Alpha) | NOT ADDED (earlier) | terms: personal use only, or a keyed feed |
| Companies' own transcripts | REUSE | posted on their own newsrooms; the newsroom copy above stores the item's headline when the feed carries it |
| Central-bank press conferences | IN (existing, partly) | the ECB press feed carries its press-conference items; the Federal Reserve's host already has a reader (one reader per host) |
| Market podcasts | NOT ADDED | an episode's title carries little about a named asset; reading the audio would need transcription on the runner, and each show's terms would need a person. Not proposed |

## Owner decisions

- Terms a person must read before adding: Sveriges Riksbank (website re-use terms unclear). Still open from media5:
  FXStreet, OilPrice.com, NBC Sports, CBC Sports, EIN Presswire.
- None needed for what was added: BoJ and SNB allow non-commercial use with the source named; the CFPB is US
  government work; the newsroom copy is the existing reader's own reads.

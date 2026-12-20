# media7: free news sources for sentiment (stage B, 2026-12-20)

Owner, 2026-12-20: "Continue looking for free media sources to add for sentiment analysis". Every source below needs
no key, no account and no signup. Each host was checked from the build machine one request at a time, with the
PulseDesk/1.0 agent, in this order: robots.txt, then the feed, then the terms page. A 403 stopped the host. Hosts
already refused, already read by another reader, or listed in the owner's open terms questions (Yahoo robots;
Riksbank, FXStreet, OilPrice, NBC, CBC, EIN) were not contacted. sources3 (market data feeds) adds no news host,
according to research/sources3-feeds.md on its branch, so no source is added twice.

## Added (news pipeline, src/lib/news-pipeline.ts NEWS_SOURCES)

| Source | Host | What it covers | Names or tabs that gain sentiment | Cadence | Key |
|---|---|---|---|---|---|
| Cision Canada newswire (all releases) | www.newswire.ca | Canadian companies' own releases; many are also listed in New York and name it, as in "(NYSE: MKL)" | Stocks listed in New York and Canada (tagged high from the release's own exchange note): their "company itself" line in News and sentiment, catalyst dates (the PDUFA reader takes it as an own-voice wire), and the Events news stream | every 15 min | no key |
| European Medicines Agency: new medicines and opinions | www.ema.europa.eu | EU opinions on new human medicines (EPARs) | Health Care, at the sector level. The items name the medicine, not the company, so few are tagged to a ticker | every 6 h | no key |
| UK regulators on GOV.UK (CMA, MHRA, Serious Fraud Office, Ofgem) | www.gov.uk | Merger rulings, cartel and big-tech cases, medicine approvals and recalls, fraud charges, energy rules | Companies named by their exact listed name (official voice), plus the Events stream's regulator lane | every 3 h | no key |

Terms as recorded on each source:
- newswire.ca: robots.txt disallows only /search/. Cision's RSS page offers its feeds to readers and aggregators, and
  newswire.ca links to Cision's PR Newswire terms of use. PR Newswire has been read since media round 2 on the same
  basis.
- EMA: robots.txt disallows only admin, user and search paths. EMA's legal notice lets its pages be reproduced or
  distributed for non-commercial and commercial purposes with EMA named as the source.
- GOV.UK: robots.txt disallows /search/all and print pages. The feed used is /search/news-and-communications.atom,
  which is not /search/all. Content is Crown copyright under the Open Government Licence, with the source named. One
  feed covers all four bodies (four organisations[] filters), so the host gets one read every 3 hours.

Duplicate copies: when the same release goes out on both Cision wires (newswire.ca and prnewswire.com), it has the same
title within 24 hours, so assignClusters puts both copies in one cluster and the story counts once
(src/lib/media7/sources.test.ts). Voices: sentiment-core/outlets.ts treats newswire.ca as a company's own release
(never counted as media), and treats EMA and the four UK bodies as official.

Freshness and status:
- Each source has a CONNECTIONS row (Data status) and is in the news-sources-refusals watch.
- Each source has a maxAgeHours rule, shown in the News sources table.
- Health > tab freshness now lists the news pipeline's press and regulator group rows under Events. That gives
  fresh:kv:feed:news-press (1 h) and fresh:kv:feed:news-regulator (3 h). These are per-group rows, not per-source rows:
  the per-source last read is in Sources > News sources.

Load: there are now 23 feeds, at most 8 per run, oldest first. The three new feeds add about 4.5 reads an hour to
roughly 33.

## Checked, not added

| Source | Host | Result |
|---|---|---|
| Fierce Biotech | www.fiercebiotech.com | robots.txt allows, but the home page answered 403. Not asked again; added to refused-hosts.ts (builder machine) |
| BioSpace | www.biospace.com | robots.txt allows and the feed answers (index.rss), but the terms page is a script page with no readable text, so the terms are unverified |
| TheNewswire | www.thenewswire.com | robots.txt allows and the feed answers, but no terms page was found (/terms, /terms-of-use and /legal all returned 404). Its releases are mostly Canadian junior miners the site does not list |
| OFAC | ofac.treasury.gov | The RSS lists sanctions programme pages (newest 2025-02), not dated actions that name companies |
| Department of Energy, EPA | www.energy.gov, www.epa.gov | robots.txt read; no feed address answered (the EPA search feed returned an empty 202) |
| STAT News | www.statnews.com | robots.txt allows the feed, but the terms forbid collecting content by automated means |
| The Register | www.theregister.com | robots.txt disallows every path for every agent except a named list of search engines |
| GeekWire | www.geekwire.com | robots.txt allows, but the terms page answered 403. Not asked again; added to refused-hosts.ts (builder machine) |
| Sky News business | feeds.skynews.com | robots.txt allows the feeds, but Sky's terms page (www.sky.com) is a script page with no readable text |
| Electrek | electrek.co | robots.txt allows the feed, but no terms page was found (/terms-of-use returned 404) |
| Commerce export controls (BIS), CMS | www.bis.gov, www.cms.gov | robots.txt read; neither newsroom offers a feed (the guessed addresses returned 404) |

Each is listed in NEWS_REFUSED, so Sources > News sources says why it is not used.

## Needs a key (not built; owner's list)

None was found in this pass. Earlier rounds list Product Hunt and USPTO (NEWS_REFUSED, status "key").

## Not verified

- Live reads from the deployed collector: the parsers are pinned to copies saved on 2026-12-20.
- How many newswire.ca items will tag a US ticker. In the saved copy, 1 of 20 releases named a New York listing.
- The EMA items' tickers: the feed names medicines, not companies.

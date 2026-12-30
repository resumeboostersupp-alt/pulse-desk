# kpm round 4: what a bet's rules say, and when its money is settled (2026-12-30)

Goal: before trusting a bet, a visitor can see what must happen, who decides, what a tie, a called-off event or a missing
figure does, whether it can close early, and when the money is really settled, in the exchange's own words.

## What was there

An opened market showed the first sentence of the stored rule, a "Settles by" name, the full rules in a closed fold, and
Kalshi's expected decision time where it differs from the close. An opened question showed the rules only in a fold, and
none at all when the exchange did not answer. Matched bets said "Rules may differ." with nothing named.

## Measured on stored rows

2,400 most traded rows of each exchange, 2026-12-30 11:00 UTC (of 12,725 Kalshi and 4,756 Polymarket). Only the first
sentence of each rule could be read this way, at most 220 characters.

| | Kalshi | Polymarket |
|---|---|---|
| a stored rule sentence | 2,400 | 2,400 |
| that sentence says what must happen | 2,400 | 1,863 |
| a source stored for the listing | 125 | 1,774 |
| the event's start time stated in the sentence | 89 | 334 |

- **537 of 2,400 Polymarket rows showed background as "How it settles"** ("The Critics Choice Awards are presented
  annually…").
- **Source names carried words that are not a name**: "IMF PortWatch is above 190 from Dec 28", "Flashscore may be used",
  "NFL rules".
- **Of the 334 Polymarket rows that state a start, the stored close is that very moment for 256.** The page said "Closes".
- Ties, called-off events, missing figures and early close mostly sit past the first 400 characters, which is all that was
  kept, and Kalshi's second rule text and times were thrown away. They could not be counted. `/api/jobs?mode=rule-terms`
  counts them once the next bets run has written them.

## Names and rules that disagree

Found in the 4,800 rows, all on Kalshi:

| What | Rows | Questions | Example |
|---|---|---|---|
| the name lets the number itself win, the rule needs more | 11 | 5 | "3,500 or above"; rule "is above 3500" |
| asks who wins an election, pays on who takes office | 15 | 4 | 2028 president; Maryland senator |
| not a Yes or No: a share pays any amount up to $1 | 12 | 3 | "Tampa · 2–11 rainy days" |

Equal edges in other words are not marked: "$46,250 or above" with "above 46249.99", "66° or below" with "less than 67°",
"At least 130" with "above 129". A check of dates found no disagreement in these rows. The reading is tested on 421 of the
real stored rules (data/fixtures/kpm4-rule-corpus.json).

Matched bets: 18 pairs had both sides in the rows read. In 16 no difference was seen; two (the next French president) close
about a year apart (372 days).

## What changed

1. **Before you trust this bet**, on an opened market and an opened question: each point in the listing's own sentence, and
   one line naming the points "the rules we hold do not say". It falls back to the stored rules when the exchange does not
   answer.
2. **When the money is settled**: trading stops, the result is due, the last moment Kalshi allows itself, the wait before
   payment. For a Polymarket game whose stated end is its start, it says so.
3. **Name and rule differ** and **their rules differ**: marks on the market's line, the reason in full when opened. Nothing
   is hidden, and no order, gap or verdict changed.
4. Background is no longer shown as the rule. "Settles by" shows a name or "not named".
5. The opened question and stored-price times are in New York time, as the cards are (they were UTC).

## Why one catch-all rule stays refused

The college basketball set ("any men's basketball team outside the Big East, Big Ten, Big 12, ACC, and SEC") is one of the
two still refused by `catch-all-rules`. The words are
read correctly: on made-up siblings with all five conferences the test accepts it. What is missing is proof from the stored
set. The stored board (the most traded markets) was searched for "Big East" and "Big Ten" at 11:38 and 12:01 UTC, and
neither is an outcome of a national-title question there. Rules are stored only for outcomes traded in the last day or
matched on the other exchange, so a quiet conference has no rule to compare. Whether each is absent from the store or only
lacks a rule could not be told from the board. So it stays refused, which is the safe answer. The live check is not
limited this way: it reads every outcome's rule from Kalshi itself before it shows such a set.

`catch-all-rules` now answers `refusedWhy`: for a refused wording it knows, each outcome the stored set lacks, by name
("not an outcome of the set", "no rule stored", "settles on other words"). What is accepted did not change.

## Stored fields

Migration **0372** adds `bet_rules.terms`. `bet_rules.rule` and `bets.settles`, which registered records and Best bets read,
are written exactly as before; the tidied source name is for display only. Until the migration is applied, the rule is
written as before and the page reads the points from the stored start of the rules, saying that only the start is stored.

## Not verified

- Nothing was seen in a browser, on a phone or a desktop; the Mac may not run the bet tabs.
- How often each point is present in full rules: known only from `rule-terms` after deploy.
- Kalshi's second rule text and times are read by field name from listings; the test's game listing is written for the test.
- Best bets, the event cards and the Questions list do not carry the new marks.

Requests to an exchange added: none.

## Changelog lines

- feature: Opening a Kalshi or Polymarket bet now shows what to know before trusting it: what must happen, who decides, what a tie or a called-off event does, and whether it can close early. It uses the exchange's own sentences and names what the rules we hold do not say.
- feature: An opened bet now says when the money is settled, not only when trading stops: when the result is due, the latest it can take, and the wait before payment, where the exchange states them. For many Polymarket games the listed end is only the start of the game, and the page says so.
- feature: The market board now marks a bet whose name and rule disagree. "Gold at 3,500 or above" pays only above 3,500, and some bets on who wins an election pay on who takes office.
- feature: When the same bet is on both exchanges, an opened market now names the differences seen in their stored rules, such as the source, the last day or the close. It used to say only "Rules may differ."
- fix: Many Polymarket bets showed background as how they settle, such as "The Critics Choice Awards are presented annually". The page now shows the sentence that decides the bet, or says it has none.
- fix: Times on an opened question and beside stored prices are now in New York time, like the rest of the betting pages. They were in UTC.

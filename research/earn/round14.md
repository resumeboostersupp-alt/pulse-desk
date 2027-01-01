# Earn, round 14: who names whom, the blind test of part one (2027-01-01)

Register: `2026-12-31-earn13-who-names-whom`, part one. Result: `round14.json`; fingerprints: `round13-seals.json`. **Nothing passed, so nothing is
shown.** No page, switch, route or table is new. No price was read. No bar, entry or finder was changed.

## 1. The result

The finder tn1 reads one sentence of a company's own report and says if the listed company named in it is a customer, supplier, partner or rival, and
whether something between the two got better or worse. The bar, for each by itself: right 90 in 100, finds 70 in 100, at least 12 taken and 12 there.

| Kind | Taken | Right | Low end | There | Found | Answer |
|---|---|---|---|---|---|---|
| Customer | 16 | 7 (44%) | 23% | 35 | 20% | **did not pass** |
| Supplier | 11 | 8 (73%) | 43% | 84 | 10% | too few to tell |
| Partner | 50 | 46 (92%) | 81% | 95 | 48% | **did not pass** |
| Rival | 18 | 16 (89%) | 67% | 49 | 33% | **did not pass** |
| Better | 9 | 8 (89%) | 56% | 59 | 14% | too few to tell |
| Worse | 5 | 5 | 57% | 46 | 11% | too few to tell |

"Too few" is no near miss: supplier, better and worse were there often enough (84, 59, 46). The finder took too few of them.

Written first was: right 80 to 95 and found 45 to 80 on each tie. Only partner came near that. The likeliest miss named there, that ties are said in more
ways than 68 sentences show, is what happened.

## 2. Why it failed

- **It is silent.** Of 263 sentences with a tie it said nothing for 177. In 136 of these none of the words stands that we look for beside a tie. Made-up
  examples: "Hosting costs rose with our wider use of Example Cloud"; "The change came from a price correction on Example Clinic's purchases".
- **Supplier:** in about 32 of the 70 silent ones a bank lends money or sells shares for the company. tn1 leaves those out by its task; the readers, who
  were not told so, called most of them suppliers. So the question and the finder did not fit there. That is a fault of the entry, and it does not
  save the kind: it missed some 38 others.
- **Customer:** wrong 9 times in 16. Four were no tie at all, three were suppliers and two were partners: "agreement with" and "from" say little about who pays.
- **Better and worse** are read only where a tie was found, so they miss whatever the tie misses.

This section was worked out after the judging, from counts on the same sentences. It proves nothing about a next version.

## 3. How it was run

- **The lot:** the site's file of 2026, whole (nothing after it), unopened until the lot was drawn. 420 sentences were left, 400 drawn, of 344 companies; 248 from
  quarterly and 152 from yearly reports; none of round 7's 700 companies.
- **Readers:** two AI readers, agents of the builder's session and of the builder's own model, started fresh one after the other. They got a number, a name, a sentence and the
  question, and not the rule, the finder or its answers. **No person labelled anything.**
- **They agreed** on both answers for 371 of 400 (93%): on the tie for 385, on better or worse for 383. A third decided the other 29; none stayed unclear. Readers of one model
  may be wrong alike.
- **Order:** the lot and all answers were fixed by their fingerprints in a commit of their own (`4bdb3a47b` on the work branch); then the finder ran, once.
- One reader said that it sometimes knew the company from elsewhere and that this helped. So a few "there" may not stand in the sentence itself.
- The finder is closed on this lot. A new one needs a new version, a new entry and new sentences. Having seen them, we can use these 400 to write it on.

## 4. What the kept sentences give

Counts only, read at 03:00Z on 1 January (`numbers=names-kept`); the switch is on:

| Kind | Reports | Sentences that name a listed company | Kept | Newest report |
|---|---|---|---|---|
| Yearly | 32 | 740 | 125 | 2026-07-30 |
| Quarterly | 19 | 190 | 28 | 2026-12-15 |

34 companies, 0.08 MB of at most 20, its empty tables and index counted. Part two needs 200 companies that are in neither round 7 nor part one. The yearly reports of
February and March should bring them; that is an expectation, not a count.

They stay shut until 15 April 2027. tn1 will most likely fail there too: it also missed most ties here. The sentences are still worth keeping, as new
ones for whatever comes next. The picker puts a sentence first when tn1 finds a tie, so what it keeps leans a little to those.

## 5. What earn15 should be

**Not a tn2 made of more word rules.** From 20 to 48 found in 100 up to 70 is far, and rules fitted to these 400 would look better than they are.

What this round did show: two readers, blind to each other, name the same tie for 96 sentences in 100. So the better way to the list the owner asked for is to
**let readers read the stored sentences, a batch a round, and show only what two of them agree on.** earn15, in this order:

1. An entry of its own first: the question, with lenders and sellers of shares as a letter of their own ("F, money"), and "only what the sentence itself says".
2. A test against a person. Two fresh readers answer that question for these 400 and their answers are fixed; then the owner marks 50 of them, drawn by lot, without seeing
   any answer. Agreement between two like readers does not prove that they are right; this would say more. It needs no new sentence.
3. Passed: the two lists on a company's page, with sentence, date and link. They are as fresh as the last batch, and the page must say so.

**There are no other new sentences to test on now.** In the site's store 7 from reports of 2025 could go into a lot, and none from 2021 and 2022; 20 of 2026 were left over by this lot.
New ones come with the reports of 2027; the kept ones belong to part two. So a new finder by rules could not be tested before about March anyway.

If the owner does not want that, earn15 should take another item of the track, and who names whom rests until April. One that comes near: the sentences on doubt and weak checks
(round 13, section 1). At 03:00Z back years were read for 2,649 of 3,801 companies (70 in 100; wait for 85), and the finders take 25 for doubt (35 needed) and 31 for weak checks (30
needed).

## 6. Decisions for the owner

1. May agents of a working session read batches of stored sentences, so that answers on which two agree stand on a page after a test? No paid program would read anything; it costs session time.
2. Would the owner mark 50 sentences by hand, about half an hour? It would be the first check by a person in this track.

## 7. For the integrator

No migration, switch or route. After the release, the tests page shows the entry as a described record with these numbers, and Data status still lists part two for
15 April. Nothing else changes.

## 8. Not verified

- Whether the readers are right: no person looked, and no report was opened.
- Whether each company named wrote the sentence that the store says it wrote.
- The word counts in section 2 are rough: they rest on a short list of words.

## Changelog lines

- model: We tested the program that reads if a company calls another one its customer, supplier, partner or rival. It did not pass: it missed more than half of what readers saw. Nothing from it is shown.

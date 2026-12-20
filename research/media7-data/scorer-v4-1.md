# media7 scorer check, run 1 (register 2026-12-20-media7-scorer-v4)

Run: scripts/media7-scorer.mjs on 2026-12-20, once, as registered. Stored result: `scorer-v4-1.json` beside this note.

**Verdict: passed.** Rule reader v4 is the News and sentiment block's reader from this commit on.

## Order of work (each step committed before the next)
1. 2f36be5b register entry. 2. d3c997a5 rules v4, written on DEV only (media6 TEST misses, now DEV). 3. harvest script.
4. 71dee54f TEST labels (364 headlines, 289 about their asset), labelled from the headline before any reader ran.
5. scoring script. 6. one run.

## Results on TEST (N = 289)
| reader | accuracy | macro-F1 | wrong-way | pos P/R | neg P/R |
|---|---|---|---|---|---|
| rules v3 | 0.664 | 0.496 | 5 | 0.62 / 0.41 | 0.38 / 0.16 |
| rules v4 | 0.689 | 0.549 | 5 | 0.65 / 0.42 | 0.50 / 0.26 |

Pass rule: macro-F1 >= 0.526 and wrong-way <= 8: met. McNemar (v4 right / v3 wrong 10, the reverse 3) p = 0.09: reported, not part of the rule.
Per class: stocks 193 pairs 0.48 -> 0.60 macro-F1 (accuracy 0.70 -> 0.74); coins 63, commodities 11, currencies 11, indexes 9,
Treasury 2: unchanged. DEV (fitted, not evidence): media6 0.598 -> 0.880, sentiment3 0.852 -> 0.847.

## What it says
- v4 fixes some misses, but most real leans are still read as neutral (positive recall 0.42, negative 0.26). The block's
  usual miss is still a lean read as neutral; when it calls a stock's lean it was right 24 times in 33.
- DEV gain far larger than TEST gain: the fixes were partly specific to DEV headlines, as expected.
- Relevance is the bigger error outside stocks: of 44 commodity, 27 currency headlines the site called "about" the
  asset, 33 and 16 were not about it (word clashes: "Silver Spring", "Platinum status", "Beef 'O' Brady's", "million-dollar").
  Next round's target (a new registered relevance check), not touched here.

## Consequence
- The News and sentiment block (pages and /api/sentiment3?symbol=) reads v4; stocks' media lean is worded again (the
  gate is 70% on 30+ pairs; v3 was 67% on 30, v4 74% on 193). Coins stay "unclear" (60% on 63).
- Kept on v3 on purpose: the sentiment3 daily records (five forward records name SENTIMENT3_VERSION 1 and the v3 cue
  tables; changing them would end those records) and the media6 features (forward record
  2026-12-14-media6-entity-features-forward is collecting rules-v3 rows). Moving either is a new register entry.

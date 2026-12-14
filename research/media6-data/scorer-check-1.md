# media6 scorer check, run 1 (register 2026-12-14-media6-scorer)

Run: GitHub Actions workflow `media6-eval.yml`, run 49370989956 on builder/media6, 2026-12-14T19:20Z, as registered: one
configuration chosen on DEV by macro-F1, scored ONCE on TEST. Stored result: `scorer-check-1.json` beside this note.

**Verdict: did not pass. The rule reader (rules-v3) is kept.**

## Data

- DEV: the 409 "about" pairs of `data/fixtures/sentiment3-pairs.json` (choice only).
- TEST: `data/fixtures/media6-pairs.json`, 412 new headlines from the site's own News and sentiment block, labelled by
  hand from the headline alone by the guide stored in that file, committed (33c94c80) before any reader ran on them.
  323 are about their asset: 110 positive, 37 negative, 176 neutral; 250 stocks, 40 commodities, 18 coins, 11 currencies,
  3 Treasury, 1 index. Only 5 of the 323 headlines were cut by the targeting step (most name one asset only).
- Word list: Loughran-McDonald master dictionary fetched at run time from the authors' page (sha256 e2d13286…,
  347 positive and 2,345 negative words); never committed.
- Model: mrm8488/distilroberta-finetuned-financial-news-sentiment-analysis at revision ae0eab9a, licence Apache-2.0,
  37 headlines a second on the runner's CPU.

## Results on TEST (N = 323)

| reader | chosen settings (on DEV) | DEV acc / macro-F1 | TEST acc / macro-F1 | TEST wrong-way | McNemar p vs rules |
|---|---|---|---|---|---|
| rules (R, the bar) | rules-v3 | 0.846 / 0.852 | 0.678 / 0.598 | 4 | - |
| **chosen overall: rules on the targeted text (RT)** | - | 0.844 / 0.848 | 0.675 / 0.589 | 3 | 1.000 |
| best word-list family: LT+R | tau 2, negate positive only, no intensifier weight | 0.841 / 0.845 | 0.684 / 0.614 | 6 | 0.625 |
| best model family: FT+R | tau 0.95, margin 0 | 0.758 / 0.759 | 0.564 / 0.528 | 16 | 0.0002 (worse) |

Pass rule (registered): macro-F1 at least rules + 0.03 and wrong-way at most rules + ceil(0.01 N). The chosen reader
scored 0.589 against 0.598 needed 0.628: not met. The word-list family, reported for information only (it was not the
DEV choice), reached 0.614, also short of 0.628. The model family was significantly worse than the rules.

## What it says

- On new headlines every reader is much weaker than on the DEV set (rules 0.85 to 0.60 macro-F1): DEV was labelled
  for the rules' own development and the new set has many more "question" and analysis headlines. The rules miss most
  positive and negative headlines (recall 0.48 and 0.35) and call them neutral; when they do call a side they are
  right about 70% of the time, with 4 wrong-way calls in 323.
- The free finance-news model reads more stance but gets the side wrong far more often (16 wrong-way).
- Nothing here is re-tuned: a new reader would need a new registered entry and a new labelled set.

## Consequence

The media6 features (entity_sentiment_features) keep reader `rules-v3`. The score on the page says it is read by the
site's headline rules.

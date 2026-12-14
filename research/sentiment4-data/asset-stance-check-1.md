## Asset stance model check (2026-12-14-sentiment4-asset-stance-model)
**Verdict: did not pass**
| reader | dev acc | holdout acc | holdout macro-F1 | holdout wrong-way | fresh acc | fresh wrong-way |
|---|---|---|---|---|---|---|
| rules (holdout not clean) | 0.872 | 0.871 | 0.8752 | 2/186 | 0.6949 | 0/59 |
| chosen: DeBERTa-v3-large-mnli-fever-anli-ling-wanli rules-first tau 0.9 margin 0.0 | 0.878 | 0.8495 | 0.8558 | 2/186 | 0.678 | 0/59 |
| finbert: distilroberta-finetuned-financial-news-sentiment-analysis rules-first tau 0.95 margin 0.0 | 0.7805 | 0.7581 | 0.7373 | 6/186 | 0.6949 | 1/59 |
| nli: DeBERTa-v3-large-mnli-fever-anli-ling-wanli rules-first tau 0.9 margin 0.0 | 0.878 | 0.8495 | 0.8558 | 2/186 | 0.678 | 0/59 |
| model | licence | revision | headlines/s |
|---|---|---|---|
| ProsusAI/finbert | cc-by-nc-sa-4.0 | 0bc2ac10dda6 | licence not MIT or Apache-2.0 |
| yiyanghkust/finbert-tone | None | 4921590d3c0c | licence not MIT or Apache-2.0 |
| mrm8488/distilroberta-finetuned-financial-news-sentiment-analysis | apache-2.0 | ae0eab9ad336 | 39.86 |
| MoritzLaurer/deberta-v3-base-zeroshot-v2.0 | mit | 8e7e5af5983a | 7.24 |
| MoritzLaurer/DeBERTa-v3-large-mnli-fever-anli-ling-wanli | mit | b3546ea6b034 | 2.29 |

"""FinBERT-type headline tone for media6's scorer check (GitHub Actions only; never on Vercel).

Registered as research/register.json 2026-12-14-media6-scorer before its first run. Reads the pairs file written by
scripts/media6-eval.mjs (mode pairs) and gives, for each pair, P(positive) and P(negative) of the licensed model on the
part of the headline about the asset ("target"). Nothing is decided here: the thresholds are chosen in media6-eval.mjs.

  python scripts/media6_finbert.py PAIRS.json OUT.json

The model is used only if its card names MIT or Apache-2.0 (recorded with its revision sha); otherwise OUT says so and
the model family is recorded as not run.
"""
import json
import os
import sys
import time

MODEL = "mrm8488/distilroberta-finetuned-financial-news-sentiment-analysis"
ALLOWED = {"mit", "apache-2.0"}
BATCH = 32
MAX_LEN = 128


def licence_of(info):
    card = getattr(info, "card_data", None) or getattr(info, "cardData", None)
    lic = None
    if card is not None:
        lic = card.get("license") if isinstance(card, dict) else getattr(card, "license", None)
    if not lic:
        for t in info.tags or []:
            if t.startswith("license:"):
                lic = t.split(":", 1)[1]
    return (lic or "").lower() or None


def main(src, dst):
    import torch
    from huggingface_hub import model_info
    from transformers import AutoModelForSequenceClassification, AutoTokenizer

    pairs = json.load(open(src))["pairs"]
    info = model_info(MODEL)
    lic = licence_of(info)
    if lic not in ALLOWED:
        json.dump({"model": MODEL, "revision": info.sha, "license": lic, "excluded": "licence not MIT or Apache-2.0", "rows": {}}, open(dst, "w"))
        print(f"{MODEL}: excluded (licence {lic})", flush=True)
        return
    torch.set_num_threads(max(1, os.cpu_count() or 1))
    tok = AutoTokenizer.from_pretrained(MODEL, revision=info.sha)
    model = AutoModelForSequenceClassification.from_pretrained(MODEL, revision=info.sha).eval()
    labels = {int(i): str(l).lower() for i, l in model.config.id2label.items()}
    pos = [i for i, l in labels.items() if l.startswith("pos")][0]
    neg = [i for i, l in labels.items() if l.startswith("neg")][0]
    texts = [p["target"] for p in pairs]
    out = []
    t0 = time.time()
    with torch.inference_mode():
        for i in range(0, len(texts), BATCH):
            enc = tok(texts[i : i + BATCH], truncation=True, max_length=MAX_LEN, padding=True, return_tensors="pt")
            out.extend(torch.softmax(model(**enc).logits, dim=-1).tolist())
    secs = time.time() - t0
    rows = {p["k"]: [round(out[j][pos], 4), round(out[j][neg], 4)] for j, p in enumerate(pairs)}
    json.dump({"model": MODEL, "revision": info.sha, "license": lic, "labels": labels, "seconds": round(secs, 1), "headlinesPerSecond": round(len(texts) / secs, 2) if secs else None, "rows": rows}, open(dst, "w"))
    print(f"{MODEL}: {info.sha[:12]} {lic} {len(texts)} headlines in {round(secs, 1)} s", flush=True)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])

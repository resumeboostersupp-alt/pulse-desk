"""NLI stance reader for sentiment4 (run in GitHub Actions only; never on Vercel).

For each pair (premise = a headline, pro / con = the two claim sentences from src/lib/sentiment4/claim.ts) it gives
P(entailment) of PRO, P(entailment) of CON and, for 3-way models, P(contradiction) of PRO. Nothing else is decided here:
the thresholds live in the TypeScript side (model-config.ts) so the site and the check apply the same rule.

  python scripts/sentiment4_nli.py eval  PAIRS.json OUT.json MODEL [MODEL ...]
  python scripts/sentiment4_nli.py score PENDING.json OUT.json MODEL@REVISION

Input pairs: [{"k": str, "premise": str, "pro": str, "con": str}, ...]. Output: {"models": [{"id", "revision",
"license", "labels", "seconds", "pairsPerSecond", "rows": {k: [e_pro, e_con, c_pro|null]}}]}.
"""
import json
import os
import sys
import time

import torch
from huggingface_hub import model_info
from transformers import AutoModelForSequenceClassification, AutoTokenizer

BATCH = 32
MAX_LEN = 160


def licence_of(info):
    card = getattr(info, "card_data", None) or getattr(info, "cardData", None)
    lic = None
    if card is not None:
        lic = card.get("license") if isinstance(card, dict) else getattr(card, "license", None)
    if not lic:
        for t in info.tags or []:
            if t.startswith("license:"):
                lic = t.split(":", 1)[1]
    return lic


def run(model_ref, pairs):
    mid, _, rev = model_ref.partition("@")
    info = model_info(mid, revision=rev or None)
    revision = info.sha
    tok = AutoTokenizer.from_pretrained(mid, revision=revision)
    model = AutoModelForSequenceClassification.from_pretrained(mid, revision=revision)
    model.eval()
    labels = {int(i): str(l).lower() for i, l in model.config.id2label.items()}
    ent = [i for i, l in labels.items() if l.startswith("entail")]
    con = [i for i, l in labels.items() if l.startswith("contradict")]
    if not ent:
        raise SystemExit(f"{mid}: no entailment label in {labels}")
    ent, con = ent[0], (con[0] if con else None)
    torch.set_num_threads(max(1, os.cpu_count() or 1))
    # Each pair asks two hypotheses: PRO and CON.
    flat = []
    for p in pairs:
        flat.append((p["premise"], p["pro"]))
        flat.append((p["premise"], p["con"]))
    probs = []
    t0 = time.time()
    with torch.inference_mode():
        for i in range(0, len(flat), BATCH):
            chunk = flat[i : i + BATCH]
            enc = tok([a for a, _ in chunk], [b for _, b in chunk], truncation=True, max_length=MAX_LEN, padding=True, return_tensors="pt")
            probs.extend(torch.softmax(model(**enc).logits, dim=-1).tolist())
    secs = time.time() - t0
    rows = {}
    for j, p in enumerate(pairs):
        a, b = probs[2 * j], probs[2 * j + 1]
        rows[p["k"]] = [round(a[ent], 4), round(b[ent], 4), round(a[con], 4) if con is not None else None]
    return {"id": mid, "revision": revision, "license": licence_of(info), "labels": labels, "seconds": round(secs, 1), "pairsPerSecond": round(len(pairs) / secs, 2) if secs > 0 else None, "threads": torch.get_num_threads(), "rows": rows}


def main():
    mode, src, out, *models = sys.argv[1:]
    pairs = json.load(open(src))
    if isinstance(pairs, dict):
        pairs = pairs["pairs"]
    pairs = [p for p in pairs if p.get("pro") and p.get("con")]
    if mode not in ("eval", "score") or not models:
        raise SystemExit(__doc__)
    done = []
    for m in models:
        print(f"{m}: {len(pairs)} pairs", flush=True)
        r = run(m, pairs)
        print(f"  revision {r['revision'][:12]} licence {r['license']} {r['seconds']} s ({r['pairsPerSecond']} pairs/s, {r['threads']} threads)", flush=True)
        done.append(r)
    json.dump({"mode": mode, "models": done}, open(out, "w"))


if __name__ == "__main__":
    main()

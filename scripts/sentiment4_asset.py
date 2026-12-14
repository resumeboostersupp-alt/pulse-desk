"""Asset stance model check for sentiment4 stage c (GitHub Actions only). Registered BEFORE its first run as
research/register.json 2026-12-14-sentiment4-asset-stance-model; the choice rule below is that entry's, frozen.

  python scripts/sentiment4_asset.py PAIRS.json OUT.json

PAIRS from scripts/sentiment4-asset-pairs.mjs. For every candidate whose model card names MIT or Apache-2.0:
  FinBERT-type (text classification on the headline): p_pos, p_neg from its own labels.
  NLI (premise = headline, hypotheses = pro / con about the named asset): p_pos = P(entail pro), p_neg = P(entail con).
Then ONE configuration (model, mode, tau, margin) is chosen on dev only by macro-F1 (ties: dev accuracy, then the
smaller model), the best of each family likewise, and those are scored once on holdout and fresh.
"""
import json
import os
import sys
import time

FINBERT = ["ProsusAI/finbert", "yiyanghkust/finbert-tone", "mrm8488/distilroberta-finetuned-financial-news-sentiment-analysis"]
NLI = ["MoritzLaurer/deberta-v3-base-zeroshot-v2.0", "MoritzLaurer/DeBERTa-v3-large-mnli-fever-anli-ling-wanli"]
SIZE = {m: i for i, m in enumerate(["mrm8488/distilroberta-finetuned-financial-news-sentiment-analysis", "yiyanghkust/finbert-tone", "ProsusAI/finbert", "MoritzLaurer/deberta-v3-base-zeroshot-v2.0", "MoritzLaurer/DeBERTa-v3-large-mnli-fever-anli-ling-wanli"])}
ALLOWED = {"mit", "apache-2.0"}
CLASSES = ["positive", "negative", "neutral"]
TAUS = [round(0.5 + 0.05 * i, 2) for i in range(10)]
MARGINS = [round(0.1 * i, 1) for i in range(7)]
MODES = ["model", "rules-first"]
BATCH = 32
MAX_LEN = 160


def decide(row, rules, mode, tau, margin):
    if mode == "rules-first" and rules != "neutral":
        return rules
    pp, pn = row
    if pp >= tau and pp - pn >= margin:
        return "positive"
    if pn >= tau and pn - pp >= margin:
        return "negative"
    return "neutral"


def score(rows):
    """rows: [(truth, said)] -> accuracy, macro-F1, wrong-way, n."""
    n = len(rows)
    acc = sum(t == s for t, s in rows) / n if n else None
    f1s = []
    for c in CLASSES:
        tp = sum(t == c and s == c for t, s in rows)
        fp = sum(t != c and s == c for t, s in rows)
        fn = sum(t == c and s != c for t, s in rows)
        p = tp / (tp + fp) if tp + fp else 0.0
        r = tp / (tp + fn) if tp + fn else 0.0
        f1s.append(2 * p * r / (p + r) if p + r else 0.0)
    wrong = sum({t, s} == {"positive", "negative"} for t, s in rows)
    return {"n": n, "accuracy": round(acc, 4) if acc is not None else None, "macroF1": round(sum(f1s) / 3, 4), "wrongWay": wrong}


def choose(pairs, probs, models):
    best = None
    dev = [p for p in pairs if p["split"] == "dev"]
    for m in models:
        for mode in MODES:
            for tau in TAUS:
                for margin in MARGINS:
                    s = score([(p["truth"], decide(probs[m][p["k"]], p["rules"], mode, tau, margin)) for p in dev])
                    key = (s["macroF1"], s["accuracy"], -SIZE[m])
                    if best is None or key > best[0]:
                        best = (key, {"model": m, "mode": mode, "tau": tau, "margin": margin, "dev": s})
    return best[1] if best else None


def judge(pairs, probs, cfg):
    out = {}
    for split in ("holdout", "fresh"):
        xs = [p for p in pairs if p["split"] == split]
        out[split] = score([(p["truth"], decide(probs[cfg["model"]][p["k"]], p["rules"], cfg["mode"], cfg["tau"], cfg["margin"])) for p in xs])
        if split == "holdout":
            out["holdoutByClass"] = {c: score([(p["truth"], decide(probs[cfg["model"]][p["k"]], p["rules"], cfg["mode"], cfg["tau"], cfg["margin"])) for p in xs if p["cls"] == c]) for c in sorted({p["cls"] for p in xs})}
    return out


def passes(j):
    h, f = j["holdout"], j["fresh"]
    return f["accuracy"] >= 0.745 and f["wrongWay"] <= 2 and h["accuracy"] >= 0.70 and h["wrongWay"] <= 0.05 * h["n"]


def run_models(pairs):
    import torch
    from huggingface_hub import model_info
    from transformers import AutoModelForSequenceClassification, AutoTokenizer

    sys.path.insert(0, os.path.dirname(__file__))
    from sentiment4_nli import licence_of

    torch.set_num_threads(max(1, os.cpu_count() or 1))
    probs, meta = {}, []
    for mid in FINBERT + NLI:
        info = model_info(mid)
        lic = (licence_of(info) or "").lower()
        if lic not in ALLOWED:
            meta.append({"id": mid, "revision": info.sha, "license": lic or None, "excluded": "licence not MIT or Apache-2.0"})
            print(f"{mid}: excluded (licence {lic or 'none named'})", flush=True)
            continue
        tok = AutoTokenizer.from_pretrained(mid, revision=info.sha)
        model = AutoModelForSequenceClassification.from_pretrained(mid, revision=info.sha).eval()
        labels = {int(i): str(l).lower() for i, l in model.config.id2label.items()}
        nli = mid in NLI
        if nli:
            ent = [i for i, l in labels.items() if l.startswith("entail")][0]
            flat = [(p["premise"], h) for p in pairs for h in (p["pro"], p["con"])]
        else:
            pos = [i for i, l in labels.items() if l.startswith("pos")][0]
            neg = [i for i, l in labels.items() if l.startswith("neg")][0]
            flat = [(p["premise"], None) for p in pairs]
        out = []
        t0 = time.time()
        with torch.inference_mode():
            for i in range(0, len(flat), BATCH):
                chunk = flat[i : i + BATCH]
                enc = tok([a for a, _ in chunk], [b for _, b in chunk], truncation=True, max_length=MAX_LEN, padding=True, return_tensors="pt") if nli else tok([a for a, _ in chunk], truncation=True, max_length=MAX_LEN, padding=True, return_tensors="pt")
                out.extend(torch.softmax(model(**enc).logits, dim=-1).tolist())
        secs = time.time() - t0
        rows = {}
        for j, p in enumerate(pairs):
            rows[p["k"]] = [round(out[2 * j][ent], 4), round(out[2 * j + 1][ent], 4)] if nli else [round(out[j][pos], 4), round(out[j][neg], 4)]
        probs[mid] = rows
        meta.append({"id": mid, "family": "nli" if nli else "finbert", "revision": info.sha, "license": lic, "labels": labels, "seconds": round(secs, 1), "headlinesPerSecond": round(len(pairs) / secs, 2) if secs else None})
        print(f"{mid}: {info.sha[:12]} {lic} {round(secs,1)} s", flush=True)
    return probs, meta


def report(pairs, probs, meta):
    rules = {s: score([(p["truth"], p["rules"]) for p in pairs if p["split"] == s]) for s in ("dev", "holdout", "fresh")}
    ran = [m["id"] for m in meta if "excluded" not in m]
    res = {"registerId": "2026-12-14-sentiment4-asset-stance-model", "models": meta, "rules": rules, "chosen": None, "families": {}}
    if not ran:
        res["verdict"] = "not run: no candidate's licence allows the use"
        return res
    cfg = choose(pairs, probs, ran)
    cfg.update(judge(pairs, probs, cfg))
    res["chosen"] = cfg
    res["verdict"] = "passed" if passes(cfg) else "did not pass"
    for fam, ids in (("finbert", FINBERT), ("nli", NLI)):
        ok = [m for m in ids if m in ran]
        if ok:
            c = choose(pairs, probs, ok)
            c.update(judge(pairs, probs, c))
            res["families"][fam] = c
    return res


def summary(res):
    L = [f"## Asset stance model check ({res['registerId']})", "", f"**Verdict: {res['verdict']}**", ""]
    L.append("| reader | dev acc | holdout acc | holdout macro-F1 | holdout wrong-way | fresh acc | fresh wrong-way |")
    L.append("|---|---|---|---|---|---|---|")
    r = res["rules"]
    L.append(f"| rules (holdout not clean) | {r['dev']['accuracy']} | {r['holdout']['accuracy']} | {r['holdout']['macroF1']} | {r['holdout']['wrongWay']}/{r['holdout']['n']} | {r['fresh']['accuracy']} | {r['fresh']['wrongWay']}/{r['fresh']['n']} |")
    for name, c in [("chosen", res["chosen"])] + list(res["families"].items()):
        if c:
            L.append(f"| {name}: {c['model'].split('/')[-1]} {c['mode']} tau {c['tau']} margin {c['margin']} | {c['dev']['accuracy']} | {c['holdout']['accuracy']} | {c['holdout']['macroF1']} | {c['holdout']['wrongWay']}/{c['holdout']['n']} | {c['fresh']['accuracy']} | {c['fresh']['wrongWay']}/{c['fresh']['n']} |")
    L += ["", "| model | licence | revision | headlines/s |", "|---|---|---|---|"]
    for m in res["models"]:
        L.append(f"| {m['id']} | {m.get('license')} | {(m.get('revision') or '')[:12]} | {m.get('excluded') or m.get('headlinesPerSecond')} |")
    return "\n".join(L) + "\n"


def main():
    src, out = sys.argv[1:3]
    pairs = json.load(open(src))["pairs"]
    probs, meta = run_models(pairs)
    res = report(pairs, probs, meta)
    json.dump({"result": res, "probs": probs}, open(out, "w"))
    text = summary(res)
    print(text)
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        open(os.environ["GITHUB_STEP_SUMMARY"], "a").write(text)


if __name__ == "__main__":
    main()

"""algo5: the pass rule of register 2026-12-28-algo5-input-census-history over both halves' scores.

    python3 judge.py <props-score.json> <weather-score.json>
"""
import json
import sys

props, weather = (json.load(open(p)) for p in sys.argv[1:3])
BAR = {"Props": 0.0010, "Weather": 0.0050}
rows = [{"group": g, "input": k, "asOf": v["asOf"], **{x: v["logLoss"][x] for x in ("n", "gain", "t", "p", "ci95")}, "halves": [h["gain"] for h in v["halves"].values()], "moved": v["moved"]} for g, s in (("Props", props), ("Weather", weather)) for k, v in s.items() if k != "baseline"]
m, worst = len(rows), 0.0
assert m == 21, m
for i, r in enumerate(sorted(rows, key=lambda r: r["p"])):
    worst = max(worst, min(1.0, (m - i) * r["p"]))
    r["holm"] = worst
for r in rows:
    r["fails"] = [n for n, bad in (("Holm", r["holm"] > 0.05), ("gain in both halves", min(r["halves"]) <= 0), ("size", r["gain"] < BAR[r["group"]]), ("as-of", r["asOf"] == "no")) if bad]
    r["earns"] = not r["fails"]
won = sorted((r for r in rows if r["earns"]), key=lambda r: -r["t"])
first = won[:1]
second = [r for r in won[1:] if r["group"] != first[0]["group"]][:1] or won[1:2] if won else []
print(json.dumps({"inputs": m, "goForward": [f"{r['group']}: {r['input']}" for r in first + second], "rows": sorted(rows, key=lambda r: -r["t"])}, indent=1))

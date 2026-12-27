"""models10 item 2c, DESCRIPTIVE and in-sample: the one variant chosen on X in prior_season_dev.py (K 16, w 0.25) laid
on the graded Props first rows, to size the forward test and write its expected answer. Nothing is chosen from it.
    python3 -I research/models10/prior_on_rows.py <export.ndjson> <season.json> <2025.csv.gz>
"""
import csv
import gzip
import json
import math
import re
import sys
from collections import defaultdict

sys.path.insert(0, __file__.rsplit("/", 1)[0])
from first_row_gap import CV, clus, halves, load  # noqa: E402
from prior_season_dev import chance  # noqa: E402
from thin_dev import COL, STATS  # noqa: E402

key = lambda n: re.sub(r"[^a-z]", "", re.sub(r"\b(jr|sr|ii|iii|iv|v)\b\.?", "", n.lower()))
lg = lambda p: math.log(p / (1 - p))
season = json.load(open(sys.argv[2]))
rows, _ = load(sys.argv[1], season)
halves(rows)
prev, ids, pos = defaultdict(list), defaultdict(set), {}
for r in csv.DictReader(gzip.open(sys.argv[3], "rt")):
    if r["season_type"] == "REG" and r["position"] in STATS and float(r["carries"] or 0) + float(r["targets"] or 0) > 0:
        ids[key(r["player_display_name"])].add(r["player_id"])
        pos[r["player_id"]] = r["position"]
        prev[r["player_id"]].append((int(r["week"]), {s: float(r[COL[s]] or 0) for s in COL}))
out = []
thin = [r for r in rows if 3 <= (r.get("games") or 0) <= 6]
for r in thin:
    c = [i for i in ids.get(key(r["name"]), ()) if r["pos"] in (None, pos[i])]
    g = sorted(prev[c[0]], key=lambda x: x[0]) if len(c) == 1 else []
    r["had"] = len(g) >= 3
    r["n"] = r["o"]
    if r["had"]:
        old = [x[1][r["stat"]] for x in g][-16:]
        sh = lg(chance(r["h"], old, 0.25, r["thr"], CV[r["stat"]])) - lg(chance(r["h"], [], 1, r["thr"], CV[r["stat"]]))
        r["n"] = min(0.99, max(0.01, 1 / (1 + math.exp(-(lg(min(0.99, max(0.01, r["o"]))) + sh)))))
    r["gain"] = (r["o"] - r["y"]) ** 2 - (r["n"] - r["y"]) ** 2
    r["gp"] = (r["n"] - r["y"]) ** 2 - (r["p"] - r["y"]) ** 2
H = [r for r in thin if r["had"]]
sz = lambda q: {"gain": clus(q, lambda r: r["gain"]), "gapOurs": clus(q, lambda r: r["d"]), "gapNew": clus(q, lambda r: r["gp"])}
wk = defaultdict(int)
for r in H:
    wk[r["week"]] += 1
print(json.dumps({"thin": len(thin), "withPrevious": len(H), "byWeek": wk, "moved0.005": sum(abs(r["n"] - r["o"]) >= 0.005 for r in H), "all": sz(H), "X": sz([r for r in H if r["X"]]), "C": sz([r for r in H if not r["X"]]),
                  "without previous": clus([r for r in thin if not r["had"]], lambda r: r["d"]), "byStat": {s: clus([r for r in H if r["stat"] == s], lambda r: r["gain"]) for s in COL}}, indent=1))

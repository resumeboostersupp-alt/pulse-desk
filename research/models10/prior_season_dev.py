"""models10 item 2b: does a player's PREVIOUS SEASON help where this season's history is thin (3 to 6 games)? The
site's formula reads this season only, so a returning starter looks like a stranger. Box scores only: no price, no
contract, no 2026 week from 13 on (the props gate's exam weeks start there).

    python3 -I research/models10/prior_season_dev.py <2024.csv.gz> <2025.csv.gz> <2026.csv.gz>

FIXED BEFORE THE FIRST RUN (2026-12-27):
  unit, ladder, baseline, score and clustering: as thin_dev.py (3 to 6 earlier games this season, weeks 6-18).
  variant    P(K, w): the player's last K regular-season games of the previous season (a carry or a target; at least 3
             such games, else the baseline unchanged) join his history, each with weight w against 1 for this season's
             games; the formula's n is the sum of the weights. K = 4, 8, 16; w = 0.25, 0.5, 1. Nine variants.
  halves     2025 season (previous: 2024) split by a hash of the player id into X and C.
  choice     the variant with the highest mean gain on X. It goes on only if its gain is above 0 at t >= 2 on C AND at
             t >= 2 on the 2026 season's weeks 6-12 (previous: 2025). All nine are printed for each sample, with the
             share of units that had a previous season.
"""
import csv
import gzip
import hashlib
import json
import math
import sys
from collections import defaultdict

sys.path.insert(0, __file__.rsplit("/", 1)[0])
from first_row_gap import CV, phi, recal  # noqa: E402
from thin_dev import CAL, COL, LADDER, STATS  # noqa: E402

VARS = [(K, w) for K in (4, 8, 16) for w in (0.25, 0.5, 1.0)]


def chance(cur, old, w, thr, cv):
    xs = [(x, 1.0) for x in cur] + [(x, w) for x in old]
    n = sum(a for _, a in xs)
    mean = sum(a * x for x, a in xs) / n
    var = sum(a * (x - mean) ** 2 for x, a in xs) / (n - 1)
    counted = (sum(a for x, a in xs if x >= thr) + 1) / (n + 2)
    sigma = math.sqrt((n * var + 4 * (cv * mean) ** 2) / (n + 4))
    curve = 1 - phi((thr - 0.5 - mean) / sigma) if sigma > 0 else float(mean >= thr)
    return recal(min(0.99, max(0.01, (n * counted + 8 * curve) / (n + 8))), CAL)


def logs(path, last_week=18):
    out, pos = defaultdict(list), {}
    for r in csv.DictReader(gzip.open(path, "rt")):
        if r["season_type"] != "REG" or r["position"] not in STATS or int(r["week"]) > last_week:
            continue
        if float(r["carries"] or 0) + float(r["targets"] or 0) <= 0:
            continue
        pos[r["player_id"]] = r["position"]
        out[r["player_id"]].append((int(r["week"]), {s: float(r[COL[s]] or 0) for s in COL}))
    for g in out.values():
        g.sort(key=lambda x: x[0])
    return out, pos


def gains(cur, pos, prev, keep, lo=3, hi=6):
    d, base, had, n = {v: defaultdict(list) for v in VARS}, 0.0, 0, 0
    for pid, g in cur.items():
        if not keep(pid):
            continue
        old = [x[1] for x in prev.get(pid, [])]
        for i in range(lo, min(hi + 1, len(g))):
            if g[i][0] < 6:
                continue
            for s in STATS[pos[pid]]:
                h, y, o = [x[1][s] for x in g[:i]], g[i][1][s], [x[s] for x in old]
                b = {t: chance(h, [], 1, t, CV[s]) for t in LADDER[s]}
                ts = [t for t in LADDER[s] if 0.03 <= b[t] <= 0.97]
                if not ts:
                    continue
                n += 1
                had += len(o) >= 3
                b0 = sum((b[t] - (y >= t)) ** 2 for t in ts) / len(ts)
                base += b0
                for K, w in VARS:
                    v = b0 if len(o) < 3 else sum((chance(h, o[-K:], w, t, CV[s]) - (y >= t)) ** 2 for t in ts) / len(ts)
                    d[(K, w)][g[i][0]].append(b0 - v)
    out = {}
    for v, by in d.items():
        k = len(by)
        m = sum(map(sum, by.values())) / n
        se = math.sqrt(k / (k - 1) * sum(sum(x - m for x in q) ** 2 for q in by.values())) / n
        out[f"K{v[0]} w{v[1]}"] = {"gain": round(m, 5), "t": round(m / se, 2)}
    return {"units": n, "weeks": k, "hadPrevious": round(had / n, 3), "baseline": round(base / n, 5), "variants": out}


if __name__ == "__main__":
    p24, _ = logs(sys.argv[1])
    p25, pos25 = logs(sys.argv[2])
    p26, pos26 = logs(sys.argv[3], 12)
    x = lambda pid: int(hashlib.sha256(pid.encode()).hexdigest()[:2], 16) % 2 == 0
    X, C, N = gains(p25, pos25, p24, x), gains(p25, pos25, p24, lambda p: not x(p)), gains(p26, pos26, p25, lambda p: True)
    pick = max(X["variants"], key=lambda k: X["variants"][k]["gain"])
    ok = all(q["variants"][pick]["gain"] > 0 and q["variants"][pick]["t"] >= 2 for q in (C, N))
    full = gains(p26, pos26, p25, lambda p: True, 7, 11)
    print(json.dumps({"X 2025": X, "C 2025": C, "2026 weeks 6-12": N, "chosenOnX": pick, "goesOn": ok, "descriptive, 7+ games, 2026": full}, indent=1))

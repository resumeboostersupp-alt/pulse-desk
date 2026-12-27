"""models10 item 2: can a price-free reading of a THIN history (3 to 6 past games) beat propChance? Developed on 2024,
checked once on 2025, from cached nflverse weekly box scores. No 2026 row, no price and no contract is read here.

    python3 -I research/models10/thin_dev.py <stats_player_week_2024.csv.gz> <stats_player_week_2025.csv.gz>

FIXED BEFORE THE FIRST RUN (2026-12-27):
  unit      a player-stat-game, weeks 6-18: RB (rush, recyds, rec), WR and TE (recyds, rec), QB (rush), with a carry
            or a target that week, and 3 to 6 earlier games that season with a carry or a target (what the site's
            season record counts as a game).
  score     mean Brier over a fixed ladder (yards 10,15,20,25,30,40,50,60,70,80,100; catches 1-7), over the rungs where
            the baseline chance is 0.03 to 0.97. Baseline: propChance with the stored calibration, as the site does.
            t of the paired difference clustered by season week.
  variants  (R) recency: the same formula with game weights 0.5^(age in games / H), scaled to add to n; H = 1, 2, 3, 5.
            (V) volume: the player's games rescaled by r = E / S, E = 0.5^(age/H)-weighted volume a game over its plain
            mean, held to [0.5, 2.0]; H = 1, 2, 3, 5.
            (M) mix: V with r moved by the power 0.5 (half the log move); H = 1, 2, 3, 5.
  choice    the variant with the lowest mean Brier on 2024 alone. It goes on only if it beats the baseline at t >= 2 on
            2025. All 12 are printed for both years.
"""
import csv
import gzip
import json
import math
import sys
from collections import defaultdict

sys.path.insert(0, __file__.rsplit("/", 1)[0])
from first_row_gap import CV, phi, recal  # noqa: E402

CAL = {"a": -0.1927433293795854, "b": 0.8355913883789143}
YDS = (10, 15, 20, 25, 30, 40, 50, 60, 70, 80, 100)
LADDER = {"rush": YDS, "recyds": YDS, "rec": (1, 2, 3, 4, 5, 6, 7)}
STATS = {"RB": ("rush", "recyds", "rec"), "WR": ("recyds", "rec"), "TE": ("recyds", "rec"), "QB": ("rush",)}
COL = {"rush": "rushing_yards", "recyds": "receiving_yards", "rec": "receptions"}
VOLC = {"rush": "carries", "recyds": "targets", "rec": "targets"}


def chance(h, thr, cv, w=None):
    n = len(h)
    w = w or [1.0] * n
    s = sum(w)
    w = [x * n / s for x in w]
    mean = sum(a * b for a, b in zip(w, h)) / n
    var = sum(a * (b - mean) ** 2 for a, b in zip(w, h)) / (n - 1)
    counted = (sum(a for a, b in zip(w, h) if b >= thr) + 1) / (n + 2)
    sigma = math.sqrt((n * var + 4 * (cv * mean) ** 2) / (n + 4))
    curve = 1 - phi((thr - 0.5 - mean) / sigma) if sigma > 0 else float(mean >= thr)
    return recal(min(0.99, max(0.01, (n * counted + 8 * curve) / (n + 8))), CAL)


def ratio(v, H):
    n = len(v)
    w = [0.5 ** ((n - 1 - i) / H) for i in range(n)]
    S = sum(v) / n
    return min(2.0, max(0.5, (sum(a * b for a, b in zip(w, v)) / sum(w)) / S)) if S > 0 else 1.0


def variant(name, H, h, v, thr, cv):
    n = len(h)
    if name == "R":
        return chance(h, thr, cv, [0.5 ** ((n - 1 - i) / H) for i in range(n)])
    r = ratio(v, H) ** (1.0 if name == "V" else 0.5)
    return chance([x * r for x in h], thr, cv)


def units(path):
    logs, pos = defaultdict(list), {}
    for r in csv.DictReader(gzip.open(path, "rt")):
        if r["season_type"] != "REG" or r["position"] not in STATS:
            continue
        f = lambda c: float(r[c] or 0)
        if f("carries") + f("targets") <= 0:
            continue
        pos[r["player_id"]] = r["position"]
        logs[r["player_id"]].append((int(r["week"]), {s: f(COL[s]) for s in COL}, {s: f(VOLC[s]) for s in VOLC}))
    for pid, g in logs.items():
        g.sort(key=lambda x: x[0])
        for i in range(3, min(7, len(g))):
            if g[i][0] < 6:
                continue
            for s in STATS[pos[pid]]:
                yield g[i][0], pos[pid], s, [x[1][s] for x in g[:i]], [x[2][s] for x in g[:i]], g[i][1][s]


def run(path):
    names = [(n, H) for n in "RVM" for H in (1, 2, 3, 5)]
    d, b, cnt = defaultdict(lambda: defaultdict(list)), [], 0
    for wk, _, s, h, v, y in units(path):
        base = {t: chance(h, t, CV[s]) for t in LADDER[s]}
        ts = [t for t in LADDER[s] if 0.03 <= base[t] <= 0.97]
        if not ts:
            continue
        cnt += 1
        b0 = sum((base[t] - (y >= t)) ** 2 for t in ts) / len(ts)
        b.append(b0)
        for nm in names:
            bv = sum((variant(*nm, h, v, t, CV[s]) - (y >= t)) ** 2 for t in ts) / len(ts)
            d[nm][wk].append(b0 - bv)
    out = {}
    for nm, by in d.items():
        n, g = sum(map(len, by.values())), len(by)
        m = sum(map(sum, by.values())) / n
        se = math.sqrt(g / (g - 1) * sum(sum(x - m for x in q) ** 2 for q in by.values())) / n
        out[f"{nm[0]}{nm[1]}"] = {"gain": round(m, 5), "t": round(m / se, 2)}
    return {"units": cnt, "baseline": round(sum(b) / len(b), 5), "variants": out}


if __name__ == "__main__":
    a, b = run(sys.argv[1]), run(sys.argv[2])
    pick = max(a["variants"], key=lambda k: a["variants"][k]["gain"])
    print(json.dumps({"2024": a, "2025": b, "chosenOn2024": pick, "goesOn": b["variants"][pick]["t"] >= 2 and b["variants"][pick]["gain"] > 0}, indent=1))

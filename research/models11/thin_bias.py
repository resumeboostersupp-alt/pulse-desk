"""models11 (register 2026-12-28-models11-thin-history-bias-read): said against happened for thin histories, by role, on box
scores only. Descriptive; every cell is printed. Committed before its first run.

    python3 -I research/models11/thin_bias.py <files folder>
"""
import json
import sys
from collections import defaultdict

sys.path.insert(0, __file__.rsplit("/", 1)[0])
from role_change import STATS, LADDER, chance, cl, units  # noqa: E402
from role_lib import STAT, Season  # noqa: E402


def word(S, u, t):
    r = S.role(u["pid"], t, u["g"])
    then, sn = [x for x in r["then"] if x is not None], [x for x in r["snaps"] if x is not None]
    dr, ds = r["now"] - sum(then) / len(then), sn[-1] - sum(sn) / len(sn)
    up, down = dr <= -0.5 or ds >= 0.10, dr >= 0.5 or ds <= -0.10
    return "mixed" if up and down else "up" if up else "down" if down else "flat"


rows = []
for year, hi in ((2025, 18), (2026, 12)):
    S = Season(sys.argv[1], year, 18)
    for u in units(S, 6, hi):
        w = word(S, u, S.kick[(u["g"][-1][1], u["week"])] - __import__("datetime").timedelta(hours=48))
        for stat in STATS[u["pos"]]:
            h, y = [x[2][STAT[stat][0]] for x in u["g"]], u["y"][STAT[stat][0]]
            c = [(p, t) for t in LADDER[stat] for p in [chance(h, t, stat)] if 0.03 <= p <= 0.97]
            if not c:
                continue
            p, t = min(c, key=lambda x: abs(x[0] - 0.5))
            rows.append({"year": year, "wk": (year, u["week"]), "n": "3-6" if len(u["g"]) <= 6 else "7+", "role": w, "stat": stat, "said": sum(a for a, _ in c) / len(c),
                         "d": sum((y >= b) - a for a, b in c) / len(c), "e": (y >= t) - p, "es": p})
out = {}
for n in ("3-6", "7+"):
    q = [r for r in rows if r["n"] == n]
    cells = {"all": q, **{k: [r for r in q if r["role"] == k] for k in ("up", "flat", "down", "mixed")}, **{f"all {y}": [r for r in q if r["year"] == y] for y in (2025, 2026)},
             **{f"up {y}": [r for r in q if r["role"] == "up" and r["year"] == y] for y in (2025, 2026)}, **{f"up {s}": [r for r in q if r["role"] == "up" and r["stat"] == s] for s in LADDER}}
    out[n] = {k: {"said": round(sum(r["said"] for r in v) / len(v), 3), "happenedMinusSaid": cl(v, lambda r: r["d"], "wk"), "nearEvenSaid": round(sum(r["es"] for r in v) / len(v), 3), "nearEven": cl(v, lambda r: r["e"], "wk")} for k, v in cells.items()}
print(json.dumps(out, indent=1))

"""algo6: register 2026-12-28-algo6-props-shape-history. Same inputs and same mean as the site's Props formula; only the
shape of its curve changes. Units, seasons, rungs and files are algo5's. No price, line or implied total is parsed.

    python3 props_shape.py <files folder>      fits on 2023-2024, scores 2025-2026 once
"""
import json
import math
import sys
from pathlib import Path

import numpy as np
from scipy.special import betainc, gammainc, gammaincc, ndtr

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "algo5"))
import props_inputs as P  # noqa: E402

STAT = ["rush", "recyds", "rec"]
V = [round(0.6 + 0.05 * i, 2) for i in range(25)]
Q = [round(0.02 * i, 2) for i in range(13)]
SHORT = 0.25
OVER = [(0, 0.5), (0.5, 0.8), (0.8, 1.25), (1.25, 2), (2, 1e9)]


class Season(P.Season):
    """algo5's season; the feature hook returns what the descriptive part needs instead of inputs."""

    def __init__(self, folder, year):
        super().__init__(folder, year)
        self.margin = {}
        for r in P.read(f"{folder}/games.csv.gz"):
            if r["season"] == str(year) and r["game_type"] == "REG" and r["home_score"] not in ("", "NA"):
                m = P.num(r["home_score"]) - P.num(r["away_score"])
                self.margin[(r["home_team"], int(r["week"]))], self.margin[(r["away_team"], int(r["week"]))] = m, -m

    def features(self, pid, w, team, known, stat):
        log = self.log[pid]
        share = lambda v: self.snap.get((log[v]["name"], log[v]["team"], v))
        past = [x for x in map(share, known) if x]
        now = self.snap.get((log[max(known)]["name"], team, w))
        return {"share": now / (sum(past) / len(past)) if past and now is not None else None, "margin": self.margin.get((team, w))}


def table(us):
    """One row a rung (B0 between 0.03 and 0.97)."""
    c = {k: [] for k in ("unit", "stat", "n", "m", "sig", "counted", "t", "hit", "w")}
    for i, u in enumerate(us):
        h, st = u["h"], u["stat"]
        n = len(h)
        m = sum(h) / n
        sig = math.sqrt((sum((x - m) ** 2 for x in h) / (n - 1) * n + 4 * (P.CV[st] * m) ** 2) / (n + 4))
        rungs = [t for t in P.LADDER[st] if 0.03 <= P.chance(h, t, st) <= 0.97]
        for t in rungs:
            for k, v in (("unit", i), ("stat", STAT.index(st)), ("n", n), ("m", m), ("sig", sig), ("counted", (sum(x >= t for x in h) + 1) / (n + 2)), ("t", t), ("hit", u["y"] >= t), ("w", 1 / len(rungs))):
                c[k].append(v)
    return {k: np.array(v, float if k not in ("unit", "stat") else int) for k, v in c.items()}


def bell(m, s, t):
    with np.errstate(divide="ignore", invalid="ignore"):
        return np.where(s > 0, 1 - ndtr((t - 0.5 - m) / np.where(s > 0, s, 1)), (m >= t).astype(float))


def skew(m, s, t, catches):
    """Gamma for yards, negative binomial (or Poisson) for catches, same mean and spread; the bell curve where the mean is not above 0."""
    ok = (m > 0) & (s > 0)
    M, S2 = np.where(ok, m, 1.0), np.where(ok, s, 1.0) ** 2
    gam = gammaincc(M ** 2 / S2, np.maximum(t - 0.5, 0) * M / S2)
    wide = S2 > M * 1.0001
    r = M ** 2 / np.where(wide, S2 - M, 1.0)
    cnt = np.where(wide, betainc(t, r, M / (r + M)), gammainc(t, M))
    return np.where(ok, np.where(catches, cnt, gam), bell(m, s, t))


def curve(T, shape, v, q):
    c = T["stat"] == 2
    if shape in ("B", "S2"):
        return bell(T["m"], T["sig"] * v, T["t"])
    f = 1 / (1 - q + SHORT * q)
    full = skew(T["m"] * f, T["sig"] * f * v, T["t"], c)
    return full if q == 0 else (1 - q) * full + q * skew(T["m"] * f * SHORT, T["sig"] * f * v * SHORT, T["t"], c)


mix = lambda T, k: np.clip((T["n"] * T["counted"] + 8 * k) / (T["n"] + 8), 0.01, 0.99)
logit = lambda p: np.log(np.clip(p, 0.001, 0.999) / (1 - np.clip(p, 0.001, 0.999)))
line = lambda p, ab: np.clip(1 / (1 + np.exp(-(ab[0] + ab[1] * logit(p)))), 0.01, 0.99)
ll = lambda p, y: -np.where(y > 0, np.log(p), np.log(1 - p))


def refit(p, y, w):
    x, b = np.stack([np.ones(len(p)), logit(p)], axis=1), np.array([0.0, 1.0])
    for _ in range(50):
        mu = 1 / (1 + np.exp(-(x @ b)))
        step = np.linalg.solve(x.T @ (x * (w * mu * (1 - mu))[:, None]), x.T @ (w * (y - mu)))
        b = b + step
        if abs(step).max() < 1e-10:
            break
    return [float(v) for v in b]


def fit(T, shape):
    """v and q for each stat (each trial with its own line on that stat), then one line over all stats."""
    par = {}
    for s in range(3):
        k = T["stat"] == s
        t = {a: v[k] for a, v in T.items()}
        best = None
        for v in (V if shape in ("S2", "S4") else [1.0]):
            for q in (Q if shape in ("S3", "S4") else [0.0]):
                p = mix(t, curve(t, shape, v, q))
                e = float((t["w"] * ll(line(p, refit(p, t["hit"], t["w"])), t["hit"])).sum() / t["w"].sum())
                if best is None or e < best[0] - 1e-12:
                    best = (e, v, q)
        par[s] = best[1:]
    p = raw(T, shape, par)
    return par, refit(p, T["hit"], T["w"])


def raw(T, shape, par):
    out = np.zeros(len(T["t"]))
    for s in range(3):
        k = T["stat"] == s
        out[k] = mix({a: v[k] for a, v in T.items()}, curve({a: v[k] for a, v in T.items()}, shape, *par[s]))
    return out


def per_unit(T, x, n):
    return np.bincount(T["unit"], T["w"] * x, minlength=n)


def describe(us, T):
    p0 = line(mix(T, bell(T["m"], T["sig"], T["t"])), (P.CAL["a"], P.CAL["b"]))
    gap = T["hit"] - p0
    U = lambda f: np.array([f(u) for u in us])
    st, y, m, n = U(lambda u: STAT.index(u["stat"])), U(lambda u: u["y"]), U(lambda u: sum(u["h"]) / len(u["h"])), U(lambda u: len(u["h"]))
    sig = np.array([math.sqrt((sum((x - a) ** 2 for x in u["h"]) / (len(u["h"]) - 1) * len(u["h"]) + 4 * (P.CV[u["stat"]] * a) ** 2) / (len(u["h"]) + 4)) for u, a in zip(us, m)])
    share, margin = [np.array([np.nan if u["x"][k] is None else u["x"][k] for u in us], float) for k in ("share", "margin")]
    wk = [(u["season"], u["week"]) for u in us]
    mean = lambda a: None if not len(a) else round(float(np.mean(a)), 4)

    def cl(keep_rungs):
        """Happened minus said in points, clustered by season-week."""
        r = P.clustered([(wk[i], 100 * g) for i, g in zip(T["unit"][keep_rungs], gap[keep_rungs])])
        return {"rungs": r["n"], "points": round(r["gain"], 2), "ci95": [round(v, 2) for v in r["ci95"]]}

    short = share < 0.5
    low = y < 0.25 * m
    out = {"units": len(us), "gapAll": cl(np.ones(len(gap), bool)), "byStat": {}, "byGames": {}}
    for s, name in enumerate(STAT):
        k = (st == s) & (m > 0)
        e = (y - m)[k]
        zero_said = 1 - bell(m[k], sig[k], np.ones(k.sum())) if s == 2 else None
        nb0 = 1 - skew(m[k], sig[k], np.ones(k.sum()), np.ones(k.sum(), bool)) if s == 2 else None
        out["byStat"][name] = {
            "units": int(k.sum()), "meanSaid": mean(m[k]), "meanSeen": mean(y[k]), "spreadSeenOverSaid": round(float(np.sqrt((e ** 2).mean() / (sig[k] ** 2).mean())), 4), "aroundItsOwnMean": round(float(np.sqrt(e.var() / (sig[k] ** 2).mean())), 4),
            "skewOfMiss": round(float(((e / sig[k] - (e / sig[k]).mean()) ** 3).mean() / (e / sig[k]).std() ** 3), 3), "zeroSeen": mean(y[k] <= 0), "zeroInHisGames": mean([sum(x <= 0 for x in u["h"]) / len(u["h"]) for u, a in zip(us, k) if a]), "zeroSaidByCurve": None if zero_said is None else mean(zero_said), "zeroSaidByCount": None if nb0 is None else mean(nb0),
            "shortNights": mean(short[k & ~np.isnan(share)]), "lowResults": mean(low[k]), "shortShareOfLow": mean(short[k & low & ~np.isnan(share)]), "rungOverMean": {f"{a} to {b if b < 1e8 else 'up'}": cl((T["stat"] == s) & (T["m"] > 0) & (T["t"] / np.where(T["m"] > 0, T["m"], 1) >= a) & (T["t"] / np.where(T["m"] > 0, T["m"], 1) < b)) for a, b in OVER},
        }
    for name, k in (("3 to 6", n <= 6), ("7 and more", n > 6)):
        k = k & (m > 0)
        out["byGames"][name] = {"units": int(k.sum()), "spreadSeenOverSaid": {STAT[s]: round(float(np.sqrt(((y - m)[k & (st == s)] ** 2).mean() / (sig[k & (st == s)] ** 2).mean())), 4) for s in range(3)}}
    ru = T["unit"]
    out["blowouts"] = {name: {"rush": cl(k[ru] & (T["stat"] == 0)), "receiving": cl(k[ru] & (T["stat"] > 0))} for name, k in (("won by 17 or more", margin >= 17), ("lost by 17 or more", margin <= -17), ("closer", np.abs(margin) < 17))}
    out["shortNightGap"] = {"short": cl(short[ru]), "not short": cl((share >= 0.5)[ru])}
    return out


def main(folder):
    S = {y: Season(folder, y) for y in (*P.FIT, *P.CHECK)}
    F, C = P.rows_of(S, P.FIT), P.rows_of(S, P.CHECK)
    TF, TC = table(F), table(C)
    has = np.bincount(TC["unit"], minlength=len(C)) > 0
    wk = [(u["season"], u["week"]) for u in C]
    ones = {s: (1.0, 0.0) for s in range(3)}
    b0 = per_unit(TC, ll(line(raw(TC, "B", ones), (P.CAL["a"], P.CAL["b"])), TC["hit"]), len(C))
    ab = refit(raw(TF, "B", ones), TF["hit"], TF["w"])
    b1 = per_unit(TC, ll(line(raw(TC, "B", ones), ab), TC["hit"]), len(C))
    cl = lambda v, f=lambda u: True: P.clustered([(wk[i], float(v[i])) for i in range(len(C)) if has[i] and f(C[i])])
    out = {"fitUnits": len(F), "checkUnits": int(has.sum()), "line": {"stored": [P.CAL["a"], P.CAL["b"]], "refitted": ab}, "refitOverStored": {"all": cl(b0 - b1), "halves": {y: cl(b0 - b1, lambda u, y=y: u["season"] == y) for y in P.CHECK}}, "shapes": {}}
    for shape in ("S1", "S2", "S3", "S4"):
        par, line_ab = fit(TF, shape)
        e = per_unit(TC, ll(line(raw(TC, shape, par), line_ab), TC["hit"]), len(C))
        g = b1 - e
        out["shapes"][shape] = {"spreadTimes": {STAT[s]: par[s][0] for s in range(3)}, "shortNight": {STAT[s]: par[s][1] for s in range(3)}, "line": line_ab, "overRefit": cl(g), "overSite": cl(b0 - e), "halves": {y: cl(g, lambda u, y=y: u["season"] == y) for y in P.CHECK}, "byStat": {s: cl(g, lambda u, s=s: u["stat"] == s) for s in STAT}}
    worst = 0.0
    for i, r in enumerate(sorted(out["shapes"].values(), key=lambda r: r["overRefit"]["p"])):
        worst = max(worst, min(1.0, (4 - i) * r["overRefit"]["p"]))
        r["holm"] = worst
        r["earns"] = bool(worst <= 0.05 and r["overRefit"]["gain"] >= 0.0010 and min(h["gain"] for h in r["halves"].values()) > 0 and r["overSite"]["gain"] > 0)
    won = sorted((k for k, r in out["shapes"].items() if r["earns"]), key=lambda k: -out["shapes"][k]["overRefit"]["t"])
    out["goesForward"] = won[:1]
    out["described"] = {"fit": describe(F, TF), "check": describe(C, TC)}
    return out


if __name__ == "__main__":
    print(json.dumps(main(sys.argv[1]), indent=1))

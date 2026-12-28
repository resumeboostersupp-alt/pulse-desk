"""models11 item 2 (register 2026-12-28-models11-props-role-change-history): props-role-change-v1, fitted on box scores,
gated on box scores, then scored ONCE on graded Props rows against our own chance and against the price.

    python3 -I research/models11/role_change.py gate  <files folder>
    python3 -I research/models11/role_change.py score <files folder> <export.ndjson> <season.json>

"score" refuses to run unless the gate passes in the same call. Committed before its first run.
"""
import json
import math
import sys
from collections import Counter, defaultdict
from datetime import timedelta

sys.path.insert(0, __file__.rsplit("/", 1)[0])
sys.path.insert(0, __file__.rsplit("/", 2)[0] + "/models10")
import first_row_gap as F  # noqa: E402
from coverage import match, ts  # noqa: E402
from role_lib import H, STAT, Season  # noqa: E402
from thin_dev import CAL, LADDER, STATS  # noqa: E402

UP, SN, RATIO, PEN = 2.0, 1.0, (0.5, 2.5), 1.0
hold = lambda x, a, b: min(b, max(a, x))
lg = lambda p: math.log(p / (1 - p))
inv = lambda z: 1 / (1 + math.exp(-z))
clip = lambda p: hold(p, 0.01, 0.99)
ll = lambda p, y: -math.log(clip(p) if y else 1 - clip(p))


def group(pos, stat, n):
    if stat == "rush":
        return {"RB": "carries RB", "QB": "carries QB"}.get(pos)
    return None if pos == "QB" else "targets 3-6" if n <= 6 else "targets 7+"


def features(S, pid, t, g):
    r = S.role(pid, t, g)
    then, sn = [x for x in r["then"] if x is not None], [x for x in r["snaps"] if x is not None]
    if r["now"] is None:
        return None, "no rank now"
    if not then:
        return None, "no rank at any stored game"
    if len(sn) < 2:
        return None, "fewer than 2 snap shares"
    m = sum(sn) / len(sn)
    return (hold(sum(then) / len(then) - r["now"], -UP, UP), hold(math.log((sn[-1] + 0.05) / (m + 0.05)), -SN, SN)), None


def units(S, lo, hi):
    """Player-weeks: 3+ earlier games, an offensive snap that week, read as of 48 hours before kickoff."""
    actual = {(pid, w): (tm, l) for pid, g in S.log.items() for w, tm, l in g}
    for pid, log in S.log.items():
        for w in range(lo, hi + 1):
            prior = [x for x in log if x[0] < w]
            if len(prior) < 3:
                continue
            tm = prior[-1][1]
            k = S.kick.get((tm, w))
            if k is None or not (S.snap_share(pid, tm, w) or 0) > 0:
                continue
            t = k - 48 * H
            g = S.known(pid, t)
            if len(g) < 3:
                continue
            x, why = features(S, pid, t, g)
            if x is None:
                continue
            a = actual.get((pid, w))
            y = a[1] if a and a[0] == tm else defaultdict(float)
            yield {"pid": pid, "pos": S.pos[pid], "week": w, "g": g, "x": x, "y": y}


def solve(A, b):
    n = len(b)
    M = [r[:] + [v] for r, v in zip(A, b)]
    for i in range(n):
        p = max(range(i, n), key=lambda r: abs(M[r][i]))
        M[i], M[p] = M[p], M[i]
        for r in range(n):
            if r != i:
                f = M[r][i] / M[i][i]
                M[r] = [u - f * v for u, v in zip(M[r], M[i])]
    return [M[i][n] / M[i][i] for i in range(n)]


def poisson(data):
    """log mean = ln(m) + a + c ln(m) + b1 up + b2 sn; penalty PEN on b1 and b2."""
    b = [0.0] * 4
    pen = [0, 0, PEN, PEN]
    for _ in range(50):
        G, Q = [-p * v for p, v in zip(pen, b)], [[pen[i] if i == j else 0.0 for j in range(4)] for i in range(4)]
        for m, x, y in data:
            z = (1.0, math.log(m), x[0], x[1])
            mu = m * math.exp(hold(sum(u * v for u, v in zip(b, z)), -5, 5))
            for i in range(4):
                G[i] += (y - mu) * z[i]
                for j in range(4):
                    Q[i][j] += mu * z[i] * z[j]
        step = solve(Q, G)
        b = [u + v for u, v in zip(b, step)]
        if max(map(abs, step)) < 1e-9:
            break
    return b


def fit(us):
    data = defaultdict(list)
    for u in us:
        for vol, stat in (("carries", "rush"), ("targets", "rec")):
            gr = group(u["pos"], stat, len(u["g"]))
            m = sum(x[2][vol] for x in u["g"]) / len(u["g"])
            if gr and m > 0:
                data[gr].append((m, u["x"], u["y"][vol]))
    return {g: {"n": len(d), "b": [round(v, 6) for v in poisson(d)]} for g, d in sorted(data.items())}


def ratio(B, gr, x):
    b = B[gr]["b"]
    return hold(math.exp(b[2] * x[0] + b[3] * x[1]), *RATIO)


def chance(h, thr, stat):
    p = F.prop_chance(h, thr, F.CV[stat])
    return None if p is None else F.recal(p, CAL)


def cl(rows, f, key):
    by = defaultdict(list)
    for r in rows:
        by[r[key]].append(f(r))
    n, g = sum(map(len, by.values())), len(by)
    if n == 0 or g < 2:
        return {"n": n, "slates": g}
    m = sum(map(sum, by.values())) / n
    se = math.sqrt(g / (g - 1) * sum(sum(x - m for x in v) ** 2 for v in by.values())) / n
    p, q = tdist(m / se, g - 1) if se else (None, None)
    return {"n": n, "slates": g, "mean": round(m, 5), "ci95": [round(m - q * se, 5), round(m + q * se, 5)] if se else None, "t": round(m / se, 2) if se else None, "p2": p}


def tdist(t, df):
    """Two-sided p of t and the 97.5% point, by numerical integration of the density."""
    c = math.exp(math.lgamma((df + 1) / 2) - math.lgamma(df / 2)) / math.sqrt(df * math.pi)
    f = lambda x: c * (1 + x * x / df) ** (-(df + 1) / 2)

    def mass(a, n=4000):
        h = a / n
        return h / 3 * sum((1 if i in (0, n) else 4 if i % 2 else 2) * f(i * h) for i in range(n + 1))

    lo, hi = 0.0, 50.0
    for _ in range(60):
        mid = (lo + hi) / 2
        lo, hi = (mid, hi) if mass(mid, 400) < 0.475 else (lo, mid)
    return max(0.0, round(1 - 2 * mass(abs(t)), 7)), lo


def gate(S25, S26):
    B = fit(units(S25, 4, 18))
    rows = []
    for u in units(S26, 6, 12):
        if not 3 <= len(u["g"]) <= 6:
            continue
        for stat in STATS[u["pos"]]:
            gr = group(u["pos"], stat, len(u["g"]))
            if not gr:
                continue
            col = STAT[stat][0]
            h, r = [x[2][col] for x in u["g"]], ratio(B, gr, u["x"])
            d, b = [], []
            for thr in LADDER[stat]:
                p0 = chance(h, thr, stat)
                if not 0.03 <= p0 <= 0.97:
                    continue
                p1, y = chance([v * r for v in h], thr, stat), u["y"][col] >= thr
                d.append(ll(p0, y) - ll(p1, y))
                b.append((p0 - y) ** 2 - (p1 - y) ** 2)
            if d:
                rows.append({"week": u["week"], "stat": stat, "d": sum(d) / len(d), "b": sum(b) / len(b), "r": r})
    a = cl(rows, lambda r: r["d"], "week")
    return {"fit2025": B, "logLossGain": a, "brierGain": cl(rows, lambda r: r["b"], "week"), "byStat": {s: cl([r for r in rows if r["stat"] == s], lambda r: r["d"], "week") for s in LADDER},
            "moved": round(sum(abs(r["r"] - 1) >= 0.05 for r in rows) / len(rows), 3), "passes": a["mean"] > 0 and a["t"] >= 2}


def score(S26, B, export, season):
    rows, left = F.load(export, season)
    F.halves(rows)
    made = {}
    for line in open(export):
        if '"Props"' in line:
            r = json.loads(line)
            if r["kind"] == "crowd":
                t = ts(r["made_at"])
                if r["subject"] not in made or t < made[r["subject"]]:
                    made[r["subject"]] = t
    out, silent = [], Counter()
    for r in rows:
        t = made[r["s"]]
        pid = match(S26, season["spell"], r["name"], r["game"][7:], t)
        if not pid:
            silent["player not matched"] += 1
            continue
        g = S26.known(pid, t)
        if len(g) < 3:
            silent["under 3 known games"] += 1
            continue
        gr = group(S26.pos[pid], r["stat"], len(g))
        x, why = features(S26, pid, t, g) if gr else (None, "no volume group (WR or TE rushing, QB receiving)")
        if x is None:
            silent[why] += 1
            continue
        h, q = [v[2][STAT[r["stat"]][0]] for v in g], ratio(B, gr, x)
        o = clip(r["o"])
        c = o if q == 1 else clip(inv(lg(o) + lg(chance([v * q for v in h], r["thr"], r["stat"])) - lg(chance(h, r["thr"], r["stat"]))))
        y = r["y"]
        out.append({**{k: r[k] for k in ("day", "stat", "X", "p", "y")}, "n": len(g), "o": o, "c": c, "r": q, "x": x, "g1": ll(o, y) - ll(c, y), "g2": ll(r["p"], y) - ll(c, y), "g0": ll(r["p"], y) - ll(o, y),
                    "b1": (o - y) ** 2 - (c - y) ** 2, "b2": (r["p"] - y) ** 2 - (c - y) ** 2, "b0": (r["p"] - y) ** 2 - (o - y) ** 2})
    f = lambda q: {"ours minus challenger": cl(q, lambda r: r["g1"], "day"), "price minus challenger": cl(q, lambda r: r["g2"], "day"), "price minus ours": cl(q, lambda r: r["g0"], "day"),
                   "brier: ours minus challenger": cl(q, lambda r: r["b1"], "day"), "brier: price minus challenger": cl(q, lambda r: r["b2"], "day"), "brier: price minus ours": cl(q, lambda r: r["b0"], "day"),
                   "said": round(sum(r["o"] for r in q) / len(q), 3), "challenger": round(sum(r["c"] for r in q) / len(q), 3), "price": round(sum(r["p"] for r in q) / len(q), 3), "happened": round(sum(r["y"] for r in q) / len(q), 3)}
    thin = [r for r in out if r["n"] <= 6]
    P1, P2 = f(thin)["ours minus challenger"], f(thin)["price minus challenger"]
    every = f(out)
    return {"graded": len(rows), "leftOutBefore": left, "silent": silent, "spoke": len(out), "days": [min(r["day"] for r in out), max(r["day"] for r in out)],
            "P1": P1, "P2": P2, "shadow": P1["mean"] > 0 and P1["t"] >= 1.645 and every["ours minus challenger"]["mean"] >= 0,
            "thin": f(thin), "7 or more": f([r for r in out if r["n"] > 6]), "all spoken": every,
            "thin by stat": {s: f([r for r in thin if r["stat"] == s]) for s in ("rush", "recyds", "rec")}, "thin X": f([r for r in thin if r["X"]]), "thin C": f([r for r in thin if not r["X"]]),
            "thin moved 0.02+": f([r for r in thin if abs(r["c"] - r["o"]) >= 0.02]), "thin role up": f([r for r in thin if r["r"] > 1.05]), "thin role down": f([r for r in thin if r["r"] < 0.95])}


if __name__ == "__main__":
    S25, S26 = Season(sys.argv[2], 2025, 18), Season(sys.argv[2], 2026, 18)
    G = gate(S25, S26)
    out = {"gate": G}
    if sys.argv[1] == "score" and G["passes"]:
        B = fit([*units(S25, 4, 18), *units(S26, 4, 12)])
        out.update(fit=B, score=score(S26, B, sys.argv[3], json.load(open(sys.argv[4]))))
    print(json.dumps(out, indent=1))

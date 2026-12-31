"""card13, the second program: 'wx-card-v1' written again from the register's words (2026-12-31-card13-weather-high-history).
    python3 -I second.py fit|judge <weather folder> <data folder> <out folder>
It makes its own fit, chances and cards, then says how far it is from the first program's files. No network."""
import csv, json, math, statistics as st, sys
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone

what, WX, DATA, OUT = sys.argv[1:5]
PLACES = {"AUS": ("KAUS", 6), "CHI": ("KMDW", 6), "DEN": ("KDEN", 7), "LAX": ("KLAX", 8), "MIA": ("KMIA", 5), "NY": ("KNYC", 5), "PHIL": ("KPHL", 5)}
RUNS = ("gfs_seamless", "ecmwf_ifs025", "icon_seamless")
D = date.fromisoformat
back = lambda d, k: d - timedelta(days=k)


def forecast(city):
    code, off = PLACES[city]
    seen = defaultdict(lambda: [[], [], []])
    for year in (2024, 2025):
        h = json.load(open(f"{WX}/weather-bias-om-{code}-{year}.json"))["hourly"]
        for when, *temps in zip(h["time"], *(h[f"temperature_2m_previous_day1_{r}"] for r in RUNS)):
            utc = datetime.fromisoformat(when) + timedelta(hours=off)
            if utc.date() == D(when[:10]):  # at or before 23:00 UTC of the same date
                for box, t in zip(seen[D(when[:10])], temps):
                    box.append(t)
    return {d: [max(b) for b in boxes] for d, boxes in seen.items() if all(len(b) == 24 - off and None not in b for b in boxes)}


def reading(city):
    rows = json.load(open(f"{WX}/weather-bias-acis-{PLACES[city][0]}.json"))["data"]
    return {D(d): int(v) for d, v in rows if d >= "2024-02-01" and str(v).lstrip("-").isdigit()}


def day_of(city, d, fc, ob):
    if d not in fc:
        return None
    m = {x: sum(fc[x]) / 3 for x in [d, *(back(d, k) for k in range(2, 23))] if x in fc}
    old = [x for x in m if x != d and x in ob]
    if len(old) < 10:
        return None
    err = [ob[x] - m[x] for x in old]
    lean = lambda i: (fc[d][i] - m[d]) - st.fmean([fc[x][i] - m[x] for x in old])
    week = [ob[back(d, k)] for k in range(2, 9) if back(d, k) in ob]
    angle = 2 * math.pi * d.timetuple().tm_yday / 365.25
    return {"city": city, "d": d, "m": m[d], "x": [1.0, st.fmean(err), lean(0), lean(1), m[d] - st.fmean(week) if len(week) > 4 else 0.0, math.sin(angle), math.cos(angle)],
            "S": max(1.0, st.stdev(err)), "gap": max(fc[d]) - min(fc[d]), "y": ob.get(d)}


def span(a, b):
    a, b = D(a), D(b)
    return [a + timedelta(days=i) for i in range((b - a).days + 1)]


def everything(a, b):
    out = []
    for city in PLACES:
        fc, ob = forecast(city), {d: v for d, v in reading(city).items() if d <= D(b)}
        out += [u for u in (day_of(city, d, fc, ob) for d in span(a, b)) if u]
    return out


def ridge(us, L):
    """The same least squares by another road: the city parts are taken out first (block elimination)."""
    n = 7
    scale = [math.sqrt(st.fmean([u["x"][k] ** 2 for u in us])) or 1.0 for k in range(n)]
    G, r = {c: [[0.0] * n for _ in range(n)] for c in PLACES}, {c: [0.0] * n for c in PLACES}
    for u in us:
        z, e = [v / s for v, s in zip(u["x"], scale)], u["y"] - u["m"]
        for i in range(n):
            r[u["city"]][i] += z[i] * e
            for j in range(n):
                G[u["city"]][i][j] += z[i] * z[j]
    H, q, inv = [[float(i == j) for j in range(n)] for i in range(n)], [0.0] * n, {}
    for c in PLACES:
        inv[c] = inverse([[G[c][i][j] + L * (i == j) for j in range(n)] for i in range(n)])
        W = times(G[c], inv[c])
        S = times(W, G[c])
        for i in range(n):
            q[i] += r[c][i] - sum(W[i][k] * r[c][k] for k in range(n))
            for j in range(n):
                H[i][j] += G[c][i][j] - S[i][j]
    Hi = inverse(H)
    common = [sum(Hi[i][k] * q[k] for k in range(n)) for i in range(n)]
    out = {}
    for c in PLACES:
        rest = [r[c][i] - sum(G[c][i][j] * common[j] for j in range(n)) for i in range(n)]
        own = [sum(inv[c][i][k] * rest[k] for k in range(n)) for i in range(n)]
        out[c] = [(a + b) / s for a, b, s in zip(common, own, scale)]
    return out


def times(A, B):
    return [[sum(a * b for a, b in zip(row, col)) for col in zip(*B)] for row in A]


def inverse(A):
    n = len(A)
    M = [list(r) + [float(i == j) for j in range(n)] for i, r in enumerate(A)]
    for i in range(n):
        p = max(range(i, n), key=lambda k: abs(M[k][i]))
        M[i], M[p] = M[p], M[i]
        d = M[i][i]
        M[i] = [v / d for v in M[i]]
        for k in range(n):
            if k != i and M[k][i]:
                f = M[k][i]
                M[k] = [v - f * w for v, w in zip(M[k], M[i])]
    return [r[n:] for r in M]


middle = lambda B, u: u["m"] + sum(a * b for a, b in zip(u["x"], B[u["city"]]))
CURVE = {"normal": lambda z: 0.5 * math.erfc(-z / math.sqrt(2)), "logistic": lambda z: 0.5 * (1 + math.tanh(z * math.pi / math.sqrt(3) / 2))}
wide = lambda g, u: max(1.0, math.exp(g["c0"]) * u["S"] ** g["c1"] * (0.5 + u["gap"]) ** g["c2"])


def share(g, mid, w, lo, hi):
    F = CURVE[g["curve"]]
    return (1.0 if hi == math.inf else F((hi + 0.5 - mid) / w)) - (0.0 if lo == -math.inf else F((lo - 0.5 - mid) / w))


def tsv(name):
    return list(csv.reader(open(f"{DATA}/{name}"), delimiter="\t"))


def sold(a, b):
    return [(t, c, D(d), float(lo), float(hi)) for t, c, d, lo, hi in tsv("contracts.tsv") if a <= d <= b]


def worst_tenth(pairs):
    box = defaultdict(list)
    for p, y in pairs:
        box[min(9, int(p * 10))].append((p, y))
    return max(abs(st.fmean(p for p, _ in v) - st.fmean(y for _, y in v)) for v in box.values() if len(v) >= 200)


def fit():
    us = [u for u in everything("2024-03-01", "2025-03-31") if u["y"] is not None]
    month = lambda u: (u["d"].year, u["d"].month)
    guess = {}
    for L in (10, 30, 100, 300, 1000, 3000):
        guess[L] = {}
        for mo in sorted({month(u) for u in us}):
            inside = [u for u in us if month(u) == mo]
            a, b = min(u["d"] for u in inside), max(u["d"] for u in inside)
            B = ridge([u for u in us if (a - u["d"]).days > 22 or (u["d"] - b).days > 22], L)
            guess[L].update({(u["city"], u["d"]): middle(B, u) for u in inside})
    err = {L: st.fmean([(u["y"] - guess[L][u["city"], u["d"]]) ** 2 for u in us]) for L in guess}
    L = min(err, key=err.get)
    best = None
    for curve in CURVE:
        for i in range(21):
            for c1 in (0, 0.25, 0.5, 0.75, 1):
                for c2 in (0, 0.15, 0.3, 0.45):
                    g = {"curve": curve, "c0": (i - 10) / 10, "c1": c1, "c2": c2}
                    loss = st.fmean([-math.log(max(0.001, share(g, guess[L][u["city"], u["d"]], wide(g, u), u["y"], u["y"]))) for u in us])
                    if best is None or loss < best[0] - 1e-12:
                        best = (loss, g)
    g, at = best[1], {(u["city"], u["d"]): u for u in us}
    pairs = [(share(g, guess[L][c, d], wide(g, at[c, d]), lo, hi), float(lo <= at[c, d]["y"] <= hi)) for _, c, d, lo, hi in sold("2024-03-01", "2025-03-31") if (c, d) in at]
    w = worst_tenth(pairs)
    h = max(5, math.ceil(100 * w + 3 - 1e-9)) / 100
    B = ridge(us, L)
    Z, J = json.load(open(f"{OUT}/frozen.json")), json.load(open(f"{OUT}/fit-js.json"))
    left = {(c, D(d)): float(m) for c, d, m, _ in csv.reader(open(f"{OUT}/left.tsv"), delimiter="\t")}
    apart = max(abs(left[k] - guess[L][k]) for k in left)
    far = max(abs(a - b) for c, row in zip(Z["cities"], Z["B"]) for a, b in zip(row, B[c]))
    assert left.keys() == guess[L].keys() and (Z["L"], Z["g"], Z["h"]) == (L, g, h) and far <= 1.1e-6 and apart < 1e-6 and len(pairs) == J["contracts"], (L, g, h, far, apart, len(pairs))
    print(json.dumps({"sameFrozenNumbers": True, "coefficientsApart": far, "leftOutMiddlesApart": apart, "worst": round(w, 6), "loss": round(best[0], 6)}))


def fee(p):  # Kalshi, an order of 100: 7% of p (1 - p), rounded up to the cent for the order
    return math.ceil(7 * p * (100 - p) / 100 - 1e-9) / 10000


def judge():
    Z = json.load(open(f"{OUT}/frozen.json"))
    B, g, h = dict(zip(Z["cities"], Z["B"])), Z["g"], Z["h"]
    at = {(u["city"], u["d"]): u for u in everything("2025-04-01", "2025-11-24")}
    ended = {t: float(r == "yes") for t, r in tsv("results.tsv")}
    p = {t: share(g, middle(B, at[c, d]), wide(g, at[c, d]), lo, hi) for t, c, d, lo, hi in sold("2025-04-01", "2025-11-24") if (c, d) in at and t in ended}
    who = {t: (c, d) for t, c, d, _, _ in sold("2025-04-01", "2025-11-24")}
    buys = defaultdict(list)
    for t, side, price, count, when, i in tsv("trades.tsv"):
        if t in p:
            buys[t, side].append((int(when), i, int(float(price))))
    options = defaultdict(list)
    for (t, side), v in buys.items():
        v.sort()
        when, _, c = v[0]
        c0, d = who[t]
        if when >= datetime(d.year, d.month, d.day, 5, tzinfo=timezone.utc).timestamp() * 1000 or not 2 <= c <= 95:
            continue
        mine = p[t] if side == "yes" else 1 - p[t]
        room = mine - h - c / 100 - fee(c)
        if room >= 0.02 - 1e-9:
            nxt = next((x[2] for x in v if when + 60000 <= x[0] <= when + 3600000), None)
            options[c0, d].append((-round(room, 9), t, side == "no", c, mine, nxt))
    out = {}
    for k, v in options.items():
        r, t, no, c, mine, nxt = min(v)
        out[k] = (t, "no" if no else "yes", c, mine, 1 - ended[t] if no else ended[t], nxt)
    R = {}
    for part, keep in (("high", lambda c: c > 20), ("long-shot", lambda c: c <= 20)):
        w = [(d, won - c / 100 - fee(c)) for (_, d), (_, _, c, _, won, _) in out.items() if keep(c)]
        m, by = st.fmean(x for _, x in w), defaultdict(float)
        for d, x in w:
            by[d] += x - m
        se = math.sqrt(sum(x * x for x in by.values()) * len(by) / (len(by) - 1)) / len(w)
        R[part] = {"n": len(w), "days": len(by), "mean": m, "t": m / se}
    J = json.load(open(f"{OUT}/judge-js.json"))
    rows = {t: float(x) for t, x in csv.reader(open(f"{OUT}/rows-js.tsv"), delimiter="\t")}
    cards = {(c, D(d)): (t, s, round(100 * float(pr)), float(won), None if n == "" else round(100 * float(n))) for d, c, t, s, _, pr, _, won, n in csv.reader(open(f"{OUT}/cards-js.tsv"), delimiter="\t")}
    apart = max(abs(rows[t] - p[t]) for t in p)
    other = [k for k in cards.keys() | out.keys() if cards.get(k) != (out[k][0], out[k][1], out[k][2], out[k][4], out[k][5] if k in out else None)] if cards.keys() == out.keys() else sorted(cards.keys() ^ out.keys())
    w = worst_tenth([(p[t], ended[t]) for t in p])
    assert rows.keys() == p.keys() and apart < 1e-6 and not other and abs(w - J["worst"]) < 1e-5, (apart, other[:4], w)
    for k in R:
        assert R[k]["n"] == J["parts"][k]["all"]["n"] and abs(R[k]["mean"] - J["parts"][k]["all"]["mean"]) < 2e-6 and abs(R[k]["t"] - J["parts"][k]["all"]["t"]) < 1e-3, (k, R[k])
    print(json.dumps({"rows": len(p), "chancesApart": apart, "sameCards": len(out), "worst": round(w, 6), **R}))


fit() if what == "fit" else judge()

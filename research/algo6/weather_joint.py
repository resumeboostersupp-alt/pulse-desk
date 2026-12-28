"""algo6: registers 2026-12-28-algo6-weather-joint-history (fitting part only, held-out months) and
2026-12-28-algo6-weather-ranges-history (Brier score on ranges shaped like Kalshi's). Inputs, baseline and files are
algo5's (research/algo5/weather_inputs.py). No price, contract or stored chance is read here.

    python3 weather_joint.py fetch  <folder>
    python3 weather_joint.py joint  <folder>                 held-out months, station table, days needed, coefficients
    python3 weather_joint.py ranges <folder> <joint.json>    constructed ladders on algo5's check days, scored once
    python3 weather_joint.py days   <folder>                 rebuilt centre and spread of the stored rows' days (no reading)
"""
import json
import math
import sys
from pathlib import Path

import numpy as np
from scipy.special import ndtr

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "algo5"))
import weather_inputs as W  # noqa: E402

LAST, CENSUS_END = "2026-12-27", W.CHECK[1]
W.SPANS = (*W.SPANS[:2], (W.SPANS[2][0], LAST))
W.CHECK = (W.CHECK[0], LAST)
KINDS, ST = ("high", "low"), list(W.STATIONS)
LAMS = [10, 30, 100, 300, 1000, 3000, None]  # None: no station part
GRID = np.array(W.GRID)
CARDS = [("KMDW", "high"), ("KMIA", "high"), ("KAUS", "high"), ("KBOS", "high"), ("KDCA", "high"), ("KLAX", "high"), ("KNYC", "low")]
FROZEN = {"width": {"high": 0.25, "low": 0.1}, "models": {"high": (-0.04153, -0.13145), "low": (-0.08057, -0.09565)}}
LOOKS = {"2027-03-31": 93, "2027-06-30": 184, "2027-09-30": 276, "2027-12-31": 368}


def arrays(us):
    z = lambda u, k, n: u["z"][k] if u["z"][k] is not None else [0.0] * n
    return {
        "d": np.array([u["d"] for u in us]), "m": np.array([u["d"][:7] for u in us]), "ord": np.array([W.date.fromisoformat(u["d"]).toordinal() for u in us]),
        "st": np.array([ST.index(u["st"]) for u in us]), "mu": np.array([u["mu"] for u in us]), "s": np.array([u["s"] for u in us]), "y": np.array([u["y"] if u["y"] is not None else np.nan for u in us], float),
        "x": np.array([[*z(u, "which model", 2), *z(u, "rain", 1), *z(u, "wind direction", 2)] for u in us], float), "w": np.array([z(u, W.WIDTH, 1)[0] for u in us], float),
    }


cut = lambda a, keep: {k: v[keep] for k, v in a.items()}
loss = lambda a, mu, s: -np.log(np.maximum(0.001, ndtr((a["y"] + 0.5 - mu) / s) - ndtr((a["y"] - 0.5 - mu) / s)))


def fit_centre(a, cols, l1, l2):
    """Station coefficients (9 x len(cols)) in the inputs' own units: a common part plus a shrunk station part."""
    X = a["x"][:, cols]
    rms = np.sqrt((X ** 2).mean(axis=0))
    X, e, k, n = X / rms, (a["y"] - a["mu"]) / a["s"], len(cols), len(ST)
    lam = [l1 if c < 3 else l2 for c in cols]
    free = [i for i, v in enumerate(lam) if v is not None]
    D = np.zeros((len(X), k + n * len(free)))
    D[:, :k] = X
    for j, i in enumerate(free):
        D[np.arange(len(X)), k + a["st"] * len(free) + j] = X[:, i]
    pen = np.concatenate([np.ones(k), np.tile([lam[i] for i in free], n)]) if free else np.ones(k)
    b = np.linalg.solve(D.T @ D + np.diag(pen), D.T @ e)
    out = np.tile(b[:k], (n, 1))
    for j, i in enumerate(free):
        out[:, i] += b[k + np.arange(n) * len(free) + j]
    return out / rms


def centre(a, B, cols):
    return a["mu"] + a["s"] * np.clip((a["x"][:, cols] * B[a["st"]]).sum(axis=1), -1.5, 1.5)


def fit_width(a, mu):
    return float(GRID[int(np.argmin([loss(a, mu, a["s"] * np.exp(b * a["w"])).mean() for b in GRID]))])


def model(tr, te, cols, l1, l2, width):
    B = fit_centre(tr, cols, l1, l2) if cols else None
    f = lambda a: centre(a, B, cols) if cols else a["mu"]
    b = fit_width(tr, f(tr)) if width else 0.0
    return f(te), te["s"] * np.exp(b * te["w"]), B, b


def held_out(a, *spec):
    """Gain of each unit when its month, and 22 days either side, were left out of the fit; and its centre."""
    gain, mus = np.full(len(a["y"]), np.nan), np.full(len(a["y"]), np.nan)
    for m in sorted(set(a["m"])):
        te = a["m"] == m
        lo, hi = a["ord"][te].min(), a["ord"][te].max()
        tr = (a["ord"] < lo - 22) | (a["ord"] > hi + 22)
        T = cut(a, te)
        mu, s, _, _ = model(cut(a, tr), T, *spec)
        gain[te], mus[te] = loss(T, T["mu"], T["s"]) - loss(T, mu, s), mu
    return gain, mus


def hac(a, v, keep=None):
    k = np.ones(len(v), bool) if keep is None else keep
    r = W.hac(list(zip(a["d"][k], v[k].tolist())))
    return {**r, "gain": round(float(r["gain"]), 6)}


def stack(A):
    return {k: np.concatenate([A[q][k] for q in KINDS]) for k in A["high"]}


def joint(us):
    fit_us = [u for u in us if W.FIT[0] <= u["d"] <= W.FIT[1] and u["y"] is not None]
    A = {q: arrays([u for u in fit_us if u["kind"] == q]) for q in KINDS}
    both, ALL = stack(A), list(range(5))
    kind = np.concatenate([np.full(len(A[q]["y"]), q) for q in KINDS])
    pick, table = {}, {}
    for q in KINDS:
        t = {(l1, l2): float(held_out(A[q], ALL, l1, l2, True)[0].mean()) for l1 in LAMS for l2 in LAMS}
        pick[q] = max(t, key=t.get)
        table[q] = [{"L1": a, "L2": b, "gain": round(v, 6)} for (a, b), v in t.items()]
    specs = {
        "width alone": lambda q: ([], None, None, True), "which model alone": lambda q: ([0, 1], None, None, False), "joint, no station part": lambda q: (ALL, None, None, True),
        "joint, each station alone": lambda q: (ALL, 10, 10, True), "joint, pooled": lambda q: (ALL, *pick[q], True),
    }
    months = sorted(set(both["m"]))
    late = np.isin(both["m"], months[len(months) // 2:])
    out, gains = {}, {}
    for name, f in specs.items():
        r = [held_out(A[q], *f(q)) for q in KINDS]
        g, mu = np.concatenate([x[0] for x in r]), np.concatenate([x[1] for x in r])
        gains[name] = g
        out[name] = {"all": hac(both, g), "halves": [hac(both, g, ~late), hac(both, g, late)], "byKind": {q: hac(both, g, kind == q) for q in KINDS},
                     "byStation": {s: {"all": hac(both, g, both["st"] == i), **{q: round(float(g[(both["st"] == i) & (kind == q)].mean()), 5) for q in KINDS}} for i, s in enumerate(ST)}, "missF": round(float(np.abs(both["y"] - mu).mean()), 4)}
    P = out["joint, pooled"]
    over = {n: hac(both, gains["joint, pooled"] - gains[n]) for n in specs if n != "joint, pooled"}
    singles = [out[n]["all"]["gain"] for n in ("width alone", "which model alone")]
    g, D = P["all"]["gain"], P["all"]["days"]
    se = g / P["all"]["t"]
    need = lambda z: math.ceil(D * (z * se / (g / 2)) ** 2)
    clean = sorted({u["d"] for u in us if u["d"] > CENSUS_END and u["y"] is not None})
    frozen = {}
    for q in KINDS:
        _, _, B, b = model(A[q], A[q], ALL, *pick[q], True)
        frozen[q] = {"b": {s: [round(float(v), 5) for v in B[i]] for i, s in enumerate(ST)}, "width": b}
    return {"units": len(both["y"]), "days": len(set(both["d"])), "months": len(months), "baseline": {"logLoss": round(float(loss(both, both["mu"], both["s"]).mean()), 5), "missF": round(float(np.abs(both["y"] - both["mu"]).mean()), 4)},
            "shrink": {q: {"L1": pick[q][0], "L2": pick[q][1]} for q in KINDS}, "models": out, "pooledOver": over, "grid": table,
            "goesForward": bool(g > max(singles) and P["all"]["t"] >= 2 and min(h["gain"] for h in P["halves"]) > 0),
            "cleanDays": {"have": len(clean), "from": clean[0] if clean else None, "to": clean[-1] if clean else None, "neededForT2AtHalfTheGain": {"even odds": need(2.0), "80%": need(2.84)}},
            "order": ["gfs apart", "ecmwf apart", "rain", "wind east", "wind north"], "frozen": frozen}


def chances(mid, mu, s):
    """Six range chances of each unit's ladder with middle `mid`: a tail, four ranges of 2 degrees, a tail."""
    edges = np.stack([mid + o for o in (-4, -2, 0, 2, 4)], axis=1)
    c = ndtr((edges - mu[:, None]) / s[:, None])
    return np.diff(np.concatenate([np.zeros((len(mu), 1)), c, np.ones((len(mu), 1))], axis=1), axis=1), edges


def ranges(us, J):
    first = W.CHECK[0]
    mine = [u for u in us if first <= u["d"] <= CENSUS_END and u["y"] is not None and (u["st"], u["kind"]) in CARDS]
    A = {q: arrays([u for u in mine if u["kind"] == q]) for q in KINDS}
    both = stack(A)
    card = np.concatenate([np.array([f"{ST[i]} {q}" for i in A[q]["st"]]) for q in KINDS])
    alt = {"wx-width-v1": [], "wx-models-v1": [], "joint, pooled (NOT CLEAN)": []}
    for q in KINDS:
        a = A[q]
        alt["wx-width-v1"].append((a["mu"], a["s"] * np.exp(FROZEN["width"][q] * a["w"])))
        alt["wx-models-v1"].append((a["mu"] + a["s"] * np.clip(a["x"][:, :2] @ np.array(FROZEN["models"][q]), -1.5, 1.5), a["s"]))
        B = np.array([J["frozen"][q]["b"][s] for s in ST])
        alt["joint, pooled (NOT CLEAN)"].append((centre(a, B, list(range(5))), a["s"] * np.exp(J["frozen"][q]["width"] * a["w"])))
    off = np.arange(-3.5, 4)
    wt = np.exp(-((off - 0.34) ** 2) / (2 * 1.8 ** 2))
    wt /= wt.sum()
    days = sorted(set(both["d"]))
    second = days[len(days) // 2]
    late = both["d"] >= second
    out, base = {}, 0.0
    for name, parts in alt.items():
        mu, s = np.concatenate([p[0] for p in parts]), np.concatenate([p[1] for p in parts])
        d, mids, base = np.zeros(len(mu)), np.zeros(len(mu)), 0.0
        for o, w in zip(off, wt):
            mid = np.round(both["mu"]) + o
            p0, edges = chances(mid, both["mu"], both["s"])
            p1, _ = chances(mid, mu, s)
            y = np.zeros_like(p0)
            y[np.arange(len(mu)), (both["y"][:, None] > edges).sum(axis=1)] = 1
            g = (p0 - y) ** 2 - (p1 - y) ** 2
            d += w * g.mean(axis=1)
            mids += w * g[:, 1:5].sum(axis=1) / 6
            base += w * float(((p0 - y) ** 2).mean())
        r = hac(both, d)
        ll = loss(both, both["mu"], both["s"]) - loss(both, mu, s)
        z = lambda k, n: round(k * r["t"] * math.sqrt(n / r["days"]), 2)
        halves = [hac(both, d, ~late), hac(both, d, late)]
        out[name] = {"brierGain": r, "halves": halves, "survives": bool(r["gain"] > 0 and r["t"] >= 2 and min(h["gain"] for h in halves) > 0), "logLossGain": hac(both, ll),
                     "middleRangesShare": round(float(mids.mean() / d.mean()), 3), "byCard": {c: {x: v for x, v in hac(both, d, card == c).items() if x in ("n", "gain", "t")} for c in sorted(set(card))},
                     "expectedZ": {k: {"same gain": z(1, n), "half": z(0.5, n)} for k, n in LOOKS.items()}, "missF": round(float(np.abs(both["y"] - mu).mean()), 4)}
    return {"ladderDays": len(both["y"]), "days": len(days), "secondHalfFrom": second, "baseBrier": round(base, 5), "challengers": out}


def days(us):
    """For the stored rows' days only: base and the two frozen challengers' centre and spread. No reading is printed."""
    out = {}
    for u in us:
        if u["d"] < "2026-11-29" or (u["st"], u["kind"]) not in CARDS:
            continue
        a = arrays([u])
        q = u["kind"]
        out[f"{u['st']} {u['d']}"] = [round(float(v), 4) for v in (u["mu"], u["s"], u["s"] * math.exp(FROZEN["width"][q] * a["w"][0]), u["mu"] + u["s"] * float(np.clip(a["x"][0, :2] @ np.array(FROZEN["models"][q]), -1.5, 1.5)))]
    return out


if __name__ == "__main__":
    folder = Path(sys.argv[2])
    if sys.argv[1] == "fetch":
        try:
            W.fetch(folder)
        except W.Stop as e:
            sys.exit(f"stopped, not asked again: {e}")
    else:
        us = W.units(*W.load(folder))
        print(json.dumps(joint(us) if sys.argv[1] == "joint" else days(us) if sys.argv[1] == "days" else ranges(us, json.loads(Path(sys.argv[3]).read_text())), indent=1))

"""algo7: register 2026-12-28-algo7-props-line-refresh-history, the box-score half. The site's Props formula with its
calibration line fitted at different times; units, rungs and files are algo5's and algo6's. No price is parsed.

    python3 props_line.py <files folder>
"""
import json
import sys
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE.parent / "algo5"), str(HERE.parent / "algo6")]
import props_inputs as P  # noqa: E402
import props_shape as S  # noqa: E402

SITE = [P.CAL["a"], P.CAL["b"]]
BACK = [1, 5, 9, 14, 27]


def lines(us, T, raw):
    sw = np.array([u["season"] * 100 + u["week"] for u in us])[T["unit"]]
    weeks = sorted(set(sw.tolist()))
    idx = np.array([weeks.index(w) for w in sw])
    fit = lambda k: S.refit(raw[k], T["hit"][k], T["w"][k])
    loss = lambda k, ab: float((T["w"][k] * S.ll(S.line(raw[k], ab), T["hit"][k])).sum())
    n = [len(set(T["unit"][idx == i].tolist())) for i in range(len(weeks))]
    before = {i: fit(idx < i) for i in range(1, len(weeks) + 1)}  # before[i]: on every week earlier than week i
    first = next(i for i, w in enumerate(weeks) if w > 202400)
    once = fit(np.array(sw) < 202500)

    def units_gain(i, a, b):
        k = idx == i
        g = T["w"][k] * (S.ll(S.line(raw[k], a), T["hit"][k]) - S.ll(S.line(raw[k], b), T["hit"][k]))
        return np.bincount(T["unit"][k] - T["unit"][k].min(), g)

    rows, vals = [], {"weekly over site": [], "weekly over once": [], "recent over site": [], "recent over weekly": [], "once over site": []}
    for i in range(first, len(weeks)):
        recent = fit((idx < i) & (idx >= i - 13))
        L = {"site": SITE, "once": once, "weekly": before[i], "recent": recent}
        for key in vals:
            new, old = key.split(" over ")
            if "once" in key and weeks[i] < 202500:
                continue
            g = units_gain(i, L[old], L[new])
            present = np.bincount(T["unit"][idx == i] - T["unit"][idx == i].min()) > 0
            vals[key] += [(weeks[i], float(v)) for v in g[present]]
        rows.append({"week": weeks[i], "units": n[i], "line": [round(v, 4) for v in before[i]], "gainOverSite": round((loss(idx == i, SITE) - loss(idx == i, before[i])) / n[i], 5), "gainOverOnce": None if weeks[i] < 202500 else round((loss(idx == i, once) - loss(idx == i, before[i])) / n[i], 5)})
    cl = lambda v: P.clustered(v)
    out = {"once": once, "afterLastWeek": before[len(weeks)], "gains": {k: {"all": cl(v), "bySeason": {y: cl([x for x in v if x[0] // 100 == y]) for y in (2024, 2025, 2026) if any(x[0] // 100 == y for x in v)}} for k, v in vals.items()}, "weeks": rows}
    up = [r["gainOverSite"] > 0 for r in rows]
    out["weeksAbove0"] = {"weekly over site": [sum(up), len(up)], "weekly over once": [sum(r["gainOverOnce"] > 0 for r in rows if r["gainOverOnce"] is not None), sum(r["gainOverOnce"] is not None for r in rows)], "worstWeek": min(rows, key=lambda r: r["gainOverSite"])}

    def with_ci(k):
        x, p = np.stack([np.ones(k.sum()), S.logit(raw[k])], axis=1), fit(k)
        mu = 1 / (1 + np.exp(-(x @ np.array(p))))
        bread = np.linalg.inv(x.T @ (x * (T["w"][k] * mu * (1 - mu))[:, None]))
        s = x * (T["w"][k] * (T["hit"][k] - mu))[:, None]
        g = np.zeros((T["unit"].max() + 1, 2))
        np.add.at(g, T["unit"][k], s)
        se = np.sqrt(np.diag(bread @ (g.T @ g) @ bread))
        half = 1 / (1 + np.exp(-(p[0])))
        return {"a": round(p[0], 4), "b": round(p[1], 4), "se": [round(float(v), 4) for v in se], "said50becomes": round(float(half), 4)}

    out["drift"] = {"bySeason": {y: with_ci(sw // 100 == y) for y in (2023, 2024, 2025, 2026)}, "byBlock": {f"{y} weeks {a} to {b}": with_ci((sw >= y * 100 + a) & (sw <= y * 100 + b)) for y in (2023, 2024, 2025, 2026) for a, b in ((6, 9), (10, 12), (13, 18)) if ((sw >= y * 100 + a) & (sw <= y * 100 + b)).any()}}
    age = {}
    for back in BACK:
        v = []
        for i in range(max(first, BACK[-1]), len(weeks)):
            g = units_gain(i, before[i - back + 1], before[i])
            v += [(weeks[i], float(x)) for x in g[np.bincount(T["unit"][idx == i] - T["unit"][idx == i].min()) > 0]]
        age[back] = cl(v)
    out["lostByAnOlderLine"] = age
    # by stat and by who he is: does one line fit all, and does it hold where the exchange lists players (the regulars)?
    m = np.array([sum(u["h"]) / len(u["h"]) for u in us])
    big = np.zeros(len(us), bool)
    for s in S.STAT:
        k = np.array([u["stat"] == s for u in us])
        big[k] = m[k] >= np.quantile(m[k], 0.6)
    out["whoTheLineIsFittedOn"] = {"all": with_ci(np.ones(len(raw), bool)), "top 40% by average": with_ci(big[T["unit"]]), "the rest": with_ci(~big[T["unit"]]), **{s: with_ci(T["stat"] == j) for j, s in enumerate(S.STAT)}}
    return out


def short_share(us):
    S.Q = [round(0.02 * i, 2) for i in range(31)]
    T = S.table(us)
    share = np.array([np.nan if u["x"]["share"] is None else u["x"]["share"] for u in us], float)
    margin = np.array([np.nan if u["x"]["margin"] is None else u["x"]["margin"] for u in us], float)
    y, n = np.array([u["y"] for u in us]), np.array([len(u["h"]) for u in us])

    def go(keep, times=0.25):
        S.SHORT = times
        k = keep[T["unit"]]
        t = {a: v[k] for a, v in T.items()}
        par, _ = S.fit(t, "S3")
        S.SHORT = 0.25
        return {"units": int(keep.sum()), "share": {S.STAT[s]: par[s][1] for s in range(3)}}

    every = np.ones(len(us), bool)
    return {"all": go(every), "without real short nights": go(~(share < 0.5)), "without games with nothing at all": go(y > 0), "without either": go((y > 0) & ~(share < 0.5)), "without games decided by 17 or more": go(~(np.abs(margin) >= 17)),
            "3 to 6 past games": go(n <= 6), "7 and more": go(n > 6), "short night's size": {str(t): go(every, t)["share"] for t in (0.10, 0.25, 0.40, 0.50)},
            "seen": {"short nights": round(float(np.nanmean(share < 0.5)), 4), "nothing at all": {s: round(float((y[np.array([u["stat"] == s for u in us])] <= 0).mean()), 4) for s in S.STAT}}}


def main(folder):
    spans = {**P.FIT, **P.CHECK}
    us = P.rows_of({y: S.Season(folder, y) for y in spans}, spans)
    us.sort(key=lambda u: (u["season"], u["week"]))
    T = S.table(us)
    raw = S.raw(T, "B", {s: (1.0, 0.0) for s in range(3)})
    out = {"units": len(us), "scored": int((np.bincount(T["unit"]) > 0).sum()), "line": lines(us, T, raw)}
    g = out["line"]["gains"]
    w, o = g["weekly over site"], g["weekly over once"]
    up, of = out["line"]["weeksAbove0"]["weekly over site"]
    out["conditions"] = {"1 beats the site's": bool(w["all"]["gain"] >= 0.001 and w["all"]["t"] >= 2 and min(x["gain"] for x in w["bySeason"].values()) > 0), "2 at least 80% of weeks": up >= 0.8 * of, "3 beats once": bool(o["all"]["t"] >= 2)}
    out["shortShare"] = short_share([u for u in us if u["season"] <= 2024])
    return out


if __name__ == "__main__":
    print(json.dumps(main(sys.argv[1]), indent=1))

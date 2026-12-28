"""algo7: register 2026-12-28-algo7-weather-run-age-history, and the public-file half of -weather-base-gap-read. The
baseline (centre, spread, stations, readings) is algo5's; new are the same three models' temperatures as forecast at two
other ages. No price, contract or stored chance is read here.

    python3 weather_age.py fetch <folder>
    python3 weather_age.py score <folder>     multipliers to 2025-08-31, check days once, expected gain at our writes
    python3 weather_age.py days  <folder>     figures at each age and every miss, for the stored rows' days
    python3 weather_age.py proof <folder>     no look-ahead: units rebuilt from files cut at the day before
"""
import json
import math
import random
import sys
import urllib.parse
import urllib.request
from collections import defaultdict
from pathlib import Path

import numpy as np
from scipy.special import ndtr

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE.parent / "algo5"), str(HERE.parent / "algo6")]
import weather_inputs as W  # noqa: E402
from weather_joint import CARDS, chances  # noqa: E402

LAST = "2026-12-27"
SPANS = (*W.SPANS[:2], (W.SPANS[2][0], LAST))
AGE = {3: "", 27: "_previous_day1", 51: "_previous_day2"}
GRID = np.round(np.arange(0.5, 2.0001, 0.01), 2)
KINDS = ("high", "low")
STEPS = {"first write": 15.6 - 24, "overnight write": 0.13}  # UTC hours from the start of the settlement date
USUAL = {"high": 15, "low": 6}
RUN_OLD = 8


def fetch(folder):
    folder.mkdir(parents=True, exist_ok=True)
    asked = 0
    for st, (lat, lon, off) in W.STATIONS.items():
        f = folder / f"acis-{st}.json"
        if not f.exists():
            body = json.dumps({"sid": st, "sdate": "2024-02-01", "edate": LAST, "elems": [{"name": "maxt"}, {"name": "mint"}]}).encode()
            f.write_text(json.dumps(W.ask(urllib.request.Request("https://data.rcc-acis.org/StnData", body, {"Content-Type": "application/json", "User-Agent": "pulse-desk research"}), 6)))
            asked += 1
        for a, b in SPANS:
            f = folder / f"age-{st}-{a[:4]}.json"
            if f.exists():
                continue
            q = urllib.parse.urlencode({"latitude": lat, "longitude": lon, "start_date": a, "end_date": b, "hourly": ",".join(f"temperature_2m{x}" for x in AGE.values()), "models": ",".join(W.MODELS), "temperature_unit": "fahrenheit", "timezone": f"Etc/GMT+{off}"}, safe=",+/")
            f.write_text(json.dumps(W.ask(urllib.request.Request(f"https://previous-runs-api.open-meteo.com/v1/forecast?{q.replace('GMT+', 'GMT%2B')}", headers={"User-Agent": "pulse-desk research"}), 15)))
            asked += 1
    print(json.dumps({"asked": asked, "files": len(list(folder.glob("*.json")))}))


def load(folder):
    """hours[(station, day)][age][model] -> the day's hourly temperatures; ob[(station, day)] -> what was read."""
    hours, ob = defaultdict(lambda: {a: [[] for _ in W.MODELS] for a in AGE}), {}
    num = lambda v: None if str(v).strip() in ("M", "", "S") or str(v).endswith("A") else float(v)
    for st in W.STATIONS:
        for r in json.loads((folder / f"acis-{st}.json").read_text())["data"]:
            ob[(st, r[0])] = {"high": num(r[1]), "low": num(r[2])}
        for a, _ in SPANS:
            h = json.loads((folder / f"age-{st}-{a[:4]}.json").read_text())["hourly"]
            for age, x in AGE.items():
                for k, m in enumerate(W.MODELS):
                    for t, v in zip(h["time"], h[f"temperature_2m{x}_{m}"]):
                        if v is not None:
                            hours[(st, t[:10])][age][k].append(v)
    return dict(hours), ob


def figure(hours, st, d, age, kind):
    """The three models' mean day figure at one age; None unless each has 22 of the 24 hours (algo5's rule)."""
    c = hours.get((st, d))
    if not c or any(len(x) < 22 for x in c[age]):
        return None
    return W.mean([max(x) if kind == "high" else min(x) for x in c[age]])


def unit(hours, ob, st, d, kind):
    miss = []
    for n in range(2, 23):
        e = W.day(d, -n)
        f, y = figure(hours, st, e, 27, kind), ob.get((st, e), {}).get(kind)
        if f is not None and y is not None:
            miss.append((e, y - f))
    E = {a: figure(hours, st, d, a, kind) for a in AGE}
    if len(miss) < 10 or E[27] is None:
        return None
    v = [m for _, m in miss]
    shift = W.mean(v)
    s = max(1.0, math.sqrt(sum((x - shift) ** 2 for x in v) / (len(v) - 1)))
    return {"st": st, "d": d, "kind": kind, "E": E, "shift": shift, "s": s, "miss": miss, "y": ob.get((st, d), {}).get(kind)}


def all_units(hours, ob, lo, hi):
    ks = sorted({k for k in hours if lo <= k[1] <= hi}, key=lambda k: (k[1], k[0]))
    return [u for st, d in ks for kind in KINDS if (u := unit(hours, ob, st, d, kind))]


def arr(us, age):
    us = [u for u in us if u["E"][age] is not None and u["y"] is not None]
    return {"d": [u["d"] for u in us], "kind": np.array([u["kind"] for u in us]), "st": np.array([u["st"] for u in us]), "mu": np.array([u["E"][age] + u["shift"] for u in us]), "s": np.array([u["s"] for u in us]), "y": np.array([u["y"] for u in us])}


loss = lambda a, s, k=slice(None): -np.log(np.maximum(0.001, ndtr((a["y"][k] + 0.5 - a["mu"][k]) / s) - ndtr((a["y"][k] - 0.5 - a["mu"][k]) / s)))


def times(r, age):
    """r at any age: straight lines through ages 3, 27 and 51, held at the ends."""
    return float(np.interp(age, list(AGE), [r[a] for a in AGE]))


def age_at(step, kind, off):
    return USUAL[kind] + off - STEPS[step] + RUN_OLD


def score(hours, ob):
    F, C = all_units(hours, ob, *W.FIT), all_units(hours, ob, *W.CHECK)
    c, curve = {k: {} for k in KINDS}, {}
    for age in AGE:
        a = arr(F, age)
        for kind in KINDS:
            k = a["kind"] == kind
            ls = [float(loss(a, a["s"][k] * g, k).mean()) for g in GRID]
            c[kind][age] = float(GRID[int(np.argmin(ls))])
            e = a["y"][k] - a["mu"][k]
            curve[f"{kind} {age}"] = {"units": int(k.sum()), "times": c[kind][age], "missF": round(float(np.abs(e).mean()), 3), "scatterF": round(float(e.std()), 3), "biasF": round(float(e.mean()), 3)}
    r = {kind: {a: c[kind][a] / c[kind][27] for a in AGE} for kind in KINDS}
    out = {"fit": {"units": len(F), "curve": curve, "r": {k: {a: round(v, 4) for a, v in x.items()} for k, x in r.items()}}, "check": {}}
    for age in (51, 3):
        a = arr(C, age)
        s1 = a["s"] * np.array([r[k][age] for k in a["kind"]])
        g = loss(a, a["s"]) - loss(a, s1)
        days = sorted(set(a["d"]))
        mid = days[len(days) // 2]
        h = lambda f: W.hac([(d, float(v)) for i, (d, v) in enumerate(zip(a["d"], g)) if f(i)])
        out["check"][age] = {"all": h(lambda i: True), "halves": [h(lambda i: a["d"][i] < mid), h(lambda i: a["d"][i] >= mid)], "byKind": {k: h(lambda i, k=k: a["kind"][i] == k) for k in KINDS}, "byStation": {st: round(float(g[a["st"] == st].mean()), 5) for st in W.STATIONS}}
    a = arr(C, 27)
    out["check"]["scatterF"] = {f"{kind} {age}": round(float((lambda b: (b["y"] - b["mu"])[b["kind"] == kind].std())(arr(C, age))), 3) for kind in KINDS for age in AGE}
    out["check"]["bestTimesOnCheck (seen after, never used)"] = {f"{kind} {age}": float(GRID[int(np.argmin([float(loss(b, b["s"][b["kind"] == kind] * g, b["kind"] == kind).mean()) for g in GRID]))]) for kind in KINDS for age in AGE for b in (arr(C, age),)}
    # what the change could be worth on ranges, at our own writes, if readings scatter by c(27) x r(A) x s
    off = np.arange(-3.5, 4)
    wt = np.exp(-((off - 0.34) ** 2) / (2 * 1.8 ** 2))
    wt /= wt.sum()
    at = {}
    for step in STEPS:
        rows, tot, n = {}, 0.0, 0
        for st, kind in CARDS:
            k = (a["kind"] == kind) & (a["st"] == st)
            age = age_at(step, kind, W.STATIONS[st][2])
            t = times(r[kind], age)
            mu, s, g = a["mu"][k], a["s"][k], 0.0
            for o, w in zip(off, wt):
                mid = np.round(mu) + o
                p0, p1, pt = chances(mid, mu, s)[0], chances(mid, mu, s * t)[0], chances(mid, mu, s * t * c[kind][27])[0]
                g += w * float(((p0 - pt) ** 2 - (p1 - pt) ** 2).mean())
            rows[f"{st} {kind}"] = {"ageHours": round(age, 1), "times": round(t, 4), "expectedBrierGain": round(g, 6)}
            tot, n = tot + g, n + 1
        at[step] = {"cards": rows, "meanDistanceFrom1": round(float(np.mean([abs(x["times"] - 1) for x in rows.values()])), 4), "expectedBrierGain": round(tot / n, 6)}
    out["atOurWrites"] = at
    e = out["check"][51]
    out["conditions"] = {"1 age 51 gains": bool(e["all"]["t"] >= 2 and min(h["gain"] for h in e["halves"]) > 0), "2 at least 0.05 from 1": bool(at["first write"]["meanDistanceFrom1"] >= 0.05), "4 worth 0.0002 or more": bool(at["first write"]["expectedBrierGain"] >= 0.0002)}
    return out


def days(hours, ob):
    """The stored rows' days: figures at each age and every miss behind the correction (public readings and forecasts only)."""
    return {f"{u['st']} {u['d']}": {"E": {str(a): None if v is None else round(v, 4) for a, v in u["E"].items()}, "shift": round(u["shift"], 5), "s": round(u["s"], 5), "miss": {d: round(m, 4) for d, m in u["miss"]}}
            for u in all_units(hours, ob, "2026-11-29", LAST) if (u["st"], u["kind"]) in CARDS}


def proof(hours, ob):
    us = all_units(hours, ob, W.FIT[0], W.CHECK[1])
    pick, same, worst = random.Random(7).sample(us, 400), 0, 0.0
    for u in pick:
        st, d = u["st"], u["d"]
        cut_h = {k: {27: v[27], 51: v[51], 3: [[] for _ in W.MODELS]} for k, v in hours.items() if k[0] == st and k[1] <= d}
        cut_o = {k: v for k, v in ob.items() if k[0] == st and k[1] < W.day(d, -1)}
        v = unit(cut_h, cut_o, st, d, u["kind"])
        gap = 9.0 if v is None else max(abs(v["shift"] - u["shift"]), abs(v["s"] - u["s"]), abs(v["E"][27] - u["E"][27]), abs((v["E"][51] or 0) - (u["E"][51] or 0)))
        same += gap == 0.0
        worst = max(worst, gap)
    # the control: a cut one reading too deep must change units, or this proof could not fail
    broken = 0
    for u in pick:
        st, d = u["st"], u["d"]
        v = unit({k: x for k, x in hours.items() if k[0] == st and k[1] <= d}, {k: x for k, x in ob.items() if k[0] == st and k[1] < W.day(d, -2)}, st, d, u["kind"])
        broken += v is None or v["shift"] != u["shift"]
    return {"units": len(pick), "equal": same, "largestDifference": worst, "controlChanged": broken, "leastHoursFromRunToHour": {"27": 24, "51": 48}}


if __name__ == "__main__":
    folder = Path(sys.argv[2])
    if sys.argv[1] == "fetch":
        try:
            fetch(folder)
        except W.Stop as e:
            sys.exit(f"stopped, not asked again: {e}")
    else:
        print(json.dumps({"score": score, "days": days, "proof": proof}[sys.argv[1]](*load(folder)), indent=1))

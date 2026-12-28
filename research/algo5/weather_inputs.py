"""algo5, Weather half of register 2026-12-28-algo5-input-census-history: 10 inputs our Weather chance does not use, each
added alone to the site's own rule. Definitions are the entry's; no price or contract is read.

    python3 weather_inputs.py fetch  <folder>     one ACIS request a station, one forecast request a station-year, paced
    python3 weather_inputs.py counts <folder>     coverage only
    python3 weather_inputs.py score  <folder>     fits to 2025-08-31, scores 2025-09-01 to 2026-12-13 once
"""
import json
import math
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import defaultdict
from datetime import date, timedelta
from pathlib import Path

# lat, lon and standard-time offset as src/lib/weather.functions.ts reads them (KDEN, KPHL: its more-stations list)
STATIONS = {"KNYC": (40.78, -73.97, 5), "KPHL": (39.87, -75.23, 5), "KMIA": (25.8, -80.29, 5), "KMDW": (41.79, -87.75, 6), "KAUS": (30.19, -97.67, 6), "KBOS": (42.37, -71.01, 5), "KDCA": (38.85, -77.04, 5), "KLAX": (33.94, -118.41, 8), "KDEN": (39.85, -104.66, 7)}
MODELS = ("gfs_seamless", "ecmwf_ifs025", "icon_seamless")
VARS = ("temperature_2m", "dew_point_2m", "cloud_cover", "wind_speed_10m", "wind_direction_10m", "precipitation", "pressure_msl")
SPANS = (("2024-02-01", "2024-12-31"), ("2025-01-01", "2025-12-31"), ("2026-01-01", "2026-12-13"))
FIT, CHECK = ("2024-04-01", "2025-08-31"), ("2025-09-01", "2026-12-13")
INPUTS = ["dew point", "cloud", "wind speed", "wind direction", "rain", "pressure", "recent wetness", "model disagreement (width)", "which model", "swing"]
WIDTH = "model disagreement (width)"
GRID = [round(-1 + 0.05 * i, 2) for i in range(51)]
day = lambda d, n: (date.fromisoformat(d) + timedelta(days=n)).isoformat()
mean = lambda xs: sum(xs) / len(xs)


class Stop(Exception):
    pass


def ask(req, gap, again=True):
    """One request. Any answer that is not the data stops the host for good; a connection that never opened (no answer at
    all, as on the first run) is tried once more after a minute, and a second one stops too."""
    try:
        with urllib.request.urlopen(req, timeout=180) as r:
            body = r.read().decode()
    except urllib.error.HTTPError as e:
        raise Stop(f"{urllib.parse.urlparse(req.full_url).hostname} answered {e.code}: {e.read()[:200]!r}")
    except (urllib.error.URLError, TimeoutError) as e:
        if not again:
            raise Stop(f"{urllib.parse.urlparse(req.full_url).hostname}: no answer twice ({e})")
        time.sleep(60)
        return ask(req, gap, again=False)
    if body.lstrip()[:1] != "{":
        raise Stop(f"{urllib.parse.urlparse(req.full_url).hostname}: not JSON")
    time.sleep(gap)
    return json.loads(body)


def fetch(folder):
    folder.mkdir(parents=True, exist_ok=True)
    asked = 0
    for st, (lat, lon, off) in STATIONS.items():
        f = folder / f"acis-{st}.json"
        if not f.exists():
            body = json.dumps({"sid": st, "sdate": "2024-02-01", "edate": CHECK[1], "elems": [{"name": "maxt"}, {"name": "mint"}, {"name": "pcpn"}]}).encode()
            f.write_text(json.dumps(ask(urllib.request.Request("https://data.rcc-acis.org/StnData", body, {"Content-Type": "application/json", "User-Agent": "pulse-desk research"}), 6)))
            asked += 1
        for a, b in SPANS:
            f = folder / f"om-{st}-{a[:4]}.json"
            if f.exists():
                continue
            q = urllib.parse.urlencode({"latitude": lat, "longitude": lon, "start_date": a, "end_date": b, "hourly": ",".join(f"{v}_previous_day1" for v in VARS), "models": ",".join(MODELS), "temperature_unit": "fahrenheit", "wind_speed_unit": "mph", "timezone": f"Etc/GMT+{off}"}, safe=",+/")
            f.write_text(json.dumps(ask(urllib.request.Request(f"https://previous-runs-api.open-meteo.com/v1/forecast?{q.replace('GMT+', 'GMT%2B')}", headers={"User-Agent": "pulse-desk research"}), 15)))
            asked += 1
    print(json.dumps({"asked": asked, "files": len(list(folder.glob("*.json")))}))


def load(folder):
    """(station, day) -> the day's forecast figures; (station, day) -> what was read."""
    fc, ob = {}, {}
    for st in STATIONS:
        for r in json.loads((folder / f"acis-{st}.json").read_text())["data"]:
            f = lambda v: None if str(v).strip() in ("M", "", "S") or str(v).endswith("A") else 0.0 if str(v).strip() == "T" else float(v)
            ob[(st, r[0])] = {"high": f(r[1]), "low": f(r[2]), "mm": None if f(r[3]) is None else f(r[3]) * 25.4}
        for a, _ in SPANS:
            h = json.loads((folder / f"om-{st}-{a[:4]}.json").read_text())["hourly"]
            idx = defaultdict(list)
            for i, t in enumerate(h["time"]):
                idx[t[:10]].append(i)
            for d, ii in idx.items():
                col = lambda v, m: [h.get(f"{v}_previous_day1_{m}", [None] * len(h["time"]))[i] for i in ii]
                temps = {m: [x for x in col("temperature_2m", m) if x is not None] for m in MODELS}
                if len(ii) != 24 or any(len(x) < 22 for x in temps.values()):
                    continue
                g = MODELS[0]
                full = lambda v: (lambda x: mean(x) if len(x) >= 22 else None)([y for y in col(v, g) if y is not None])
                w = [(s, a2) for s, a2 in zip(col("wind_speed_10m", g), col("wind_direction_10m", g)) if s is not None and a2 is not None]
                rain = full("precipitation")
                fc[(st, d)] = {"high": [max(temps[m]) for m in MODELS], "low": [min(temps[m]) for m in MODELS], "dew point": full("dew_point_2m"), "cloud": None if full("cloud_cover") is None else full("cloud_cover") / 100, "wind speed": full("wind_speed_10m"),
                              "wind direction": [mean([-s * math.sin(math.radians(a2)) for s, a2 in w]), mean([-s * math.cos(math.radians(a2)) for s, a2 in w])] if len(w) >= 22 else None, "rain": None if rain is None else math.log1p(24 * rain), "pressure": full("pressure_msl")}
    return fc, ob


def raw(fc, ob, st, d, kind):
    """Every input's value for the day, before its own 21-day mean is taken off (None: not readable)."""
    f = fc.get((st, d))
    if not f:
        return None
    x = {k: (None if f[k] is None else f[k] if isinstance(f[k], list) else [f[k]]) for k in INPUTS[:6]}
    mm = [ob.get((st, day(d, -n)), {}).get("mm") for n in range(2, 16)]
    x["recent wetness"] = [math.log1p(sum(mm))] if all(v is not None for v in mm) else None
    v = f[kind]
    x[WIDTH] = [math.log(0.5 + max(v) - min(v))]
    x["which model"] = [v[0] - mean(v), v[1] - mean(v)]
    seven = [ob.get((st, day(d, -n)), {}).get(kind) for n in range(2, 9)]
    seven = [s for s in seven if s is not None]
    x["swing"] = [mean(v) - mean(seven)] if len(seven) >= 5 else None
    return x


def units(fc, ob):
    out = []
    memo = {}
    for (st, d) in sorted(fc, key=lambda k: (k[1], k[0])):
        if not FIT[0] <= d <= CHECK[1]:
            continue
        for kind in ("high", "low"):
            def get(e):
                if (st, e, kind) not in memo:
                    memo[(st, e, kind)] = raw(fc, ob, st, e, kind)
                return memo[(st, e, kind)]

            back = [day(d, -n) for n in range(2, 23)]
            miss = [(e, ob[(st, e)][kind] - mean(fc[(st, e)][kind])) for e in back if (st, e) in fc and ob.get((st, e), {}).get(kind) is not None]
            if len(miss) < 10:
                continue
            m = mean([v for _, v in miss])
            s = max(1.0, math.sqrt(sum((v - m) ** 2 for _, v in miss) / (len(miss) - 1)))
            now, z = get(d), {}
            for k in INPUTS:
                past = [get(e)[k] for e, _ in miss]
                past = [p for p in past if p is not None]
                z[k] = [now[k][i] - mean([p[i] for p in past]) for i in range(len(now[k]))] if now[k] is not None and len(past) >= 10 else None
            out.append({"st": st, "d": d, "kind": kind, "mu": mean(fc[(st, d)][kind]) + m, "s": s, "y": ob.get((st, d), {}).get(kind), "z": z})
    return out


phi = lambda x: 0.5 * (1 + math.erf(x / math.sqrt(2)))
score_of = lambda y, mu, s: -math.log(max(0.001, phi((y + 0.5 - mu) / s) - phi((y - 0.5 - mu) / s)))


def hac(vals, lag=7):
    from scipy import stats as st
    n, by = len(vals), defaultdict(float)
    m = mean([v for _, v in vals])
    for d, v in vals:
        by[d] += v - m
    var = sum(t * t for t in by.values()) + sum(2 * (1 - l / (lag + 1)) * sum(t * by[e] for d, t in list(by.items()) for e in (day(d, -l),) if e in by) for l in range(1, lag + 1))
    if var <= 0:
        return {"n": n, "days": len(by), "gain": m, "t": 0.0, "p": 1.0, "ci95": [m, m]}
    se = math.sqrt(var) / n
    q = st.t.ppf(0.975, len(by) - 1)
    return {"n": n, "days": len(by), "gain": round(m, 6), "t": round(m / se, 3), "p": float(2 * st.t.sf(abs(m / se), len(by) - 1)), "ci95": [round(m - q * se, 6), round(m + q * se, 6)]}


def counts(us):
    out = {}
    for name, (a, b) in (("fit", FIT), ("check", CHECK)):
        mine = [u for u in us if a <= u["d"] <= b]
        read = [u for u in mine if u["y"] is not None]
        out[name] = {"units": len(mine), "withReading": len(read), "days": len({u["d"] for u in mine}), "byStation": {st: sum(u["st"] == st for u in read) for st in STATIONS},
                     "inputs": {k: {"readable": round(sum(u["z"][k] is not None for u in mine) / len(mine), 4), "meanAbs": round(mean([abs(u["z"][k][0]) for u in mine if u["z"][k] is not None] or [0]), 4)} for k in INPUTS}}
    return out


def fit(us, k):
    import numpy as np
    B = {}
    for kind in ("high", "low"):
        mine = [u for u in us if u["kind"] == kind and u["z"][k] is not None]
        if k == WIDTH:
            B[kind] = min(GRID, key=lambda b: mean([score_of(u["y"], u["mu"], u["s"] * math.exp(b * u["z"][k][0])) for u in mine]))
            continue
        for st in (STATIONS if k == "wind direction" else ("",)):
            q = [u for u in mine if not st or u["st"] == st]
            X, e = np.array([u["z"][k] for u in q]), np.array([(u["y"] - u["mu"]) / u["s"] for u in q])
            B[f"{kind} {st}".strip()] = [float(v) for v in np.linalg.solve(X.T @ X + np.eye(X.shape[1]), X.T @ e)]
    return B


def score(us):
    us = [u for u in us if u["y"] is not None]
    F, C = [u for u in us if FIT[0] <= u["d"] <= FIT[1]], [u for u in us if CHECK[0] <= u["d"] <= CHECK[1]]
    days = sorted({u["d"] for u in C})
    mid = days[len(days) // 2]
    out = {"baseline": {"logLoss": round(mean([score_of(u["y"], u["mu"], u["s"]) for u in C]), 5), "missF": round(mean([abs(u["y"] - u["mu"]) for u in C]), 4), "secondHalfFrom": mid}}
    for k in INPUTS:
        B, res = fit(F, k), []
        for u in C:
            mu, s, z = u["mu"], u["s"], u["z"][k]
            if z is not None and k == WIDTH:
                s = s * math.exp(B[u["kind"]] * z[0])
            elif z is not None:
                b = B[f"{u['kind']} {u['st']}"] if k == "wind direction" else B[u["kind"]]
                mu = mu + u["s"] * min(1.5, max(-1.5, sum(p * q for p, q in zip(b, z))))
            res.append((u, score_of(u["y"], u["mu"], u["s"]) - score_of(u["y"], mu, s), mu, s))
        f = lambda t=lambda u: True: hac([(r[0]["d"], r[1]) for r in res if t(r[0])])
        out[k] = {"asOf": "proven", "fitted": {g: b if isinstance(b, float) else [round(v, 5) for v in b] for g, b in B.items()}, "logLoss": f(), "missF": round(mean([abs(r[0]["y"] - r[2]) for r in res]), 4),
                  "moved": round(sum(abs(r[2] - r[0]["mu"]) >= 0.25 or abs(r[3] / r[0]["s"] - 1) >= 0.02 for r in res) / len(res), 4), "halves": {"first": f(lambda u: u["d"] < mid), "second": f(lambda u: u["d"] >= mid)},
                  "byKind": {q: f(lambda u, q=q: u["kind"] == q) for q in ("high", "low")}, "byStation": {st: round(mean([r[1] for r in res if r[0]["st"] == st]), 5) for st in STATIONS}}
    return out


if __name__ == "__main__":
    folder = Path(sys.argv[2])
    if sys.argv[1] == "fetch":
        try:
            fetch(folder)
        except Stop as e:
            sys.exit(f"stopped, not asked again: {e}")
    else:
        us = units(*load(folder))
        print(json.dumps(counts(us) if sys.argv[1] == "counts" else score(us), indent=1))

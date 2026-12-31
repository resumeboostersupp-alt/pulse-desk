"""kpm181: register 2026-12-31-kpm181-weather-morning-joint-history. The joint model's frozen figures (algo6) on NOAA's
blend by its 12 UTC run of the day, for the day's high at nine stations. No price, contract or stored chance is read.
Standard library only; one request at a time; a refusal stops that host.

    python3 morning_joint.py fetch  <folder>
    python3 morning_joint.py counts <folder>    coverage and reasons, no score
    python3 morning_joint.py proof  <folder>    no look-ahead: units built again from data cut at the write
    python3 morning_joint.py score  <folder>    once
"""
import json
import math
import random
import sys
import time
import urllib.parse
import urllib.request
from collections import Counter, defaultdict
from datetime import datetime
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE.parent / d) for d in ("algo5", "algo8")]
import weather_inputs as W  # noqa: E402
import weather_morning as N  # noqa: E402

FROM, SCORE_FROM, LAST = "2025-08-01", "2025-09-01", "2026-11-28"
SPANS = (("2025-08-01", "2025-12-31"), ("2026-01-01", LAST))
ST = sorted(W.STATIONS)  # ASCII order, as the bulletin
WRITE_UTC = {st: 16 if st == "KLAX" else 15 for st in ST}
J = json.loads((HERE.parent / "algo6" / "joint.json").read_text())["frozen"]["high"]
AGES = {3: ("", 0.7353), 27: ("_previous_day1", 1.0)}  # algo7's spread multipliers for highs
OFF = [-3.5 + i for i in range(8)]
WT = [math.exp(-((o - 0.34) ** 2) / (2 * 1.8 ** 2)) for o in OFF]
WT = [w / sum(WT) for w in WT]
day, mean, phi = W.day, W.mean, W.phi
write_at = lambda st, d: N.utc(d, WRITE_UTC[st])


def fetch(folder):
    folder.mkdir(parents=True, exist_ok=True)
    asked = 0
    for st, (lat, lon, off) in W.STATIONS.items():
        f = folder / f"acis-{st}.json"
        if not f.exists():
            body = json.dumps({"sid": st, "sdate": FROM, "edate": LAST, "elems": [{"name": "maxt"}]}).encode()
            f.write_text(json.dumps(W.ask(urllib.request.Request("https://data.rcc-acis.org/StnData", body, {"Content-Type": "application/json", "User-Agent": "pulse-desk research"}), 6)))
            asked += 1
        for a, b in SPANS:
            f = folder / f"om-{st}-{a[:4]}.json"
            if f.exists():
                continue
            hourly = ["temperature_2m", *(f"{v}_previous_day1" for v in ("temperature_2m", "precipitation", "wind_speed_10m", "wind_direction_10m"))]
            q = urllib.parse.urlencode({"latitude": lat, "longitude": lon, "start_date": a, "end_date": b, "hourly": ",".join(hourly), "models": ",".join(W.MODELS), "temperature_unit": "fahrenheit", "wind_speed_unit": "mph", "timezone": f"Etc/GMT+{off}"}, safe=",/")
            f.write_text(json.dumps(W.ask(urllib.request.Request(f"https://previous-runs-api.open-meteo.com/v1/forecast?{q}", headers={"User-Agent": "pulse-desk research"}), 15)))
            asked += 1
    print(json.dumps({"asked": asked}), flush=True)
    f = folder / "nbs12.json"
    kept = json.loads(f.read_text()) if f.exists() else {}
    b, last, t0, d = N.Bucket(), {}, time.time(), FROM
    try:
        while d <= LAST:
            if d in kept:
                last = kept[d]["at"] or last
            else:
                key = f"blend.{d.replace('-', '')}/12/text/blend_nbstx.t12z"
                state, high, at = {"seen": [], "size": 30_000_000}, {}, {}
                for st in ST:
                    pos, block = N.find(b, key, st, last.get(st), state)
                    if pos == "no file":
                        break
                    if block:
                        at[st], high[st] = pos, N.high_of(block, st, d)
                kept[d] = {"stamp": state.get("stamp"), "high": high, "at": at}
                last = at or last
                if d.endswith("01"):
                    print(d, b.asked, flush=True)
                    f.write_text(json.dumps(kept))
            d = day(d, 1)
    finally:
        f.write_text(json.dumps(kept))
        print(json.dumps({"asked": b.asked, "megabytes": round(b.bytes / 1e6, 1), "minutes": round((time.time() - t0) / 60, 1), "days": len(kept)}))


def load(folder):
    """fc[(station, day)] the day's figures from the day-before runs, and the newest run's highs; ob the highs read; nbs the runs."""
    fc, ob = {}, {}
    for st in ST:
        for r in json.loads((folder / f"acis-{st}.json").read_text())["data"]:
            v = str(r[1]).strip()
            if v not in ("M", "", "S") and not v.endswith("A") and r[0] <= LAST:
                ob[(st, r[0])] = float(v)
        for a, _ in SPANS:
            h = json.loads((folder / f"om-{st}-{a[:4]}.json").read_text())["hourly"]
            idx = defaultdict(list)
            for i, t in enumerate(h["time"]):
                idx[t[:10]].append(i)
            for d, ii in idx.items():
                col = lambda v, m: [h[f"{v}_{m}"][i] for i in ii]
                highs = {}
                for age, (x, _) in AGES.items():
                    t = [[v for v in col(f"temperature_2m{x}", m) if v is not None] for m in W.MODELS]
                    highs[age] = [max(v) for v in t] if len(ii) == 24 and all(len(v) >= 22 for v in t) else None
                g = W.MODELS[0]
                rain = [v for v in col("precipitation_previous_day1", g) if v is not None]
                w = [(s, a2) for s, a2 in zip(col("wind_speed_10m_previous_day1", g), col("wind_direction_10m_previous_day1", g)) if s is not None and a2 is not None]
                air = [math.log1p(24 * mean(rain)), mean([-s * math.sin(math.radians(a2)) for s, a2 in w]), mean([-s * math.cos(math.radians(a2)) for s, a2 in w])] if len(rain) >= 22 and len(w) >= 22 else None
                fc[(st, d)] = {"day1": highs[27], "new": highs[3], "air": air}
    return fc, ob, json.loads((folder / "nbs12.json").read_text())


def raw(f):
    """The joint's inputs before the past mean is taken off: GFS apart, ECMWF apart, rain, wind east, wind north; and the disagreement."""
    v = f["day1"]
    return [v[0] - mean(v), v[1] - mean(v), *f["air"]], math.log(0.5 + max(v) - min(v))


def scatter(miss):
    m = mean(miss)
    return m, max(1.0, math.sqrt(sum((x - m) ** 2 for x in miss) / (len(miss) - 1)))


def out_in_time(nbs, st, d):
    r = nbs.get(d)
    if not r or not r["stamp"]:
        return "no file"
    if datetime.fromisoformat(r["stamp"]) > write_at(st, d):
        return "run out after the write"
    return None if r["high"].get(st) is not None else "no figure in the run"


def unit(fc, ob, nbs, st, d):
    """(centre, spread) of every version at one write, or why there is none."""
    f = fc.get((st, d))
    if not f or not f["day1"]:
        return "three models not readable"
    if not f["air"]:
        return "rain or wind not readable"
    why = out_in_time(nbs, st, d)
    if why:
        return why
    back = [e for n in range(2, 23) if (e := day(d, -n)) and (st, e) in ob]
    past = [e for e in back if fc.get((st, e), {}).get("day1")]
    aired = [e for e in past if fc[(st, e)]["air"]]
    blend = [e for e in back if out_in_time(nbs, st, e) is None]
    if min(len(past), len(aired), len(blend)) < 10:
        return "under 10 past days"
    shift, s = scatter([ob[(st, e)] - mean(fc[(st, e)]["day1"]) for e in past])
    m0, s0 = scatter([ob[(st, e)] - nbs[e]["high"][st] for e in blend])
    (x, w), before = raw(f), [raw(fc[(st, e)]) for e in aired]
    z = [v - mean([b[0][k] for b in before]) for k, v in enumerate(x)]
    gap = w - mean([b[1] for b in before])
    move = min(1.5, max(-1.5, sum(p * q for p, q in zip(J["b"][st], z))))
    wide = math.exp(J["width"] * gap)
    mu, c0 = mean(f["day1"]) + shift, nbs[d]["high"][st] + m0
    return {"present": (mu, s), "joint, day before": (mu + s * move, s * wide), "blend alone": (c0, s0), "new": (c0 + s0 * move, s0 * wide)}


def days_of():
    d = SCORE_FROM
    while d <= LAST:
        yield d
        d = day(d, 1)


def brier(at, mu, s, y):
    tot = 0.0
    for o, w in zip(OFF, WT):
        edges = [round(at) + o + e for e in (-4, -2, 0, 2, 4)]
        c = [0.0, *(phi((e - mu) / s) for e in edges), 1.0]
        hit = sum(y > e for e in edges)
        tot += w * sum((c[i + 1] - c[i] - (i == hit)) ** 2 for i in range(6)) / 6
    return tot


def hac(rows, lag=7):
    """Mean of (day, value) with a Bartlett error over calendar days."""
    n, by = len(rows), defaultdict(float)
    if not n:
        return {"n": 0}
    m = mean([v for _, v in rows])
    for d, v in rows:
        by[d] += v - m
    var = sum(t * t for t in by.values()) + sum(2 * (1 - l / (lag + 1)) * t * by.get(day(d, -l), 0.0) for l in range(1, lag + 1) for d, t in by.items())
    return {"n": n, "days": len(by), "gain": round(m, 5), "t": round(m / (math.sqrt(var) / n), 2) if var > 0 else 0.0}


def gather(fc, ob, nbs):
    left, rows = Counter(), []
    for d in days_of():
        for st in ST:
            u = unit(fc, ob, nbs, st, d) if (st, d) in ob else "no reading"
            if not isinstance(u, str) and not fc[(st, d)]["new"]:
                u = "newest run not readable"
            if isinstance(u, str):
                left[u] += 1
            else:
                rows.append((st, d, u))
    return rows, dict(left)


def counts(fc, ob, nbs):
    rows, left = gather(fc, ob, nbs)
    return {"stationDays": len(rows), "days": len({r[1] for r in rows}), "byStation": dict(Counter(r[0] for r in rows)), "leftOut": left}


def proof(fc, ob, nbs):
    rows, _ = gather(fc, ob, nbs)
    same = changed = 0
    for st, d, u in random.Random(181).sample(rows, 300):
        w = write_at(st, d)
        cut = lambda n: ({k: v for k, v in fc.items() if k[0] == st and k[1] <= d}, {k: v for k, v in ob.items() if k[0] == st and k[1] < day(d, -n)}, {e: v for e, v in nbs.items() if v["stamp"] and datetime.fromisoformat(v["stamp"]) <= w})
        same += unit(*cut(1), st, d) == u
        changed += unit(*cut(2), st, d) != u
    return {"units": 300, "equal": same, "controlChanged": changed}


def score(fc, ob, nbs):
    rows, left = gather(fc, ob, nbs)
    names = ["present", "joint, day before", "blend alone", "new"]
    LL, B, MISS = ({k: [] for k in names} for _ in range(3))
    B3, B27, weight = [], [], []
    for st, d, u in rows:
        y, at = ob[(st, d)], u["present"][0]
        for k in names:
            LL[k].append(W.score_of(y, *u[k]))
            B[k].append(brier(at, *u[k], y))
            MISS[k].append(abs(y - u[k][0]))
        shift = u["present"][0] - mean(fc[(st, d)]["day1"])
        for age, to in ((3, B3), (27, B27)):
            to.append(brier(at, mean(fc[(st, d)]["new" if age == 3 else "day1"]) + shift, u["present"][1] * AGES[age][1], y))
        weight.append((27 - (15 + W.STATIONS[st][2] - WRITE_UTC[st] + 8)) / 24)
    hour = [w * a + (1 - w) * b for w, a, b in zip(weight, B3, B27)]
    ds = [r[1] for r in rows]
    days = sorted(set(ds))
    mid = days[len(days) // 2]
    ALL = range(len(rows))

    def gain(a, b):
        g = [p - q for p, q in zip(a, b)]
        f = lambda keep=lambda i: True: hac([(ds[i], g[i]) for i in ALL if keep(i)])
        return {"all": f(), "halves": [f(lambda i: ds[i] < mid), f(lambda i: ds[i] >= mid)], "2025-09 to 2025-12": f(lambda i: ds[i] < "2026-01-01"), "byStation": {st: f(lambda i: rows[i][0] == st) for st in ST}}

    out = {"registerId": "2026-12-31-kpm181-weather-morning-joint-history", "stationDays": len(rows), "days": len(days), "secondHalfFrom": mid, "leftOut": left,
           "logLoss": {k: round(mean(v), 5) for k, v in LL.items()}, "brier": {**{k: round(mean(v), 5) for k, v in B.items()}, "present, same hour (an estimate)": round(mean(hour), 5), "present, age 3": round(mean(B3), 5)}, "missF": {k: round(mean(v), 3) for k, v in MISS.items()},
           "gains": {"new over present, log loss": gain(LL["present"], LL["new"]), "new over present, Brier": gain(B["present"], B["new"]), "new over blend alone, log loss": gain(LL["blend alone"], LL["new"]), "new over blend alone, Brier": gain(B["blend alone"], B["new"]),
                     "new over present at the same hour, Brier (an estimate)": gain(hour, B["new"]), "blend alone over present, Brier": gain(B["present"], B["blend alone"]), "joint, day before over present, Brier": gain(B["present"], B["joint, day before"]), "new over joint, day before, Brier": gain(B["joint, day before"], B["new"])}}
    slope = mean(B27) - mean(B3)
    out["levelAtAgeHours"] = round(3 + 24 * (mean(B["new"]) - mean(B3)) / slope, 1) if slope > 0 else None
    G = out["gains"]
    good = lambda x: x["all"]["t"] >= 3 and x["all"]["gain"] > 0 and min(h["gain"] for h in x["halves"]) > 0
    est = G["new over present at the same hour, Brier (an estimate)"]["all"]
    c = {"1 beats the present rule, t 3 and both halves, both scores": good(G["new over present, log loss"]) and good(G["new over present, Brier"]), "2 at 7 or more stations": sum(x["gain"] > 0 for x in G["new over present, log loss"]["byStation"].values()) >= 7,
         "3 beats the blend alone": mean(B["new"]) < mean(B["blend alone"]), "4 beats the present rule at the same hour, t 2 (an estimate)": est["gain"] > 0 and est["t"] >= 2, "5 at least 2,500 station-days": len(rows) >= 2500}
    return {**out, "conditions": c, "clearlyWins": all(c.values())}


if __name__ == "__main__":
    folder = Path(sys.argv[2])
    if sys.argv[1] == "fetch":
        try:
            fetch(folder)
        except (W.Stop, N.Stop) as e:
            sys.exit(f"stopped, not asked again: {e}")
    else:
        print(json.dumps({"counts": counts, "proof": proof, "score": score}[sys.argv[1]](*load(folder)), indent=1))

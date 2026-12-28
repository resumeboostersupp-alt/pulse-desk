"""algo9: register 2026-12-28-algo9-overnight-write-why-read. Why our overnight Weather write scored no better than the
first. Rows already graded, the price field dropped on reading; public forecast files. Plain Python.

    python3 overnight_why.py units <folder>                                 NOAA's bulletin at our two writes (public files)
    python3 overnight_why.py read  <export> <algo7 days.json> <units.json>  the read, once
"""
import contextlib
import json
import math
import sys
import urllib.request
from collections import defaultdict
from datetime import datetime, timedelta
from pathlib import Path
from statistics import NormalDist, median

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE.parent / "algo7"), str(HERE.parent / "algo8")]
import weather_morning as M  # noqa: E402

FROM, FIRST_DAY, LAST = "2026-11-07", "2026-11-30", "2026-12-27"


def units(folder):
    M.FROM, M.LAST, M.RUNS = FROM, LAST, {k: M.RUNS[k] for k in ("first", "overnight")}
    with contextlib.redirect_stdout(sys.stderr):
        M.fetch(folder)
    for st in M.STATIONS:
        f = folder / f"acis-{st}.json"
        if not f.exists():
            body = json.dumps({"sid": st, "sdate": FROM, "edate": LAST, "elems": [{"name": "maxt"}]}).encode()
            q = urllib.request.Request("https://data.rcc-acis.org/StnData", body, {"Content-Type": "application/json", "User-Agent": "pulse-desk research"})
            f.write_text(urllib.request.urlopen(q, timeout=60).read().decode())
    ob = M.readings(folder)
    nbs = json.loads((folder / "nbs.json").read_text())
    return {f"{st} {d} {s}": M.unit(nbs, ob, st, d, s) for d in M.days_of(FIRST_DAY, LAST) for st in M.STATIONS for s in M.RUNS}


def slope(tr):
    """b of y on x through the origin, clustered by day."""
    sxx = sum(x * x for _, x, _ in tr)
    b, g = sum(x * y for _, x, y in tr) / sxx, defaultdict(float)
    for d, x, y in tr:
        g[d] += x * (y - b * x)
    G = len(g)
    return {"stationDays": len(tr), "days": G, "b": round(b, 3), "se": round(math.sqrt(sum(v * v for v in g.values()) * G / (G - 1)) / sxx, 3), "meanMoveF": round(sum(abs(x) for _, x, _ in tr) / len(tr), 3)}


def read(path, days, nbs):
    import stored_rows as S

    def value(o):
        o = json.loads(o) if isinstance(o, str) else o or {}
        try:
            return float(o.get("value"))
        except (TypeError, ValueError):
            return None

    # algo7's readers give the rows; the three stored fields they leave out are joined by contract and write.
    more = {}
    for r in S.rows_of(path, ("KXHIGH", "KXLOWT")):
        d = r["detail"]
        o = r.get("outcome")
        more[(r["subject"], r["made_at"][:19])] = {"due": r["due_at"][:10], "f": d.get("forecastAt"), "v": value(o)}
    rows, _ = S.weather(path)
    good, unsolved = S.ladders(rows)
    of = {id(r): L for L in good.values() for r in L["rows"]}
    first, night = {}, {}
    for r in rows:
        r.update(more[(r["t"], r["made"].isoformat()[:19])])
        first.setdefault(r["t"], r)
        if 0 <= r["made"].hour < 3 and r["made"].strftime("%Y-%m-%d") == r["day"] and r["ours"] is not None:
            night.setdefault(r["t"], r)
    pairs = [(first[t], n) for t, n in night.items() if first[t] is not n and first[t]["ours"] is not None and first[t]["y"] is not None]
    g = lambda a, b, y: (a - y) ** 2 - (b - y) ** 2

    def cell(v):
        c = S.clustered(v)
        if c.get("t"):
            se = c["mean"] / c["t"]
            c["se"] = round(abs(se), 5)
            c["range95"] = [round(c["mean"] + q * _t975(c["days"] - 1) * abs(se), 5) for q in (-1, 1)]
        return c

    ours = [(f["due"], g(f["ours"], n["ours"], f["y"])) for f, n in pairs]
    out = {"contracts": len(pairs), "unsolvedRows": unsolved, "ours": cell(ours)}
    out["oursByStation"] = {s: cell([(f["due"], g(f["ours"], n["ours"], f["y"])) for f, n in pairs if f["st"] == s]) for s in sorted({f["st"] for f, _ in pairs})}
    out["oursByPeriod"] = {k: cell([(f["due"], g(f["ours"], n["ours"], f["y"])) for f, n in pairs if q(f["day"])]) for k, q in (("days to 12-22", lambda d: d <= "2026-12-22"), ("from 12-23", lambda d: d > "2026-12-22"))}

    # NOAA's two runs on the same contracts
    left, both = defaultdict(int), []
    for f, n in pairs:
        if f["st"] == "KNYC":
            left["not a high station"] += 1
            continue
        u = [nbs[f"{f['st']} {f['day']} {s}"] for s in ("first", "overnight")]
        bad = next((x for x in u if isinstance(x, str)), None)
        if bad:
            left[bad] += 1
            continue
        p = [S.chance(f["e"], *x) for x in u]
        both.append((f["due"], g(*p, f["y"]), g(f["ours"], n["ours"], f["y"])))
    out["noaaSameContracts"] = {"leftOut": dict(left), "noaa": cell([(d, a) for d, a, _ in both]), "ours": cell([(d, b) for d, _, b in both]), "noaaLessOurs": cell([(d, a - b) for d, a, b in both])}

    # our three models a day apart, one correction and spread
    apart = []
    for f, _ in pairs:
        D = days.get(f"{f['st']} {f['day']}")
        if D and D["E"]["51"] is not None:
            p = [S.chance(f["e"], D["E"][a] + D["shift"], D["s"]) for a in ("51", "27")]
            apart.append((f["due"], g(*p, f["y"])))
    out["oursADayFresher"] = cell(apart)

    # centres, swaps, moves
    seen, tr, trN, dE, dC, dS, hours, swapC, swapS = set(), [], [], [], [], [], [], [], []
    for f, n in pairs:
        A, B = of.get(id(f)), of.get(id(n))
        if not A or not B:
            continue
        swapC.append((f["due"], g(f["ours"], S.chance(f["e"], B["m"], A["s"]), f["y"])))
        swapS.append((f["due"], g(f["ours"], S.chance(f["e"], A["m"], B["s"]), f["y"])))
        k = (f["st"], f["day"])
        if k in seen:
            continue
        seen.add(k)
        dS.append(abs(B["s"] - A["s"]))
        if A["E"] is not None and B["E"] is not None:
            dE.append(abs(B["E"] - A["E"]))
            dC.append(abs((B["m"] - B["E"]) - (A["m"] - A["E"])))
        if f["f"] and n["f"]:
            hours.append((datetime.fromisoformat(n["f"].replace("Z", "+00:00")) - datetime.fromisoformat(f["f"].replace("Z", "+00:00"))).total_seconds() / 3600)
        if f["v"] is not None:
            tr.append((f["due"], B["m"] - A["m"], f["v"] - A["m"]))
            u = [nbs.get(f"{f['st']} {f['day']} {s}") for s in ("first", "overnight")]
            if all(isinstance(x, (list, tuple)) for x in u):
                trN.append((f["due"], u[1][0] - u[0][0], f["v"] - u[0][0]))
    out["swap"] = {"centre only": cell(swapC), "spread only": cell(swapS)}
    out["moveTest"] = {"ours": slope(tr), "noaa": slope(trN)}
    m = lambda x: round(sum(x) / len(x), 3) if x else None
    out["overnightMoveF"] = {"stationDaysWithParts": len(dE), "forecast": m(dE), "correction": m(dC), "spread": m(dS)}
    out["hoursBetweenForecastReads"] = {"stationDays": len(hours), "min": m([min(hours)]) if hours else None, "median": m([median(hours)]) if hours else None, "max": m([max(hours)]) if hours else None, "under3Share": m([h < 3 for h in hours])}
    lo, hi = out["ours"]["range95"]
    N, D = out["noaaSameContracts"]["noaa"], out["noaaSameContracts"]["noaaLessOurs"]
    out["answers"] = {"C ours loses it": (D["mean"] >= 0.002 and D["t"] >= 2) or (out["hoursBetweenForecastReads"]["under3Share"] or 0) >= 0.2, "A too few rows": lo <= 0.0036 <= hi, "B the days": N["mean"] < 0.0015 or N["t"] < 2}
    return out


def _t975(df):
    """Student's 97.5% point from the normal one (Cornish-Fisher, three terms): within 0.002 from 10 degrees on."""
    z = NormalDist().inv_cdf(0.975)
    return z + (z**3 + z) / (4 * df) + (5 * z**5 + 16 * z**3 + 3 * z) / (96 * df**2) + (3 * z**7 + 19 * z**5 + 17 * z**3 - 15 * z) / (384 * df**3)


if __name__ == "__main__":
    if sys.argv[1] == "units":
        try:
            print(json.dumps(units(Path(sys.argv[2]))))
        except M.Stop as e:
            sys.exit(f"stopped, not asked again: {e}")
    else:
        print(json.dumps(read(sys.argv[2], *(json.load(open(f)) for f in sys.argv[3:5])), indent=1))

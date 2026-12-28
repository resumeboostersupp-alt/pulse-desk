"""algo7: the stored-row halves of three entries of 2026-12-28 (-algo7-weather-base-gap-read, -weather-run-age-history,
-props-line-refresh-history). Reads a stored export (one JSON row a line) and the public-file results of weather_age.py
and props_line.py. The quoted price field is dropped on reading. Plain Python, no request.

    python3 stored_rows.py gap   <export> <days.json>
    python3 stored_rows.py age   <export> <days.json> <weather-age.json>
    python3 stored_rows.py props <export> <props-line.json> <algo6 props-shape.json>
"""
import json
import math
import sys
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from itertools import permutations
from statistics import NormalDist

CARD = {"KXHIGHCHI": ("KMDW", 6), "KXHIGHMIA": ("KMIA", 5), "KXHIGHAUS": ("KAUS", 6), "KXHIGHTBOS": ("KBOS", 5), "KXHIGHTDC": ("KDCA", 5), "KXHIGHLAX": ("KLAX", 8), "KXLOWTNYC": ("KNYC", 5)}
HELD = defaultdict(lambda: "2026-12-21", {"KAUS": "2026-12-22"})  # bp11: the newest reading the site held from 12-22 to 12-27
MON = {m: i + 1 for i, m in enumerate("JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC".split())}
SITE_LINE, RAW_SPREAD = (-0.1927433293795854, 0.8355913883789143), 2.5
inv = NormalDist().inv_cdf
mean = lambda xs: sum(xs) / len(xs) if xs else None
r4 = lambda x: None if x is None else round(x, 4)


def phi(x):
    """events.ts's own normal curve, so a stored chance can be solved back exactly."""
    if not math.isfinite(x):
        return 1.0 if x > 0 else 0.0
    t = 1 / (1 + 0.2316419 * abs(x))
    p = 0.3989423 * math.exp(-x * x / 2) * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))))
    return 1 - p if x > 0 else p


chance = lambda e, m, s: min(1.0, max(0.0, phi((e[1] - m) / s) - phi((e[0] - m) / s)))


def rows_of(path, want):
    for line in open(path):
        if not any(w in line for w in want):
            continue
        r = json.loads(line)
        r.pop("quoted", None)
        if r["kind"] == "crowd":
            r["detail"] = json.loads(r["detail"]) if isinstance(r["detail"], str) else r["detail"]
            r["y"] = {"true": 1, "false": 0}.get(str(r.get("hit")).lower())
            yield r


def weather(path):
    """Every Weather crowd row on the seven cards, written before the settlement day began at the station."""
    out, under_way = [], 0
    for r in rows_of(path, ("KXHIGH", "KXLOWT")):
        series, day, strike = r["subject"].split("-")
        d = r["detail"]
        if series not in CARD:
            continue
        st, off = CARD[series]
        day = f"20{day[:2]}-{MON[day[2:5]]:02d}-{day[5:]}"
        start = datetime.fromisoformat(day).replace(tzinfo=timezone.utc)
        made = datetime.fromisoformat(r["made_at"][:19]).replace(tzinfo=timezone.utc)
        if made >= start + timedelta(hours=off):
            under_way += 1
            continue
        n = float(strike[1:])
        e = (n - 1, n + 1) if strike[0] == "B" else (-math.inf, n - 0.5) if "below" in d["label"] else (n + 0.5, math.inf)
        out.append({"t": r["subject"], "st": st, "off": off, "day": day, "made": made, "h": (made - start).total_seconds() / 3600, "e": e, "ours": d.get("ours"), "raw": d.get("oursRaw"), "y": r["y"]})
    out.sort(key=lambda r: r["made"])
    return out, under_way


def solve(es, ps, spread=None):
    """The centre (and spread, unless given) that gives the stored chances back; None when they do not come from one."""
    z = [(e[1] if e[0] == -math.inf else e[0], inv(p) if e[0] == -math.inf else -inv(p)) for e, p in zip(es, ps) if (e[0] == -math.inf or e[1] == math.inf) and 1e-5 < p < 1 - 1e-5]
    if spread is None:
        if len(z) == 2 and z[0][1] != z[1][1]:
            s = (z[1][0] - z[0][0]) / (z[1][1] - z[0][1])
            m = z[0][0] - s * z[0][1]
        else:
            k = max(range(len(ps)), key=lambda i: ps[i])
            a = es[k]
            m, s = (a[0] + a[1]) / 2 if math.isfinite(a[0] + a[1]) else (a[0] if math.isfinite(a[0]) else a[1]), 2.0
        if not s > 0.3:
            s = 2.0
    else:
        s, m = spread, (z[0][0] - spread * z[0][1]) if z else es[0][1] if math.isfinite(es[0][1]) else es[0][0]
    err = lambda m, s: sum((chance(e, m, s) - p) ** 2 for e, p in zip(es, ps))
    best, dm, ds = err(m, s), 1.0, 0.0 if spread else 0.3
    for _ in range(400):
        moved = False
        for a, b in ((dm, 0), (-dm, 0), (0, ds), (0, -ds), (dm, ds), (-dm, -ds), (dm, -ds), (-dm, ds)):
            if s + b > 0.3 and (v := err(m + a, s + b)) < best:
                best, m, s, moved = v, m + a, s + b, True
                break
        if not moved:
            dm, ds = dm / 2, ds / 2
            if dm < 1e-7:
                break
    return (m, s) if max(abs(chance(e, m, s) - p) for e, p in zip(es, ps)) < 5e-4 else None


def ladders(rows):
    """(station, day, time of the write) -> its rows with our centre, spread and uncorrected centre."""
    by, bad, at = defaultdict(list), 0, {}
    for r in rows:
        if r["ours"] is None:
            continue
        k = (r["st"], r["day"])  # one write of a ladder: rows within ten minutes of its first
        if k not in at or r["made"] - at[k] > timedelta(minutes=10):
            at[k] = r["made"]
        by[(*k, at[k].isoformat())].append(r)
    good = {}
    for k, v in by.items():
        a = solve([r["e"] for r in v], [r["ours"] for r in v]) if len(v) >= 3 else None
        if a is None:
            bad += len(v)
            continue
        raw = solve([r["e"] for r in v], [r["raw"] for r in v], RAW_SPREAD) if all(r["raw"] is not None for r in v) else None
        good[k] = {"rows": v, "m": a[0], "s": a[1], "E": raw[0] if raw else None}
    return good, bad


def clustered(pairs):
    by = defaultdict(list)
    for d, v in pairs:
        by[d].append(v)
    n, g = len(pairs), len(by)
    if g < 2:
        return {"n": n, "days": g}
    m = sum(v for _, v in pairs) / n
    se = math.sqrt(g / (g - 1) * sum(sum(x - m for x in v) ** 2 for v in by.values())) / n
    return {"n": n, "days": g, "mean": round(m, 6), "t": round(m / se, 2) if se else None}


def slope(tr):
    sxx = sum(x * x for _, x, _ in tr)
    if not sxx:
        return None
    b, g = sum(x * y for _, x, y in tr) / sxx, defaultdict(float)
    for d, x, y in tr:
        g[d] += x * (y - b * x)
    G = len(g)
    return {"stationDays": len(tr), "days": G, "b": round(b, 3), "se": round(math.sqrt(sum(v * v for v in g.values()) * G / (G - 1)) / sxx, 3)}


def picks(rows):
    """The first graded row per contract, and the same contract's write of 00Z to 03Z of its day."""
    first, night = {}, {}
    for r in rows:
        first.setdefault(r["t"], r)
        if 0 <= r["made"].hour < 3 and r["made"].strftime("%Y-%m-%d") == r["day"] and r["ours"] is not None:
            night.setdefault(r["t"], r)
    keep = {t for t, r in first.items() if r["y"] is not None and r["ours"] is not None}
    return {"first write": [first[t] for t in first if t in keep], "overnight write": [r for t, r in night.items() if t in keep and r is not first[t]]}


def gap(path, days):
    rows, under_way = weather(path)
    good, bad = ladders(rows)
    of = {id(r): L for L in good.values() for r in L["rows"]}
    out = {"unsolvedRows": bad, "leftOutOnADayUnderWay": under_way}
    for step, mine in picks(rows).items():
        res = {}
        have = [(r, of.get(id(r)), days.get(f"{r['st']} {r['day']}")) for r in mine]
        whole = [abs(r["ours"] - chance(r["e"], D["E"]["27"] + D["shift"], D["s"])) for r, _, D in have if D]
        res["all"] = {"contracts": len(whole), "meanGap": r4(mean(whole)), "over5Points": r4(mean([x > 0.05 for x in whole]))}
        for name, need_E in (("before 12-14: centre and spread only", False), ("from 12-14: three parts", True)):
            part = [(r, L, D) for r, L, D in have if L and D and (L["E"] is not None) == need_E]
            if not part:
                continue
            names = ["forecast", "correction", "spread"] if need_E else ["centre", "spread"]

            def left(swapped):
                tot = 0.0
                for r, L, D in part:
                    if need_E:
                        m = (L["E"] if "forecast" in swapped else D["E"]["27"]) + (L["m"] - L["E"] if "correction" in swapped else D["shift"])
                    else:
                        m = L["m"] if "centre" in swapped else D["E"]["27"] + D["shift"]
                    tot += abs(r["ours"] - chance(r["e"], m, L["s"] if "spread" in swapped else D["s"]))
                return tot / len(part)

            share, perms = defaultdict(float), list(permutations(names))
            for p in perms:
                for i, n in enumerate(p):
                    share[n] += (left(set(p[:i])) - left(set(p[:i + 1]))) / len(perms)
            seen, F = set(), []
            for r, L, D in part:
                k = (r["st"], r["day"])
                if k in seen:
                    continue
                seen.add(k)
                held = [v for d, v in D["miss"].items() if d <= HELD[r["st"]]]
                F.append((k, L, D, mean(held) if len(held) >= 7 else None))
            q = {"contracts": len(part), "stationDays": len(F), "meanGap": r4(left(set())), "leftWhenAllSwapped": r4(left(set(names))), "shares": {n: r4(v) for n, v in share.items()}, "aloneRemoves": {n: r4(left(set()) - left({n})) for n in names},
                 "meanAbsF": {"centre": r4(mean([abs(L["m"] - D["E"]["27"] - D["shift"]) for _, L, D, _ in F])), "spread": r4(mean([abs(L["s"] - D["s"]) for _, L, D, _ in F])), "spreadStoredOverRebuilt": r4(mean([L["s"] / D["s"] for _, L, D, _ in F]))}}
            if need_E:
                q["meanAbsF"]["forecast"] = r4(mean([abs(L["E"] - D["E"]["27"]) for _, L, D, _ in F]))
                q["signedF"] = {"forecast": r4(mean([L["E"] - D["E"]["27"] for _, L, D, _ in F])), "correction": r4(mean([L["m"] - L["E"] - D["shift"] for _, L, D, _ in F]))}
                q["meanAbsF"]["correction"] = r4(mean([abs(L["m"] - L["E"] - D["shift"]) for _, L, D, _ in F]))
                q["correctionByDay"] = {n: {"stationDays": len(v), "against all 21 days": r4(mean([abs(L["m"] - L["E"] - D["shift"]) for _, L, D, _ in v])), "against the readings held": r4(mean([abs(L["m"] - L["E"] - h) for _, L, D, h in v if h is not None]))} for n, v in (("12-14 to 12-22", [x for x in F if x[0][1] <= "2026-12-22"]), ("from 12-23", [x for x in F if x[0][1] > "2026-12-22"])) if v}
                q["ageSlope"] = {n: slope([(k[1], D["E"]["51"] - D["E"]["27"], L["E"] - D["E"]["27"]) for k, L, D, _ in F if D["E"]["51"] is not None and f(k)]) for n, f in (("all", lambda k: True), ("highs", lambda k: k[0] != "KNYC"), ("New York low", lambda k: k[0] == "KNYC"))}
            res[name] = q
        res["hoursBeforeTheDay"] = r4(-sorted(r["h"] for r in mine)[len(mine) // 2]) if mine else None
        out[step] = res
    return out


def age(path, days, W):
    rows, _ = weather(path)
    good, _ = ladders(rows)
    of = {id(r): L for L in good.values() for r in L["rows"]}
    R = {k: {int(a): v for a, v in x.items()} for k, x in W["fit"]["r"].items()}

    def times(kind, a):
        x, a = R[kind], min(51.0, max(3.0, a))
        return x[3] + (x[27] - x[3]) * (a - 3) / 24 if a <= 27 else x[27] + (x[51] - x[27]) * (a - 27) / 24

    out = {}
    for step, mine in picks(rows).items():
        v, ts = [], []
        for r in mine:
            L = of.get(id(r))
            if not L:
                continue
            kind = "low" if r["st"] == "KNYC" else "high"
            t = times(kind, (6 if kind == "low" else 15) + r["off"] - r["h"] + 8)
            ts.append(t)
            v.append((r["day"], r["st"], (r["ours"] - r["y"]) ** 2 - (chance(r["e"], L["m"], L["s"] * t) - r["y"]) ** 2))
        out[step] = {"brierGain": clustered([(d, x) for d, _, x in v]), "meanTimes": r4(mean(ts)), "byCard": {s: clustered([(d, x) for d, st, x in v if st == s]) for s in sorted({x[1] for x in v})}}
    return out


def props(path, line, shape):
    first, since = {}, "2026-11-30T19:30"  # the site's line was written at 19:21Z that day: earlier rows used another
    for r in rows_of(path, ("KXNFLRSHYDS", "KXNFLRECYDS", "KXNFLREC")):
        if r["detail"].get("group") == "Props" and (r["subject"] not in first or r["made_at"] < first[r["subject"]]["made_at"]):
            first[r["subject"]] = r
    left, rows = defaultdict(int), []
    for r in first.values():
        o = r["detail"].get("ours")
        why = "written before the site's line" if r["made_at"][:16] < since else "due after 2026-12-26" if r["due_at"][:10] > "2026-12-26" else "not graded" if r["y"] is None else "no chance of ours" if o is None else "chance at its limit" if not 0.0101 < o < 0.9899 else None
        if why:
            left[why] += 1
            continue
        stat = {"KXNFLRSHYDS": "rush", "KXNFLRECYDS": "recyds", "KXNFLREC": "rec"}[r["subject"].split("-")[0]]
        rows.append({"day": r["due_at"][:10], "y": r["y"], "ours": o, "x": (math.log(o / (1 - o)) - SITE_LINE[0]) / SITE_LINE[1], "stat": stat})
    put = lambda x, ab: min(0.99, max(0.01, 1 / (1 + math.exp(-(ab[0] + ab[1] * x)))))
    L = {"weekly, after 2026 week 12": line["line"]["afterLastWeek"], "refitted once (oursLine)": shape["line"]["refitted"]}

    def said(rs, f):
        return {"n": len(rs), "said": r4(mean([f(r) for r in rs])), "happened": r4(mean([r["y"] for r in rs])), "brier": round(mean([(f(r) - r["y"]) ** 2 for r in rs]), 5)}

    bands = [(0, 0.2), (0.2, 0.4), (0.4, 0.6), (0.6, 0.8), (0.8, 1)]
    out = {"contracts": len(rows), "days": len({r["day"] for r in rows}), "leftOut": dict(left), "ours": {"all": said(rows, lambda r: r["ours"]), **{f"ours {a} to {b}": said(k, lambda r: r["ours"]) for a, b in bands if (k := [r for r in rows if a <= r["ours"] < b])}}, "lines": {}}
    for name, ab in L.items():
        d = [(r["day"], r["stat"], (r["ours"] - r["y"]) ** 2 - (put(r["x"], ab) - r["y"]) ** 2) for r in rows]
        out["lines"][name] = {"line": ab, "all": said(rows, lambda r: put(r["x"], ab)), "brierGainOverOurs": clustered([(a, c) for a, _, c in d]), "byStat": {s: clustered([(a, c) for a, b, c in d if b == s]) for s in ("rush", "recyds", "rec")}}
    return out


if __name__ == "__main__":
    J = [json.load(open(f)) for f in sys.argv[3:]]
    print(json.dumps({"gap": gap, "age": age, "props": props}[sys.argv[1]](sys.argv[2], *J), indent=1))

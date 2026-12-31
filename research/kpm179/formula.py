# kpm179, way ONE: the smallest true gain each test would find 8 times in 10, by a sum. No made-up seasons.
#   python3 research/kpm179/formula.py > research/kpm179/formula.json          (kpm180: an assume file may be named: formula.py research/kpm180/assume.json)
# Error of a mean = spread / sqrt(cases) x sqrt(1 + (cases a day - 1) x shared luck). Needed gain = (bar + 0.84) x error.
# A sequential look asks for its own bound (O'Brien-Fleming spending, worked out here apart from the site's code) or the register's, whichever is
# higher. The p handed to the register counts what earlier looks have already used up, so a late look can be unable to meet it at all.
import json, math, os, sys
from datetime import date, timedelta
from statistics import NormalDist
N = NormalDist(); H = os.path.dirname(os.path.abspath(__file__)); A = json.load(open(sys.argv[1] if len(sys.argv) > 1 else os.path.join(H, "assume.json"))); D = date.fromisoformat
def w(d, seasons):
    k = d.strftime("%m-%d")
    for a, b, x in seasons:
        if (a <= k <= b) if a <= b else (k >= a or k <= b): return x
    return 0.0
def full(p, end): # full days of season, and the days on which such bets can fall
    d, n = D(p["start"]), 0.0
    while d <= end: n += w(d, p.get("more", []) + p["season"]); d += timedelta(1)
    return n
def spread(p, g=0.0): # with a true gain g the bets come true more often than they cost, and a cheap bet then spreads wider
    a, b = p.get("cost", A["cost"]); return math.sqrt(sum(c * (1 - c) for c in (min(.99, a + (b - a) * (i + .5) / 400 + g) for i in range(400))) / 400)
def bounds(ts, register, alpha=0.025):
    # The score is a walk: carry its curve from look to look on a grid and cut off what has passed.
    spend = lambda t: 2 - 2 * N.cdf(N.inv_cdf(1 - alpha / 2) / math.sqrt(t)); h = 0.05; xs = [(-160 + i) * h for i in range(321)]; f = None; out = []; used = 0.0; before = 0.0
    for t in ts:
        sd = math.sqrt(t - before); f2 = [math.exp(-(x / sd) ** 2 / 2) / sd / 2.506628 for x in xs] if f is None else [sum(v * math.exp(-((x - y) / sd) ** 2 / 2) for y, v in zip(xs, f) if v > 1e-14) * h / sd / 2.506628 for x in xs]
        def at(want): # the score above which a share `want` of the curve lies
            got, i = 0.0, len(xs) - 1
            while got + f2[i] * h < want: got += f2[i] * h; i -= 1
            return xs[i] + h / 2 - (want - got) / f2[i]
        cut = at(spend(t) - used); left = 1 - N.cdf(A["registerZ"]) - used
        out.append((cut if not register else max(cut, at(left)) if left > 1e-6 else math.inf) / math.sqrt(t)); f = [v if x < cut else 0.0 for x, v in zip(xs, f2)]; used = spend(t); before = t
    return out
out = {}
for p in A["money"]:
    r = {}
    for k, name in ((0, "low"), (1, "middle"), (2, "high")):
        looks, ts = [], []
        for i, (day, rows) in enumerate(p["looks"]):
            days = full(p, D(p["last"]) if "last" in p else D(day) - timedelta(2)); n = days * p["aDay"][k]; last = i == len(p["looks"]) - 1
            on = days if p["id"] == "props-fees" else days * (1 - math.exp(-p["aDay"][k])); bar = p.get("t", 0)
            if "planned" in p:
                if not last and n < rows: looks.append({"day": day, "cases": round(n), "smallestCents": None, "why": "short of its rows"}); continue
                ts.append(1.0 if last else min(0.99, n / p["planned"])); bar = bounds(ts, p.get("register"))[-1]
            elif p.get("register"): bar = max(bar, A["registerZ"])
            if bar == math.inf: looks.append({"day": day, "cases": round(n), "smallestCents": None, "why": "the earlier looks have used up what the register's correction leaves"}); continue
            each = n / on; wide = math.sqrt(1 + max(0, each - 1) * p["rho"]) / math.sqrt(n); g = 0.0
            for _ in range(30): g = (bar + A["z80"]) * spread(p, g) * wide
            err = spread(p, g) * wide; short = n < p["minRows"] or on < p["minDays"]
            looks.append({"day": day, "cases": round(n), "days": round(on), "bar": round(bar, 2), "errorCents": round(100 * err, 2), "smallestCents": round(100 * (bar + A["z80"]) * err, 1), **({"why": "likely short of its least count"} if short else {})})
        r[name] = looks
    out[p["id"]] = r
for f in A["forecast"]:
    # Our chance is right and the price is off by d on average (as a spread): the gain a case is d squared, its spread 2 d x 0.47.
    out["forecast-" + f["id"]] = {"day": f["day"], "smallestCents": round(100 * (f["z"] + A["z80"]) * 2 * 0.469 * math.sqrt((1 + (f["aDay"] - 1) * f["rho"]) / f["n"]), 1)}
# How many separate bets a gain needs, and what each change does to the days.
need = lambda g, z=2.5: ((z + A["z80"]) * 0.469 / g) ** 2
out["betsNeeded"] = {f"{round(100*g)}c": round(need(g)) for g in (0.02, 0.03, 0.04, 0.06, 0.08)}
# When would a true gain be found 8 times in 10, were there no last day? For today's cards a day, twice as many, and a better chance.
def first(p, times, g, z=2.5):
    d, n, gone = D(p["start"]), 0.0, 0.0
    while d < date(2075, 1, 1):
        x = w(d, p["season"]); n += p["aDay"][1] * times * x; gone += x * (1 - math.exp(-p["aDay"][1] * times)); d += timedelta(1)
        if n >= p["minRows"] and g * math.sqrt(n / (1 + max(0, n / gone - 1) * p["rho"])) / spread(p, g) >= z + A["z80"]: return d.isoformat()[:7]
    return "after 2074"
out["whatShortens"] = {q["name"]: {"today, 4c": first(q, 1, .04), "twice the cards, 4c": first(q, 2, .04), "a better chance, 6c": first(q, 1, .06), "8c": first(q, 1, .08)} for q in A["money"] if q["id"] in ("all-hockey", "all-coins", "card-weather", "all-nba", "card-lines")}
print("{\n" + ",\n".join(json.dumps(k) + ": " + json.dumps(v) for k, v in out.items()) + "\n}")

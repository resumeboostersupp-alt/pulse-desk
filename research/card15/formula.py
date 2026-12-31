# card15, way ONE: proof time by a sum. No made-up bets. Written apart from sim.mjs; both read assume.json only.
#   python3 research/card15/formula.py
# Cases by day T: the season calendar times cards a day. A case pays 1 or 0 less its cost, so its spread is the middle of p(1-p)
# plus nothing for the cost, p = cost + gain. Cards of one day share luck, which widens the error. A pass is t at or over the bar
# AND both halves over zero: with halves A and B (each a normal), t = (A + B) / sqrt 2. The number of cards is Poisson.
import json, math, os
from datetime import date, timedelta
HERE = os.path.dirname(os.path.abspath(__file__))
A = json.load(open(os.path.join(HERE, "assume.json")))
D = date.fromisoformat
Phi = lambda x: 0.5 * math.erfc(-x / math.sqrt(2))
phi = lambda x: math.exp(-x * x / 2) / math.sqrt(2 * math.pi)

def share(day, seasons):
    k = day.strftime("%m-%d")
    for a, b, w in seasons:
        if (a <= k <= b) if a <= b else (k >= a or k <= b): return w
    return 0.0

def spread(cost, gain):
    lo, hi = cost; n = 400; s = 0.0
    for i in range(n):
        p = min(0.99, max(0.01, lo + (hi - lo) * (i + 0.5) / n + gain)); s += p * (1 - p)
    return s / n

def passes(mu, bar):
    # A = mu/sqrt2 + z1, B the same with z2, both over 0, A + B >= bar * sqrt2
    m, total, n, top = mu / math.sqrt(2), 0.0, 1200, mu / math.sqrt(2) + 8
    for i in range(n):
        a = top * (i + 0.5) / n
        total += phi(a - m) * Phi(m - max(0.0, bar * math.sqrt(2) - a)) * top / n
    return total

def at_least(k, mean):
    if mean <= 0: return 0.0
    if mean > 400: return Phi((mean - k + 0.5) / math.sqrt(mean))
    term = math.exp(-mean); low = 0.0
    for i in range(k): low += term; term *= mean / (i + 1)
    return max(0.0, 1 - low)

def chance(part, rate, gain, until):
    d, n, days = D(part["start"]), 0.0, 0.0
    while d <= until:
        r = rate * share(d, part["seasons"]); n += r; days += 1 - math.exp(-r); d += timedelta(1)
    return result(part, n, days, rate, gain)

def result(part, n, days, rate, gain):
    if n <= 0: return 0.0, n, days
    v = spread(part["cost"], gain); tie = part.get("tie", A["tie"]) * 2 / math.pi
    wide = 1 + rate * tie
    mu = gain * math.sqrt(n / (v * wide))
    return passes(mu, part["t"]) * at_least(part["units"], n) * (1.0 if days >= part["days"] else 0.0), n, days

def first_day(part, rate, gain, want=0.8):
    d, n, days = D(part["start"]), 0.0, 0.0
    lag = timedelta(16)  # results are stored and the last day is closed
    floor = D(part["judge"]) if part["judge"] else d
    while d <= D(A["until"]):
        r = rate * share(d, part["seasons"]); n += r; days += 1 - math.exp(-r)
        if r and d + lag >= floor or (d + lag == floor):
            if d.day in (1, 11, 21) or d + lag == floor:
                if result(part, n, days, rate, gain)[0] >= want: return max(d + lag, floor)
        d += timedelta(1)
    return None

if __name__ == "__main__":
    out = {}
    for p in A["parts"]:
        end = D(p["lastDay"]) if p["lastDay"] else D("2030-12-31"); row = {}
        for name, rate in (("mid", p["aDay"]), ("low", p["low"]), ("high", p["high"])):
            c = {g: chance(p, rate, g / 100, end) for g in (0, 2, 4, 6)}
            n, days = c[0][1], c[0][2]
            wide = 1 + rate * p.get("tie", A["tie"]) * 2 / math.pi
            row[name] = {"cases": round(n), "days": round(days), "enough": round(at_least(p["units"], n), 3), "gainNeeded": round(100 * p["t"] * math.sqrt(spread(p["cost"], 0) * wide / n), 1),
                "onTheDay": {str(g): round(c[g][0], 4) for g in c}, "first": {str(g): (lambda x: x.isoformat() if x else None)(first_day(p, rate, g / 100)) for g in (2, 4, 6)}}
        out[p["id"]] = row
        for k in row: print(p["id"], k, row[k])
    # The test over all cards, the same sum: cases, spread and shared luck added up over the parts, a bar of 300 cards.
    P = {p["id"]: p for p in A["parts"]}
    more = [{**P[e["like"]], **e} for e in A["extra"]]
    def together(like, until, gain):
        n = v = 0.0
        for p in [P[k] for k in like] + [e for e in more if e["like"] in like]:
            d = D(p["start"])
            while d <= until:
                r = p["aDay"] * share(d, p["seasons"]); d += timedelta(1)
                n += r; v += r * spread_kept(p, gain) * (1 + r * p.get("tie", A["tie"]) * 2 / math.pi)
        return n, passes(gain * n / math.sqrt(v), 2.5) * at_least(300, n)
    kept = {}
    def spread_kept(p, g):
        k = (tuple(p["cost"]), g)
        if k not in kept: kept[k] = spread(p["cost"], g)
        return kept[k]
    out["joint"] = {}
    three, five = ["hockey", "coins", "weather"], ["hockey", "coins", "weather", "nba", "lines"]
    for name, like, last in (("2028-01-08", three, "2027-12-15"), ("2028-07-08", five, "2028-06-20")):
        out["joint"][name] = {str(g): round(together(like, D(last), g / 100)[1], 4) for g in (0, 2, 4, 6)}
        print("joint", name, out["joint"][name])
    first = {}
    for g in (2, 4, 6):  # hockey, coins and weather alone, asked on the 1st of each month from January 2028
        for k in range(12 * 9):
            d = date(2027 + (11 + k) // 12, (11 + k) % 12 + 1, 15)
            if together(three, d, g / 100)[1] >= 0.8: first[str(g)] = max(d + timedelta(24), D("2028-01-08")).isoformat(); break
    out["joint"]["firstDayOfThree"] = first; print("joint, three kinds, first day of 80 in 100", first)
    json.dump(out, open(os.path.join(HERE, "formula.json"), "w"), indent=1)

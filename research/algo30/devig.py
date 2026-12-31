"""algo30: the second program for 2026-12-12-devig-two-way-history, written from the two register entries alone.
  python3 research/algo30/devig.py <games.csv or .gz> <out.json>
Its own reading of the file, its own arithmetic (Newton steps for the power, the closed form of Shin for two sides)."""
import csv, gzip, hashlib, io, json, math, sys
from collections import Counter, defaultdict

LAST = 2025

def implied(cell):
    try: odds = float(cell)
    except (TypeError, ValueError): return None
    if not math.isfinite(odds) or -100 < odds < 100: return None
    return 100 / (odds + 100) if odds > 0 else odds / (odds - 100)

def by_power(x, y):
    k = 1.0
    for _ in range(200):
        fx, fy = math.exp(k * math.log(x)), math.exp(k * math.log(y))
        step = (fx + fy - 1) / (fx * math.log(x) + fy * math.log(y))
        k -= step
        if abs(step) < 1e-15: break
    fx, fy = x ** k, y ** k
    return fx / (fx + fy)

def by_shin(x, y):
    # two sides: the share of informed money has a closed form, then each side follows from Shin (1993)
    total, gap = x + y, x - y
    if total <= 1: return x / total
    z = (total - 1) * (gap * gap - total) / (total * (gap * gap - 1))
    return (math.sqrt(z * z + 4 * (1 - z) * x * x / total) - z) / (2 * (1 - z))

def number(cell):
    try: return float(cell)
    except (TypeError, ValueError): return None

def load(path):
    raw = open(path, "rb").read()
    body = gzip.decompress(raw) if path.endswith(".gz") else raw
    left, used, seen = Counter(), [], 0
    for r in csv.DictReader(io.StringIO(body.decode("utf8"))):
        seen += 1
        hs, as_, res = number(r["home_score"]), number(r["away_score"]), number(r["result"])
        x, y = implied(r["home_moneyline"]), implied(r["away_moneyline"])
        sign = lambda v: (v > 0) - (v < 0)
        if int(r["season"]) > LAST: left["season not finished"] += 1
        elif hs is None or as_ is None: left["no final score"] += 1
        elif res is None or sign(res) != sign(hs - as_): left["result and scores disagree"] += 1
        elif hs == as_: left["tie"] += 1
        elif x is None or y is None: left["missing or unreadable line"] += 1
        elif not 1 <= x + y <= 1.25: left["margin outside 0 to 25%"] += 1
        else:
            used.append(dict(order=(r["gameday"], r["gametime"], r["game_id"]), week=(r["season"], r["week"]), season=int(r["season"]),
                             a=x / (x + y), b=by_power(x, y), c=by_shin(x, y), won=hs > as_, over=x + y - 1))
    used.sort(key=lambda g: g["order"])
    return hashlib.sha256(raw).hexdigest(), seen, dict(left), used

def score(games, value):
    n = len(games)
    if n == 0: return dict(n=0, clusters=0, mean=None, se=None, t=None)
    vals = [value(g) for g in games]
    m = math.fsum(vals) / n
    weeks = defaultdict(list)
    for g, v in zip(games, vals): weeks[g["week"]].append(v - m)
    G = len(weeks)
    if G < 2: return dict(n=n, clusters=G, mean=m, se=None, t=None)
    var = G / (G - 1) * math.fsum(math.fsum(w) ** 2 for w in weeks.values()) / n ** 2
    se = math.sqrt(var)
    return dict(n=n, clusters=G, mean=m, se=se, t=m / se if se > 0 else None)

def run(games):
    def gain(which): return lambda g: math.log(g[which] if g["won"] else 1 - g[which]) - math.log(g["a"] if g["won"] else 1 - g["a"])
    def square(g): return (g["a"] - g["won"]) ** 2 - (g["b"] - g["won"]) ** 2
    half = len(games) // 2
    parts = dict(whole=games, first=games[:half], second=games[half:])
    lead = lambda g: max(g["a"], 1 - g["a"])
    each = lambda f, keep=lambda g: True: {k: score([g for g in v if keep(g)], f) for k, v in parts.items()}
    avg = lambda f, gs: math.fsum(f(g) for g in gs) / len(gs) if gs else None
    close = [abs(g["a"] - g["b"]) for g in games if abs(g["a"] - 0.5) <= 0.02]
    out = dict(used=len(games), logLoss=each(gain("b")), brier=each(square), favourites75=each(gain("b"), lambda g: lead(g) >= 0.75), shin=each(gain("c")),
               meanMargin=avg(lambda g: g["over"], games), meanDifference=avg(lambda g: abs(g["a"] - g["b"]), games),
               codeCheck=dict(games=len(close), worst=max(close, default=0), bar=0.002, ok=max(close, default=0) <= 0.002), bands=[])
    for lo, hi in ((0.5, 0.6), (0.6, 0.7), (0.7, 0.8), (0.8, 2)):
        gs = [g for g in games if lo <= lead(g) < hi]
        out["bands"].append({"from": lo, **score(gs, gain("b")), "plainSaid": avg(lead, gs), "powerSaid": avg(lambda g: g["b"] if g["a"] >= 0.5 else 1 - g["b"], gs),
                             "cameTrue": avg(lambda g: float(g["won"] == (g["a"] >= 0.5)), gs)})
    halves = [out["logLoss"][k] for k in ("first", "second")]
    out["verdict"] = ("void" if not out["codeCheck"]["ok"] else "too few to tell" if len(games) < 2000
                      else "passed" if all((h["mean"] or 0) > 0 and (h["t"] or 0) >= 2 for h in halves) else "did not pass")
    return out

if __name__ == "__main__":
    sha, seen, left, used = load(sys.argv[1])
    json.dump(dict(sha256=sha, read=seen, left=left, **run(used)), open(sys.argv[2], "w"), indent=1)

"""bp10: where the Weather gap to the price lives (register 2026-12-27-bp10-weather-gap-cells-read; rules fixed there).
Usage: python3 research/bp10/gap_cells.py <estimates export, one JSON row a line> [out.json]
Reads a stored export only: no network. Uses the site's own shown chance, the price and the settled reading; never a
forward challenger's field (oursRaw, oursNws, oursEns, oursNbm, oursObs). Plain Python. Not advice."""
import json, math, re, sys
from collections import defaultdict
from datetime import date, timedelta

F = ("group", "ours", "label", "title", "hoursLeft")
rows, other = [], {}
for line in open(sys.argv[1]):
    if "KXHIGH" not in line and "KXLOWT" not in line: continue
    r = json.loads(line)
    if r.get("kind") != "crowd": continue
    d = r["detail"]; d = json.loads(d) if isinstance(d, str) else d
    # The first row counts whatever its group (bp2's rule): 16 of these contracts were first written as Climate rows.
    if d and d.get("group") == "Climate": other[r["subject"]] = min(r["made_at"], other.get(r["subject"], "9")); continue
    if not d or d.get("group") != "Weather": continue
    o = r.get("outcome"); o = json.loads(o) if isinstance(o, str) else o
    h = r.get("hit"); h = {"true": True, "True": True, "false": False, "False": False}.get(h, h) if isinstance(h, str) else h
    x = {k: d.get(k) for k in F}
    place, day = x["title"].rsplit(", ", 1)
    q = float(r["quoted"]) if r.get("quoted") not in (None, "") else None
    v = (o or {}).get("value")
    try: v = float(v)
    except (TypeError, ValueError): v = None
    rows.append(dict(t=r["subject"], made=r["made_at"], due=r["due_at"][:10], q=q, y=h if isinstance(h, bool) else None, ours=x["ours"], label=x["label"], place=place, day=day, left=x["hoursLeft"], val=v))
rows.sort(key=lambda r: r["made"])

def edges(label):
    n = [int(s) for s in re.findall(r"-?\d+", label)]
    if "below" in label: return (-math.inf, n[0] + .5)
    if "above" in label: return (n[0] - .5, math.inf)
    return (n[0] - .5, n[1] + .5)
phi = lambda z: .5 * math.erfc(-z / math.sqrt(2))
chance = lambda e, m, s: phi((e[1] - m) / s) - phi((e[0] - m) / s)
clip = lambda p: min(1., max(0., p))

def fit(es, ps):
    """Centre and width whose range chances fit ps by least squares: a grid, then finer around the best."""
    fin = [v for e in es for v in e if math.isfinite(v)]
    lo, hi, best = min(fin) - 8, max(fin) + 8, None
    sm, ss = 1.0, None
    ms = [lo + i * .5 for i in range(int((hi - lo) / .5) + 1)]; sds = [.6, .8, 1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6.5, 8]
    for m in ms:
        for s in sds:
            e = sum((chance(b, m, s) - p) ** 2 for b, p in zip(es, ps))
            if best is None or e < best[0]: best = (e, m, s)
    dm, ds = .5, .25
    for _ in range(26):
        e0, m0, s0 = best
        for m in (m0 - dm, m0, m0 + dm):
            for f in (1 - ds, 1, 1 + ds):
                s = max(.3, s0 * f); e = sum((chance(b, m, s) - p) ** 2 for b, p in zip(es, ps))
                if e < best[0]: best = (e, m, s)
        if best[1] == m0 and best[2] == s0: dm /= 2; ds /= 2
    return best

def clustered(pairs):
    """mean, t clustered by day (CR1), n, days, from (day, value)."""
    n = len(pairs)
    if not n: return dict(n=0, days=0, mean=None, t=None)
    m = sum(v for _, v in pairs) / n; g = defaultdict(float)
    for d, v in pairs: g[d] += v - m
    G = len(g); se = math.sqrt(sum(x * x for x in g.values()) * G / (G - 1)) / n if G > 1 else None
    return dict(n=n, days=G, mean=round(m, 5), t=round(m / se, 2) if se else None)

br = lambda p, y: (p - (1 if y else 0)) ** 2
ok = lambda r: isinstance(r["ours"], (int, float)) and r["q"] is not None and 0 < r["q"] < 1 and r["y"] is not None
seen, first = set(), []
for r in rows:
    if r["t"] in seen: continue
    seen.add(r["t"])
    if other.get(r["t"], "9") < r["made"]: continue
    if ok(r): first.append(r)
for r in rows: r["o"] = clip(r["ours"]) if isinstance(r["ours"], (int, float)) else None
for r in first: r["g"] = br(r["o"], r["y"]) - br(r["q"], r["y"])
days = sorted({r["due"] for r in first}); A = set(days[:math.ceil(len(days) / 2)])
half = lambda r: "A" if r["due"] in A else "B"
tot = {h: [r for r in first if h == "all" or half(r) == h] for h in ("all", "A", "B")}
out = dict(rows=len(first), days=len(days), halfA=[days[0], max(A)], halfB=[min(set(days) - A), days[-1]])
out["totals"] = {h: dict(clustered([(r["due"], r["g"]) for r in v]), ours=round(sum(br(r["o"], r["y"]) for r in v) / len(v), 4), price=round(sum(br(r["q"], r["y"]) for r in v) / len(v), 4)) for h, v in tot.items()}

# our centre and the price's, per station-day (first rows; every range of the day)
sd = defaultdict(list)
for r in first: sd[(r["place"], r["day"])].append(r)
C = {}
for k, v in sd.items():
    es = [edges(r["label"]) for r in v]; so = sum(r["o"] for r in v); sq = sum(r["q"] for r in v)
    whole = any(e[0] == -math.inf for e in es) and any(e[1] == math.inf for e in es) and so > .97
    if len(v) < 4: continue
    fo = fit(es, [r["o"] for r in v]); fp = fit(es, [r["q"] / sq for r in v])
    C[k] = dict(co=fo[1], so=fo[2], eo=fo[0], cp=fp[1], sp=fp[2], ep=fp[0], whole=whole, val=v[0]["val"], due=v[0]["due"], rows=v, es=es)

def cell(name, pick, src=None):
    res = {}
    for h in ("A", "B", "all"):
        v = [r for r in tot[h] if pick(r)]; T = tot[h]; G = sum(r["g"] for r in T)
        res[h] = dict(clustered([(r["due"], r["g"]) for r in v]), rowShare=round(len(v) / len(T), 3), gapShare=round(sum(r["g"] for r in v) / G, 3))
    a, b = res["A"], res["B"]
    res["named"] = bool(a["n"] >= 60 and a["days"] >= 8 and (a["t"] or 0) >= 2 and a["gapShare"] >= 1.5 * a["rowShare"])
    res["confirmed"] = bool(res["named"] and b["n"] >= 60 and (b["t"] or 0) >= 2 and b["gapShare"] >= 1.25 * b["rowShare"])
    return name, res
cen = lambda r: C.get((r["place"], r["day"]))
def dist(r):
    c = cen(r)
    if not c: return None
    lo, hi = edges(r["label"]); return 0 if lo <= c["co"] < hi else (lo - c["co"] if c["co"] < lo else hi - c["co"])  # + warmer, - colder
band = lambda lo, hi: (lambda r: lo <= r["q"] < hi)
D = lambda f: (lambda r: dist(r) is not None and f(dist(r)))
def apart(lo, hi): return lambda r: cen(r) is not None and lo <= abs(cen(r)["co"] - cen(r)["cp"]) < hi
cuts = [("high", lambda r: r["place"].endswith("high")), ("low", lambda r: r["place"].endswith("low"))]
cuts += [(p, (lambda p: lambda r: r["place"] == p)(p)) for p in sorted({r["place"] for r in first})]
cuts += [("left <=37", lambda r: r["left"] <= 37), ("left 38", lambda r: r["left"] == 38), ("left 39", lambda r: r["left"] == 39), ("left >=40", lambda r: r["left"] >= 40)]
cuts += [("range holds our centre", D(lambda x: x == 0)), ("0-2 F off", D(lambda x: 0 < abs(x) <= 2)), ("2-4 F off", D(lambda x: 2 < abs(x) <= 4)), (">4 F off", D(lambda x: abs(x) > 4)),
         ("warmer 0-2", D(lambda x: 0 < x <= 2)), ("warmer 2-4", D(lambda x: 2 < x <= 4)), ("warmer >4", D(lambda x: x > 4)), ("colder 0-2", D(lambda x: -2 <= x < 0)), ("colder 2-4", D(lambda x: -4 <= x < -2)), ("colder >4", D(lambda x: x < -4))]
cuts += [("price <0.10", band(0, .1)), ("price 0.10-0.25", band(.1, .25)), ("price 0.25-0.40", band(.25, .4)), ("price 0.40-0.60", band(.4, .6)), ("price >=0.60", band(.6, 1))]
cuts += [("centres <1 F apart", apart(0, 1)), ("centres 1-2 F", apart(1, 2)), ("centres 2-3 F", apart(2, 3)), ("centres >=3 F", apart(3, 99))]
out["cells"] = dict(cell(n, p) for n, p in cuts)

# (1) the same tickers at the two writes
def slot(r):
    m, dd = r["made"][:10], r["day"]; h = int(r["made"][11:13]); before = str(date.fromisoformat(dd) - timedelta(1))
    return "dayBefore" if m == before and 14 <= h else "midnight" if m == dd and h <= 3 else None
by = defaultdict(dict)
for r in rows:
    s = slot(r)
    if s and ok(r): by[r["t"]].setdefault(s, r)
pair = [v for v in by.values() if len(v) == 2]
def sl(v):
    f = lambda s, k: [(p[s]["due"], br(p[s][k], p[s]["y"])) for p in v]; g = lambda s: [(p[s]["due"], br(p[s]["o"], p[s]["y"]) - br(p[s]["q"], p[s]["y"])) for p in v]
    return dict({s: dict(clustered(g(s)), ours=clustered(f(s, "o"))["mean"], price=clustered(f(s, "q"))["mean"]) for s in ("dayBefore", "midnight")},
      change=clustered([(a[0], b[1] - a[1]) for a, b in zip(g("dayBefore"), g("midnight"))]), oursGain=clustered([(p["dayBefore"]["due"], br(p["dayBefore"]["o"], p["dayBefore"]["y"]) - br(p["midnight"]["o"], p["midnight"]["y"])) for p in v]),
      priceGain=clustered([(p["dayBefore"]["due"], br(p["dayBefore"]["q"], p["dayBefore"]["y"]) - br(p["midnight"]["q"], p["midnight"]["y"])) for p in v]))
out["slots"] = {h: sl([v for v in pair if h == "all" or half(v["dayBefore"]) == h]) for h in ("all", "A", "B")}

# centre against width
S = [c for c in C.values() if c["whole"] and c["val"] is not None]
def score(c, m, s): return [(c["due"], br(chance(e, m, s), r["y"])) for e, r in zip(c["es"], c["rows"])]
mean = lambda ps: sum(v for _, v in ps) / len(ps)
def split(cs):
    f = lambda a, b: mean([x for c in cs for x in score(c, c[a], c[b])])
    oo, po, op, pp = f("co", "so"), f("cp", "so"), f("co", "sp"), f("cp", "sp")
    bo = mean([(0, br(r["o"], r["y"])) for c in cs for r in c["rows"]]); bp = mean([(0, br(r["q"], r["y"])) for c in cs for r in c["rows"]])
    gap = bo - bp; ce = .5 * ((oo - po) + (op - pp)); wi = .5 * ((oo - op) + (po - pp))
    return dict(stationDays=len(cs), rows=sum(len(c["rows"]) for c in cs), gap=round(gap, 5), centre=round(ce, 5), width=round(wi, 5), rest=round(gap - ce - wi, 5), centreShare=round(ce / gap, 3), widthShare=round(wi / gap, 3),
      S=dict(oursOurs=round(oo, 5), priceCentreOurWidth=round(po, 5), ourCentrePriceWidth=round(op, 5), pricePrice=round(pp, 5)),
      missOurs=round(mean([(0, abs(c["co"] - c["val"])) for c in cs]), 3), missPrice=round(mean([(0, abs(c["cp"] - c["val"])) for c in cs]), 3),
      signedOurs=clustered([(c["due"], c["val"] - c["co"]) for c in cs]), signedPrice=clustered([(c["due"], c["val"] - c["cp"]) for c in cs]),
      widthOurs=round(mean([(0, c["so"]) for c in cs]), 2), widthPrice=round(mean([(0, c["sp"]) for c in cs]), 2), rmsOurs=round(math.sqrt(mean([(0, (c["co"] - c["val"]) ** 2) for c in cs])), 2), rmsPrice=round(math.sqrt(mean([(0, (c["cp"] - c["val"]) ** 2) for c in cs])), 2))
H = lambda h: [c for c in S if h == "all" or (("A" if c["due"] in A else "B") == h)]
out["split"] = {h: split(H(h)) for h in ("all", "A", "B")}
out["splitByStation"] = {p: {h: {k: v for k, v in split([c for c in H(h) if c["rows"][0]["place"] == p]).items() if k in ("stationDays", "gap", "centreShare", "missOurs", "missPrice", "signedOurs", "widthOurs", "rmsOurs")} for h in ("A", "B") if [c for c in H(h) if c["rows"][0]["place"] == p]} for p in sorted({c["rows"][0]["place"] for c in S})}
out["fitError"] = dict(oursRmsPerRange=round(math.sqrt(sum(c["eo"] for c in S) / sum(len(c["es"]) for c in S)), 4), priceRmsPerRange=round(math.sqrt(sum(c["ep"] for c in S) / sum(len(c["es"]) for c in S)), 4))

# held-out fixes on our own centre and width
def gain(cs, m, s):
    prs = [(d, b0 - b1) for c in cs for (d, b0), (_, b1) in zip(score(c, c["co"], c["so"]), score(c, m(c), s(c)))]
    ab = mean([(0, abs(m(c) - c["val"])) for c in cs]); return dict(clustered(prs), missF=round(ab, 3))
hist = {(c["rows"][0]["place"], c["rows"][0]["day"]): c for c in S}
def prior(c, K):
    p, d = c["rows"][0]["place"], date.fromisoformat(c["rows"][0]["day"]); got = []
    for i in range(2, 2 + 14):
        x = hist.get((p, str(d - timedelta(i))))
        if x: got.append(x["val"] - x["co"])
        if len(got) == K: return sum(got) / K
    return None
def last(c):
    x = hist.get((c["rows"][0]["place"], str(date.fromisoformat(c["rows"][0]["day"]) - timedelta(2)))); return x["val"] if x else None
W = lambda c: c["so"]; fx = {}
def run(name, opts, mk, use=lambda c: True):
    a = [c for c in H("A") if use(c)]; b = [c for c in H("B") if use(c)]; tried = {str(o): gain(a, *mk(o)) for o in opts}
    pick = max(opts, key=lambda o: tried[str(o)]["mean"]); fx[name] = dict(picked=pick, A=tried[str(pick)], B=gain(b, *mk(pick)), base=dict(A=gain(a, lambda c: c["co"], W)["missF"], B=gain(b, lambda c: c["co"], W)["missF"]), tried={k: v["mean"] for k, v in tried.items()})
run("a width multiplier", [round(.6 + .1 * i, 1) for i in range(15)], lambda k: (lambda c: c["co"], lambda c: c["so"] * k))
bias = defaultdict(list)
for c in H("A"): bias[c["rows"][0]["place"]].append(c["val"] - c["co"])
bias = {k: sum(v) / len(v) for k, v in bias.items()}
run("b station bias", ["A mean"], lambda _: (lambda c: c["co"] + bias.get(c["rows"][0]["place"], 0), W)); fx["b station bias"]["bias"] = {k: round(v, 2) for k, v in bias.items()}
run("c recent-miss momentum", [(K, L) for K in (3, 5, 7) for L in (.25, .5, 1)], lambda o: (lambda c: c["co"] + o[1] * prior(c, o[0]), W), lambda c: prior(c, 7) is not None)
run("d persistence", [round(-.3 + .1 * i, 1) for i in range(7)], lambda m: (lambda c: c["co"] + m * (last(c) - c["co"]), W), lambda c: last(c) is not None)
out["fixes"] = fx
s = json.dumps(out, indent=1)
if len(sys.argv) > 2: open(sys.argv[2], "w").write(s + "\n")
print(s)

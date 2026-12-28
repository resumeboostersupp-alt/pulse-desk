"""bp12: the Climate line's 30 graded rows, each traced (register 2026-12-28-bp12-climate-gap-trace; rules fixed there).
Usage: python3 research/bp12/climate_trace.py <estimates export, one JSON row a line> [out.json]
Reads a stored export only: no network. Never reads oursRaw or a forward challenger's field. Not advice."""
import itertools, json, math, re, sys
from collections import defaultdict

# weather-bias-results.ts, last refit (2026-09, SON): offset and width in F, committed before this read.
OFFSET = {"KXLOWTNYC": (0.416, 1.988), "KXHIGHMIA": (1.888, 1.679), "KXHIGHCHI": (1.158, 2.185), "KXHIGHAUS": (1.757, 2.259), "KXHIGHLAX": (-2.732, 4.706)}
phi = lambda z: .5 * math.erfc(-z / math.sqrt(2))
def edges(label):
    n = [int(s) for s in re.findall(r"-?\d+", label)]
    if "below" in label: return (-math.inf, n[0] + .5)
    if "above" in label: return (n[0] - .5, math.inf)
    return (n[0] - .5, n[1] + .5)
chance = lambda e, m, s: phi((e[1] - m) / s) - phi((e[0] - m) / s)
br = lambda p, y: (p - y) ** 2

def fit(es, ps):
    """Centre and width whose range chances fit ps best: a grid, then finer (bp10's fit)."""
    fin = [v for e in es for v in e if math.isfinite(v)]
    best = None
    for i in range(int((max(fin) - min(fin) + 16) / .5) + 1):
        for s in (.6, .8, 1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6.5, 8):
            m = min(fin) - 8 + i * .5
            e = sum((chance(b, m, s) - p) ** 2 for b, p in zip(es, ps))
            if best is None or e < best[0]: best = (e, m, s)
    dm, ds = .5, .25
    for _ in range(26):
        _, m0, s0 = best
        for m in (m0 - dm, m0, m0 + dm):
            for f in (1 - ds, 1, 1 + ds):
                s = max(.3, s0 * f); e = sum((chance(b, m, s) - p) ** 2 for b, p in zip(es, ps))
                if e < best[0]: best = (e, m, s)
        if best[1] == m0 and best[2] == s0: dm /= 2; ds /= 2
    return best

rows = []
for line in open(sys.argv[1]):
    if "KXHIGH" not in line and "KXLOWT" not in line: continue
    r = json.loads(line)
    if r.get("kind") != "crowd" or not r["made_at"] < "2026-12-02": continue
    d = r["detail"]; d = json.loads(d) if isinstance(d, str) else d
    o = r.get("outcome"); o = json.loads(o) if isinstance(o, str) else (o or {})
    h = r.get("hit"); h = {"true": True, "false": False}.get(str(h).lower())
    rows.append(dict(t=r["subject"], ev=r["subject"].rsplit("-", 1)[0], made=r["made_at"], due=r["due_at"][:10], q=float(r["quoted"]), y=None if h is None else int(h),
                     o=d.get("ours"), group=d.get("group"), label=d["label"], val=float(o["value"]) if o.get("value") not in (None, "") else None))
rows.sort(key=lambda r: r["made"])
seq = defaultdict(list)
for r in rows: seq[r["t"]].append(r)
first = [v[0] for v in seq.values() if v[0]["group"] == "Climate" and isinstance(v[0]["o"], (int, float)) and 0 < v[0]["q"] < 1 and v[0]["y"] is not None]
for r in first:
    r["o"] = min(1, max(0, r["o"])); r["g"] = br(r["o"], r["y"]) - br(r["q"], r["y"]); r["next"] = next((x for x in seq[r["t"]][1:] if x["group"] == "Weather" and isinstance(x["o"], (int, float))), None)
ev = defaultdict(list)
for r in first: ev[r["ev"]].append(r)
G = sum(r["g"] for r in first); N = len(first)
events, luck_var, luck_exp = [], 0, 0
for k, v in sorted(ev.items()):
    series, day = k.split("-"); under = day == "26NOV29"  # written 19:12Z on 11-29: past midnight at every station
    es = [edges(r["label"]) for r in v]; fo, fp = fit(es, [r["o"] for r in v]), fit(es, [r["q"] for r in v]); val = v[0]["val"]
    g = sum(r["g"] for r in v); nx = [r for r in v if r["next"]]
    later = sum(br(r["next"]["o"], r["y"]) - br(r["q"], r["y"]) for r in nx) if len(nx) == len(v) else None
    cause = "no gap" if g <= 0 else "day under way" if under else "no station correction" if later is not None and later <= .5 * g else "our forecast"
    S = lambda c, w: sum(br(chance(e, c, w), r["y"]) for e, r in zip(es, v))
    oo, po, op, pp = S(fo[1], fo[2]), S(fp[1], fo[2]), S(fo[1], fp[2]), S(fp[1], fp[2])
    corr = None
    if series in OFFSET:
        a, s = OFFSET[series]; corr = dict(centre=round(fo[1] + a, 1), ours=round(S(fo[1], fo[2]), 4), corrected=round(S(fo[1] + a, s), 4))
    # luck: the price taken as exactly right; one range wins, unlisted ranges take what is left
    exp = sum((r["o"] - r["q"]) ** 2 for r in v); luck_exp += exp
    base = sum(r["o"] ** 2 - r["q"] ** 2 for r in v); left = max(0, 1 - sum(r["q"] for r in v)); T = left + sum(r["q"] for r in v)
    vals = [(left / T, base)] + [(r["q"] / T, base - 2 * (r["o"] - r["q"])) for r in v]
    mu = sum(p * x for p, x in vals); luck_var += sum(p * (x - mu) ** 2 for p, x in vals)
    events.append(dict(event=k, rows=len(v), underWay=under, reading=val, cause=cause, gap=round(g, 4), share=round(g / G, 3), gapAtNextWrite=None if later is None else round(later, 4),
                       oursThen=round(sum(br(r["o"], r["y"]) for r in v) / len(v), 4), priceThen=round(sum(br(r["q"], r["y"]) for r in v) / len(v), 4),
                       oursNext=None if later is None else round(sum(br(r["next"]["o"], r["y"]) for r in nx) / len(nx), 4), priceNext=None if later is None else round(sum(br(r["next"]["q"], r["y"]) for r in nx) / len(nx), 4),
                       centreOurs=round(fo[1], 1), widthOurs=round(fo[2], 1), centrePrice=round(fp[1], 1), widthPrice=round(fp[2], 1), centrePart=round(.5 * ((oo - po) + (op - pp)), 4), widthPart=round(.5 * ((oo - op) + (po - pp)), 4), fitErr=[round(math.sqrt(fo[0] / len(v)), 3), round(math.sqrt(fp[0] / len(v)), 3)], correction=corr,
                       rowsDetail=[dict(label=r["label"], ours=round(r["o"], 3), price=r["q"], happened=r["y"], gap=round(r["g"], 4), next=None if not r["next"] else dict(at=r["next"]["made"][:16], ours=round(r["next"]["o"], 3), price=r["next"]["q"])) for r in v]))
by = defaultdict(lambda: dict(events=0, rows=0, gap=0.0))
for e in events:
    c = by[e["cause"]]; c["events"] += 1; c["rows"] += e["rows"]; c["gap"] += e["gap"]
for c in by.values(): c["share"] = round(c["gap"] / G, 3); c["gap"] = round(c["gap"], 4)
m = G / N; dd = defaultdict(float)
for r in first: dd[r["due"]] += r["g"] - m
D = len(dd); t = m / (math.sqrt(D / (D - 1) * sum(x * x for x in dd.values())) / N)
ee = defaultdict(float)
for r in first: ee[r["ev"]] += r["g"] - m
E = len(ee); te = m / (math.sqrt(E / (E - 1) * sum(x * x for x in ee.values())) / N)
p1 = 1 - 2 / math.pi * math.atan(abs(t))  # two-sided p of a t with 1 degree of freedom
C = [e["correction"] for e in events if e["correction"]]; nC = sum(e["rows"] for e in events if e["correction"])
miss = lambda k: round(sum(abs(e[k] - e["reading"]) for e in events) / len(events), 2)
out = dict(rows=N, events=len(events), dueDays=D, ours=round(sum(br(r["o"], r["y"]) for r in first) / N, 4), price=round(sum(br(r["q"], r["y"]) for r in first) / N, 4), gap=round(m, 4), tByDay=round(t, 2), dfByDay=D - 1, pByDay=round(p1, 3) if D == 2 else None, tByEvent=round(te, 2), dfByEvent=E - 1,
           causes={k: dict(v) for k, v in by.items()}, missOurs=miss("centreOurs"), missPrice=miss("centrePrice"), signedOurs={e["event"]: round(e["reading"] - e["centreOurs"], 1) for e in events},
           centreShare=round(sum(e["centrePart"] for e in events) / G, 2), widthShare=round(sum(e["widthPart"] for e in events) / G, 2),
           luck=dict(expectedGapIfPriceRight=round(luck_exp / N, 4), rest=round(m - luck_exp / N, 4), sd=round(math.sqrt(luck_var) / N, 4)),
           committedOffset=dict(stations=len(C), rows=nC, ours=round(sum(c["ours"] for c in C) / nC, 4), corrected=round(sum(c["corrected"] for c in C) / nC, 4)), eventsDetail=events)
txt = json.dumps(out, indent=1)
if len(sys.argv) > 2: open(sys.argv[2], "w").write(txt + "\n")
print(txt)

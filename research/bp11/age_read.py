"""bp11: has the ageing station correction cost accuracy, and what did the overnight write read?
(register 2026-12-27-bp11-weather-correction-age-read; rules fixed there.)
Usage: python3 research/bp11/age_read.py <estimates export, one JSON row a line> [out.json]
Reads a stored export only: no network. Never oursRaw or a forward challenger's chance, centre or shift. Plain Python. Not advice."""
import json, math, re, sys
from collections import defaultdict
from datetime import date, datetime, timedelta

NEWEST = defaultdict(lambda: "2026-12-21", {"Austin-Bergstrom high": "2026-12-22"})  # mode=e2e12-check, 2026-12-27T21:35Z
CUT = "2026-12-23"
rows, other = [], {}
for line in open(sys.argv[1]):
    if "KXHIGH" not in line and "KXLOWT" not in line: continue
    r = json.loads(line)
    if r.get("kind") != "crowd": continue
    d = r["detail"]; d = json.loads(d) if isinstance(d, str) else d
    if d and d.get("group") == "Climate": other[r["subject"]] = min(r["made_at"], other.get(r["subject"], "9")); continue
    if not d or d.get("group") != "Weather": continue
    o = r.get("outcome"); o = json.loads(o) if isinstance(o, str) else o
    h = r.get("hit"); h = {"true": True, "false": False}.get(h.lower(), None) if isinstance(h, str) else h
    try: v = float((o or {}).get("value"))
    except (TypeError, ValueError): v = None
    place, day = d["title"].rsplit(", ", 1)
    q = float(r["quoted"]) if r.get("quoted") not in (None, "") else None
    ours = d.get("ours")
    rows.append(dict(t=r["subject"], made=r["made_at"], due=r["due_at"][:10], q=q, y=h if isinstance(h, bool) else None, o=min(1., max(0., ours)) if isinstance(ours, (int, float)) else None,
                     label=d["label"], place=place, day=day, val=v, f=d.get("forecastAt"), c=d.get("correctionAt")))
rows.sort(key=lambda r: r["made"])

def edges(label):
    n = [int(s) for s in re.findall(r"-?\d+", label)]
    if "below" in label: return (-math.inf, n[0] + .5)
    if "above" in label: return (n[0] - .5, math.inf)
    return (n[0] - .5, n[1] + .5)
phi = lambda z: .5 * math.erfc(-z / math.sqrt(2))
chance = lambda e, m, s: phi((e[1] - m) / s) - phi((e[0] - m) / s)
br = lambda p, y: (p - (1 if y else 0)) ** 2

def fit(es, ps):  # bp10's fit
    fin = [v for e in es for v in e if math.isfinite(v)]
    lo, hi, best = min(fin) - 8, max(fin) + 8, None
    for i in range(int((hi - lo) / .5) + 1):
        for s in [.6, .8, 1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6.5, 8]:
            m = lo + i * .5; e = sum((chance(b, m, s) - p) ** 2 for b, p in zip(es, ps))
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

def clustered(pairs):
    n = len(pairs)
    if not n: return dict(n=0, days=0, mean=None, t=None)
    m = sum(v for _, v in pairs) / n; g = defaultdict(float)
    for d, v in pairs: g[d] += v - m
    G = len(g); se = math.sqrt(sum(x * x for x in g.values()) * G / (G - 1)) / n if G > 1 else 0
    return dict(n=n, days=G, mean=round(m, 5), t=round(m / se, 2) if se else None, ci=[round(m - 1.96 * se, 5), round(m + 1.96 * se, 5)] if se else None)

def slope(tr):
    """slope through the origin of y on x with a day-clustered t, from (day, x, y)."""
    sxx = sum(x * x for _, x, _ in tr)
    if not sxx: return None
    b = sum(x * y for _, x, y in tr) / sxx; g = defaultdict(float)
    for d, x, y in tr: g[d] += x * (y - b * x)
    G = len(g); se = math.sqrt(sum(v * v for v in g.values()) * G / (G - 1)) / sxx if G > 1 else 0
    return dict(n=len(tr), days=G, slope=round(b, 3), se=round(se, 3), tFrom0=round(b / se, 2) if se else None, tFrom1=round((b - 1) / se, 2) if se else None)

ok = lambda r: r["o"] is not None and r["q"] is not None and 0 < r["q"] < 1 and r["y"] is not None
def centres(rs):
    sd, out = defaultdict(list), {}
    for r in rs: sd[(r["place"], r["day"])].append(r)
    for k, v in sd.items():
        es = [edges(r["label"]) for r in v]
        if len(v) < 4 or v[0]["val"] is None or not (any(e[0] == -math.inf for e in es) and any(e[1] == math.inf for e in es)) or sum(r["o"] for r in v) <= .97: continue
        sq = sum(r["q"] for r in v); a = fit(es, [r["o"] for r in v]); b = fit(es, [r["q"] / sq for r in v])
        out[k] = dict(co=a[1], so=a[2], cp=b[1], val=v[0]["val"], due=v[0]["due"], es=es, rows=v)
    return out
seen, first = set(), []
for r in rows:
    if r["t"] in seen: continue
    seen.add(r["t"])
    if other.get(r["t"], "9") < r["made"]: continue
    if ok(r): first.append(r)
C = centres(first); out = dict(rows=len(first), dueDays=len({r["due"] for r in first}))

# AGE: days held in the 21-day window, by write day, with and without NOAA's summaries 11 days behind
D = date.fromisoformat
def held(w, newest, ncei):
    wd = [w - timedelta(i) for i in range(1, 22)]
    return sum(1 for d in wd if d <= D(newest) or (ncei and d <= w - timedelta(11)))
span = [date(2026, 12, 22) + timedelta(i) for i in range(20)]
out["age"] = {n: {str(w): [held(w, v, True), held(w, v, False)] for w in span} for n, v in (("six stations", "2026-12-21"), ("Austin", "2026-12-22"))}
for n, v in (("six stations", "2026-12-21"), ("Austin", "2026-12-22")): out["age"][n + " silent from, no summaries"] = str(next(w for w in span if held(w, v, False) < 7))

# COST (1): before and since
def side(rs, cs): return dict(rows=len(rs), ours=round(sum(br(r["o"], r["y"]) for r in rs) / len(rs), 4), price=round(sum(br(r["q"], r["y"]) for r in rs) / len(rs), 4), gap=clustered([(r["due"], br(r["o"], r["y"]) - br(r["q"], r["y"])) for r in rs]),
    stationDays=len(cs), missOurs=round(sum(abs(c["co"] - c["val"]) for c in cs) / len(cs), 2), missPrice=round(sum(abs(c["cp"] - c["val"]) for c in cs) / len(cs), 2), signedOurs=clustered([(c["due"], c["val"] - c["co"]) for c in cs]))
out["before"] = side([r for r in first if r["day"] < CUT], [c for k, c in C.items() if k[1] < CUT])
out["since"] = side([r for r in first if r["day"] >= CUT], [c for k, c in C.items() if k[1] >= CUT])
by = defaultdict(list)
for r in first:
    if r["day"] >= "2026-12-19": by[r["day"]].append(r)
out["byDay"] = {d: dict(rows=len(v), ours=round(sum(br(r["o"], r["y"]) for r in v) / len(v), 4), price=round(sum(br(r["q"], r["y"]) for r in v) / len(v), 4)) for d, v in sorted(by.items())}
# COST (2): the fresh correction, rebuilt
det, d1, miss = [], [], []
for (p, day), c in sorted(C.items(), key=lambda x: x[0][1]):
    if day < CUT: continue
    w, new = D(day) - timedelta(1), []
    x = D(NEWEST[p]) + timedelta(1)
    while x <= D(day) - timedelta(2):
        k = C.get((p, str(x)))
        if k: new.append(k["val"] - k["co"])
        x += timedelta(1)
    h = held(w, NEWEST[p], False); mv = sum(new) / (h + len(new)) if new else 0.
    det.append(dict(place=p, day=day, held=h, added=len(new), moveF=round(mv, 2)))
    if not new: continue
    miss.append((c["due"], abs(c["co"] - c["val"]) - abs(c["co"] + mv - c["val"])))
    # the stored chance against the same fitted chance moved: both from the fit, so the fit's own error cancels
    d1 += [(c["due"], br(chance(e, c["co"], c["so"]), r["y"]) - br(chance(e, c["co"] + mv, c["so"]), r["y"])) for e, r in zip(c["es"], c["rows"])]
mv = [abs(x["moveF"]) for x in det if x["added"]]
out["rebuilt"] = dict(gainPerRow=clustered(d1), missGainF=clustered(miss), stationDays=len(mv), meanAbsMoveF=round(sum(mv) / len(mv), 2) if mv else None, maxAbsMoveF=max(mv) if mv else None, detail=det)

# OVERNIGHT
def slot(r):
    m, dd = r["made"][:10], r["day"]; h = int(r["made"][11:13]); b = str(D(dd) - timedelta(1))
    return "dayBefore" if m == b and h >= 14 else "midnight" if m == dd and h <= 3 else None
pair = defaultdict(dict)
for r in rows:
    s = slot(r)
    if s: pair[r["t"]].setdefault(s, r)
ts = lambda s: datetime.fromisoformat(s[:19] + "+00:00")
pct = lambda v, p: round(sorted(v)[min(len(v) - 1, int(p * len(v)))], 2) if v else None
ages = {}
for s in ("dayBefore", "midnight"):
    v = {}
    for r in rows:
        if slot(r) == s and r["f"]: v[(r["place"], r["day"], r["made"])] = r
    fa = [(ts(r["made"]) - ts(r["f"])).total_seconds() / 3600 for r in v.values()]; ca = [(ts(r["made"]) - ts(r["c"])).total_seconds() / 3600 for r in v.values() if r["c"]]
    ages[s] = dict(stationWrites=len(v), forecastHoursOld=dict(median=pct(fa, .5), p90=pct(fa, .9), max=max(map(lambda x: round(x, 2), fa), default=None)), correctionHoursOld=dict(median=pct(ca, .5), p90=pct(ca, .9), max=max(map(lambda x: round(x, 2), ca), default=None)), madeHours=sorted({r["made"][11:13] for r in v.values()}), forecastHoursUTC=dict(sorted({h: sum(1 for r in v.values() if r["f"][11:13] == h) for h in {r["f"][11:13] for r in v.values()}}.items())))
sdp = {}
for v in pair.values():
    if len(v) == 2 and v["dayBefore"]["f"] and v["midnight"]["f"]: sdp[(v["dayBefore"]["place"], v["dayBefore"]["day"])] = v
ages["pairs"] = dict(stationDays=len(sdp), forecastReadAgain=sum(1 for v in sdp.values() if v["midnight"]["f"] > v["dayBefore"]["f"]), correctionReadAgain=sum(1 for v in sdp.values() if (v["midnight"]["c"] or "") > (v["dayBefore"]["c"] or "")), hoursBetweenForecasts=pct([(ts(v["midnight"]["f"]) - ts(v["dayBefore"]["f"])).total_seconds() / 3600 for v in sdp.values()], .5))
out["stamps"] = ages
both = [v for v in pair.values() if len(v) == 2 and ok(v["dayBefore"]) and ok(v["midnight"])]
c1, c2 = centres([v["dayBefore"] for v in both]), centres([v["midnight"] for v in both]); K = sorted(set(c1) & set(c2), key=lambda k: k[1])
days = sorted({c1[k]["due"] for k in K}); A = set(days[:math.ceil(len(days) / 2)])
def night(ks):
    f = lambda c: dict(meanAbsMoveF=round(sum(abs(c2[k][c] - c1[k][c]) for k in ks) / len(ks), 2), slope=slope([(c1[k]["due"], c2[k][c] - c1[k][c], c1[k]["val"] - c1[k][c]) for k in ks]),
        missFirst=round(sum(abs(c1[k][c] - c1[k]["val"]) for k in ks) / len(ks), 3), missSecond=round(sum(abs(c2[k][c] - c1[k]["val"]) for k in ks) / len(ks), 3), missGainF=clustered([(c1[k]["due"], abs(c1[k][c] - c1[k]["val"]) - abs(c2[k][c] - c1[k]["val"])) for k in ks]))
    return dict(stationDays=len(ks), ours=f("co"), price=f("cp"))
out["overnight"] = dict(all=night(K), earlier=night([k for k in K if c1[k]["due"] in A]), later=night([k for k in K if c1[k]["due"] not in A]))
s = json.dumps(out, indent=1)
if len(sys.argv) > 2: open(sys.argv[2], "w").write(s + "\n")
print(s)

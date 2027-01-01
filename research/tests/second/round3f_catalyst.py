"""tests3-f, second program for 2026-12-31-tests3f-catalyst-study-on-traded-prices. Written from the words of
2026-12-13-catalysts4-event-study and -after-the-news in another language than the site; no code of the site is called.
usage: round3f_catalyst.py <plain|traded> [moved|late|level]
 moved: the split factors turned over; late: the move counted from a session too late; level: the $10 line left on the saved price
TESTS3C_KEPT (the kept cache), TESTS3_PARTS (the price store), TESTS3F_SECOND (scratch)"""
import datetime, glob, json, math, os, sys
from collections import defaultdict
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from round3f_common import KEPT, MINE, factors, key, splits
mode, bad = sys.argv[1], (sys.argv[2] if len(sys.argv) > 2 else ""); late = 1 if bad == "late" else 0
FIRST, END, PRICES = "2010-01-01", "2026-11-27", "2026-11-29"
mean = lambda a: sum(a) / len(a); num = lambda d: datetime.date.fromisoformat(d).toordinal(); quarter = lambda d: d[:4] + "Q" + str((int(d[5:7]) + 2) // 3)
above = lambda z: 0.5 * math.erfc(z / math.sqrt(2))      # one-sided

def chart(path, kind="EQUITY"):
    r = (json.load(open(path))["chart"].get("result") or [None])[0]
    if not r or r["meta"].get("instrumentType") != kind or not r.get("timestamp"): return None
    q = r["indicators"]["quote"][0]; off = r["meta"].get("gmtoffset") or 0; d, c, v = [], [], []
    good = lambda x: x if x is not None and x > 0 else None
    for t, x, y in zip(r["timestamp"], q.get("close") or [], q.get("volume") or []):
        day = str(datetime.date(1970, 1, 1) + datetime.timedelta(days=(t + off) // 86400))
        if day > PRICES: continue
        if d and d[-1] == day:
            if good(x): c[-1], v[-1] = x, y
            continue
        d.append(day); c.append(good(x)); v.append(good(y))
    return r["meta"]["symbol"].upper(), d, c, v

# the earnings dates and the surprises
dates = defaultdict(set)
for f in glob.glob(KEPT + "earnings-swing-nasdaq/????-??-??.json"):
    j = json.load(open(f))
    if FIRST <= j["date"] <= END:
        for r in j.get("rows") or []:
            if isinstance(r.get("symbol"), str) and r["symbol"].strip(): dates[r["symbol"].strip().upper()].add(j["date"])
surprise = defaultdict(list)
for s, x in json.load(open(KEPT + "earnings-surprise.json"))["rows"].items():
    for r in (x or {}).get("rows") or []:
        try: m, d, y = map(int, r["dateReported"].split("/")); surprise[s.upper()].append((f"{y}-{m:02d}-{d:02d}", float(r["percentageSurprise"])))
        except (ValueError, TypeError, AttributeError, KeyError): pass

best = {}      # the longest chart of each stock; the first of equals in the order of the file names
for f in sorted(os.path.basename(p) for p in glob.glob(KEPT + "*-yahoo-*.json")):
    if not f.startswith(("levels-yahoo-", "entry-oc-yahoo-", "cheap-stocks-yahoo-")) or f.startswith("levels-yahoo-idx"): continue
    p = chart(KEPT + f)
    if p and (p[0] not in best or len(p[1]) > best[p[0]][0]): best[p[0]] = (len(p[1]), f)
spy = chart(KEPT + "entry-oc-yahoo-SPY.json", "ETF"); spy = dict(zip(spy[1], spy[2])); cut = splits() if mode == "traded" else {}

SIZE = ("dv0", "dv1", "dv2", "dv3"); base = defaultdict(lambda: [0, 0]); baseQ = defaultdict(lambda: [0, 0]); reports = {"any": [], "beat": [], "miss": []}
def after(c, f, d, i, sign, h):
    """Bought (or sold short) at close i, left h sessions on, against SPY, after costs."""
    if i + h >= len(c) or not c[i] or not c[i + h] or not spy.get(d[i]) or not spy.get(d[i + h]): return None
    return sign * (math.log(c[i + h] / c[i]) - math.log(spy[d[i + h]] / spy[d[i]])) - (0.005 if c[i] * f[i] >= 10 else 0.02)
for s, (_, file) in sorted(best.items()):
    if s not in dates: continue
    _, d, c, v = chart(KEPT + file); n = len(d); f = factors(d, cut.get(key(s), []), bad == "moved"); at = {q: i for i, q in enumerate(d)}
    gone, paid = [0], [0.0]
    for x, y in zip(c, v): gone.append(gone[-1] + (not x or not y)); paid.append(paid[-1] + (x * y if x and y else 0.0))
    def window(k):
        """(move, size group, price group, traded close before), or None when a row is missing or the stock is under $1."""
        if k < 20 or k + 1 + late >= n or not FIRST <= d[k] <= END or gone[k] - gone[k - 20] or not c[k + 1] or c[k - 1] * f[k - 1] < 1: return None
        a, b = c[k - 1 + late], c[k + 1 + late]
        if not a or not b: return None
        size = math.fsum(c[i] * v[i] for i in range(k - 20, k)) / 20 if min(abs((paid[k] - paid[k - 20]) / 20 / z - 1) for z in (1e6, 1e7, 1e8)) < 1e-6 else (paid[k] - paid[k - 20]) / 20
        px = c[k - 1] * (f[k - 1] if bad != "level" else 1)
        return math.log(b / a), SIZE[(size >= 1e6) + (size >= 1e7) + (size >= 1e8)], "p1" if px >= 10 else "p0", px
    kept, before = [], None
    for q in sorted(dates[s]):
        if before is None or num(q) - num(before) > 20: kept.append(q)
        before = q
    rows = [at[q] for q in kept if q in at]; near = set()
    for k in rows: near.update(range(k - 5, k + 6))
    for k in range(20, n - 1):
        if k in near: continue
        w = window(k)
        if w:
            big = abs(w[0]) >= 0.25; q = quarter(d[k])
            for b in w[1:3]: base[b][0] += 1; base[b][1] += big; baseQ[b, q][0] += 1; baseQ[b, q][1] += big
    mine = {}
    for k in rows:
        w = window(k)
        if w: mine[k] = {"s": s, "d": d[k], "q": quarter(d[k]), "R": w[0], "size": w[1], "price": w[2], "low": w[3] < 10, "net": {(sg, h): after(c, f, d, k + 1, sg, h) for sg in (1, -1) for h in (20, 5)}}
    reports["any"] += mine.values()
    for q, pct in surprise.get(s, []):
        a = [(abs(num(z) - num(q)), z) for z in kept if abs(num(z) - num(q)) <= 3]
        if a and pct and at.get(min(a)[1]) in mine: reports["beat" if pct > 0 else "miss"].append(mine[at[min(a)[1]]])

def adjusted(ps):
    o = sorted(range(len(ps)), key=lambda i: ps[i]); out, low = [1.0] * len(ps), 1.0
    for r in range(len(o) - 1, -1, -1): low = min(low, ps[o[r]] * len(ps) / (r + 1)); out[o[r]] = low
    return out
groups = {}
for kind, a in reports.items():
    for field, names in (("size", SIZE), ("price", ("p0", "p1"))):
        for b in names:
            e = sorted((x for x in a if x[field] == b and baseQ[b, x["q"]][0]), key=lambda x: (x["d"], x["s"])); g = {"n": len(e), "ordinary": base[b][1] / base[b][0], "windows": base[b][0], "share": mean([abs(x["R"]) >= 0.25 for x in e]) if e else None}; groups[f"{kind} {b}"] = g
            if len(e) < 30: g["verdict"] = "too few to tell"; continue
            x = [(abs(y["R"]) >= 0.25) - baseQ[b, y["q"]][1] / baseQ[b, y["q"]][0] for y in e]; m = mean(x); per = defaultdict(float)
            for y, z in zip(e, x): per[y["q"]] += z - m
            se = math.sqrt(sum(z * z for z in per.values())) / len(e); g["z"] = m / se if se > 0 else 0.0; h = len(e) // 2; g["halves"] = mean(x[:h]) > 0 and mean(x[h:]) > 0
told = [g for g in groups.values() if "z" in g]
for g, p in zip(told, adjusted([above(g["z"]) for g in told])): g["verdict"] = "passed" if p < 0.1 and g["share"] >= 1.5 * g["ordinary"] and g["halves"] else "did not pass"

def part(rows):
    by = defaultdict(list)
    for q, x in rows: by[q].append(x)
    m = [mean(a) for q, a in sorted(by.items()) if len(a) >= 10]; out = {"n": len(rows), "groups": len(m), "each": mean([x for _, x in rows]) if rows else None}
    if len(m) < 8: return dict(out, mean=out["each"], t=None)
    av = mean(m); sd = math.sqrt(sum((x - av) ** 2 for x in m) / (len(m) - 1)); h = len(m) // 2
    return dict(out, mean=av, t=av / (sd / math.sqrt(len(m))), halves=[mean(m[:h]), mean(m[h:])])
parts = {}
for nm, a, sg in (("A", reports["beat"], 1), ("B", reports["miss"], -1), ("C", [x for x in reports["any"] if x["R"] >= 0.1], 1), ("D", [x for x in reports["any"] if x["R"] <= -0.1], -1)):
    take = lambda h, ok: part([(x["q"], x["net"][sg, h]) for x in a if x["net"][sg, h] is not None and ok(x)])
    parts[nm] = {"r20": take(20, lambda x: True), "r5": take(5, lambda x: True), "under10": take(20, lambda x: x["low"]), "over10": take(20, lambda x: not x["low"])}
told = [p for p in parts.values() if p["r20"]["t"] is not None]
for p in parts.values(): p["verdict"] = "too few to tell"
for p, q in zip(told, adjusted([above(p["r20"]["t"]) for p in told])): p["verdict"] = "passed" if q < 0.1 and p["r20"]["mean"] > 0 and min(p["r20"]["halves"]) > 0 else "did not pass"
a = sorted(abs(x["R"]) for x in reports["any"]); out = {"all": {"n": len(a), "share": mean([x >= 0.25 for x in a]), "share10": mean([x >= 0.1 for x in a])}, "groups": groups, "parts": parts}
os.makedirs(MINE, exist_ok=True); json.dump(out, open(f"{MINE}catalyst-{mode}{bad}.json", "w"), indent=1)
open(f"{MINE}events-{mode}{bad}.txt", "w").write("\n".join(sorted(f"{x['s']}|{x['d']}|{x['price'][1]}" for x in reports["any"]))); print(json.dumps(out)[:3000])

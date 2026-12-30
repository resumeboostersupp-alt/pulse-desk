"""sig24: the Undervalued order, Opportunities, Best buys and the Under $10 setup's marks for one finished day, second
implementation, from the words of their register entries alone.
usage: lists.py <YYYY-MM-DD> <record files, comma separated> <Undervalued rows json> <folder of Screener csv>"""
import sys, json, glob, csv
from bisect import bisect_left, bisect_right

DAY = sys.argv[1]
rec = {}
for f in sys.argv[2].split(","):
    for l in open(f):
        r = json.loads(l)
        if r["slot"] and r["slot"][:10] == DAY and r["kind"] in ("signals1-day", "screener2-wide-day", "screener3-opps-day", "screener4-best-day", "under10-setup-day"):
            d = r["detail"]; rec[r["kind"]] = json.loads(d) if isinstance(d, str) else d
V = json.load(open(sys.argv[3])); V = V["rows"] if isinstance(V, dict) else V
S = {r["symbol"]: r for f in glob.glob(sys.argv[4] + "/every-*.csv") for r in csv.DictReader(open(f)) if r["close_day"] == DAY}
half = lambda x: int(x * 10 + 0.5 + 1e-9) / 10

# ---------------------------------------------------------------- Undervalued: percentiles, value, score, tier, order
K = ("earnings", "ebit", "sales", "book", "fcf")
def pct(v, sorted_others_and_self):
    a, b = bisect_left(sorted_others_and_self, v), bisect_right(sorted_others_and_self, v)
    n = len(sorted_others_and_self) - 1
    return 100 * (a + (b - a - 1) / 2) / n if n else None
def value_list(rows, flip=False):
    pool = {}
    for r in rows:
        for k in K:
            y = r["yields"][k]["value"]
            if y is not None:
                pool.setdefault((r["sector"], k), []).append(y); pool.setdefault(("", k), []).append(y)
    for x in pool.values(): x.sort()
    out = {}
    for r in rows:
        ps = []
        for k in K:
            y = r["yields"][k]["value"]
            if y is None: continue
            own = pool[r["sector"], k]
            ps.append(pct(-y if flip else y, own if len(own) - 1 >= 10 else pool["", k]))
        v = sum(ps) / len(ps)
        mine = list(r["ownPct"].values())
        if len(mine) >= 3: v = 2 / 3 * v + sum(mine) / len(mine) / 3
        s = max(0, min(100, v + {"buy": 5, "sell": -5}.get(r["signal"], 0)))
        F, Z, fin = r["quality"]["fscore"]["value"], r["quality"]["altmanZ"]["value"], r["sector"] == "Finance"
        trap = (F is not None and F <= 3) or (not fin and Z is not None and Z < 1.81)
        good = not trap and F is not None and F >= 5 and (fin or Z is not None and Z >= 1.81)
        out[r["s"]] = (0 if good else 2 if trap else 1, s, v, len(ps))
    return out
def compare_value(flip=False):
    got = value_list(V, flip)
    order = sorted(got, key=lambda s: (got[s][0], -half(got[s][1]), s)); rank = {s: i + 1 for i, s in enumerate(order)}
    tier = {"passes": 0, "unclear": 1, "trap": 2}
    top = -(-len(V) // 5)
    return {"stocks": len(V), "score more than 0.15 apart": sum(abs(got[r["s"]][1] - r["score"]) > 0.15 for r in V), "tier differs": sum(got[r["s"]][0] != tier[r["quality"]["tier"]] for r in V),
            "rank more than 5 apart": sum(abs(rank[r["s"]] - r["rank"]) > 5 for r in V), "top fifth shared": len({r["s"] for r in V if r["rank"] <= top} & set(order[:top])), "top fifth": top, "under 3 yields": sum(g[3] < 3 for g in got.values())}
print("Undervalued", compare_value()); print("  planted: cheap and dear swapped", compare_value(True))
# the yields against their own ratios (P/E is one over the earnings yield where there is a profit, and so on)
bad = 0
for r in V:
    for y, q in (("earnings", "pe"), ("ebit", "evEbit"), ("sales", "evSales"), ("book", "pb")):
        a, b = r["yields"][y]["value"], r["ratios"][q]["value"]
        if a and b and abs(a * b - 1) > 1e-6: bad += 1
print("  yields that are not one over their ratio:", bad)

# ---------------------------------------------------------------- Opportunities and Best buys
older = {x[0]: (x[1], x[3]) for k in ("signals1-day", "screener2-wide-day") if k in rec for x in rec[k]["rows"]}
cheap = {r["s"] for r in V if (r.get("verdict") or {}).get("buy")}
def rows(sign=1):
    out = []
    for s, r in S.items():
        if older.get(s, older.get(s.replace(".", "-"), ("",)))[0] != "buy" or r["type"] not in ("stock", "adr"): continue
        e = 1 + sign * (s in cheap or s.replace(".", "-") in cheap) + sign * (int(r["insider_buyers_90d"] or 0) >= 2)
        out.append((s, e, r["trading"] == "liquid", float(r["dollars_a_day"] or -1)))
    return sorted(out, key=lambda x: (-x[2], -x[1], -x[3], x[0]))
o = rec["screener3-opps-day"]["rows"]
def against(mine):
    a, b = {x[0]: x[1] for x in o}, {x[0]: x[1] for x in mine}
    both = set(a) & set(b)
    return {"recorded": len(a), "rebuilt": len(b), "both": len(both), "evidence differs": sum(a[s] != b[s] for s in both), "first 10 the same, in order": [x[0] for x in o[:10]] == [x[0] for x in mine[:10]],
            "recorded only": sorted(set(a) - both)[:8], "rebuilt only": sorted(set(b) - both)[:8], "differ": [(s, a[s], b[s]) for s in sorted(both) if a[s] != b[s]][:8]}
print("Opportunities", against(rows())); print("  planted: agreement counted against", against(rows(-1)))
b = rec["screener4-best-day"]["top"]; mine = [x for x in rows() if x[2]]
print("Best buys: recorded", [x[0] for x in b], "tiers", {x[1] for x in b}, "\n           rebuilt", [x[0] for x in mine[:10]])

# ---------------------------------------------------------------- Under $10 setup: net = parts for minus parts against
u = rec["under10-setup-day"]["rows"]
print("Under $10 setup:", len(u), "stocks; net not equal to parts for minus against:", sum(x[2].count("f") - x[2].count("a") != x[3] for x in u), "| 3 or more parts read:", sum(6 - x[2].count("u") >= 3 for x in u),
      "| against marks on squeeze, report or insiders (never allowed):", sum("a" in x[2][3:] for x in u), "| $10 or more:", sum(x[1] >= 10 for x in u))

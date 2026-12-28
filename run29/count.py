# audit29: the stricter BUY recounted with code of its own. No function of the site is used. Names go only to the encrypted file.
import csv, glob, gzip, json, sys, datetime as dt
from collections import Counter
src, out = sys.argv[1], sys.argv[2]
DAY = "2026-12-24"; E = dt.date(1970, 1, 1); D = (dt.date.fromisoformat(DAY) - E).days
key = lambda s: s.upper().replace(".", "-").replace("/", "-")
rows = {}
for f in sorted(glob.glob(src + "/every-*.csv")):
    for r in csv.DictReader(l for l in open(f, encoding="utf-8") if not l.startswith('"#') and not l.startswith("#")):
        if r["close_day"] == DAY: rows[key(r["symbol"])] = r
print("rows with a rating on the day", len(rows), Counter(r["type"] for r in rows.values()))
print("words", Counter((r["reading"], r["reason"].split(";")[0][:60]) for r in rows.values()).most_common(24))
ser = {}
for f in sorted(glob.glob(src + "/c5-*.json.gz")):
    for x in json.load(gzip.open(f))["symbols"]:
        if x.get("foreign"): continue
        k = key(x["s"])
        if k in rows or k == "SPY":
            n = [i for i, d in enumerate(x["d"]) if d <= D]
            m = len(n)
            ser[k] = dict(src=x["src"], d=x["d"][:m], c=x["c"][:m], v=(x["v"] or [None] * m)[:m], sf=(x["sf"] or [1] * m)[:m], rp=len(x.get("rp") or []))
print("histories", len(ser), Counter(s["src"] for s in ser.values()), "ending on the day", sum(1 for s in ser.values() if s["d"] and s["d"][-1] == D))
def at(s, day):
    v = None
    for d, c in zip(s["d"], s["c"]):
        if d <= day: v = c
        else: break
    return v if s["d"] and s["d"][0] <= day else None
def ema_run(xs, n, a):
    if len(xs) < n: return []
    e = sum(xs[:n]) / n; o = [e]
    for x in xs[n:]: e += a * (x - e); o.append(e)
    return o
def read(s, spy3):
    c = s["c"][-520:]
    if len(c) < 210: return None
    m50, m200 = sum(c[-50:]) / 50, sum(c[-200:]) / 200
    f, sl = ema_run(c, 12, 2 / 13), ema_run(c, 26, 2 / 27)
    line = [a - b for a, b in zip(f[-len(sl):], sl)]
    gap = (line[-1] - ema_run(line, 9, .2)[-1]) / c[-1]
    ch = [b - a for a, b in zip(c, c[1:])]
    g, l = ema_run([max(x, 0) for x in ch], 14, 1 / 14)[-1], ema_run([max(-x, 0) for x in ch], 14, 1 / 14)[-1]
    rsi = 100 if l == 0 else 100 - 100 / (1 + g / l)
    a = at(s, D - 91)
    if a is None: return None
    rel = c[-1] / a - 1 - spy3
    m = dict(sma50=c[-1] / m50 - 1, sma200=m50 / m200 - 1, macd=gap, rsi=rsi, rel=rel)
    buy = c[-1] > m50 > m200 and gap > 0 and 40 <= rsi <= 70 and rel > 0
    strong = buy and c[-1] >= m50 * 1.02 and m50 >= m200 * 1.02 and gap >= .002 and 45 <= rsi <= 65 and rel >= .05
    m["code"] = 2 if strong else 1 if buy else 0
    # how close to a strong/weak line, in each part's own unit scaled to its margin
    m["edge"] = min(abs(m["sma50"] - .02) / .02, abs(m["sma200"] - .02) / .02, abs(gap - .002) / .002, abs(rsi - 45) / 5, abs(rsi - 65) / 5, abs(rel - .05) / .05, abs(m["sma50"]) / .02, abs(gap) / .002, abs(rsi - 40) / 5, abs(rsi - 70) / 5, abs(rel) / .05)
    return m
spy = ser["SPY"]; w = spy["c"][-200:]; spy3 = spy["c"][-1] / at(spy, D - 91) - 1
print("SPY", dt.date.fromordinal(E.toordinal() + spy["d"][-1]), "bars", len(spy["c"]), "over its 200-day average by %.2f%%" % (100 * (spy["c"][-1] / (sum(w) / 200) - 1)), spy["src"])
recs = {r["kind"]: r["detail"] for r in json.load(open(src + "/records.json"))}
print("records", {k: list(v)[:8] for k, v in recs.items()})
ver, basis, dvs, clo = {}, {}, {}, {}
for r in recs.get("signals1-day", {}).get("rows", []): ver[key(r[0])] = ("scan", {"buy": "buy"}.get(r[1], r[1])); clo[key(r[0])] = r[3]
for r in recs.get("screener2-wide-day", {}).get("rows", []): ver[key(r[0])] = ("wide", {2: "strong", 1: "weak"}.get(r[2], r[1])); dvs[key(r[0])] = r[4]; clo[key(r[0])] = r[3]
opp = next((v for k, v in recs.items() if "oneClass" in v and v.get("columns", [None])[-1] == "dvBasis"), {})
for r in opp.get("rows", []): basis[key(r[0])] = r[6]; dvs.setdefault(key(r[0]), r[5])
print("one class left out", len(opp.get("oneClass", [])), "trust band left out", len(opp.get("trustBand", [])), "basis", Counter(basis.values()))
MISS = ["the uptrend is weak, not strong", "under $5 a share", "usual daily trading not known", "trades under $20M a day", "near its trust cash", "the company's other share class", "under a year of clean closes stored", "more than 5% below its 52-week high"]
def usual(s):
    g = []
    for c, v in zip(reversed(s["c"]), reversed(s["v"])):
        if v is not None and v >= 0: g.append(c * v)
        if len(g) == 20: break
    g.sort()
    return (g[len(g) // 2], len(g)) if len(g) >= 5 else (None, len(g))
res = {}
for k, r in rows.items():
    s = ser.get(k); x = dict(app=r["reading"], why=r["reason"][:90], close=float(r["close"]), dv=float(r["dollars_a_day"] or 0) or None, trade=r["trading"], source=r["source"], name=r["name"], kind=r["type"], rec=ver.get(k), basis=basis.get(k), seen=s is not None)
    if s and s["d"] and s["d"][-1] == D:
        x["hsrc"] = s["src"]; x["bars"] = len(s["c"]); x["m"] = read(s, spy3)
        x["same"] = abs(s["c"][-1] / x["close"] - 1) < .005
        x["mydv"], x["nv"] = usual(s)
        y = s["c"][-252:]
        x["high"] = s["c"][-1] / max(y) - 1 if len(y) == 252 else None
        x["newhigh"] = len(y) == 252 and s["c"][-1] == max(y)
        x["split"] = [round(f, 4) for f in s["sf"][-252:] if f not in (0, 1, None)]
        x["span"] = s["d"][-1] - s["d"][-252] if len(y) == 252 else None
    elif s: x["ends"] = D - s["d"][-1]
    res[k] = x
json.dump(res, open(out + "/names.json", "w"))
# A. my reading of the uptrend against the site's stored one
t = Counter()
for k, x in res.items():
    if x["rec"] and x.get("m"): t[(x["rec"][0], x["rec"][1], x["m"]["code"])] += 1
print("A stored word x mine (2 strong, 1 weak, 0 no):", sorted(t.items(), key=str))
old = {k for k, x in res.items() if "stricter check" in x["why"] or x["app"] in ("BUY", "LEANS UP") or any(m[:20].lower() in x["why"].lower() for m in MISS)}
print("B rows the older rule reads up, from the download:", len(old), "of which I read up", sum(1 for k in old if (res[k].get("m") or {}).get("code", 0) > 0), "no history of the day", sum(1 for k in old if "m" not in res[k] or res[k]["m"] is None))
mine_up = {k for k, x in res.items() if (x.get("m") or {}).get("code", 0) > 0}
print("  I read up and the site does not:", len(mine_up - old), "of those within 5% of a line", sum(1 for k in mine_up - old if res[k]["m"]["edge"] < .05), "close differs", sum(1 for k in mine_up - old if not res[k]["same"]))
json.dump(sorted(old), open(out + "/old.json", "w"))
# C. first miss in the registered order, once on my own figures and once on the stored close and dollars
def first(x, own):
    m = x.get("m")
    if own: strong = bool(m) and m["code"] == 2; dv = x.get("mydv") if x.get("mydv") is not None else None
    else: strong = (x["rec"][1] == "strong") if x["rec"] and x["rec"][0] == "wide" else bool(m) and m["code"] == 2; dv = x["dv"] if (x["trade"] or (x["dv"] or 0) < 1e6) and x["basis"] in (None, "usual") else None
    nm = x["name"].lower()
    trust = any(t in nm for t in ("acquisition corp", "acquisition co", "acquisition inc", "blank check", "acquisition ltd", "acquisition limited", "acquisition company")) and 9.5 <= x["close"] <= 12.5
    f = [not strong, not x["close"] >= 5, dv is None, (dv or 0) < 2e7, trust, False, x.get("high") is None, x.get("high") is not None and x["high"] < -.05]
    return f
for own in (True, False):
    c = Counter(); many = Counter(); yes = []
    for k in old:
        f = first(res[k], own); n = [m for m, b in zip(MISS, f) if b]
        c[n[0] if n else "MEETS IT"] += 1; many[len(n)] += 1
        if not n: yes.append(k)
    print("C", "my own figures" if own else "stored close and dollars", dict(c), "conditions failed at once", dict(many))
    json.dump(sorted(yes), open(out + ("/yes-own.json" if own else "/yes-stored.json"), "w"))
# D. traps
print("D closes within 5 cents of $5:", sum(1 for k in old if abs(res[k]["close"] - 5) <= .05), "dollars within 5% of $20M:", sum(1 for k in old if res[k]["dv"] and abs(res[k]["dv"] / 2e7 - 1) < .05), "within half a point of the 5% line:", sum(1 for k in old if res[k].get("high") is not None and abs(res[k]["high"] + .05) < .005), "at a new high on the day:", sum(1 for k in old if res[k].get("newhigh")), "splits inside the year:", sum(1 for k in old if res[k].get("split")), "a year of closes spanning over 380 days:", sum(1 for k in old if (res[k].get("span") or 0) > 380), "ADRs", sum(1 for k in old if res[k]["kind"] == "adr"))
dd = [(res[k]["mydv"] / res[k]["dv"]) for k in old if res[k].get("mydv") and res[k]["dv"]]
dd.sort(); print("  my usual dollars over the stored:", [round(dd[int(q * (len(dd) - 1))], 3) for q in (0, .05, .25, .5, .75, .95, 1)] if dd else None, "sides of $20M differ:", sum(1 for k in old if res[k].get("mydv") and res[k]["dv"] and (res[k]["mydv"] >= 2e7) != (res[k]["dv"] >= 2e7)))
# E. under $10
setup = recs.get("under10-setup-day", {}).get("rows", [])
u = {k: x for k, x in res.items() if x["close"] < 10}
print("E every rated stock under $10:", len(u), "from $5:", sum(1 for x in u.values() if x["close"] >= 5), "and $20M a day:", sum(1 for x in u.values() if x["close"] >= 5 and (x["dv"] or 0) >= 2e7), "and I read strong:", sum(1 for x in u.values() if x["close"] >= 5 and (x["dv"] or 0) >= 2e7 and (x.get("m") or {}).get("code") == 2), "and near the high:", sum(1 for x in u.values() if x["close"] >= 5 and (x["dv"] or 0) >= 2e7 and (x.get("m") or {}).get("code") == 2 and (x.get("high") or -1) >= -.05))
print("  setup record names", len(setup), "row", len(setup[0]) if setup else None, "from $5 and $20M:", sum(1 for r in setup if key(r[0]) in res and res[key(r[0])]["close"] >= 5 and (res[key(r[0])]["dv"] or 0) >= 2e7))
json.dump(recs.get("under10-setup-day"), open(out + "/setup.json", "w"))
